/**
 * Studio-Grade 3D Anatomical Coach + Luminous Muscle Activation Module
 * - Assets: Anny/MPFB2 (CC0 1.0) high-res human outer shell (26,692 tris) +
 *   Z-Anatomy Sirwan (CC BY-SA 4.0) 64 real anatomical muscle heads in 10 groups (34,540 tris),
 *   smoothly rigged & skinned in Blender 5.1.2 (assets/coach/models/coach-anatomy.glb).
 * - Look-dev: HDRI studio IBL (assets/coach/env/studio.hdr + RoomEnvironment fallback),
 *   OrganUI translucent slate satin shell with depth-prepass (zero double-transparency artifacts),
 *   baked anatomical cavity shading + directional fiber micro-sheen + MuscleMap Fresnel glow halo.
 * - Reusable in run.html (live setWorldLandmarks/setProgress) and Quest 3 WebXR passthrough (transparentBg: true).
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const MUSCLE_CATALOG = {
  quads: { label: '대퇴사두근' },
  glutes: { label: '둔근' },
  hamstrings: { label: '햄스트링' },
  back: { label: '척추기립근' },
  abs: { label: '코어' },
  shoulders: { label: '삼각근' },
  calves: { label: '종아리' },
  chest: { label: '대흉근' },
  biceps: { label: '상완이두근' },
  triceps: { label: '상완삼두근' },
};

const EXERCISE_MUSCLES = {
  squat: {
    guide: { primary: ['quads', 'glutes'], secondary: ['abs', 'back'] },
    good: { primary: ['quads', 'glutes'], secondary: ['abs'] },
    fault: {
      depth: { primary: ['glutes', 'quads'], secondary: ['hamstrings'] },
      torso: { primary: ['back', 'abs'], secondary: ['glutes'] },
      valgus: { primary: ['glutes'], secondary: ['quads'] },
      asymmetry: { primary: ['quads', 'glutes'], secondary: ['abs'] },
      tempo: { primary: ['quads'], secondary: ['glutes', 'abs'] },
      heel: { primary: ['calves'], secondary: ['quads', 'glutes'] },
    },
  },
  'good-morning': {
    guide: { primary: ['hamstrings', 'glutes'], secondary: ['back'] },
    good: { primary: ['hamstrings', 'glutes'], secondary: ['back'] },
    fault: {
      hinge: { primary: ['glutes', 'hamstrings'], secondary: ['back'] },
      knee_bend: { primary: ['hamstrings'], secondary: ['glutes', 'calves'] },
    },
  },
  'side-lunge': {
    guide: { primary: ['quads', 'glutes'], secondary: ['hamstrings'] },
    good: { primary: ['quads', 'glutes'], secondary: ['hamstrings', 'calves'] },
    fault: {
      depth: { primary: ['glutes', 'quads'], secondary: ['hamstrings'] },
      valgus: { primary: ['glutes', 'quads'], secondary: ['calves'] },
      torso: { primary: ['abs', 'back'], secondary: ['glutes'] },
    },
  },
  'jumping-jack': {
    guide: { primary: ['shoulders', 'calves'], secondary: ['abs'] },
    good: { primary: ['shoulders', 'calves'], secondary: ['abs'] },
    fault: {
      arms: { primary: ['shoulders'], secondary: ['back', 'triceps'] },
      feet: { primary: ['calves', 'quads'], secondary: ['glutes'] },
    },
  },
};

const STATE_HEX = {
  guide: 0x6ea0ff,
  good: 0x34d399,
  fault: 0xe5484d,
};

const STATE_GLOW_HEX = {
  guide: 0x6ea0ff,
  good: 0x34d399,
  fault: 0xe5484d,
};

const CAMERA_PRESETS = {
  squat: { theta: 0.78, phi: 1.44, radius: 3.55, targetY: 0.84 },
  'good-morning': { theta: 0.96, phi: 1.44, radius: 3.60, targetY: 0.88 },
  'side-lunge': { theta: 0.24, phi: 1.44, radius: 3.72, targetY: 0.84 },
  'jumping-jack': { theta: 0.14, phi: 1.44, radius: 4.18, targetY: 0.96 },
};

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export function getExerciseMuscleBadges(exercise = 'squat', state = 'guide', faultId = null) {
  const cfg = EXERCISE_MUSCLES[exercise] || EXERCISE_MUSCLES.squat;
  let pair = cfg.guide;
  if (state === 'good') pair = cfg.good;
  else if (state === 'fault') {
    const faultMap = cfg.fault || {};
    pair = faultMap[faultId] || Object.values(faultMap)[0] || cfg.guide;
  }
  return {
    primary: pair.primary.map(id => ({ id, label: MUSCLE_CATALOG[id]?.label || id })),
    secondary: pair.secondary.map(id => ({ id, label: MUSCLE_CATALOG[id]?.label || id })),
  };
}

/**
 * Create OrganUI-inspired translucent slate satin outer body material
 * with soft Fresnel rim silhouette so inner anatomical muscles read cleanly from 2~3m.
 */
function createOrganShellMaterial(shellUniforms) {
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0x526378,
    roughness: 0.48,
    metalness: 0.0,
    clearcoat: 0.16,
    clearcoatRoughness: 0.45,
    sheen: 0.22,
    sheenColor: new THREE.Color(0xaac7ee),
    sheenRoughness: 0.42,
    envMapIntensity: 0.72,
    transparent: true,
    depthWrite: false,
    opacity: 1.0,
    side: THREE.FrontSide,
  });

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shellUniforms);
    shader.vertexShader = `
      varying vec3 vShellViewNormal;
      varying vec3 vShellViewDir;
      ${shader.vertexShader}
    `.replace(
      '#include <project_vertex>',
      `
      #include <project_vertex>
      vShellViewNormal = normalize(transformedNormal);
      vShellViewDir = normalize(-mvPosition.xyz);
      `
    );

    shader.fragmentShader = `
      uniform vec3 uTintColor;
      uniform float uTintMix;
      uniform float uBaseAlpha;
      uniform float uRimAlpha;
      varying vec3 vShellViewNormal;
      varying vec3 vShellViewDir;
      ${shader.fragmentShader}
    `
      .replace(
        '#include <color_fragment>',
        `
        #include <color_fragment>
        float ndv = clamp(abs(dot(normalize(vShellViewNormal), normalize(vShellViewDir))), 0.0, 1.0);
        float shellRim = pow(1.0 - ndv, 2.05);
        // Sculpted cool-slate studio contour rim so the translucent silhouette reads crisply at 2~3m
        vec3 contourTint = mix(vec3(0.48, 0.54, 0.63), uTintColor, 0.28 + uTintMix * 0.25);
        diffuseColor.rgb = mix(diffuseColor.rgb, contourTint, shellRim * 0.56);
        diffuseColor.a = clamp(uBaseAlpha + shellRim * uRimAlpha, 0.22, 0.84);
        `
      )
      .replace(
        '#include <opaque_fragment>',
        `
        outgoingLight += uTintColor * shellRim * (0.06 + uTintMix * 0.12);
        #include <opaque_fragment>
        `
      );
  };
  mat.customProgramCacheKey = () => 'organ-shell-skinned-v2';
  return mat;
}

/**
 * Create sculptural anatomical muscle material with baked glTF vertex cavity shading,
 * subtle directional muscle-fiber sheen, and MuscleMap Fresnel glow halo when active.
 */
function createMuscleMaterial(regionId, uniforms) {
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.56,
    metalness: 0.0,
    clearcoat: 0.12,
    clearcoatRoughness: 0.48,
    envMapIntensity: 0.52,
    vertexColors: true,
    transparent: true,
    depthWrite: true,
    opacity: 1.0,
    side: THREE.FrontSide,
  });

  const fiberSlope = { chest: -0.34, back: 0.55, abs: 0.08, glutes: -0.6 }[regionId];

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `
      varying vec3 vMusPos;
      varying vec3 vMusViewNormal;
      varying vec3 vMusViewDir;
      ${shader.vertexShader}
    `
      .replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        vMusPos = position;
        `
      )
      .replace(
        '#include <project_vertex>',
        `
        #include <project_vertex>
        vMusViewNormal = normalize(transformedNormal);
        vMusViewDir = normalize(-mvPosition.xyz);
        `
      );

    shader.fragmentShader = `
      uniform vec3 uActiveColor;
      uniform vec3 uGlowColor;
      uniform vec3 uBaseNeutral;
      uniform float uWeight;
      uniform float uPulse;
      varying vec3 vMusPos;
      varying vec3 vMusViewNormal;
      varying vec3 vMusViewDir;
      ${shader.fragmentShader}
    `
      .replace(
        '#include <color_fragment>',
        `
        // Convert baked COLOR_0 cavity (stored in vColor.r) into crisp sculptural groove shading
        float cavity = 1.0;
        #ifdef USE_COLOR
          cavity = clamp(vColor.r, 0.22, 1.0);
        #endif
        float fiberPhase = ${
          fiberSlope === undefined
            ? '(abs(vMusPos.x) + vMusPos.z * 0.55 + 0.006 * sin(vMusPos.y * 18.0))'
            : `(vMusPos.y + abs(vMusPos.x) * ${fiberSlope.toFixed(2)} + 0.008 * sin(abs(vMusPos.x) * 22.0))`
        } * 1900.0;
        float fiberAA = 1.0 - smoothstep(0.7, 2.2, fwidth(fiberPhase));
        float fibers = (0.5 + 0.5 * sin(fiberPhase)) * fiberAA;

        vec3 targetHue = mix(uBaseNeutral, uActiveColor, smoothstep(0.0, 0.68, uWeight));
        targetHue *= mix(1.0, cavity, 0.54 + uWeight * 0.26);
        targetHue *= 1.0 - (0.05 + uWeight * 0.05) * fibers;

        diffuseColor.rgb = targetHue;
        diffuseColor.a = mix(0.14, 1.0, smoothstep(0.0, 0.72, uWeight));
        `
      )
      .replace(
        '#include <emissivemap_fragment>',
        `
        #include <emissivemap_fragment>
        float mNdv = clamp(abs(dot(normalize(vMusViewNormal), normalize(vMusViewDir))), 0.0, 1.0);
        float mRim = pow(1.0 - mNdv, 1.85);
        // Preserve rich 3D cavity shading at core while boosting crisp MuscleMap Fresnel halo at edges
        totalEmissiveRadiance += uGlowColor * uWeight * (0.28 + mRim * 0.72) * uPulse;
        `
      );
  };
  mat.toneMapped = false;
  mat.customProgramCacheKey = () => `coach-muscle-${regionId}-v2`;
  return mat;
}

export function createCoach3D(containerEl, options = {}) {
  if (!containerEl) throw new Error('createCoach3D requires a container element');
  const transparentBg = Boolean(options.transparentBg);
  const modelUrl = options.modelUrl || 'assets/coach/models/coach-anatomy.glb';
  const hdrUrl = options.hdrUrl || 'assets/coach/env/studio.hdr';
  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(31, 1, 0.1, 30);

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.setAttribute('aria-label', '3D 해부학 인체 자세 및 타깃 근육 코치');
  renderer.domElement.setAttribute('role', 'img');

  containerEl.innerHTML = '';
  containerEl.appendChild(renderer.domElement);

  // Studio 4-point lighting rig (paired with HDRI softbox IBL)
  const hemi = new THREE.HemisphereLight(0xd6e4ff, 0x232833, 0.68);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xffebcc, 2.1);
  keyLight.position.set(2.5, 4.0, 3.2);
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0xaccfff, 1.1);
  fillLight.position.set(-2.8, 2.3, 2.6);
  scene.add(fillLight);

  const rimLight = new THREE.DirectionalLight(0x6ea0ff, 3.6);
  rimLight.position.set(-2.4, 2.6, -2.8);
  scene.add(rimLight);

  // Load real Studio HDRI via HDRLoader + PMREMGenerator (RoomEnvironment fallback)
  let disposed = false;
  let envRT = null;
  let activePmrem = null;
  {
    const pmrem = new THREE.PMREMGenerator(renderer);
    activePmrem = pmrem;
    pmrem.compileEquirectangularShader();

    const applyFallback = () => {
      if (disposed) {
        pmrem.dispose();
        return;
      }
      if (envRT) envRT.dispose();
      const roomEnv = new RoomEnvironment();
      envRT = pmrem.fromScene(roomEnv, 0.04);
      roomEnv.dispose();
      scene.environment = envRT.texture;
      scene.environmentIntensity = 0.75;
      pmrem.dispose();
      if (activePmrem === pmrem) activePmrem = null;
    };

    const hdrLoader = new HDRLoader();
    hdrLoader.load(
      hdrUrl,
      (hdrTex) => {
        if (disposed) {
          hdrTex.dispose();
          pmrem.dispose();
          return;
        }
        if (envRT) envRT.dispose();
        envRT = pmrem.fromEquirectangular(hdrTex);
        scene.environment = envRT.texture;
        scene.environmentIntensity = 0.78;
        hdrTex.dispose();
        pmrem.dispose();
        if (activePmrem === pmrem) activePmrem = null;
      },
      undefined,
      () => applyFallback()
    );
  }

  // Soft studio cyclorama contact shadow & luminous semantic ring (omitted in XR passthrough)
  let floorRingMat = null;
  let floorOuterHaloMat = null;
  let shadowTex = null;
  if (!transparentBg) {
    const shCanvas = document.createElement('canvas');
    shCanvas.width = 256;
    shCanvas.height = 256;
    const sctx = shCanvas.getContext('2d');
    const grad = sctx.createRadialGradient(128, 128, 18, 128, 128, 122);
    grad.addColorStop(0, 'rgba(34, 48, 72, 0.22)');
    grad.addColorStop(0.52, 'rgba(34, 48, 72, 0.07)');
    grad.addColorStop(1, 'rgba(34, 48, 72, 0)');
    sctx.fillStyle = grad;
    sctx.fillRect(0, 0, 256, 256);
    shadowTex = new THREE.CanvasTexture(shCanvas);

    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(1.55, 1.55),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false })
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = 0.001;
    shadowPlane.renderOrder = 0;
    scene.add(shadowPlane);

    floorRingMat = new THREE.MeshBasicMaterial({
      color: STATE_HEX.guide,
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.54, 0.562, 72), floorRingMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.003;
    scene.add(ring);

    floorOuterHaloMat = new THREE.MeshBasicMaterial({
      color: STATE_HEX.guide,
      transparent: true,
      opacity: 0.06,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const halo = new THREE.Mesh(new THREE.RingGeometry(0.28, 0.74, 72), floorOuterHaloMat);
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = 0.002;
    scene.add(halo);
  }

  // Shared shader uniform refs
  const shellUniforms = {
    uTintColor: { value: new THREE.Color(STATE_HEX.guide) },
    uTintMix: { value: 0.22 },
    uBaseAlpha: { value: 0.28 },
    uRimAlpha: { value: 0.48 },
  };
  const shellMat = createOrganShellMaterial(shellUniforms);
  const depthOnlyMat = new THREE.MeshBasicMaterial({
    colorWrite: false,
    transparent: true,
    depthWrite: true,
    side: THREE.FrontSide,
  });

  // Model container & skeleton state
  const modelRoot = new THREE.Group();
  scene.add(modelRoot);

  const bones = {};
  const restLocalPos = {};
  const restLocalQuat = {};
  const restWorldQuat = {};
  const restWorldQuatInv = {};
  const muscles = {};
  let isModelReady = false;

  // Load real high-res rigged GLB
  const gltfLoader = new GLTFLoader();
  gltfLoader.load(
    modelUrl,
    (gltf) => {
      if (disposed) return;
      const rootScene = gltf.scene;
      modelRoot.add(rootScene);
      rootScene.updateMatrixWorld(true);

      let shellMesh = null;

      rootScene.traverse((obj) => {
        if (obj.isBone) {
          bones[obj.name] = obj;
          restLocalPos[obj.name] = obj.position.clone();
          restLocalQuat[obj.name] = obj.quaternion.clone();
          const wq = obj.getWorldQuaternion(new THREE.Quaternion());
          restWorldQuat[obj.name] = wq;
          restWorldQuatInv[obj.name] = wq.clone().invert();
        } else if (obj.isSkinnedMesh) {
          obj.frustumCulled = false;
          if (obj.name === 'HumanShell') {
            shellMesh = obj;
            obj.material = shellMat;
            obj.renderOrder = 3;
          } else if (obj.name.startsWith('Muscle_')) {
            const regionId = obj.name.slice('Muscle_'.length);
            const uniforms = {
              uActiveColor: { value: new THREE.Color(STATE_HEX.guide) },
              uGlowColor: { value: new THREE.Color(STATE_GLOW_HEX.guide) },
              uBaseNeutral: { value: new THREE.Color(0x92a4ba) },
              uWeight: { value: 0.0 },
              uPulse: { value: 1.0 },
            };
            const mat = createMuscleMaterial(regionId, uniforms);
            obj.material = mat;
            obj.renderOrder = 1;
            muscles[regionId] = {
              mesh: obj,
              mat,
              uniforms,
              currentWeight: 0,
              targetWeight: 0,
            };
          }
        }
      });

      // Depth-only pass for HumanShell (shares exact skeleton -> zero face/limb overlap artifacts!)
      if (shellMesh) {
        const depthSkin = new THREE.SkinnedMesh(shellMesh.geometry, depthOnlyMat);
        depthSkin.bind(shellMesh.skeleton, shellMesh.bindMatrix);
        depthSkin.frustumCulled = false;
        depthSkin.renderOrder = 2;
        shellMesh.parent.add(depthSkin);
      }

      isModelReady = true;
      options.onReady?.();
      updateMuscleTargets();
    },
    undefined,
    (err) => {
      options.onError?.(err);
      console.error('[coach-3d] Failed to load coach-anatomy.glb:', err);
    }
  );

  // =========================================================================
  // Roll-Invariant Anatomical Bone Posing Engine (4 Exercises + Correction Demo)
  // =========================================================================
  let currentExercise = 'squat';
  let currentState = 'guide';
  let currentFaultId = null;
  let externalProgress = 0;
  let paused = false;
  let smoothedProgress = 0;

  const camState = {
    theta: CAMERA_PRESETS.squat.theta,
    phi: CAMERA_PRESETS.squat.phi,
    radius: CAMERA_PRESETS.squat.radius,
    targetY: CAMERA_PRESETS.squat.targetY,
    goalTheta: CAMERA_PRESETS.squat.theta,
    goalPhi: CAMERA_PRESETS.squat.phi,
    goalRadius: CAMERA_PRESETS.squat.radius,
    goalTargetY: CAMERA_PRESETS.squat.targetY,
    userDragging: false,
  };

  // Scratch math objects for zero-GC render loop
  const tmpEuler = new THREE.Euler();
  const tmpDeltaQ = new THREE.Quaternion();
  const tmpLocalQ = new THREE.Quaternion();
  const tmpFootL = new THREE.Vector3();
  const tmpFootR = new THREE.Vector3();

  /**
   * Apply clean character-space Euler rotation (X=pitch forward, Y=twist, Z=lateral tilt/abduction)
   * relative to the bone's rest pose, independent of Blender bone roll.
   */
  function poseBone(name, rx = 0, ry = 0, rz = 0, order = 'XYZ') {
    const bone = bones[name];
    if (!bone) return;
    tmpEuler.set(rx, ry, rz, order);
    tmpDeltaQ.setFromEuler(tmpEuler);
    tmpLocalQ.copy(restWorldQuatInv[name]).multiply(tmpDeltaQ).multiply(restWorldQuat[name]);
    bone.quaternion.copy(restLocalQuat[name]).multiply(tmpLocalQ);
  }

  function resetAllBones() {
    for (const [name, bone] of Object.entries(bones)) {
      bone.position.copy(restLocalPos[name]);
      bone.quaternion.copy(restLocalQuat[name]);
    }
  }

  function applyExercisePose(exercise, p, state, faultId) {
    if (!isModelReady) return;
    resetAllBones();
    const t = clamp(p, 0, 1);

    if (exercise === 'squat') {
      const d = state === 'fault' && faultId === 'depth' ? Math.max(t, 0.9) : t;
      const torsoPitch = state === 'fault' && faultId === 'torso' ? lerp(0.02, 0.22, d) : lerp(0.02, 0.40, d);
      const hipFlex = lerp(0.06, 1.56, d);
      const kneeFlex = lerp(0.08, 1.72, d);

      // Pelvis pitch & spine alignment
      poseBone('Pelvis', torsoPitch * 0.42, 0, 0);
      poseBone('Spine', torsoPitch * 0.34, 0, 0);
      poseBone('Chest', torsoPitch * 0.24, 0, 0);
      poseBone('Neck', -torsoPitch * 0.55, 0, 0);
      poseBone('Head', -torsoPitch * 0.35, 0, 0);

      // Legs: -X lifts thigh forward (hip flexion), +X bends knee back, -X dorsiflexes foot flat
      const kneeOut = state === 'fault' && faultId === 'valgus' ? 0.22 : 0.10;
      poseBone('Thigh_L', -hipFlex, 0.10 * d, kneeOut * d);
      poseBone('Thigh_R', -hipFlex, -0.10 * d, -kneeOut * d);
      poseBone('Shin_L', kneeFlex, 0, 0);
      poseBone('Shin_R', kneeFlex, 0, 0);
      poseBone('Foot_L', -(kneeFlex - hipFlex) - torsoPitch * 0.42, 0, 0);
      poseBone('Foot_R', -(kneeFlex - hipFlex) - torsoPitch * 0.42, 0, 0);

      // Arms swing smoothly forward from A-pose as counterbalance
      poseBone('UpperArm_L', lerp(-0.1, -0.82, d), lerp(-0.12, -0.92, d), lerp(-0.18, 0.26, d), 'YXZ');
      poseBone('UpperArm_R', lerp(-0.1, -0.82, d), lerp(0.12, 0.92, d), lerp(0.18, -0.26, d), 'YXZ');
      poseBone('Forearm_L', lerp(0, -0.18, d), lerp(0, -0.15, d), 0);
      poseBone('Forearm_R', lerp(0, -0.18, d), lerp(0, 0.15, d), 0);
    } else if (exercise === 'good-morning') {
      const h = state === 'fault' && faultId === 'hinge' ? Math.max(t, 0.86) : t;
      const pitch = lerp(0.03, 1.18, h);
      const kneeSoft = state === 'fault' && faultId === 'knee_bend' ? lerp(0.05, 0.14, h) : lerp(0.05, 0.24, h);

      poseBone('Pelvis', pitch * 0.62, 0, 0);
      poseBone('Spine', pitch * 0.24, 0, 0);
      poseBone('Chest', pitch * 0.14, 0, 0);
      poseBone('Neck', -pitch * 0.35, 0, 0);

      // Counter-rotate thighs relative to forward-pitched pelvis so legs remain vertical/athletic
      const hipCounter = -(pitch * 0.62 + kneeSoft * 0.48);
      poseBone('Thigh_L', hipCounter, 0, 0.04);
      poseBone('Thigh_R', hipCounter, 0, -0.04);
      poseBone('Shin_L', kneeSoft, 0, 0);
      poseBone('Shin_R', kneeSoft, 0, 0);
      poseBone('Foot_L', -kneeSoft * 0.52, 0, 0);
      poseBone('Foot_R', -kneeSoft * 0.52, 0, 0);

      // Classic bodyweight good-morning hands tucked neatly near chest/shoulders
      poseBone('UpperArm_L', -0.45, -0.78, -0.48, 'YXZ');
      poseBone('UpperArm_R', -0.45, 0.78, 0.48, 'YXZ');
      poseBone('Forearm_L', -1.28, 0.85, -0.45, 'XYZ');
      poseBone('Forearm_R', -1.28, -0.85, 0.45, 'XYZ');
    } else if (exercise === 'side-lunge') {
      const d = state === 'fault' ? Math.max(t, 0.82) : t;
      const torsoPitch = state === 'fault' && faultId === 'torso' ? lerp(0.02, 0.14, d) : lerp(0.02, 0.30, d);

      poseBone('Pelvis', torsoPitch * 0.45, 0, lerp(0, -0.06, d));
      poseBone('Spine', torsoPitch * 0.35, 0, lerp(0, 0.06, d));
      poseBone('Chest', torsoPitch * 0.2, 0, 0);
      poseBone('Neck', -torsoPitch * 0.5, 0, 0);

      // Left leg (+X) bends deeply into lateral lunge; Right leg (-X) extends straight wide
      const kneeOut = state === 'fault' && faultId === 'valgus' ? 0.46 : 0.36;
      poseBone('Thigh_L', lerp(-0.08, -1.28, d), lerp(0.05, 0.16, d), lerp(0.18, kneeOut, d), 'ZXY');
      poseBone('Shin_L', lerp(0.08, 1.44, d), 0, 0);
      poseBone('Foot_L', lerp(-0.04, -0.36, d), 0, lerp(-0.16, -0.26, d));

      poseBone('Thigh_R', lerp(-0.04, -0.24, d), -0.08 * d, lerp(-0.22, -0.68, d), 'ZXY');
      poseBone('Shin_R', 0.06, 0, 0);
      poseBone('Foot_R', 0.05, 0, lerp(0.22, 0.62, d));

      // Arms clasped cleanly in front of chest for balance
      poseBone('UpperArm_L', lerp(-0.2, -0.75, d), lerp(-0.25, -0.82, d), -0.25, 'YXZ');
      poseBone('UpperArm_R', lerp(-0.2, -0.75, d), lerp(0.25, 0.82, d), 0.25, 'YXZ');
      poseBone('Forearm_L', -0.85, 0.45, -0.35);
      poseBone('Forearm_R', -0.85, -0.45, 0.35);
    } else if (exercise === 'jumping-jack') {
      const o = state === 'fault' ? Math.max(t, 0.92) : t;
      // From A-pose (~45deg down), -Z lowers arms at rest, +Z raises Left arm high overhead!
      poseBone('Clavicle_L', 0, 0, lerp(-0.08, 0.28, o));
      poseBone('Clavicle_R', 0, 0, lerp(0.08, -0.28, o));
      poseBone('UpperArm_L', lerp(-0.06, 0.14, o), lerp(-0.08, -0.24, o), lerp(-0.55, 1.82, o), 'ZXY');
      poseBone('UpperArm_R', lerp(-0.06, 0.14, o), lerp(0.08, 0.24, o), lerp(0.55, -1.82, o), 'ZXY');
      poseBone('Forearm_L', lerp(0.18, 0.12, o), lerp(-0.35, -0.28, o), lerp(-0.1, 0.22, o));
      poseBone('Forearm_R', lerp(0.18, 0.12, o), lerp(0.35, 0.28, o), lerp(0.1, -0.22, o));

      // Legs jump symmetrically outward
      poseBone('Thigh_L', -0.05 * o, 0, lerp(-0.06, 0.30, o));
      poseBone('Thigh_R', -0.05 * o, 0, lerp(0.06, -0.30, o));
      poseBone('Shin_L', 0.10 * o, 0, 0);
      poseBone('Shin_R', 0.10 * o, 0, 0);
      poseBone('Foot_L', 0, 0, lerp(0.04, -0.22, o));
      poseBone('Foot_R', 0, 0, lerp(-0.04, 0.22, o));
    }

    // Ground the posed skeleton cleanly onto y = 0 so feet never float or sink
    modelRoot.position.set(0, 0, 0);
    modelRoot.updateMatrixWorld(true);
    if (bones.Foot_L && bones.Foot_R) {
      bones.Foot_L.getWorldPosition(tmpFootL);
      bones.Foot_R.getWorldPosition(tmpFootR);
      const lowestAnkleY = Math.min(tmpFootL.y, tmpFootR.y);
      // Rest ankle height above sole is ~0.085m
      const soleOffset = 0.085;
      modelRoot.position.y = -(lowestAnkleY - soleOffset);
      // Center lateral shift gently on side-lunge so figure stays framed in studio podium
      if (exercise === 'side-lunge') {
        const midX = (tmpFootL.x + tmpFootR.x) * 0.5;
        modelRoot.position.x = -midX;
      }
    }
  }

  function updateMuscleTargets() {
    const active = getExerciseMuscleBadges(currentExercise, currentState, currentFaultId);
    const primSet = new Set(active.primary.map(m => m.id));
    const secSet = new Set(active.secondary.map(m => m.id));

    for (const [id, entry] of Object.entries(muscles)) {
      if (primSet.has(id)) entry.targetWeight = 1.0;
      else if (secSet.has(id)) entry.targetWeight = 0.23;
      else entry.targetWeight = 0.0;
    }
  }

  // Pointer drag orbit + keyboard methods
  let pointerDown = false;
  let lastPointerX = 0;
  let lastPointerY = 0;

  function onPointerDown(e) {
    pointerDown = true;
    camState.userDragging = true;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;
    containerEl.setPointerCapture?.(e.pointerId);
  }

  function onPointerMove(e) {
    if (!pointerDown) return;
    const dx = e.clientX - lastPointerX;
    const dy = e.clientY - lastPointerY;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;
    camState.goalTheta -= dx * 0.008;
    camState.goalPhi = clamp(camState.goalPhi - dy * 0.006, 0.95, 1.75);
  }

  function onPointerUp(e) {
    pointerDown = false;
    containerEl.releasePointerCapture?.(e.pointerId);
  }

  function resetView() {
    const preset = CAMERA_PRESETS[currentExercise] || CAMERA_PRESETS.squat;
    camState.goalTheta = preset.theta;
    camState.goalPhi = preset.phi;
    camState.goalRadius = preset.radius;
    camState.goalTargetY = preset.targetY;
    camState.userDragging = false;
  }

  containerEl.addEventListener('pointerdown', onPointerDown);
  containerEl.addEventListener('pointermove', onPointerMove);
  containerEl.addEventListener('pointerup', onPointerUp);
  containerEl.addEventListener('pointercancel', onPointerUp);
  containerEl.addEventListener('dblclick', resetView);

  function resize() {
    const rect = containerEl.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  }

  const ro = new ResizeObserver(resize);
  ro.observe(containerEl);
  resize();

  const stateCol = new THREE.Color(STATE_HEX.guide);
  const targetCol = new THREE.Color(STATE_HEX.guide);
  const glowCol = new THREE.Color(STATE_GLOW_HEX.guide);
  const targetGlowCol = new THREE.Color(STATE_GLOW_HEX.guide);

  let rafId = 0;
  let lastMs = performance.now();

  function tick(nowMs) {
    rafId = requestAnimationFrame(tick);
    const dt = Math.min((nowMs - lastMs) * 0.001, 0.05);
    lastMs = nowMs;

    targetCol.setHex(STATE_HEX[currentState] || STATE_HEX.guide);
    targetGlowCol.setHex(STATE_GLOW_HEX[currentState] || STATE_GLOW_HEX.guide);
    const colorBlend = 1 - Math.exp(-dt * 8);
    stateCol.lerp(targetCol, colorBlend);
    glowCol.lerp(targetGlowCol, colorBlend);

    if (floorRingMat) {
      floorRingMat.color.copy(stateCol);
      floorRingMat.opacity = currentState === 'guide' ? 0.32 : 0.52;
    }
    if (floorOuterHaloMat) {
      floorOuterHaloMat.color.copy(stateCol);
      floorOuterHaloMat.opacity = currentState === 'guide' ? 0.06 : 0.12;
    }

    shellUniforms.uTintColor.value.copy(stateCol);
    shellUniforms.uTintMix.value = currentState === 'guide' ? 0.22 : 0.42;

    let displayProgress = externalProgress;
    if (currentState === 'fault' && options.animateFault !== false && !paused && !reducedMotionQuery.matches) {
      const wave = 0.5 - 0.5 * Math.cos(nowMs * (currentFaultId === 'tempo' ? 0.001 : 0.0022));
      displayProgress = lerp(0.28, 1.0, wave);
    } else if (currentState === 'good' && options.holdGoodPose !== false) {
      displayProgress = Math.max(externalProgress, 0.82);
    }

    smoothedProgress = reducedMotionQuery.matches ? displayProgress : lerp(smoothedProgress, displayProgress, 1 - Math.exp(-dt * 14));
    applyExercisePose(currentExercise, smoothedProgress, currentState, currentFaultId);

    const pulse = reducedMotionQuery.matches ? 1.0 : 0.90 + 0.10 * Math.sin(nowMs * 0.0048);
    for (const entry of Object.values(muscles)) {
      entry.currentWeight = lerp(entry.currentWeight, entry.targetWeight, 1 - Math.exp(-dt * 9));
      const w = entry.currentWeight;
      entry.uniforms.uActiveColor.value.copy(stateCol);
      entry.uniforms.uGlowColor.value.copy(glowCol);
      entry.uniforms.uWeight.value = w;
      entry.uniforms.uPulse.value = currentState === 'guide' ? 0.85 * pulse : 1.18 * pulse;
      entry.mat.depthWrite = w > 0.22;
      entry.mesh.renderOrder = w > 0.22 ? 1.5 : 1.0;
    }

    const k = 1 - Math.exp(-dt * 6);
    camState.theta = lerp(camState.theta, camState.goalTheta, k);
    camState.phi = lerp(camState.phi, camState.goalPhi, k);
    camState.radius = lerp(camState.radius, camState.goalRadius, k);
    camState.targetY = lerp(camState.targetY, camState.goalTargetY, k);

    const sinPhi = Math.sin(camState.phi);
    // Automatically pull back smoothly on slim vertical 3D side panels so outstretched limbs never clip
    const narrowBoost = camera.aspect < 0.72 ? clamp(0.72 / Math.max(camera.aspect, 0.42), 1.0, 1.38) : 1.0;
    const effectiveRadius = camState.radius * narrowBoost;
    camera.position.set(
      effectiveRadius * sinPhi * Math.sin(camState.theta),
      camState.targetY + effectiveRadius * Math.cos(camState.phi),
      effectiveRadius * sinPhi * Math.cos(camState.theta)
    );
    camera.lookAt(0, camState.targetY, 0);

    renderer.render(scene, camera);
  }

  rafId = requestAnimationFrame(tick);

  function setExercise(exerciseId) {
    currentExercise = EXERCISE_MUSCLES[exerciseId] ? exerciseId : 'squat';
    const preset = CAMERA_PRESETS[currentExercise] || CAMERA_PRESETS.squat;
    if (!camState.userDragging) {
      camState.goalTheta = preset.theta;
      camState.goalPhi = preset.phi;
      camState.goalRadius = preset.radius;
      camState.goalTargetY = preset.targetY;
    }
    updateMuscleTargets();
  }

  function setState(state, faultId = null) {
    currentState = state === 'good' || state === 'fault' ? state : 'guide';
    currentFaultId = faultId;
    updateMuscleTargets();
  }

  function setProgress(p) {
    if (Number.isFinite(p)) externalProgress = clamp(p, 0, 1);
  }

  function setPaused(isPaused) {
    paused = Boolean(isPaused);
  }

  /**
   * Hook for future real-time MediaPipe 3D worldLandmarks (`wl`) mirroring in run.html.
   */
  function setWorldLandmarks(wl) {
    if (!Array.isArray(wl) || wl.length < 29) return;
    const hipY = ((wl[23]?.y ?? 0) + (wl[24]?.y ?? 0)) * 0.5;
    const kneeY = ((wl[25]?.y ?? 0) + (wl[26]?.y ?? 0)) * 0.5;
    const norm = clamp(1 - (kneeY - hipY) / 0.42, 0, 1);
    if (Number.isFinite(norm)) externalProgress = norm;
  }

  function rotateBy(deltaTheta) {
    camState.userDragging = true;
    camState.goalTheta += deltaTheta;
  }

  function dispose() {
    disposed = true;
    cancelAnimationFrame(rafId);
    ro.disconnect();
    containerEl.removeEventListener('pointerdown', onPointerDown);
    containerEl.removeEventListener('pointermove', onPointerMove);
    containerEl.removeEventListener('pointerup', onPointerUp);
    containerEl.removeEventListener('pointercancel', onPointerUp);
    containerEl.removeEventListener('dblclick', resetView);

    // Release unique GPU geometries, materials, and textures before renderer.dispose()
    const disposedGeos = new Set();
    const disposedMats = new Set();
    scene.traverse((obj) => {
      if (obj.geometry && !disposedGeos.has(obj.geometry)) {
        obj.geometry.dispose();
        disposedGeos.add(obj.geometry);
      }
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (m && !disposedMats.has(m)) {
            m.dispose();
            disposedMats.add(m);
          }
        }
      }
    });
    for (const m of [shellMat, depthOnlyMat, floorRingMat, floorOuterHaloMat]) {
      if (m && !disposedMats.has(m)) {
        m.dispose();
        disposedMats.add(m);
      }
    }
    if (activePmrem) {
      activePmrem.dispose();
      activePmrem = null;
    }
    if (envRT) {
      envRT.dispose();
      envRT = null;
    }
    if (shadowTex) {
      shadowTex.dispose();
      shadowTex = null;
    }
    scene.environment = null;
    renderer.dispose();
    containerEl.innerHTML = '';
  }

  return {
    setExercise,
    setState,
    setProgress,
    setPaused,
    setWorldLandmarks,
    rotateBy,
    resetView,
    resize,
    dispose,
  };
}

