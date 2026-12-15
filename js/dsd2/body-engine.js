// body-engine.js — 플랫폼용 실시간 인체·10부위 근육 모프 엔진.
// 원본: DSD2-12.13/1202/src/body-engine.js. 바뀐 점
//  1) load()는 메타·바이너리를 정확히 한 번만 내려받는다(같은 경로 요청은 Promise를 공유).
//  2) store.js 프로필 필드(gender, age, heightCm, weightKg, muscleLevel 0~100)를 그대로 받는다.
//  3) 근육량 축은 Anny 원래 범위(-0.5~0.5)를 끝까지 쓰고, 화면 쪽 부피감은 scene-stage-dark.js가 셰이더로 더한다.
import * as THREE from 'three';

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);

export const REGION_IDS = [
  'chest', 'shoulders', 'biceps', 'triceps', 'abs',
  'back', 'glutes', 'quads', 'hamstrings', 'calves',
];

function computeSmoothNormals(pos, indices, normOut, nVerts) {
  normOut.fill(0);
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i];
    const b = indices[i + 1];
    const c = indices[i + 2];
    const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
    const abx = pos[b * 3] - ax, aby = pos[b * 3 + 1] - ay, abz = pos[b * 3 + 2] - az;
    const acx = pos[c * 3] - ax, acy = pos[c * 3 + 1] - ay, acz = pos[c * 3 + 2] - az;
    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;
    normOut[a * 3] += nx; normOut[a * 3 + 1] += ny; normOut[a * 3 + 2] += nz;
    normOut[b * 3] += nx; normOut[b * 3 + 1] += ny; normOut[b * 3 + 2] += nz;
    normOut[c * 3] += nx; normOut[c * 3 + 1] += ny; normOut[c * 3 + 2] += nz;
  }
  for (let i = 0; i < nVerts; i++) {
    const x = normOut[i * 3], y = normOut[i * 3 + 1], z = normOut[i * 3 + 2];
    const len = Math.hypot(x, y, z) || 1;
    normOut[i * 3] = x / len;
    normOut[i * 3 + 1] = y / len;
    normOut[i * 3 + 2] = z / len;
  }
}

const loadCache = new Map();

/** store.js 프로필 → 엔진 입력. 빠진 값은 평균 성인 값으로 채운다. */
export function profileToBody(profile = {}) {
  const level = Number(profile.muscleLevel);
  return {
    gender: profile.gender === 'male' ? 'male' : profile.gender === 'female' ? 'female' : 'neutral',
    age: Number(profile.age) || 26,
    heightCm: Number(profile.heightCm) || 170,
    weightKg: Number(profile.weightKg) || 63,
    muscle: Number.isFinite(level) ? clamp(level / 100, 0, 1) : 0.5,
  };
}

export class ParametricBodyEngine {
  constructor(meta, buffer) {
    this.meta = meta;
    this.morphKeys = meta.morphKeys;
    this.nSkinVerts = meta.nSkinVerts;
    this.nSkinTris = meta.nSkinTris;

    const o = meta.offsets;
    this.skinBasePos = new Float32Array(buffer, o.skinBasePos.byteOffset, this.nSkinVerts * 3);
    this.skinIndices = new Uint16Array(buffer, o.skinIndices.byteOffset, this.nSkinTris * 3);
    this.skinMorphs = new Int16Array(buffer, o.skinMorphs.byteOffset, this.morphKeys.length * this.nSkinVerts * 3);
    this.skinScales = this.morphKeys.map((k) => meta.skinMorphScales[k]);

    this.skinPos = new Float32Array(this.nSkinVerts * 3);
    this.skinNorm = new Float32Array(this.nSkinVerts * 3);

    this.skinGeo = new THREE.BufferGeometry();
    this.skinGeo.setIndex(new THREE.BufferAttribute(this.skinIndices, 1));
    this.skinGeo.setAttribute('position', new THREE.BufferAttribute(this.skinPos, 3));
    this.skinGeo.setAttribute('normal', new THREE.BufferAttribute(this.skinNorm, 3));

    this.muscles = {};
    this.muscleGeos = {};
    for (const id of REGION_IDS) {
      const mMeta = meta.muscles[id];
      const basePos = new Float32Array(buffer, o[`m_${id}_pos`].byteOffset, mMeta.nVerts * 3);
      const indices = new Uint16Array(buffer, o[`m_${id}_idx`].byteOffset, mMeta.nTris * 3);
      const morphs = new Int16Array(buffer, o[`m_${id}_morph`].byteOffset, this.morphKeys.length * mMeta.nVerts * 3);
      const scales = this.morphKeys.map((k) => mMeta.morphScales[k]);
      const posArr = new Float32Array(mMeta.nVerts * 3);
      const normArr = new Float32Array(mMeta.nVerts * 3);

      const geo = new THREE.BufferGeometry();
      geo.setIndex(new THREE.BufferAttribute(indices, 1));
      geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
      const cav = o[`m_${id}_cav`];
      if (!cav || cav.byteLength !== mMeta.nVerts) throw new Error(`근육 음영 데이터가 맞지 않아요: ${id}`);
      geo.setAttribute('aCavity', new THREE.BufferAttribute(new Uint8Array(buffer, cav.byteOffset, mMeta.nVerts), 1, true));

      this.muscles[id] = {
        id,
        nVerts: mMeta.nVerts,
        basePos,
        indices,
        morphs,
        scales,
        posArr,
        normArr,
        centroid: new THREE.Vector3(...mMeta.centroid),
        windows: [0, 1].map(() => ({ center: new THREE.Vector3(), radius: new THREE.Vector3() })),
      };
      this.muscleGeos[id] = geo;
    }

    this.lastHeightM = meta.neutralHeightM;
    this.lastMorphMs = 0;
    this.lastMuscle = 0.5;
  }

  /** 메타(json)와 모프(bin)를 한 번만 받는다. 같은 basePath로 다시 불러도 네트워크 요청은 늘지 않는다. */
  static load(basePath = 'assets/dsd2/body') {
    if (!loadCache.has(basePath)) {
      const job = (async () => {
        const [metaRes, binRes] = await Promise.all([
          fetch(`${basePath}/body-meta-v2.json`),
          fetch(`${basePath}/body-morph-v2.bin`),
        ]);
        if (!metaRes.ok) throw new Error(`body-meta-v2.json ${metaRes.status}`);
        if (!binRes.ok) throw new Error(`body-morph-v2.bin ${binRes.status}`);
        const [meta, buffer] = await Promise.all([metaRes.json(), binRes.arrayBuffer()]);
        return new ParametricBodyEngine(meta, buffer);
      })();
      job.catch(() => loadCache.delete(basePath));
      loadCache.set(basePath, job);
    }
    return loadCache.get(basePath);
  }

  mapUserProfile(input) {
    const p = input && 'heightCm' in input ? input : profileToBody(input);
    const genderVal = p.gender === 'female' ? 1 : p.gender === 'male' ? 0 : 0.5;
    const ageVal = clamp((p.age - 22) / 58, 0, 0.7);
    const heightCm = clamp(p.heightCm, 135, 210);
    const weightKg = clamp(p.weightKg, 35, 160);
    const targetHeightM = heightCm / 100;
    const bmi = weightKg / (targetHeightM * targetHeightM);
    const muscle = clamp(p.muscle, 0, 1);
    // 근육이 많을수록 같은 체중에서 지방 몫이 줄어든다.
    const effectiveFatBmi = bmi - (muscle - 0.45) * 4;
    const fatMin = Math.min(...this.meta.calibrationSamples.map((s) => s.fat));
    const fatMax = 0.5; // Anny 원래 최대치. 넘기면 어깨·허리가 접힌다.

    const evalFat = (gKey) => {
      const samples = this.meta.calibrationSamples
        .filter((s) => s.gender === gKey && s.fat <= fatMax)
        .sort((a, b) => a.bmi - b.bmi);
      if (effectiveFatBmi <= samples[0].bmi) {
        const [s0, s1] = samples;
        const slope = (s1.fat - s0.fat) / Math.max(0.1, s1.bmi - s0.bmi);
        return { fat: clamp(s0.fat + (effectiveFatBmi - s0.bmi) * slope, fatMin, fatMax), extra: 0 };
      }
      for (let i = 0; i < samples.length - 1; i++) {
        const s0 = samples[i], s1 = samples[i + 1];
        if (effectiveFatBmi <= s1.bmi) {
          const t = (effectiveFatBmi - s0.bmi) / Math.max(0.1, s1.bmi - s0.bmi);
          return { fat: s0.fat + t * (s1.fat - s0.fat), extra: 0 };
        }
      }
      const last = samples[samples.length - 1];
      return { fat: fatMax, extra: clamp(Math.sqrt(effectiveFatBmi / last.bmi) - 1, 0, 0.4) };
    };

    const mRes = evalFat(0);
    const fRes = evalFat(1);
    const fatVal = clamp(mRes.fat * (1 - genderVal) + fRes.fat * genderVal, fatMin, fatMax);
    const extraFullness = mRes.extra * (1 - genderVal) + fRes.extra * genderVal;

    const hr = this.meta.heightRange;
    const hMin = hr.maleMin * (1 - genderVal) + hr.femaleMin * genderVal;
    const hBase = hr.maleBase * (1 - genderVal) + hr.femaleBase * genderVal;
    const hMax = hr.maleMax * (1 - genderVal) + hr.femaleMax * genderVal;
    const heightVal = targetHeightM <= hBase
      ? clamp((targetHeightM - hBase) / Math.max(0.05, hBase - hMin), -1, 0)
      : clamp((targetHeightM - hBase) / Math.max(0.05, hMax - hBase), 0, 1);

    const axes = {
      female: genderVal, age: ageVal, height: heightVal, fat: fatVal, muscle: muscle - 0.5, breast: 0,
      fatLow: Math.min(fatVal, 0), femaleFat: genderVal * fatVal,
      femaleFatLow: genderVal * Math.min(fatVal, 0), heightLow: Math.min(heightVal, 0),
      femaleHeight: genderVal * heightVal, femaleHeightLow: genderVal * Math.min(heightVal, 0),
    };
    return { weights: this.morphKeys.map((k) => axes[k] || 0), targetHeightM, extraFullness, bmi, muscle };
  }

  _applyMorphs(basePos, morphs, scales, weights, nVerts, outPos) {
    outPos.set(basePos);
    const nVec = nVerts * 3;
    for (let mi = 0; mi < weights.length; mi++) {
      const w = weights[mi];
      if (Math.abs(w) < 1e-4) continue;
      const sc = scales[mi] * w;
      const off = mi * nVec;
      for (let i = 0; i < nVec; i++) outPos[i] += morphs[off + i] * sc;
    }
  }

  /** 프로필(또는 profileToBody 결과)로 피부와 10개 근육을 다시 만든다. */
  updateShape(profile) {
    const t0 = performance.now();
    const mapped = this.mapUserProfile(profile);
    const { weights } = mapped;
    this.lastMuscle = mapped.muscle;

    this._applyMorphs(this.skinBasePos, this.skinMorphs, this.skinScales, weights, this.nSkinVerts, this.skinPos);

    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < this.nSkinVerts; i++) {
      const y = this.skinPos[i * 3 + 1];
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const rawHeight = Math.max(0.5, maxY - minY);
    const scaleY = clamp(mapped.targetHeightM / rawHeight, 0.86, 1.16);
    const scaleXZ = scaleY * (1 + mapped.extraFullness);
    const zPivot = -0.02;

    for (let i = 0; i < this.nSkinVerts; i++) {
      this.skinPos[i * 3] *= scaleXZ;
      this.skinPos[i * 3 + 1] = (this.skinPos[i * 3 + 1] - minY) * scaleY;
      this.skinPos[i * 3 + 2] = (this.skinPos[i * 3 + 2] - zPivot) * scaleXZ + zPivot;
    }
    this.lastHeightM = rawHeight * scaleY;

    computeSmoothNormals(this.skinPos, this.skinIndices, this.skinNorm, this.nSkinVerts);
    this.skinGeo.attributes.position.needsUpdate = true;
    this.skinGeo.attributes.normal.needsUpdate = true;
    this.skinGeo.computeBoundingBox();
    this.skinGeo.computeBoundingSphere();

    const point = new THREE.Vector3();
    for (const id of REGION_IDS) {
      const m = this.muscles[id];
      this._applyMorphs(m.basePos, m.morphs, m.scales, weights, m.nVerts, m.posArr);
      let cx = 0, cy = 0, cz = 0;
      for (let i = 0; i < m.nVerts; i++) {
        const px = m.posArr[i * 3] * scaleXZ;
        const py = (m.posArr[i * 3 + 1] - minY) * scaleY;
        const pz = (m.posArr[i * 3 + 2] - zPivot) * scaleXZ + zPivot;
        m.posArr[i * 3] = px;
        m.posArr[i * 3 + 1] = py;
        m.posArr[i * 3 + 2] = pz;
        cx += px; cy += py; cz += pz;
      }
      m.centroid.set(cx / m.nVerts, cy / m.nVerts, cz / m.nVerts);

      computeSmoothNormals(m.posArr, m.indices, m.normArr, m.nVerts);
      const geo = this.muscleGeos[id];
      geo.attributes.position.needsUpdate = true;
      geo.attributes.normal.needsUpdate = true;
      geo.computeBoundingBox();
      geo.computeBoundingSphere();

      for (let side = 0; side < 2; side++) {
        const bounds = new THREE.Box3();
        for (let i = 0; i < m.nVerts; i++) {
          if ((m.posArr[i * 3] >= 0 ? 1 : 0) !== side) continue;
          bounds.expandByPoint(point.fromArray(m.posArr, i * 3));
        }
        bounds.getCenter(m.windows[side].center);
        bounds.getSize(m.windows[side].radius).multiplyScalar(0.5);
        m.windows[side].radius.add(new THREE.Vector3(0.045, 0.035, 0.09));
      }
    }

    this.lastMorphMs = Math.round((performance.now() - t0) * 100) / 100;
    return { heightM: this.lastHeightM, bmi: mapped.bmi, morphMs: this.lastMorphMs, muscle: mapped.muscle };
  }

  getMuscleAnchor(regionId) {
    const si = this.meta.hotspotBindings[regionId];
    if (si !== undefined) return new THREE.Vector3().fromArray(this.skinPos, si * 3);
    const m = this.muscles[regionId];
    return m ? m.centroid.clone() : new THREE.Vector3(0, 1.1, 0);
  }

  /** 10부위 핫스팟의 피부 위 위치와 바깥 법선. 법선은 앞·뒷면 판정에 쓴다. */
  getHotspotPositions() {
    const out = {};
    for (const id of REGION_IDS) {
      const si = this.meta.hotspotBindings[id];
      if (si === undefined) continue;
      const pos = new THREE.Vector3().fromArray(this.skinPos, si * 3);
      const normal = new THREE.Vector3().fromArray(this.skinNorm, si * 3).normalize();
      pos.addScaledVector(normal, 0.01);
      out[id] = { pos, normal, skinIdx: si };
    }
    return out;
  }
}
