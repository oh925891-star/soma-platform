// hero-scene-soma.js — SOMA. 홈 첫 화면의 3D 화이트 펄 상반신.
// DSD2-12.13/1202/src/hero-scene.js에서 이식했다. 바뀐 점:
//  - 배경 돔: 보라·하늘 → 웜 펄 스튜디오(#F6F5F0 → #FFFFFF → #EEF2F8), 보케는 깜박임 없이 옅은 회청색
//  - 조명: 라벤더 림 → 중성 쿨 림, 흰 배경에서 윤곽이 묻히지 않게 가장자리 음영을 더함
//  - 자산 경로: 상대 경로(assets/dsd2/...)
import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

const BASE_YAW = THREE.MathUtils.degToRad(18.0);
const BASE_PITCH = THREE.MathUtils.degToRad(-1.5);
const MAX_LIQUID_RIPPLES = 6;

function computeSmoothNormals(pos, indices, normOut, nVerts) {
  normOut.fill(0);
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i];
    const b = indices[i + 1];
    const c = indices[i + 2];
    const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
    const bx = pos[b * 3], by = pos[b * 3 + 1], bz = pos[b * 3 + 2];
    const cx = pos[c * 3], cy = pos[c * 3 + 1], cz = pos[c * 3 + 2];
    const abx = bx - ax, aby = by - ay, abz = bz - az;
    const acx = cx - ax, acy = cy - ay, acz = cz - az;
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

function rotatePointY(x, z, angle) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [x * c + z * s, -x * s + z * c];
}

function smoothstepJS(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * SOMA. 홈 히어로용 독립 three.js 씬(화이트 펄 상반신 + 웜 펄 스튜디오).
 * Features a dedicated 3/4 White Pearl / Opalescent translucent bust with
 * spring-damped pointer rotation, velocity-driven jelly deformation, and organic breathing.
 */
export class HeroLandingScene {
  constructor(container, { reducedMotion = false } = {}) {
    this.container = container;
    this.reducedMotion = reducedMotion;
    this.isMobile = window.innerWidth <= 960;
    this.isCoarsePointer = window.matchMedia('(pointer: coarse)').matches;

    this._rafId = null;
    this._isRunning = false;
    this._isPaused = false;
    this._isDisposed = false;
    this._startTimeMs = performance.now();
    this._lastFrameMs = this._startTimeMs;
    this._elapsedSec = 0;

    // Pointer & interaction state
    this._pointerActive = false;
    this._pointerX = 0;
    this._pointerY = 0;
    this._prevPointerX = 0;
    this._prevPointerY = 0;
    this._pointerMoveAtMs = 0;
    this._smoothVelX = 0;
    this._smoothVelY = 0;
    this._lastSpeed = 0;

    // 2nd-order spring state for rotation (yaw, pitch, roll)
    this._rotYaw = BASE_YAW;
    this._rotPitch = BASE_PITCH;
    this._rotRoll = 0;
    this._rotYawVel = 0;
    this._rotPitchVel = 0;
    this._rotRollVel = 0;

    // 2nd-order spring state for jelly elastic deformation & directional pull
    this._jiggle = new THREE.Vector3(0, 0, 0);
    this._jiggleVel = new THREE.Vector3(0, 0, 0);
    this._pull = new THREE.Vector3(0, 0, 0);
    this._pullVel = new THREE.Vector3(0, 0, 0);
    this._targetPull = new THREE.Vector3(0, 0, 0);
    this._pullStrength = 1.13;
    this._stretchStrength = 0.86;
    this._rippleAmp = 0;
    this._rippleDir = new THREE.Vector2(1, 0);
    this._lightShift = new THREE.Vector2(0, 0);
    this._bgParallax = new THREE.Vector2(0, 0);

    // Localized pointer-proximity deformation mask state
    this._raycaster = new THREE.Raycaster();
    this._ndc = new THREE.Vector2();
    this._frontPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -0.06);
    this._hitWorld = new THREE.Vector3();
    this._hitLocal = new THREE.Vector3();
    this._targetDeformCenter = new THREE.Vector3(0, 0.08, 0.08);
    this._deformCenter = new THREE.Vector3(0, 0.08, 0.08);
    this._targetDeformWeight = 0;
    this._deformWeight = 0;
    this._lastDistOut = 1.0;

    // Multi-wave Liquid Ripple state (ring buffer of up to 6 concurrent ripples)
    this._pearlMesh = null;
    this._liquidHitLocal = new THREE.Vector3();
    this._liquidRipples = Array.from({ length: MAX_LIQUID_RIPPLES }, () => ({
      center: new THREE.Vector3(0, 0.08, 0.08),
      age: -1,
      amp: 0,
      speed: 0.18,
      maxRadius: 0.28,
    }));
    this._liquidCursor = 0;
    this._lastLiquidSpawnMs = 0;
    this._lastLiquidSpawnX = 0;
    this._lastLiquidSpawnY = 0;
    this._liquidConfig = {
      frequency: 58.0,
      decay: 1.48,
      height: 0.0042,
      normalGain: 24.0,
    };

    this._modelHeight = 1.80;
    this._bustGroup = new THREE.Group();
    this._particles = null;
    this._pointerLight = null;

    this._initRendererAndLights();
    this._initBackgroundAndBokeh();
    this._initUniforms();
    this._bindEvents();

    this.ready = Promise.all([this._initEnvironment(), this._loadHeroGeometry()])
      .then(() => {
        this._frameCamera();
        this.renderOnce(0);
      });
  }

  _initRendererAndLights() {
    this.scene = new THREE.Scene();

    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(this.isMobile ? 34 : 30, w / h, 0.05, 45);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.isMobile ? 1.5 : 2));
    this.renderer.setSize(w, h);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.container.appendChild(this.renderer.domElement);

    // Clinical-luxury blue-pearl studio lighting
    const hemi = new THREE.HemisphereLight(0xf6f9ff, 0xa8c0eb, 0.56);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xffffff, 1.02);
    key.position.set(2.3, 3.0, 3.2);
    this.scene.add(key);

    const fill = new THREE.DirectionalLight(0xcfe4ff, 0.46);
    fill.position.set(-2.9, 1.6, 2.2);
    this.scene.add(fill);

    const rimLavender = new THREE.DirectionalLight(0xedd1fa, 0.95);
    rimLavender.position.set(2.5, 2.0, -2.4);
    this.scene.add(rimLavender);

    const rimAqua = new THREE.DirectionalLight(0xb2e6ff, 0.92);
    rimAqua.position.set(-2.4, 2.5, -2.1);
    this.scene.add(rimAqua);

    // Mouse-reactive specular accent light
    this._pointerLight = new THREE.DirectionalLight(0xeef8ff, 0.58);
    this._pointerLight.position.set(0.6, 1.4, 2.8);
    this.scene.add(this._pointerLight);

    this.scene.add(this._bustGroup);
  }

  _initBackgroundAndBokeh() {
    this.bgUniforms = {
      uTime: { value: 0 },
      uReducedMotion: { value: this.reducedMotion ? 1.0 : 0.0 },
      uMouseOffset: { value: new THREE.Vector2(0, 0) },
    };

    const bgGeo = new THREE.SphereGeometry(24, 36, 28);
    const bgMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: this.bgUniforms,
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec3 vDir;
        uniform float uTime;
        uniform float uReducedMotion;
        uniform vec2 uMouseOffset;

        void main() {
          vec3 d = normalize(vDir);
          float t = uReducedMotion > 0.5 ? 0.0 : uTime * 0.22;

          vec2 p = d.xy + uMouseOffset * 0.08;
          float waveA = 0.5 + 0.5 * sin(p.x * 2.4 - p.y * 1.6 + t);
          float waveB = 0.5 + 0.5 * cos(p.x * 1.7 + p.y * 2.1 - t * 0.75);

          vec3 skyBlue   = vec3(0.515, 0.695, 0.948);
          vec3 icePearl  = vec3(0.768, 0.848, 0.976);
          vec3 lilacMist = vec3(0.780, 0.742, 0.952);
          vec3 blushGlow = vec3(0.875, 0.812, 0.946);

          float yMix = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
          vec3 col = mix(skyBlue, icePearl, smoothstep(0.10, 0.85, yMix));
          col = mix(col, lilacMist, waveA * 0.42);
          col = mix(col, blushGlow, waveB * 0.28 * (1.0 - smoothstep(0.25, 0.95, yMix)));
          col = mix(col, skyBlue, smoothstep(0.15, 0.95, d.x * 0.5 + 0.5) * 0.24);

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const bgDome = new THREE.Mesh(bgGeo, bgMat);
    bgDome.renderOrder = -10;
    this.scene.add(bgDome);

    // Subtle atmospheric floating bokeh particles (no neon, low opacity)
    const count = 34;
    const positions = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      // Deterministic pseudo-random distribution around the bust without crowding center face
      const s1 = Math.sin(i * 12.9898) * 43758.5453;
      const s2 = Math.sin((i + 7) * 78.233) * 43758.5453;
      const s3 = Math.sin((i + 19) * 39.425) * 43758.5453;
      const rx = s1 - Math.floor(s1);
      const ry = s2 - Math.floor(s2);
      const rz = s3 - Math.floor(s3);

      positions[i * 3 + 0] = (rx - 0.5) * 2.8;
      positions[i * 3 + 1] = (ry - 0.45) * 1.5;
      positions[i * 3 + 2] = -0.35 - rz * 2.2;
      sizes[i] = 18 + (rx * 28);
      phases[i] = rz * Math.PI * 2;
    }

    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    pGeo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    pGeo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

    this._particleUniforms = {
      uTime: { value: 0 },
      uReducedMotion: { value: this.reducedMotion ? 1.0 : 0.0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
    };

    const pMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: this._particleUniforms,
      vertexShader: `
        attribute float aSize;
        attribute float aPhase;
        uniform float uTime;
        uniform float uReducedMotion;
        uniform float uPixelRatio;
        varying float vAlpha;

        void main() {
          vec3 pos = position;
          float t = uReducedMotion > 0.5 ? 0.0 : uTime;
          pos.y += sin(t * 0.45 + aPhase) * 0.045;
          pos.x += cos(t * 0.32 + aPhase * 1.3) * 0.035;
          vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
          gl_PointSize = aSize * uPixelRatio * (1.8 / max(0.5, -mvPosition.z));
          vAlpha = 0.16 + 0.12 * sin(t * 0.7 + aPhase);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: `
        varying float vAlpha;
        void main() {
          float dist = length(gl_PointCoord - 0.5) * 2.0;
          float soft = 1.0 - smoothstep(0.15, 1.0, dist);
          gl_FragColor = vec4(1.0, 1.0, 1.0, soft * soft * vAlpha);
        }
      `,
    });

    this._particles = new THREE.Points(pGeo, pMat);
    this._particles.renderOrder = -2;
    this.scene.add(this._particles);
  }

  _initUniforms() {
    this.heroUniforms = {
      uTime: { value: 0 },
      uReducedMotion: { value: this.reducedMotion ? 1.0 : 0.0 },
      uJiggle: { value: new THREE.Vector3(0, 0, 0) },
      uPullVec: { value: new THREE.Vector3(0, 0, 0) },
      uPullStrength: { value: this._pullStrength },
      uStretchStrength: { value: this._stretchStrength },
      uRippleAmp: { value: 0 },
      uRippleDir: { value: new THREE.Vector2(1, 0) },
      uLightShift: { value: new THREE.Vector2(0, 0) },
      uBreath: { value: 0 },
      uDeformCenter: { value: new THREE.Vector3(0, 0.08, 0.08) },
      uDeformRadius: { value: 0.155 },
      uDeformWeight: { value: 0.0 },
      uLiquidCenters: { value: this._liquidRipples.map((r) => r.center.clone()) },
      uLiquidData: { value: this._liquidRipples.map(() => new THREE.Vector4(-1, 0, 0.18, 0.28)) },
      uLiquidFrequency: { value: this._liquidConfig.frequency },
      uLiquidDecay: { value: this._liquidConfig.decay },
      uLiquidHeight: { value: this._liquidConfig.height },
      uLiquidNormalGain: { value: this._liquidConfig.normalGain },
    };
  }

  _initEnvironment() {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    pmrem.compileEquirectangularShader();

    return new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutId);
        resolve();
      };

      const applyFallback = () => {
        if (settled) return;
        const rt = pmrem.fromScene(new RoomEnvironment(), 0.04);
        this.scene.environment = rt.texture;
        this.scene.environmentIntensity = 0.92;
        pmrem.dispose();
        finish();
      };

      const timeoutId = setTimeout(applyFallback, 1500);

      const loader = new HDRLoader();
      loader.load(
        'assets/dsd2/env/studio.hdr',
        (hdrTex) => {
          if (settled) {
            hdrTex.dispose();
            return;
          }
          const envRT = pmrem.fromEquirectangular(hdrTex);
          this.scene.environment = envRT.texture;
          this.scene.environmentIntensity = 0.92;
          hdrTex.dispose();
          pmrem.dispose();
          finish();
        },
        undefined,
        () => applyFallback()
      );
    });
  }

  async _loadHeroGeometry() {
    const [metaRes, binRes] = await Promise.all([
      fetch('assets/dsd2/body/body-meta-v2.json'),
      fetch('assets/dsd2/body/body-morph-v2.bin'),
    ]);
    if (!metaRes.ok || !binRes.ok) {
      throw new Error('Failed to load hero body geometry assets.');
    }
    const [meta, buffer] = await Promise.all([metaRes.json(), binRes.arrayBuffer()]);

    const nVerts = meta.nSkinVerts;
    const nTris = meta.nSkinTris;
    const o = meta.offsets;

    const basePos = new Float32Array(buffer, o.skinBasePos.byteOffset, nVerts * 3);
    const indices = new Uint16Array(buffer, o.skinIndices.byteOffset, nTris * 3);
    const morphs = new Int16Array(
      buffer,
      o.skinMorphs.byteOffset,
      meta.morphKeys.length * nVerts * 3
    );
    const scales = meta.morphKeys.map((k) => meta.skinMorphScales[k]);

    // Fixed sculptural morph preset for the Hero centerpiece
    const gender = 0.62;
    const fat = -0.20;
    const height = 0.06;
    const axes = {
      female: gender,
      age: 0.06,
      height,
      fat,
      muscle: 0.24,
      breast: 0,
      fatLow: Math.min(fat, 0),
      femaleFat: gender * fat,
      femaleFatLow: gender * Math.min(fat, 0),
      heightLow: Math.min(height, 0),
      femaleHeight: gender * height,
      femaleHeightLow: gender * Math.min(height, 0),
    };

    const posArr = new Float32Array(basePos);
    const nVec = nVerts * 3;
    for (let mi = 0; mi < meta.morphKeys.length; mi++) {
      const w = axes[meta.morphKeys[mi]] || 0;
      if (Math.abs(w) < 1e-4) continue;
      const sc = scales[mi] * w;
      const off = mi * nVec;
      for (let i = 0; i < nVec; i++) {
        posArr[i] += morphs[off + i] * sc;
      }
    }

    // Ground to Y = 0 and measure full height
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < nVerts; i++) {
      const y = posArr[i * 3 + 1];
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const H = Math.max(0.5, maxY - minY);
    this._modelHeight = H;

    for (let i = 0; i < nVerts; i++) {
      posArr[i * 3 + 1] -= minY;
    }

    // Sculptural contrapposto: one shoulder slightly forward + poise head counter-turn
    const torsoTurnRad = THREE.MathUtils.degToRad(7.5);
    const headCounterRad = THREE.MathUtils.degToRad(-2.5);
    let zSum = 0;
    let zCount = 0;

    for (let i = 0; i < nVerts; i++) {
      let x = posArr[i * 3 + 0];
      let y = posArr[i * 3 + 1];
      let z = posArr[i * 3 + 2];

      const torsoBlend = smoothstepJS(H * 0.62, H * 0.86, y);
      const headBlend = smoothstepJS(H * 0.87, H * 0.96, y);
      const yaw = torsoTurnRad * torsoBlend + headCounterRad * headBlend;
      if (Math.abs(yaw) > 1e-5) {
        [x, z] = rotatePointY(x, z, yaw);
      }

      // Subtle relaxed head poise nod (-1.5 deg forward around neck)
      const headPitch = THREE.MathUtils.degToRad(1.8) * headBlend;
      if (headPitch > 1e-5) {
        const ny = y - H * 0.86;
        const c = Math.cos(headPitch);
        const s = Math.sin(headPitch);
        y = H * 0.86 + ny * c - z * s;
        z = ny * s + z * c;
      }

      posArr[i * 3 + 0] = x;
      posArr[i * 3 + 1] = y;
      posArr[i * 3 + 2] = z;

      if (y > H * 0.70) {
        zSum += z;
        zCount++;
      }
    }

    const pivotY = H * 0.78;
    const pivotZ = zCount > 0 ? zSum / zCount : 0;

    const bodyHeightAttr = new Float32Array(nVerts);
    const chestMaskAttr = new Float32Array(nVerts);

    for (let i = 0; i < nVerts; i++) {
      const x = posArr[i * 3 + 0];
      const yWorld = posArr[i * 3 + 1];
      const z = posArr[i * 3 + 2] - pivotZ;

      posArr[i * 3 + 0] = x;
      posArr[i * 3 + 1] = yWorld - pivotY;
      posArr[i * 3 + 2] = z;

      bodyHeightAttr[i] = clamp((yWorld - H * 0.60) / (H * 0.40), 0, 1);

      // Ribcage / sternum breathing mask centered around 0.735 * H
      const dy = (yWorld - H * 0.735) / (H * 0.085);
      const dx = x / 0.18;
      const dz = Math.max(0, -z - 0.04) / 0.10;
      chestMaskAttr[i] = Math.exp(-(dy * dy + dx * dx * 0.75 + dz * dz));
    }

    const normArr = new Float32Array(nVerts * 3);
    computeSmoothNormals(posArr, indices, normArr, nVerts);

    const geo = new THREE.BufferGeometry();
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
    geo.setAttribute('aHeroNormal', new THREE.BufferAttribute(normArr, 3));
    geo.setAttribute('aBodyHeight', new THREE.BufferAttribute(bodyHeightAttr, 1));
    geo.setAttribute('aChestMask', new THREE.BufferAttribute(chestMaskAttr, 1));
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    this._heroGeo = geo;

    this._buildBustMeshes(geo);
  }

  _buildBustMeshes(geo) {
    const vertexDeformPars = `
      attribute vec3 aHeroNormal;
      attribute float aBodyHeight;
      attribute float aChestMask;
      uniform float uTime;
      uniform float uReducedMotion;
      uniform vec3 uJiggle;
      uniform vec3 uPullVec;
      uniform float uPullStrength;
      uniform float uStretchStrength;
      uniform float uRippleAmp;
      uniform vec2 uRippleDir;
      uniform float uBreath;
      uniform vec3 uDeformCenter;
      uniform float uDeformRadius;
      uniform float uDeformWeight;
      uniform vec3 uLiquidCenters[6];
      uniform vec4 uLiquidData[6];
      uniform float uLiquidFrequency;
      uniform float uLiquidDecay;
      uniform float uLiquidHeight;
      uniform float uLiquidNormalGain;

      float computeLocalJellyMask(vec3 pos) {
        float d = distance(pos, uDeformCenter);
        float r = d / max(0.001, uDeformRadius);
        float gauss = exp(-r * r * 2.15);
        float cutoff = 1.0 - smoothstep(0.65, 1.35, r);
        float faceGuard = mix(1.0, 0.62, smoothstep(0.66, 0.92, aBodyHeight));
        return gauss * cutoff * uDeformWeight * faceGuard;
      }

      void evaluateLiquidRipples(vec3 pos, out float outHeight, out vec3 outSlope, out float outEnergy) {
        outHeight = 0.0;
        outSlope = vec3(0.0);
        outEnergy = 0.0;
        for (int i = 0; i < 6; i++) {
          vec4 d = uLiquidData[i];
          float age = d.x;
          float amp = d.y;
          if (age < 0.0 || amp <= 0.001) continue;

          float spd = d.z;
          float maxR = d.w;
          vec3 diff = pos - uLiquidCenters[i];
          float dist = length(diff);
          float front = age * spd;
          float bw = mix(0.036, 0.068, clamp(front / max(0.01, maxR), 0.0, 1.0));
          float delta = dist - front;
          float packet = exp(-(delta * delta) / (2.0 * bw * bw));
          float fadeIn = smoothstep(0.0, 0.09, age);
          float timeFade = exp(-age * uLiquidDecay);
          float radialFade = 1.0 - smoothstep(maxR * 0.55, maxR, dist);
          float env = amp * fadeIn * timeFade * radialFade * packet;
          float phase = delta * uLiquidFrequency;

          outHeight += cos(phase) * env;
          float dHdDist = (-sin(phase) * uLiquidFrequency - (delta / (bw * bw)) * cos(phase)) * env;
          vec3 radialDir = dist > 0.0005 ? (diff / dist) : vec3(0.0);
          outSlope += radialDir * dHdDist;
          outEnergy += env;
        }
        float faceGuard = mix(1.0, 0.62, smoothstep(0.68, 0.94, aBodyHeight));
        outHeight = (outHeight / (1.0 + abs(outHeight) * 0.65)) * faceGuard;
        outSlope *= faceGuard;
        outEnergy *= faceGuard;
      }

      vec3 computeHeroDisplacement(vec3 pos, vec3 nrm) {
        float flexRaw = smoothstep(0.06, 0.86, aBodyHeight);
        float flex = mix(flexRaw, 0.68 * flexRaw, smoothstep(0.76, 1.0, aBodyHeight));

        // 1. Subtle physiological breathing expansion & collarbone lift (independent of pointer mask)
        vec3 breathDisp = nrm * (aChestMask * uBreath * 0.0046);
        breathDisp.y += aChestMask * uBreath * 0.0020;

        // 2. Localized directional Pull & Stretch around pointer proximity
        float localMask = computeLocalJellyMask(pos);
        float pullMag = length(uPullVec);
        vec3 pullDir = pullMag > 0.0001 ? (uPullVec / pullMag) : vec3(1.0, 0.0, 0.0);

        vec3 pullDisp = uPullVec * (localMask * uPullStrength);
        pullDisp += nrm * (pullMag * 0.24 * localMask * uPullStrength);

        vec3 rel = pos - uDeformCenter;
        float along = dot(rel, pullDir);
        vec3 perp = rel - pullDir * along;
        vec3 stretchDisp = pullDir * (along * pullMag * 2.4 * localMask * uStretchStrength);
        stretchDisp -= perp * (pullMag * 0.35 * localMask * uStretchStrength);

        // 3. Secondary localized micro-elasticity & soft ripple
        vec3 jellyDisp = uJiggle * (0.45 * localMask);
        float ripplePhase = dot(pos.xy, uRippleDir) * 18.0 - uTime * 9.5;
        float ripple = sin(ripplePhase) * uRippleAmp * 0.0012 * flex * localMask;
        vec3 rippleDisp = nrm * ripple;

        // 4. Independent multi-wave Liquid Ripple surface displacement
        float liqH;
        vec3 liqSlope;
        float liqEnergy;
        evaluateLiquidRipples(pos, liqH, liqSlope, liqEnergy);
        vec3 liquidDisp = nrm * (liqH * uLiquidHeight);

        vec3 elasticTotal = pullDisp + stretchDisp + jellyDisp + rippleDisp + liquidDisp;
        float elasticLen = length(elasticTotal);
        if (elasticLen > 0.036) {
          elasticTotal *= (0.036 / elasticLen);
        }

        return breathDisp + elasticTotal;
      }
    `;

    // Depth pre-pass mesh (prevents overlapping limbs/ears showing through translucent shell)
    const depthMat = new THREE.MeshBasicMaterial({
      colorWrite: false,
      transparent: true,
      depthWrite: true,
      side: THREE.FrontSide,
    });
    depthMat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.heroUniforms);
      shader.vertexShader = `${vertexDeformPars}\n${shader.vertexShader}`.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        transformed += computeHeroDisplacement(transformed, normalize(aHeroNormal));`
      );
    };
    depthMat.customProgramCacheKey = () => 'hero-pearl-depth-v5';

    const depthMesh = new THREE.Mesh(geo, depthMat);
    depthMesh.renderOrder = 1;
    this._bustGroup.add(depthMesh);

    // White Pearl / Opalescent glass-jelly material (translucent depth + iridescent rim)
    const pearlMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0xdce6fa),
      emissive: new THREE.Color(0xcbdbf8),
      emissiveIntensity: 0.04,
      roughness: 0.14,
      metalness: 0.02,
      ior: 1.45,
      reflectivity: 0.84,
      iridescence: 1.0,
      iridescenceIOR: 1.32,
      iridescenceThicknessMinimum: 180,
      iridescenceThicknessMaximum: 560,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      sheen: 0.78,
      sheenColor: new THREE.Color(0xefe4ff),
      sheenRoughness: 0.22,
      specularIntensity: 1.32,
      specularColor: new THREE.Color(0xffffff),
      transparent: true,
      opacity: 0.91,
      depthWrite: false,
      side: THREE.FrontSide,
    });

    pearlMat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.heroUniforms);
      shader.vertexShader = `${vertexDeformPars}\nvarying float vLocalMask;\nvarying float vLiquidEnergy;\nvarying float vLiquidCrest;\n${shader.vertexShader}`
        .replace(
          '#include <beginnormal_vertex>',
          `#include <beginnormal_vertex>
          {
            float rFlex = smoothstep(0.06, 0.86, aBodyHeight);
            float rLocal = computeLocalJellyMask(position);
            float rPhase = dot(position.xy, uRippleDir) * 18.0 - uTime * 9.5;
            float rDeriv = cos(rPhase) * uRippleAmp * 0.016 * rFlex * rLocal;
            vec3 pullNormalTilt = -uPullVec * (1.85 * rLocal * uPullStrength);

            float liqH;
            vec3 liqSlope;
            float liqEnergy;
            evaluateLiquidRipples(position, liqH, liqSlope, liqEnergy);
            vec3 liqTilt = -liqSlope * (uLiquidHeight * uLiquidNormalGain);
            float liqTiltLen = length(liqTilt);
            if (liqTiltLen > 0.26) {
              liqTilt *= (0.26 / liqTiltLen);
            }

            objectNormal = normalize(objectNormal + pullNormalTilt + liqTilt + vec3(uRippleDir * rDeriv, 0.0));
          }`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vLocalMask = computeLocalJellyMask(transformed);
          {
            float vLiqH;
            vec3 vLiqSlope;
            float vLiqEnergy;
            evaluateLiquidRipples(transformed, vLiqH, vLiqSlope, vLiqEnergy);
            vLiquidEnergy = vLiqEnergy;
            vLiquidCrest = vLiqH;
          }
          transformed += computeHeroDisplacement(transformed, normalize(aHeroNormal));`
        );

      shader.fragmentShader = `
        uniform vec2 uLightShift;
        uniform float uRippleAmp;
        varying float vLocalMask;
        varying float vLiquidEnergy;
        varying float vLiquidCrest;
        ${shader.fragmentShader}
      `.replace(
        '#include <opaque_fragment>',
        `#include <opaque_fragment>
        {
          vec3 n = normalize(normal);
          vec3 v = normalize(vViewPosition);
          float viewDot = clamp(abs(dot(n, v)), 0.0, 1.0);
          float fresnel = pow(1.0 - viewDot, 2.05);

          // Opalescent pearl spectrum shifting gently with viewing angle, pointer light & liquid ripples
          float opalPhase = dot(n.xy, vec2(0.75, 0.65)) + dot(uLightShift, n.xy) * 0.75 + fresnel * 1.6 + vLiquidCrest * 1.4;
          vec3 opalCyan = vec3(0.73, 0.90, 1.00);
          vec3 opalMilk = vec3(0.95, 0.97, 1.00);
          vec3 opalRose = vec3(0.92, 0.82, 0.99);
          vec3 opalTint = mix(opalCyan, opalRose, 0.5 + 0.5 * sin(opalPhase * 2.4));
          opalTint = mix(opalMilk, opalTint, 0.45 + fresnel * 0.55);

          // Delicate translucent sheen across liquid wave rings (no neon)
          float liqSheen = clamp(vLiquidEnergy * 0.14, 0.0, 0.16);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, opalTint, 0.14 + fresnel * 0.52 + uRippleAmp * 0.10 * vLocalMask + liqSheen);
          gl_FragColor.a = clamp(0.84 + fresnel * 0.12, 0.0, 0.96);
        }`
      );
    };
    pearlMat.customProgramCacheKey = () => 'hero-pearl-soma-blue-v2';

    const pearlMesh = new THREE.Mesh(geo, pearlMat);
    pearlMesh.renderOrder = 2;
    this._pearlMesh = pearlMesh;
    this._bustGroup.add(pearlMesh);

    this._bustGroup.rotation.set(BASE_PITCH, BASE_YAW, 0);
  }

  _frameCamera() {
    const H = this._modelHeight || 1.80;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.isMobile = w <= 960;

    this.camera.fov = this.isMobile ? 34 : 30;
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();

    // Frame monumental bust anchored toward bottom edge with safe crown headroom
    const pivotY = H * 0.78;
    const targetYWorld = H * (this.isMobile ? 0.828 : 0.852);
    const targetLocalY = targetYWorld - pivotY;
    const visibleSpan = H * (this.isMobile ? 0.415 : 0.350);
    const halfTan = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const dist = visibleSpan / (2 * halfTan);

    this.camera.position.set(0, targetLocalY + 0.02, dist);
    this.camera.lookAt(0, targetLocalY, 0);
  }

  _bindEvents() {
    this._onResize = () => {
      if (this._isDisposed) return;
      const w = this.container.clientWidth || window.innerWidth;
      const h = this.container.clientHeight || window.innerHeight;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, w <= 960 ? 1.5 : 2));
      this.renderer.setSize(w, h);
      this._frameCamera();
    };
    window.addEventListener('resize', this._onResize);

    this._onPointerMove = (e) => {
      this._updatePointerFromClient(e.clientX, e.clientY);
    };

    this._onPointerLeave = () => {
      this._pointerActive = false;
    };

    this._onTouchStart = (e) => {
      if (this._isPaused || this.reducedMotion) return;
      if (e.target && e.target.closest && e.target.closest('button, a, input, [role="button"]')) {
        return;
      }
      if (e.touches && e.touches.length > 0) {
        const t = e.touches[0];
        const w = Math.max(1, window.innerWidth);
        const h = Math.max(1, window.innerHeight);
        const nx = clamp((t.clientX / w) * 2 - 1, -1, 1);
        const ny = clamp(-((t.clientY / h) * 2 - 1), -1, 1);
        this._updateDeformTargetFromNDC(nx, ny);
        this._trySpawnLiquidRipple(t.clientX, t.clientY, nx, ny, 1.2, true);
      }
    };

    this._onTouchMove = (e) => {
      if (e.touches && e.touches.length > 0) {
        const t = e.touches[0];
        this._updatePointerFromClient(t.clientX, t.clientY);
      }
    };

    window.addEventListener('pointermove', this._onPointerMove, { passive: true });
    document.addEventListener('pointerleave', this._onPointerLeave, { passive: true });
    window.addEventListener('touchstart', this._onTouchStart, { passive: true });
    window.addEventListener('touchmove', this._onTouchMove, { passive: true });
  }

  _raycastBustSurface(clientX, clientY) {
    if (!this.camera || !this._pearlMesh || !this._bustGroup) return null;
    const rect = this.renderer?.domElement?.getBoundingClientRect();
    const w = rect?.width || window.innerWidth || 1;
    const h = rect?.height || window.innerHeight || 1;
    const left = rect?.left || 0;
    const top = rect?.top || 0;
    const nx = clamp(((clientX - left) / w) * 2 - 1, -1, 1);
    const ny = clamp(-((clientY - top) / h) * 2 + 1, -1, 1);

    this._bustGroup.updateMatrixWorld(true);
    this._raycaster.setFromCamera(this._ndc.set(nx, ny), this.camera);
    const hits = this._raycaster.intersectObject(this._pearlMesh, false);
    if (!hits || hits.length === 0) return null;

    this._liquidHitLocal.copy(hits[0].point);
    this._bustGroup.worldToLocal(this._liquidHitLocal);
    return this._liquidHitLocal;
  }

  _trySpawnLiquidRipple(clientX, clientY, nx, ny, speed, force = false) {
    if (this._isPaused || this.reducedMotion || !this._pearlMesh) return;

    const now = performance.now();
    const minIntervalMs = speed > 2.2 ? 58 : 95;
    const pointerDelta = Math.hypot(nx - this._lastLiquidSpawnX, ny - this._lastLiquidSpawnY);
    if (!force && (now - this._lastLiquidSpawnMs < minIntervalMs || pointerDelta < 0.026)) {
      return;
    }

    const hitLocal = this._raycastBustSurface(clientX, clientY);
    let center = hitLocal;
    let proxScale = 1.0;

    if (!center) {
      if (this._lastDistOut < 0.06) {
        center = this._targetDeformCenter;
        proxScale = 0.55;
      } else {
        return;
      }
    }

    const amp = clamp((0.36 + Math.tanh(speed * 0.35) * 0.64) * proxScale, 0.22, 1.0);
    const expandSpeed = 0.16 + clamp(speed * 0.010, 0, 0.06);
    const maxRadius = 0.23 + amp * 0.08;

    const slot = this._liquidRipples[this._liquidCursor];
    slot.center.copy(center);
    slot.age = 0;
    slot.amp = amp;
    slot.speed = expandSpeed;
    slot.maxRadius = maxRadius;

    this._liquidCursor = (this._liquidCursor + 1) % MAX_LIQUID_RIPPLES;
    this._lastLiquidSpawnMs = now;
    this._lastLiquidSpawnX = nx;
    this._lastLiquidSpawnY = ny;
  }

  _updateDeformTargetFromNDC(nx, ny) {
    if (!this.camera || !this._bustGroup) return;
    this._raycaster.setFromCamera(this._ndc.set(nx, ny), this.camera);
    const hit = this._raycaster.ray.intersectPlane(this._frontPlane, this._hitWorld);
    if (!hit) return;

    this._hitLocal.copy(hit);
    this._bustGroup.worldToLocal(this._hitLocal);

    // Proximity to upper-body core box: x in [-0.24, 0.24], y in [-0.22, 0.34]
    const dxOut = Math.max(0, Math.abs(this._hitLocal.x) - 0.24);
    const dyOut = this._hitLocal.y < -0.22
      ? -0.22 - this._hitLocal.y
      : Math.max(0, this._hitLocal.y - 0.34);
    const distOut = Math.hypot(dxOut, dyOut);
    this._lastDistOut = distOut;
    this._targetDeformWeight = clamp(1.0 - distOut / 0.26, 0.15, 1.0);

    // Softly clamp target deformation center onto the bust envelope
    const cx = clamp(this._hitLocal.x, -0.28, 0.28);
    const cy = clamp(this._hitLocal.y, -0.24, 0.36);
    const cz = 0.07 - 0.30 * cx * cx;
    this._targetDeformCenter.set(cx, cy, cz);
  }

  _updatePointerFromClient(clientX, clientY) {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const nx = clamp((clientX / w) * 2 - 1, -1, 1);
    const ny = clamp(-((clientY / h) * 2 - 1), -1, 1);

    const now = performance.now();
    const dt = Math.max(0.008, (now - (this._pointerMoveAtMs || now)) * 0.001);

    if (!this._pointerActive) {
      this._prevPointerX = nx;
      this._prevPointerY = ny;
    }

    const dx = nx - this._prevPointerX;
    const dy = ny - this._prevPointerY;
    const vx = clamp(dx / dt, -14, 14);
    const vy = clamp(dy / dt, -14, 14);

    this._smoothVelX = THREE.MathUtils.lerp(this._smoothVelX, vx, 0.55);
    this._smoothVelY = THREE.MathUtils.lerp(this._smoothVelY, vy, 0.55);

    const speed = Math.hypot(this._smoothVelX, this._smoothVelY);
    this._lastSpeed = speed;

    this._updateDeformTargetFromNDC(nx, ny);
    this._trySpawnLiquidRipple(clientX, clientY, nx, ny, speed, false);

    // Velocity-driven localized jelly impulse (gentle, constrained elastic response)
    if (!this.reducedMotion && speed > 0.55) {
      const gain = clamp((speed - 0.55) * 0.0015, 0, 0.018);
      const invLen = 1 / Math.max(0.001, speed);
      const dirX = this._smoothVelX * invLen;
      const dirY = this._smoothVelY * invLen;

      this._jiggleVel.x = clamp(this._jiggleVel.x + dirX * gain * 10.5, -0.24, 0.24);
      this._jiggleVel.y = clamp(this._jiggleVel.y + dirY * gain * 8.0, -0.18, 0.18);
      this._jiggleVel.z = clamp(this._jiggleVel.z - Math.abs(dirX) * gain * 3.0, -0.10, 0.10);

      this._rippleDir.set(dirX, dirY);
      this._rippleAmp = Math.min(0.65, Math.max(this._rippleAmp, clamp((speed - 1.2) / 10.0, 0, 0.65)));
    }

    this._prevPointerX = nx;
    this._prevPointerY = ny;
    this._pointerX = nx;
    this._pointerY = ny;
    this._pointerActive = true;
    this._pointerMoveAtMs = now;
  }

  /**
   * Programmatic pointer trigger for automated physics & interaction tests.
   */
  simulatePointer(nx, ny, impulseVx = 0, impulseVy = 0) {
    this._pointerX = clamp(nx, -1, 1);
    this._pointerY = clamp(ny, -1, 1);
    this._pointerActive = true;
    this._pointerMoveAtMs = performance.now();
    this._smoothVelX = impulseVx;
    this._smoothVelY = impulseVy;
    const speed = Math.hypot(impulseVx, impulseVy);
    this._lastSpeed = speed;
    this._updateDeformTargetFromNDC(this._pointerX, this._pointerY);
    const rect = this.renderer?.domElement?.getBoundingClientRect();
    const simX = (rect?.left || 0) + ((this._pointerX + 1) * 0.5) * (rect?.width || window.innerWidth || 1);
    const simY = (rect?.top || 0) + ((1 - this._pointerY) * 0.5) * (rect?.height || window.innerHeight || 1);
    this._trySpawnLiquidRipple(simX, simY, this._pointerX, this._pointerY, speed, true);
    if (!this.reducedMotion && speed > 0.55) {
      const gain = clamp((speed - 0.55) * 0.0015, 0, 0.018);
      const invLen = 1 / Math.max(0.001, speed);
      const dirX = impulseVx * invLen;
      const dirY = impulseVy * invLen;
      this._jiggleVel.x = clamp(this._jiggleVel.x + dirX * gain * 10.5, -0.24, 0.24);
      this._jiggleVel.y = clamp(this._jiggleVel.y + dirY * gain * 8.0, -0.18, 0.18);
      this._jiggleVel.z = clamp(this._jiggleVel.z - Math.abs(dirX) * gain * 3.0, -0.10, 0.10);
      this._rippleDir.set(dirX, dirY);
      this._rippleAmp = Math.min(0.65, Math.max(this._rippleAmp, clamp((speed - 1.2) / 10.0, 0, 0.65)));
    }
  }

  _stepPhysics(dt, elapsedSec) {
    const now = performance.now();
    const timeSinceMove = (now - this._pointerMoveAtMs) * 0.001;
    const pointerIsFresh = this._pointerActive && timeSinceMove < 2.6;

    // Smoothly decay pointer velocity (sustains directional pull during sweeps, decays cleanly on stop)
    const velDecay = Math.exp(-7.2 * dt);
    this._smoothVelX *= velDecay;
    this._smoothVelY *= velDecay;

    // 1. Target orientation (Base 3/4 diagonal + mouse tracking OR gentle mobile auto-motion)
    let targetYaw = BASE_YAW;
    let targetPitch = BASE_PITCH;
    let targetRoll = 0;

    if (!this.reducedMotion) {
      const ambientSwayYaw = Math.sin(elapsedSec * 0.52) * 0.026;
      const ambientSwayRoll = Math.sin(elapsedSec * 0.44 + 0.8) * 0.011;
      targetYaw += ambientSwayYaw;
      targetRoll += ambientSwayRoll;

      if (pointerIsFresh) {
        const speedBoost = 1 + clamp(this._lastSpeed * 0.04, 0, 0.22);
        targetYaw += clamp(this._pointerX * 0.32 * speedBoost, -0.36, 0.36);
        targetPitch += clamp(-this._pointerY * 0.14, -0.16, 0.16);
        targetRoll += clamp(-this._pointerX * 0.032, -0.04, 0.04);
      } else if (this.isCoarsePointer) {
        // Gentle automatic organic gaze on touch/mobile devices
        targetYaw += Math.sin(elapsedSec * 0.65) * 0.11;
        targetPitch += Math.cos(elapsedSec * 0.48) * 0.045;
      }
    }

    // 2nd-order damped spring for head/bust rotation
    const rotK = 28.0;
    const rotD = 6.6;

    const ay = (targetYaw - this._rotYaw) * rotK - this._rotYawVel * rotD;
    this._rotYawVel += ay * dt;
    this._rotYaw += this._rotYawVel * dt;

    const ap = (targetPitch - this._rotPitch) * rotK - this._rotPitchVel * rotD;
    this._rotPitchVel += ap * dt;
    this._rotPitch += this._rotPitchVel * dt;

    const ar = (targetRoll - this._rotRoll) * rotK - this._rotRollVel * rotD;
    this._rotRollVel += ar * dt;
    this._rotRoll += this._rotRollVel * dt;

    this._bustGroup.rotation.set(this._rotPitch, this._rotYaw, this._rotRoll);

    // Subtle floating vertical motion (preserved smoothly alongside mouse motion)
    const floatY = this.reducedMotion ? 0 : Math.sin(elapsedSec * 0.88) * 0.0075;
    this._bustGroup.position.y = floatY;

    // 2. Localized directional Pull / Stretch spring + short secondary micro-elasticity
    const vSpeed = Math.hypot(this._smoothVelX, this._smoothVelY);
    if (pointerIsFresh && !this.reducedMotion && vSpeed > 0.12) {
      const pullMag = 0.025 * Math.tanh((vSpeed - 0.12) * 0.42);
      const invLen = 1 / Math.max(0.001, vSpeed);
      const dirX = this._smoothVelX * invLen;
      const dirY = this._smoothVelY * invLen;
      const cosY = Math.cos(this._rotYaw);
      const sinY = Math.sin(this._rotYaw);
      this._targetPull.set(
        dirX * pullMag * cosY,
        dirY * pullMag * 0.86,
        dirX * pullMag * sinY
      );
    } else {
      this._targetPull.set(0, 0, 0);
    }

    const pullK = 88.0;
    const pullD = 11.2;
    const pAx = (this._targetPull.x - this._pull.x) * pullK - this._pullVel.x * pullD;
    const pAy = (this._targetPull.y - this._pull.y) * pullK - this._pullVel.y * pullD;
    const pAz = (this._targetPull.z - this._pull.z) * pullK - this._pullVel.z * pullD;

    this._pullVel.x += pAx * dt;
    this._pullVel.y += pAy * dt;
    this._pullVel.z += pAz * dt;

    this._pull.x = clamp(this._pull.x + this._pullVel.x * dt, -0.027, 0.027);
    this._pull.y = clamp(this._pull.y + this._pullVel.y * dt, -0.021, 0.021);
    this._pull.z = clamp(this._pull.z + this._pullVel.z * dt, -0.016, 0.016);

    const jellyK = 148.0;
    const jellyD = 15.5;

    const jAx = -this._jiggle.x * jellyK - this._jiggleVel.x * jellyD;
    const jAy = -this._jiggle.y * jellyK - this._jiggleVel.y * jellyD;
    const jAz = -this._jiggle.z * jellyK - this._jiggleVel.z * jellyD;

    this._jiggleVel.x += jAx * dt;
    this._jiggleVel.y += jAy * dt;
    this._jiggleVel.z += jAz * dt;

    this._jiggle.x = clamp(this._jiggle.x + this._jiggleVel.x * dt, -0.011, 0.011);
    this._jiggle.y = clamp(this._jiggle.y + this._jiggleVel.y * dt, -0.009, 0.009);
    this._jiggle.z = clamp(this._jiggle.z + this._jiggleVel.z * dt, -0.008, 0.008);

    this._rippleAmp *= Math.exp(-4.8 * dt);
    if (this._rippleAmp < 0.001) this._rippleAmp = 0;

    // Smoothly track localized deformation center and proximity weight
    const centerLerp = 1 - Math.exp(-12.0 * dt);
    this._deformCenter.lerp(this._targetDeformCenter, centerLerp);
    const targetWeight = pointerIsFresh && !this.reducedMotion ? this._targetDeformWeight : 0;
    this._deformWeight = THREE.MathUtils.lerp(this._deformWeight, targetWeight, 1 - Math.exp(-6.0 * dt));

    // Advance active multi-wave Liquid Ripples independently
    for (let i = 0; i < MAX_LIQUID_RIPPLES; i++) {
      const r = this._liquidRipples[i];
      if (r.age >= 0) {
        r.age += dt;
        if (r.age > 3.4) {
          r.age = -1;
          r.amp = 0;
        }
      }
      this.heroUniforms.uLiquidCenters.value[i].copy(r.center);
      this.heroUniforms.uLiquidData.value[i].set(r.age, r.amp, r.speed, r.maxRadius);
    }

    // 3. Breathing + Surface reflection response
    const breath = this.reducedMotion ? 0.25 : 0.5 + 0.5 * Math.sin(elapsedSec * 1.45);

    const targetShiftX = pointerIsFresh ? this._pointerX : 0;
    const targetShiftY = pointerIsFresh ? this._pointerY : 0;
    const shiftLerp = 1 - Math.exp(-4.5 * dt);
    this._lightShift.x = THREE.MathUtils.lerp(this._lightShift.x, targetShiftX, shiftLerp);
    this._lightShift.y = THREE.MathUtils.lerp(this._lightShift.y, targetShiftY, shiftLerp);
    this._bgParallax.copy(this._lightShift);

    if (this._pointerLight) {
      this._pointerLight.position.set(
        0.55 + this._lightShift.x * 1.65,
        1.35 + this._lightShift.y * 0.95,
        2.8
      );
    }

    // Update GPU shader uniforms
    this.heroUniforms.uTime.value = elapsedSec;
    this.heroUniforms.uJiggle.value.copy(this._jiggle);
    this.heroUniforms.uPullVec.value.copy(this._pull);
    this.heroUniforms.uPullStrength.value = this._pullStrength;
    this.heroUniforms.uStretchStrength.value = this._stretchStrength;
    this.heroUniforms.uRippleAmp.value = this._rippleAmp;
    this.heroUniforms.uRippleDir.value.copy(this._rippleDir);
    this.heroUniforms.uLightShift.value.copy(this._lightShift);
    this.heroUniforms.uBreath.value = breath;
    this.heroUniforms.uDeformCenter.value.copy(this._deformCenter);
    this.heroUniforms.uDeformWeight.value = this._deformWeight;

    this.bgUniforms.uTime.value = elapsedSec;
    this.bgUniforms.uMouseOffset.value.copy(this._bgParallax);
    this._particleUniforms.uTime.value = elapsedSec;
  }

  renderOnce(elapsedSec = 0) {
    if (this._isDisposed) return;
    this._stepPhysics(1 / 60, elapsedSec);
    this.renderer.render(this.scene, this.camera);
  }

  start() {
    if (this._isDisposed || this._isRunning) return;
    this._isPaused = false;
    this._isRunning = true;
    this._lastFrameMs = performance.now();

    const tick = (now) => {
      if (!this._isRunning || this._isPaused || this._isDisposed) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - this._lastFrameMs) * 0.001));
      this._lastFrameMs = now;
      this._elapsedSec += dt;

      this._stepPhysics(dt, this._elapsedSec);
      this.renderer.render(this.scene, this.camera);
      this._rafId = requestAnimationFrame(tick);
    };

    this._rafId = requestAnimationFrame(tick);
  }

  pause() {
    this._isPaused = true;
    this._isRunning = false;
    if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
  }

  resume() {
    if (this._isDisposed) return;
    this.start();
  }

  getDebugState() {
    return {
      isRunning: this._isRunning,
      isPaused: this._isPaused,
      yawDeg: Math.round(THREE.MathUtils.radToDeg(this._rotYaw) * 100) / 100,
      pitchDeg: Math.round(THREE.MathUtils.radToDeg(this._rotPitch) * 100) / 100,
      rollDeg: Math.round(THREE.MathUtils.radToDeg(this._rotRoll) * 100) / 100,
      jiggle: [
        Math.round(this._jiggle.x * 10000) / 10000,
        Math.round(this._jiggle.y * 10000) / 10000,
        Math.round(this._jiggle.z * 10000) / 10000,
      ],
      jiggleMag: Math.round(this._jiggle.length() * 100000) / 100000,
      pull: [
        Math.round(this._pull.x * 10000) / 10000,
        Math.round(this._pull.y * 10000) / 10000,
        Math.round(this._pull.z * 10000) / 10000,
      ],
      pullMag: Math.round(this._pull.length() * 100000) / 100000,
      pullStrength: this._pullStrength,
      stretchStrength: this._stretchStrength,
      rippleAmp: Math.round(this._rippleAmp * 10000) / 10000,
      deformCenter: [
        Math.round(this._deformCenter.x * 1000) / 1000,
        Math.round(this._deformCenter.y * 1000) / 1000,
        Math.round(this._deformCenter.z * 1000) / 1000,
      ],
      deformWeight: Math.round(this._deformWeight * 1000) / 1000,
      liquidRipples: {
        activeCount: this._liquidRipples.filter((r) => r.age >= 0).length,
        maxSlots: MAX_LIQUID_RIPPLES,
        config: { ...this._liquidConfig },
      },
      breath: Math.round(this.heroUniforms.uBreath.value * 1000) / 1000,
      pointerActive: this._pointerActive,
      pointerX: this._pointerX,
      pointerY: this._pointerY,
    };
  }

  dispose() {
    this._isDisposed = true;
    this.pause();
    window.removeEventListener('resize', this._onResize);
    window.removeEventListener('pointermove', this._onPointerMove);
    document.removeEventListener('pointerleave', this._onPointerLeave);
    window.removeEventListener('touchstart', this._onTouchStart);
    window.removeEventListener('touchmove', this._onTouchMove);
    this._heroGeo?.dispose();
    this.renderer?.dispose();
  }
}
