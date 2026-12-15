/**
 * Studio-Grade 3D Anatomical Coach + Luminous Muscle Activation Module
 * - Assets: Anny/MPFB2 (CC0 1.0) high-res human outer shell (26,692 tris) +
 *   Z-Anatomy Sirwan (CC BY-SA 4.0) 64 real anatomical muscle heads in 10 groups (34,540 tris),
 *   smoothly rigged & skinned in Blender 5.1.2 (assets/coach/models/coach-anatomy.glb).
 * - Look-dev: HDRI studio IBL (assets/coach/env/studio.hdr + RoomEnvironment fallback),
 *   OrganUI translucent alabaster satin shell with depth-prepass (zero double-transparency artifacts),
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
  guide: 0x2E6BF0,
  good: 0x047857,
  fault: 0xE5484D,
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

function smoothstep(lo, hi, v) {
  const x = clamp((v - lo) / (hi - lo), 0, 1);
  return x * x * (3 - 2 * x);
}

function easeOutCubic(v) {
  return 1 - (1 - v) ** 3;
}

/** 0 outside lo..hi, smooth hump of height 1 in the middle. */
function bell(lo, hi, v) {
  const x = clamp((v - lo) / (hi - lo), 0, 1);
  return 16 * x * x * (1 - x) * (1 - x);
}

/** 0..1 that starts gently, then runs linearly with the person's own depth (no knee pop when leaving lockout). */
function softStart(v) {
  const e = 0.12;
  return (Math.hypot(v, e) - e) / (Math.hypot(1, e) - e);
}

/** Follows v up to `limit`, then eases into 10% of the speed: the body visibly stalls there. */
function softCeiling(v, limit) {
  const slope = 0.1;
  const w = 0.12;
  if (v <= limit - w) return v;
  if (v >= limit + w) return limit + (v - limit) * slope;
  const u = v - (limit - w);
  return v - (1 - slope) * u * u / (4 * w);
}

// Motion constants
const SPRING_OMEGA = 11.5; // rad/s
const SPRING_ZETA = 1;
const MAX_PROGRESS_VEL = 3.5; // progress per second
const MAX_HOVER = 0.006; // m, how far the damped root may trail above the floor
const TOE_PIVOT = 0.16; // m, ankle to the toe line the heel lifts around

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
 * Create OrganUI-inspired translucent alabaster satin outer body material
 * with soft Fresnel rim silhouette so inner anatomical muscles read cleanly from 2~3m.
 */
function createOrganShellMaterial(shellUniforms) {
  // SOMA white-pearl satin glass (matches js/dsd2/scene-stage-light.js skinMat).
  // Three 0.187: set the thickness via Minimum/Maximum only (the old range array property is deprecated).
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xeaf0f9,
    roughness: 0.44,
    metalness: 0,
    clearcoat: 0.78,
    clearcoatRoughness: 0.19,
    iridescence: 0.42,
    iridescenceIOR: 1.32,
    iridescenceThicknessMinimum: 180,
    iridescenceThicknessMaximum: 480,
    sheen: 0.18,
    sheenColor: new THREE.Color(0xeaf5ff),
    sheenRoughness: 0.34,
    envMapIntensity: 0.82,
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
      varying float vShellHeight;
      ${shader.vertexShader}
    `.replace(
      '#include <project_vertex>',
      `
      #include <project_vertex>
      vShellViewNormal = normalize(transformedNormal);
      vShellViewDir = normalize(-mvPosition.xyz);
      vShellHeight = position.y;
      `
    );

    shader.fragmentShader = `
      uniform vec3 uTintColor;
      uniform float uTintMix;
      uniform float uBaseAlpha;
      uniform float uRimAlpha;
      varying vec3 vShellViewNormal;
      varying vec3 vShellViewDir;
      varying float vShellHeight;
      ${shader.fragmentShader}
    `
      .replace(
        '#include <color_fragment>',
        `
        #include <color_fragment>
        float ndv = clamp(abs(dot(normalize(vShellViewNormal), normalize(vShellViewDir))), 0.0, 1.0);
        float shellRim = pow(1.0 - ndv, 2.05);
        // Crisp cool periwinkle-slate contour rim so the white-pearl silhouette reads cleanly at 2~3m
        vec3 contourTint = mix(vec3(0.46, 0.54, 0.68), uTintColor, 0.16 + uTintMix * 0.18);
        diffuseColor.rgb = mix(diffuseColor.rgb, contourTint, shellRim * 0.56);
        // The bind-pose head and feet have no highlighted muscle geometry behind this shell.
        float extremity = max(smoothstep(1.45, 1.60, vShellHeight), 1.0 - smoothstep(0.08, 0.20, vShellHeight));
        float alpha = mix(uBaseAlpha, 0.91, extremity);
        diffuseColor.a = clamp(alpha + shellRim * uRimAlpha, 0.22, 0.97);
        `
      )
      .replace(
        '#include <opaque_fragment>',
        `
        outgoingLight *= 1.0 - shellRim * 0.10;
        outgoingLight += uTintColor * shellRim * (0.035 + uTintMix * 0.07);
        #include <opaque_fragment>
        `
      );
  };
  mat.customProgramCacheKey = () => 'organ-shell-skinned-v3-pearl';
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
    envMapIntensity: 0.43,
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

        vec3 targetHue = mix(uBaseNeutral, uActiveColor, smoothstep(0.0, 0.85, uWeight));
        targetHue *= mix(1.0, cavity, 0.58 + uWeight * 0.30);
        targetHue *= 1.0 - (0.05 + uWeight * 0.05) * fibers;

        diffuseColor.rgb = targetHue;
        diffuseColor.a = mix(0.10, 1.0, smoothstep(0.03, 0.72, uWeight));
        `
      )
      .replace(
        '#include <emissivemap_fragment>',
        `
        #include <emissivemap_fragment>
        float mNdv = clamp(abs(dot(normalize(vMusViewNormal), normalize(vMusViewDir))), 0.0, 1.0);
        float mRim = pow(1.0 - mNdv, 1.85);
        // Preserve rich 3D cavity shading at core while boosting crisp MuscleMap Fresnel halo at edges
        totalEmissiveRadiance += uGlowColor * uWeight * (0.08 + mRim * 0.41) * uPulse;
        `
      );
  };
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
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.setAttribute('aria-label', '3D 해부학 인체 자세 및 타깃 근육 코치');
  renderer.domElement.setAttribute('role', 'img');

  containerEl.innerHTML = '';
  containerEl.appendChild(renderer.domElement);

  // SOMA studio rig (matches js/dsd2/scene-stage-light.js): hemi + key + fill + cyan/lavender rims, paired with HDRI IBL
  const hemi = new THREE.HemisphereLight(0xfdfeff, 0xd4e2f7, 0.58);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xffffff, 1.38);
  keyLight.position.set(2.4, 3.8, 3.2);
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0xeef6ff, 0.42);
  fillLight.position.set(-2.6, 2.2, 2.5);
  scene.add(fillLight);

  const rimLight = new THREE.DirectionalLight(0xcfeaff, 0.72);
  rimLight.position.set(-2.6, 2.6, -3.3);
  scene.add(rimLight);

  const lavenderRim = new THREE.DirectionalLight(0xeee6ff, 0.34);
  lavenderRim.position.set(2.8, 1.6, -3.1);
  scene.add(lavenderRim);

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
      scene.environmentIntensity = 0.59;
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
        scene.environmentIntensity = 0.62;
        hdrTex.dispose();
        pmrem.dispose();
        if (activePmrem === pmrem) activePmrem = null;
      },
      undefined,
      () => applyFallback()
    );
  }

  // Glass podium disc on the studio floor, a state-tinted rim ring + soft halo, and a contact shadow under each foot.
  let floorRingMat = null;
  let floorOuterHaloMat = null;
  let podiumMat = null;
  let shadowTex = null;
  const contactShadows = [];
  if (!transparentBg) {
    const shCanvas = document.createElement('canvas');
    shCanvas.width = 256;
    shCanvas.height = 256;
    const sctx = shCanvas.getContext('2d');
    const grad = sctx.createRadialGradient(128, 128, 10, 128, 128, 126);
    grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
    grad.addColorStop(0.55, 'rgba(255, 255, 255, 0.34)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    sctx.fillStyle = grad;
    sctx.fillRect(0, 0, 256, 256);
    shadowTex = new THREE.CanvasTexture(shCanvas);

    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex, color: 0x354462, transparent: true, opacity: 0.14, depthWrite: false,
    });
    // Soft floor shadow sits just under the podium so the disc reads as lifted glass
    const shadowPlane = new THREE.Mesh(new THREE.PlaneGeometry(1.48, 1.24), shadowMat);
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = -0.019;
    shadowPlane.renderOrder = 0;
    scene.add(shadowPlane);

    podiumMat = new THREE.MeshPhysicalMaterial({
      color: 0xf4f8ff,
      roughness: 0.24,
      metalness: 0,
      clearcoat: 0.82,
      clearcoatRoughness: 0.16,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    const podium = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.58, 0.018, 96), podiumMat);
    podium.position.y = -0.009;
    podium.renderOrder = 0.2;
    scene.add(podium);
    const contactGeo = new THREE.PlaneGeometry(0.23, 0.31).rotateX(-Math.PI / 2);
    for (let i = 0; i < 2; i++) {
      const contact = new THREE.Mesh(contactGeo, shadowMat.clone());
      contact.position.y = 0.004;
      contact.renderOrder = 0.5;
      contact.visible = false;
      scene.add(contact);
      contactShadows.push(contact);
    }

    // Glowing rim ring on the podium edge (opacity follows state in tick())
    floorRingMat = new THREE.MeshBasicMaterial({
      color: STATE_HEX.guide,
      transparent: true,
      opacity: 0.26,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.542, 0.558, 96), floorRingMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.003;
    ring.renderOrder = 0.3;
    scene.add(ring);

    // Soft outer floor halo spilling past the podium edge on the studio floor
    floorOuterHaloMat = new THREE.MeshBasicMaterial({
      color: STATE_HEX.guide,
      transparent: true,
      opacity: 0.03,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const halo = new THREE.Mesh(new THREE.RingGeometry(0.56, 0.84, 96), floorOuterHaloMat);
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = -0.017;
    halo.renderOrder = 0.1;
    scene.add(halo);
  }

  // Shared shader uniform refs
  const shellUniforms = {
    uTintColor: { value: new THREE.Color(STATE_HEX.guide) },
    uTintMix: { value: 0.22 },
    uBaseAlpha: { value: 0.42 },
    uRimAlpha: { value: 0.43 },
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
  const restWorldPos = {};
  const restWorldQuat = {};
  const restWorldQuatInv = {};
  const muscles = {};
  const soleProbes = []; // per foot, in foot-bone space
  const footLow = [0, 0];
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
          restWorldPos[obj.name] = obj.getWorldPosition(new THREE.Vector3());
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
              uGlowColor: { value: new THREE.Color(STATE_HEX.guide) },
              uBaseNeutral: { value: new THREE.Color(0xddd8d0) },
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

      buildLimbs();
      isModelReady = true;
      options.onReady?.();
      updateMuscleTargets();
    },
    undefined,
    (err) => {
      if (disposed) return;
      options.onError?.(err);
      console.error('[coach-3d] Failed to load coach-anatomy.glb:', err);
    }
  );

  // =========================================================================
  // Anatomical pose engine: trunk angles + two-bone limb solver (4 exercises)
  // Character space = world axes at rest: +X is the figure's left, +Y up, +Z front.
  // Feet are solved onto fixed floor spots, so they never slide, float or sink.
  // =========================================================================
  let currentExercise = 'squat';
  let currentState = 'guide';
  let currentFaultId = null;
  let externalProgress = 0;

  // Critically damped spring that follows externalProgress
  let smoothedProgress = 0;
  let progressVel = 0;
  // Fault deviation weight, and the fault it belongs to (kept while the weight fades out)
  let faultBlend = 0;
  let latchedFaultId = null;
  // +1 = left leg bends, -1 = right leg bends
  let targetSideSign = 1;
  let smoothSideSign = 1;
  let sideVel = 0;
  // Root damping; null means "start from the exact value on the next pose"
  let smoothGroundY = null;
  let smoothCenterX = null;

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
  const tmpInvQ = new THREE.Quaternion();
  const tmpMat = new THREE.Matrix4();
  const tmpFoot = new THREE.Vector3();
  const tmpProbe = new THREE.Vector3();
  const axisX = new THREE.Vector3();
  const axisY = new THREE.Vector3();
  const axisZ = new THREE.Vector3();
  const limbDir = new THREE.Vector3();
  const limbPole = new THREE.Vector3();
  const limbNormal = new THREE.Vector3();
  const upperDir = new THREE.Vector3();
  const lowerDir = new THREE.Vector3();
  const originPos = new THREE.Vector3();
  const targetPos = new THREE.Vector3();
  const pelvisQ = new THREE.Quaternion();
  const clavicleQ = new THREE.Quaternion();
  const upperQ = new THREE.Quaternion();
  const lowerQ = new THREE.Quaternion();
  const footQ = new THREE.Quaternion();

  /** Pose `name` with a character-space rotation relative to its parent, independent of Blender bone roll. */
  function poseBoneQ(name, deltaQ) {
    const bone = bones[name];
    if (!bone) return;
    tmpLocalQ.copy(restWorldQuatInv[name]).multiply(deltaQ).multiply(restWorldQuat[name]);
    bone.quaternion.copy(restLocalQuat[name]).multiply(tmpLocalQ);
  }

  /** Same, from Euler angles: X = pitch forward, Y = twist, Z = lateral tilt/abduction. */
  function poseBone(name, rx = 0, ry = 0, rz = 0, order = 'XYZ') {
    poseBoneQ(name, tmpDeltaQ.setFromEuler(tmpEuler.set(rx, ry, rz, order)));
  }

  /** Same, when both the parent's and the bone's total character-space rotations are known. */
  function poseBoneAbsolute(name, parentQ, totalQ) {
    poseBoneQ(name, tmpDeltaQ.copy(tmpInvQ.copy(parentQ).invert()).multiply(totalQ));
  }

  function resetAllBones() {
    for (const [name, bone] of Object.entries(bones)) {
      bone.position.copy(restLocalPos[name]);
      bone.quaternion.copy(restLocalQuat[name]);
    }
  }

  /** Orientation whose X axis is the bone direction and whose Y axis is the joint's hinge axis. */
  function hingeFrame(dir, normal, out) {
    axisX.copy(dir).normalize();
    axisY.copy(normal).addScaledVector(axisX, -normal.dot(axisX)).normalize();
    axisZ.crossVectors(axisX, axisY);
    return out.setFromRotationMatrix(tmpMat.makeBasis(axisX, axisY, axisZ));
  }

  const legs = [];
  const arms = [];

  function createLimb(upper, lower, end, side, restPole) {
    const a = restWorldPos[upper];
    const b = restWorldPos[lower];
    const c = restWorldPos[end];
    const normal = new THREE.Vector3().crossVectors(c.clone().sub(a), restPole).normalize();
    const u = b.clone().sub(a);
    const l = c.clone().sub(b);
    return {
      upper, lower, end, side,
      upperLen: u.length(),
      lowerLen: l.length(),
      upperRestInv: hingeFrame(u, normal, new THREE.Quaternion()).invert(),
      lowerRestInv: hingeFrame(l, normal, new THREE.Quaternion()).invert(),
    };
  }

  function buildLimbs() {
    const front = new THREE.Vector3(0, 0, 1);
    const back = new THREE.Vector3(0, 0, -1);
    for (const [s, side] of [['L', 1], ['R', -1]]) {
      legs.push(createLimb(`Thigh_${s}`, `Shin_${s}`, `Foot_${s}`, side, front));
      arms.push(createLimb(`UpperArm_${s}`, `Forearm_${s}`, `Hand_${s}`, side, back));
      // Heel, both sides of the ball, and the toe tip: the points that touch the floor
      const ankle = restWorldPos[`Foot_${s}`];
      soleProbes.push([[0, 0, -0.08], [-0.04, 0, 0.1], [0.04, 0, 0.1], [0, 0.004, 0.18]].map(([x, y, z]) =>
        bones[`Foot_${s}`].worldToLocal(new THREE.Vector3(ankle.x + x, y, ankle.z + z))));
    }
  }

  /** Two-bone solve: writes the total rotations of both segments into upperQ / lowerQ. */
  function solveLimb(limb, origin, target, pole) {
    const { upperLen, lowerLen } = limb;
    limbDir.subVectors(target, origin);
    const reach = clamp(limbDir.length(), Math.abs(upperLen - lowerLen) + 0.02, (upperLen + lowerLen) * 0.9996);
    limbDir.normalize();
    limbPole.copy(pole).addScaledVector(limbDir, -pole.dot(limbDir)).normalize();
    const cosA = clamp((upperLen * upperLen + reach * reach - lowerLen * lowerLen) / (2 * upperLen * reach), -1, 1);
    upperDir.copy(limbDir).multiplyScalar(cosA).addScaledVector(limbPole, Math.sqrt(1 - cosA * cosA));
    lowerDir.copy(limbDir).multiplyScalar(reach).addScaledVector(upperDir, -upperLen);
    limbNormal.crossVectors(limbDir, limbPole);
    hingeFrame(upperDir, limbNormal, upperQ).multiply(limb.upperRestInv);
    hingeFrame(lowerDir, limbNormal, lowerQ).multiply(limb.lowerRestInv);
  }

  // One reusable pose description. Index 0 = left, 1 = right. Lengths in metres, angles in radians.
  const pose = {
    pelvisPitch: 0, pelvisRoll: 0, spinePitch: 0, spineRoll: 0, chestPitch: 0, neckPitch: 0, headPitch: 0,
    shift: new THREE.Vector3(), // pelvis travel relative to the floor
    ankle: [new THREE.Vector3(), new THREE.Vector3()],
    knee: [new THREE.Vector3(), new THREE.Vector3()], // direction the knee points
    footPitch: [0, 0], // + lifts the heel, pivoting on the toes
    footYaw: [0, 0],
    clavicle: [0, 0], // + lifts the shoulder
    wrist: [new THREE.Vector3(), new THREE.Vector3()], // offset from the shoulder, in chest space
    elbow: [new THREE.Vector3(), new THREE.Vector3()], // direction the elbow points
    lift: 0,
    centered: false,
  };
  const ARM_REST = new THREE.Vector3(0.15, -0.98, 0.07);

  function resetPose() {
    pose.pelvisPitch = pose.pelvisRoll = pose.spinePitch = pose.spineRoll = 0;
    pose.chestPitch = pose.neckPitch = pose.headPitch = pose.lift = 0;
    pose.centered = false;
    pose.shift.set(0, 0, 0);
    for (let i = 0; i < 2; i++) {
      const side = legs[i].side;
      pose.ankle[i].copy(restWorldPos[legs[i].end]);
      pose.knee[i].set(0, 0, 1);
      pose.footPitch[i] = pose.footYaw[i] = pose.clavicle[i] = 0;
      pose.wrist[i].copy(ARM_REST).setX(ARM_REST.x * side).setLength(0.515);
      pose.elbow[i].set(0.25 * side, 0, -1);
    }
  }

  /** Swing a wrist from hanging at the side towards `x, y, z` (x = outward) around the shoulder. */
  function reachArm(i, k, x, y, z, length, elbowX, elbowY, elbowZ) {
    const side = arms[i].side;
    const radius = lerp(0.515, length, k);
    tmpProbe.set(x * side, y, z).normalize();
    pose.wrist[i].normalize().lerp(tmpProbe, k).setLength(radius);
    pose.elbow[i].lerp(tmpProbe.set(elbowX * side, elbowY, elbowZ), k);
  }

  /** Squared hip-to-ankle distance of a leg whose knee is bent by `kneeFlex`. */
  function legReachSq(kneeFlex) {
    const { upperLen: a, lowerLen: b } = legs[0];
    return a * a + b * b + 2 * a * b * Math.cos(kneeFlex);
  }

  /** Vertical hip travel that leaves a leg with `kneeFlex` when the hip sits `dx, dz` away from the ankle. */
  function hipTravelFor(kneeFlex, dx, dz) {
    const { upper, end } = legs[0];
    const height = Math.sqrt(Math.max(0.01, legReachSq(kneeFlex) - dx * dx - dz * dz));
    return height - (restWorldPos[upper].y - restWorldPos[end].y);
  }

  function poseSquat(t, fault) {
    const depthF = fault('depth');
    const torsoF = fault('torso');
    const valgusF = fault('valgus');
    const heelF = fault('heel');
    const asymF = fault('asymmetry');
    const tempoF = fault('tempo');
    let d = lerp(t, softCeiling(t, 0.52), depthF);
    d = lerp(d, softCeiling(t, 0.68), Math.max(torsoF, heelF));
    d = lerp(d, softCeiling(t, 0.76), valgusF);
    d = lerp(d, softCeiling(t, 0.62), tempoF);

    // Hips travel back first (hinge), then sink until the thighs are parallel
    const hinge = 0.4 * smoothstep(0, 0.45, d) + 0.6 * smoothstep(0.1, 1, d);
    const drop = softStart(d);
    pose.shift.set(0.075 * asymF, -0.405 * drop, -0.205 * hinge + 0.06 * heelF);
    pose.pelvisPitch = 0.43 * hinge + 0.20 * torsoF;
    pose.pelvisRoll = -0.20 * asymF;
    pose.spinePitch = 0.12 * hinge + 0.16 * torsoF;
    pose.spineRoll = 0.08 * asymF;
    pose.chestPitch = 0.04 * hinge + 0.12 * torsoF;
    pose.neckPitch = -0.28 * hinge;
    pose.headPitch = -0.16 * hinge + 0.06 * torsoF;

    const reach = easeOutCubic(clamp(d / 0.9, 0, 1)) * (1 - 0.25 * tempoF);
    for (let i = 0; i < 2; i++) {
      pose.knee[i].set(legs[i].side * (0.16 * smoothstep(0.1, 1, d) - 0.36 * valgusF), 0, 1);
      pose.footPitch[i] = 0.26 * heelF;
      pose.clavicle[i] = 0.07 * reach;
      reachArm(i, reach, -0.10, 0.34 - 0.75 * torsoF, 0.95, 0.485, 0.45, -1, 0);
    }
  }

  function poseGoodMorning(t, fault) {
    const kneeF = fault('knee_bend');
    let h = lerp(t, softCeiling(t, 0.48), fault('hinge'));
    h = lerp(h, softCeiling(t, 0.56), kneeF);

    // Nearly all of the bend happens at the hips; spine and chest stay long
    const hinge = lerp(smoothstep(0, 1, h), h, 0.5);
    const back = lerp(easeOutCubic(h), h, 0.5);
    const dz = -0.185 * back - 0.01 * kneeF;
    const kneeFlex = 0.08 + 0.14 * smoothstep(0, 0.6, h) + 0.75 * kneeF;
    const stanceX = restWorldPos.Foot_L.x - restWorldPos.Thigh_L.x;
    pose.pelvisPitch = 1.15 * hinge;
    pose.spinePitch = 0.04 * hinge;
    pose.chestPitch = 0.02 * hinge;
    pose.neckPitch = -0.30 * hinge;
    pose.headPitch = -0.16 * hinge;
    // The hip joints sit below the pelvis bone, so pitching it moves them too; take that back out
    const hipY = restWorldPos.Thigh_L.y - restWorldPos.Pelvis.y;
    const hipZ = restWorldPos.Thigh_L.z - restWorldPos.Pelvis.z;
    const cos = Math.cos(pose.pelvisPitch);
    const sin = Math.sin(pose.pelvisPitch);
    pose.shift.set(
      0,
      hipTravelFor(kneeFlex, stanceX, dz) - (hipY * cos - hipZ * sin - hipY),
      dz - (hipY * sin + hipZ * cos - hipZ)
    );
    for (let i = 0; i < 2; i++) {
      pose.knee[i].set(legs[i].side * 0.08, 0, 1);
      reachArm(i, 1, -0.28, -0.30, 0.86, 0.225, 0.22, -1, -0.12);
    }
  }

  function poseSideLunge(t, fault, sideSign) {
    const valgusF = fault('valgus');
    const torsoF = fault('torso');
    let d = lerp(t, softCeiling(t, 0.50), fault('depth'));
    d = lerp(d, softCeiling(t, 0.74), valgusF);

    const drop = softStart(d);
    const hinge = smoothstep(0, 1, d);
    const dy = -0.375 * drop;
    const dz = -0.13 * hinge;
    pose.shift.set(0, dy, dz);
    pose.pelvisPitch = 0.30 * hinge + 0.16 * torsoF;
    pose.spinePitch = 0.08 * hinge + 0.13 * torsoF;
    pose.chestPitch = 0.02 * hinge + 0.09 * torsoF;
    pose.pelvisRoll = -0.05 * hinge * sideSign;
    pose.spineRoll = (0.05 * hinge - 0.24 * torsoF) * sideSign;
    pose.neckPitch = -0.22 * hinge;
    pose.headPitch = -0.12 * hinge;
    pose.centered = true;

    const hipHeight = restWorldPos.Thigh_L.y - restWorldPos.Foot_L.y + dy;
    const dropSq = hipHeight * hipHeight + dz * dz;
    const leadOut = restWorldPos.Foot_L.x - restWorldPos.Thigh_L.x + 0.05 * hinge;
    const { upperLen: a, lowerLen: b } = legs[0];
    const leadFlex = Math.acos(clamp((leadOut * leadOut + dropSq - a * a - b * b) / (2 * a * b), -1, 1));
    const clasp = smoothstep(0, 0.5, t);
    for (let i = 0; i < 2; i++) {
      const side = legs[i].side;
      const lead = (1 + side * sideSign) / 2; // 1 = bending leg, 0 = straight trailing leg
      // Blend knee angles, not foot spots: a nearly straight knee would otherwise pop when the legs swap
      const out = Math.sqrt(Math.max(0.001, legReachSq(lerp(0.07, leadFlex, lead)) - dropSq));
      pose.ankle[i].x = restWorldPos[legs[i].upper].x + side * out;
      pose.ankle[i].y += 0.03 * lead * bell(0.04, 0.4, d); // the stepping foot clears the floor
      pose.knee[i].set(side * lead * (0.42 * hinge - 1.25 * valgusF), 0, 1);
      pose.footYaw[i] = side * 0.22 * lead * hinge;
      reachArm(i, clasp, -0.42, -0.36, 0.83, 0.33, 0.6, -1, -0.1);
    }
  }

  function poseJumpingJack(t, fault) {
    const spread = lerp(smoothstep(0, 1, t), t, 0.4) * (1 - 0.64 * fault('feet'));
    const raised = lerp(lerp(smoothstep(0.02, 1, t), t, 0.4), softCeiling(t, 0.46), fault('arms'));
    const dip = bell(0.02, 0.38, t);
    const air = bell(0.5, 1, t);

    const hipX = restWorldPos.Thigh_L.x;
    const ankleX = lerp(0.105, 0.37, spread);
    const kneeFlex = 0.12 + 0.38 * dip + 0.08 * smoothstep(0.8, 1, t);
    // Pointing the toes in the air raises the ankles; carry the hips along so the legs stay long
    pose.shift.y = hipTravelFor(kneeFlex, ankleX - hipX, 0) + TOE_PIVOT * Math.sin(0.30 * air);
    pose.lift = 0.045 * air;
    pose.pelvisPitch = 0.05 * dip;
    pose.spinePitch = 0.05 * dip;
    const angle = lerp(0.14, 2.92, raised); // 0 = hanging, PI = straight overhead
    for (let i = 0; i < 2; i++) {
      const side = legs[i].side;
      pose.ankle[i].x = side * ankleX;
      pose.knee[i].set(side * 0.22 * spread, 0, 1);
      pose.footPitch[i] = 0.30 * air;
      pose.footYaw[i] = side * 0.12 * spread;
      pose.clavicle[i] = 0.42 * smoothstep(0.3, 1, raised);
      pose.wrist[i].set(side * Math.sin(angle), -Math.cos(angle), 0.10)
        .setLength(0.515 - 0.02 * Math.sin(Math.PI * raised));
      pose.elbow[i].set(side * 0.1, 0, -1);
    }
  }

  function applyExercisePose(exercise, p, faultFactor, faultId, sideSign, dt) {
    if (!isModelReady) return;
    const t = clamp(p, 0, 1);
    // A fault only shows while the body is moving: at t = 0 the figure always stands upright.
    const weight = smoothstep(0, 1, faultFactor) * smoothstep(0.05, 0.35, t);
    const fault = id => (id === faultId ? weight : 0);

    resetPose();
    if (exercise === 'good-morning') poseGoodMorning(t, fault);
    else if (exercise === 'side-lunge') poseSideLunge(t, fault, sideSign);
    else if (exercise === 'jumping-jack') poseJumpingJack(t, fault);
    else poseSquat(t, fault);

    resetAllBones();
    poseBone('Pelvis', pose.pelvisPitch, 0, pose.pelvisRoll);
    pelvisQ.copy(tmpDeltaQ);
    poseBone('Spine', pose.spinePitch, 0, pose.spineRoll);
    poseBone('Chest', pose.chestPitch, 0, 0);
    poseBone('Neck', pose.neckPitch, 0, 0);
    poseBone('Head', pose.headPitch, 0, 0);

    for (let i = 0; i < 2; i++) {
      const leg = legs[i];
      const pitch = pose.footPitch[i];
      originPos.subVectors(restWorldPos[leg.upper], restWorldPos.Pelvis).applyQuaternion(pelvisQ).add(restWorldPos.Pelvis);
      targetPos.copy(pose.ankle[i]).sub(pose.shift);
      // Lifting the heel rolls the ankle up and forward over the toes
      const ankleH = restWorldPos[leg.end].y;
      targetPos.y += ankleH * (Math.cos(pitch) - 1) + TOE_PIVOT * Math.sin(pitch);
      targetPos.z += TOE_PIVOT * (1 - Math.cos(pitch)) + ankleH * Math.sin(pitch);
      solveLimb(leg, originPos, targetPos, pose.knee[i]);
      poseBoneAbsolute(leg.upper, pelvisQ, upperQ);
      poseBoneAbsolute(leg.lower, upperQ, lowerQ);
      footQ.setFromEuler(tmpEuler.set(pitch, pose.footYaw[i], 0, 'YXZ'));
      poseBoneAbsolute(leg.end, lowerQ, footQ);

      // Arms are solved in chest space, so they follow the trunk
      const arm = arms[i];
      clavicleQ.setFromEuler(tmpEuler.set(0, 0, arm.side * pose.clavicle[i], 'XYZ'));
      poseBoneQ(arm.side > 0 ? 'Clavicle_L' : 'Clavicle_R', clavicleQ);
      solveLimb(arm, originPos.set(0, 0, 0), pose.wrist[i], pose.elbow[i]);
      poseBoneAbsolute(arm.upper, clavicleQ, upperQ);
      poseBoneAbsolute(arm.lower, upperQ, lowerQ);
    }

    // Put the lowest sole point on y = 0. The damped height may trail above it by a hair, never below.
    modelRoot.position.set(0, 0, 0);
    modelRoot.updateMatrixWorld(true);
    let lowest = Infinity;
    for (let i = 0; i < 2; i++) {
      footLow[i] = Infinity;
      for (const probe of soleProbes[i]) {
        footLow[i] = Math.min(footLow[i], bones[legs[i].end].localToWorld(tmpProbe.copy(probe)).y);
      }
      lowest = Math.min(lowest, footLow[i]);
    }
    const centerX = pose.centered ? -(pose.ankle[0].x + pose.ankle[1].x) * 0.5 : 0;
    const follow = 1 - Math.exp(-dt * 16);
    smoothGroundY = clamp(lerp(smoothGroundY ?? -lowest, -lowest, follow), -lowest, -lowest + MAX_HOVER);
    smoothCenterX = lerp(smoothCenterX ?? centerX, centerX, follow);
    modelRoot.position.set(pose.shift.x + smoothCenterX, smoothGroundY + pose.lift, pose.shift.z);

    for (let i = 0; i < contactShadows.length; i++) {
      const contact = contactShadows[i];
      bones[legs[i].end].getWorldPosition(tmpFoot);
      const height = footLow[i] + modelRoot.position.y;
      contact.position.x = tmpFoot.x;
      contact.position.z = tmpFoot.z + 0.04;
      contact.material.opacity = 0.44 * (1 - clamp(height / 0.18, 0, 1));
      contact.visible = contact.material.opacity > 0;
    }
  }

  /** Advance every damped value by dt seconds. No value ever jumps, whatever the page sends. */
  function stepMotion(dt) {
    const steps = Math.max(1, Math.ceil(dt * 120));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      const acc = SPRING_OMEGA * SPRING_OMEGA * (externalProgress - smoothedProgress)
        - 2 * SPRING_ZETA * SPRING_OMEGA * progressVel;
      progressVel = clamp(progressVel + acc * h, -MAX_PROGRESS_VEL, MAX_PROGRESS_VEL);
      smoothedProgress += progressVel * h;
      if (smoothedProgress <= 0 || smoothedProgress >= 1) {
        smoothedProgress = clamp(smoothedProgress, 0, 1);
        progressVel = 0;
      }
      // Same kind of spring for the leg swap, quicker near standing where both sides look alike
      const sideOmega = smoothedProgress < 0.25 ? 18 : 13;
      sideVel += (sideOmega * sideOmega * (targetSideSign - smoothSideSign) - 2 * sideOmega * sideVel) * h;
      smoothSideSign = clamp(smoothSideSign + sideVel * h, -1, 1);
    }

    const wanted = currentState === 'fault'
      ? currentFaultId ?? Object.keys(EXERCISE_MUSCLES[currentExercise].fault)[0] : null;
    if (faultBlend <= 0.005) latchedFaultId = wanted;
    // A different fault waits until the previous one has faded out, so the pose never swaps in one frame.
    const matches = wanted !== null && wanted === latchedFaultId;
    faultBlend = lerp(faultBlend, matches ? 1 : 0, 1 - Math.exp(-dt * (wanted !== null && !matches ? 12 : 7)));
    if (!matches && faultBlend <= 0.005) {
      faultBlend = 0;
      latchedFaultId = wanted;
    }
  }

  function updateMuscleTargets() {
    const active = getExerciseMuscleBadges(currentExercise, currentState, currentFaultId);
    const primSet = new Set(active.primary.map(m => m.id));
    const secSet = new Set(active.secondary.map(m => m.id));

    for (const [id, entry] of Object.entries(muscles)) {
      if (primSet.has(id)) entry.targetWeight = 1.0;
      else if (secSet.has(id)) entry.targetWeight = 0.40;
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

  let rafId = 0;
  let lastMs = performance.now();
  let renderSkipped = false;

  function tick(nowMs) {
    rafId = requestAnimationFrame(tick);
    // rAF timestamps can precede the performance.now() taken when the loop (re)started
    const dt = clamp((nowMs - lastMs) * 0.001, 0, 0.05);
    lastMs = nowMs;
    const reducedMotion = reducedMotionQuery.matches;

    targetCol.setHex(STATE_HEX[currentState] || STATE_HEX.guide);
    const colorBlend = 1 - Math.exp(-dt * 8);
    stateCol.lerp(targetCol, colorBlend);

    if (floorRingMat) {
      floorRingMat.color.copy(stateCol);
      floorRingMat.opacity = currentState === 'guide' ? 0.26 : 0.38;
    }
    if (floorOuterHaloMat) {
      floorOuterHaloMat.color.copy(stateCol);
      floorOuterHaloMat.opacity = currentState === 'guide' ? 0.03 : 0.055;
    }

    shellUniforms.uTintColor.value.copy(stateCol);
    shellUniforms.uTintMix.value = currentState === 'guide' ? 0.22 : 0.42;

    stepMotion(dt);
    applyExercisePose(currentExercise, smoothedProgress, faultBlend, latchedFaultId, smoothSideSign, dt);

    const pulse = reducedMotion ? 1.0 : 0.90 + 0.10 * Math.sin(nowMs * 0.0048);
    for (const entry of Object.values(muscles)) {
      entry.currentWeight = lerp(entry.currentWeight, entry.targetWeight, 1 - Math.exp(-dt * 9));
      const w = entry.currentWeight;
      entry.uniforms.uActiveColor.value.copy(stateCol);
      entry.uniforms.uGlowColor.value.copy(stateCol);
      entry.uniforms.uWeight.value = w;
      entry.uniforms.uPulse.value = currentState === 'guide' ? 0.85 * pulse : 1.18 * pulse;
      entry.mat.depthWrite = w > 0.22;
      entry.mesh.renderOrder = w > 0.22 ? 1.5 : 1.0;
    }

    const k = reducedMotion ? 1 : 1 - Math.exp(-dt * 6);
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

  function stopLoop() {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }

  function startLoop() {
    if (rafId || disposed || renderSkipped || document.hidden) return;
    lastMs = performance.now(); // time spent paused must not count as one huge frame
    rafId = requestAnimationFrame(tick);
  }

  // No one can see the canvas in a hidden tab or a skipped content-visibility subtree, so stop drawing.
  function onVisibilityChange() {
    if (document.hidden) stopLoop();
    else startLoop();
  }

  function onContentVisibilityChange(event) {
    if (event.target !== containerEl) return;
    renderSkipped = event.skipped;
    if (renderSkipped) stopLoop();
    else startLoop();
  }

  document.addEventListener('visibilitychange', onVisibilityChange);
  // This event does not bubble everywhere, so listen on the element that carries content-visibility.
  containerEl.addEventListener('contentvisibilityautostatechange', onContentVisibilityChange);
  startLoop();

  function setExercise(exerciseId) {
    const next = EXERCISE_MUSCLES[exerciseId] ? exerciseId : 'squat';
    if (next !== currentExercise) {
      faultBlend = 0;
      latchedFaultId = null;
      smoothGroundY = smoothCenterX = null;
    }
    currentExercise = next;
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
    currentFaultId = currentState === 'fault' ? faultId ?? null : null;
    updateMuscleTargets();
  }

  function setProgress(p) {
    if (Number.isFinite(p)) externalProgress = clamp(p, 0, 1);
  }

  /** Which leg bends in the side lunge: 'L' or 'R' (the figure's own side). */
  function setSide(side) {
    if (side === 'L' || side === 'R') targetSideSign = side === 'L' ? 1 : -1;
  }

  function getDebugState() {
    return {
      progress: smoothedProgress,
      rawProgress: externalProgress,
      faultBlend,
      state: currentState,
      faultId: currentFaultId,
      latchedFaultId,
      side: targetSideSign > 0 ? 'L' : 'R',
      running: rafId !== 0,
    };
  }

  /** Kept for callers: the pose only follows setProgress(), so it already rests while the page is paused. */
  function setPaused() {}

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
    stopLoop();
    ro.disconnect();
    document.removeEventListener('visibilitychange', onVisibilityChange);
    containerEl.removeEventListener('contentvisibilityautostatechange', onContentVisibilityChange);
    containerEl.removeEventListener('pointerdown', onPointerDown);
    containerEl.removeEventListener('pointermove', onPointerMove);
    containerEl.removeEventListener('pointerup', onPointerUp);
    containerEl.removeEventListener('pointercancel', onPointerUp);
    containerEl.removeEventListener('dblclick', resetView);

    // Release unique GPU geometries, materials, skeletons, and textures before renderer.dispose()
    const disposedGeos = new Set();
    const disposedMats = new Set();
    const skeletons = new Set();
    scene.traverse((obj) => {
      if (obj.isSkinnedMesh && obj.skeleton) skeletons.add(obj.skeleton);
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
    for (const s of skeletons) s.dispose();
    for (const m of [shellMat, depthOnlyMat, floorRingMat, floorOuterHaloMat, podiumMat]) {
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
    setSide,
    setPaused,
    setWorldLandmarks,
    rotateBy,
    resetView,
    resize,
    getDebugState,
    dispose,
  };
}
