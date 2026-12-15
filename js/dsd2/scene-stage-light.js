// scene-stage-light.js — 운동 탭 3D 근육 탐색용 SOMA. 라이트 펄 스튜디오.
// scene-stage-dark.js(검증된 기능)와 DSD2-12.13/1202/src/scene-stage.js(밝은 펄 조명)를 합쳤다.
//  - 블루-라벤더 돔, 유백색 새틴 위에 청색·로즈 펄이 비치는 전신 외피.
//  - 선택한 근육 주변을 확대해 코발트 중간톤, 캐비티, 림의 차이를 보여 준다.
//  - 근육량(0~1): 모프 외에 셰이더로 근육 부피(법선 방향 팽창)·근섬유·캐비티 음영을 함께 바꾼다.
//  - 핫스팟: 표면 법선 · 카메라 방향 > HOTSPOT_MIN_DOT + 부위 앞/뒷면(sideOk)으로 카메라 반대쪽을 숨긴다.
//  - 환경맵(studio.hdr)과 인체 자산(body-morph-v2.bin)은 한 번만 읽는다.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import gsap from 'gsap';
import { REGION_IDS } from './body-engine.js';
import { MUSCLE_BY_ID, MUSCLE_REGIONS } from './muscle-data-platform.js';

// 근육만 프로스티드 코랄 로즈 계열로 둔다. UI 강조색(브랜드 블루)과 시선이 나뉘지 않게 하기 위함이다.
// 쉐이더 안의 vec3 값은 리니어 색공간 값이다(THREE.Color(hex)는 sRGB를 리니어로 바꿔 준다).
const COLOR_MUSCLE = new THREE.Color(0xd2d9e6);       // 휴지 근육: 중립 쿨-펄
const COLOR_MUSCLE_MUTED = new THREE.Color(0xcbd4e3); // 다른 부위를 볼 때 나머지 근육
const COLOR_HOVER = new THREE.Color(0xf1b6c6);        // 호버 프리뷰: 블러시/사쿠라 핑크
const COLOR_SELECTED = new THREE.Color(0xdc6c86);     // 선택: 코랄 로즈 미드톤
const EMISSIVE_SELECTED = new THREE.Color(0xc4607c);
const EMISSIVE_HOVER = new THREE.Color(0xf3b3c6);
const EMISSIVE_OFF = new THREE.Color(0x000000);
const HOTSPOT_MIN_DOT = 0.12; // 이보다 카메라를 덜 마주 보면(옆으로 돌아간 면 포함) 숨긴다
// 부위 클릭 중근접 확대. zoom은 전신 거리 대비 배율, side는 팔 한쪽(카메라 쪽)을 겨냥한다.
// 작은 팔·어깨는 크게, 중간 대칭 부위는 중간, 길거나 넓은 부위는 주변 맥락이 남게 덜 당긴다.
const FOCUS_PROFILE = {
  shoulders: { zoom: 2.6, side: true },
  biceps: { zoom: 2.6, side: true },
  triceps: { zoom: 2.55, side: true },
  chest: { zoom: 2.3 },
  abs: { zoom: 2.2 },
  glutes: { zoom: 2.25 },
  calves: { zoom: 2.4 },
  back: { zoom: 2.05 },
  quads: { zoom: 2.05 },
  hamstrings: { zoom: 2.0 },
};
const FOCUS_MAX_FILL = 0.78; // 근육이 가시 영역의 이 비율을 넘으면 거리를 늘린다(너무 꽉 차지 않게)
// 데스크톱 가시 영역: 상단 헤더 아래 ~ 하단 조작부·부위 칩 위(뷰포트 px)
const SAFE_TOP = 72;
const SAFE_BOTTOM = 132;
const CAMERA_DURATION = 0.58;
const HIGHLIGHT_FOCUS_DURATION = 0.42;

export class LightStudioStage {
  /**
   * @param {HTMLElement} container 캔버스를 넣을 상자(크기는 CSS가 정한다)
   * @param {import('./body-engine.js').ParametricBodyEngine} bodyEngine
   */
  constructor(container, bodyEngine, { drawer = null, toolbar = null, onMuscleSelect = null, onOrientation = null, onFrame = null, envUrl = 'assets/dsd2/env/studio.hdr' } = {}) {
    this.container = container;
    this.bodyEngine = bodyEngine;
    this.drawer = drawer;
    this.toolbar = toolbar;
    this.motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.onMuscleSelect = onMuscleSelect;
    this.onOrientation = onOrientation;
    this.onFrame = onFrame;
    this.envUrl = envUrl;

    this.stageMode = 'explore';
    this.activeRegionId = null;
    this.hoveredRegionId = null;
    this.isFlippedBack = false;
    this.camTween = null;
    this.muscleAmount = 0.5;
    this._raycaster = new THREE.Raycaster();
    this._pointerDown = null;
    this._raf = 0;
    this._running = false;
    this._t0 = performance.now();
    this._drawerMix = { value: 0 };

    this._initRenderer();
    this._initLights();
    this._initBackdrop();
    this._initMannequin();
    this.envReady = this._initEnvironment();
    this._bindEvents();
  }

  get reducedMotion() {
    return this.motionQuery.matches;
  }

  _size() {
    return {
      w: this.container.clientWidth || window.innerWidth || 1280,
      h: this.container.clientHeight || Math.max(480, window.innerHeight - 64),
    };
  }

  _initRenderer() {
    const { w, h } = this._size();
    this._viewport = { w, h };
    this._drawerFrame = { w, h };
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(30, w / h, 0.05, 60);
    // WebGL을 못 쓰면 여기서 예외가 난다. workout.js가 받아서 10부위 목록으로 넘어간다.
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.98;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(0xdce5f8, 1);
    this.renderer.domElement.setAttribute('aria-hidden', 'true');
    this.container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !this.reducedMotion;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false;
    this.controls.rotateSpeed = 0.8;
    this.controls.zoomSpeed = 0.85;
    this.controls.minDistance = 0.7;
    this.controls.maxDistance = 4.6;
    this.controls.cursorStyle = 'grab'; // 빈 곳은 grab, 드래그 중 grabbing(컨트롤이 관리), 근육 위는 pointer
    this.controls.minPolarAngle = Math.PI * 0.12;
    this.controls.maxPolarAngle = Math.PI * 0.86;
    this.controls.addEventListener('start', () => {
      this.camTween?.kill();
      this.camTween = null;
    });
  }

  _initLights() {
    this.scene.add(new THREE.HemisphereLight(0xfdfeff, 0xd8e5f7, 0.55));
    const key = new THREE.DirectionalLight(0xffffff, 1.15);
    key.position.set(2.4, 3.8, 3.2);
    this.scene.add(key);
    const fill = new THREE.DirectionalLight(0xeef6ff, 0.38);
    fill.position.set(-2.6, 2.2, 2.5);
    this.scene.add(fill);
    // 뒤 조명은 좌우 세기를 다르게 해 등·둔부 굴곡에 한쪽 음영이 남게 한다(양쪽이 같으면 후면이 평면으로 하얗게 뜬다).
    const rims = [
      { color: 0xcfeaff, intensity: 0.74, pos: [-2.6, 2.6, -3.3] },
      { color: 0xf1ecff, intensity: 0.30, pos: [2.8, 1.6, -3.1] },
    ];
    for (const r of rims) {
      const light = new THREE.DirectionalLight(r.color, r.intensity);
      light.position.set(...r.pos);
      this.scene.add(light);
    }
  }

  _initBackdrop() {
    // DSD2 블루-라벤더 파스텔 스튜디오 돔 (눈에 거슬리는 띠 없이 부드러운 입체감)
    this.bgUniforms = {
      uTime: { value: 0 },
      uReducedMotion: { value: this.reducedMotion ? 1.0 : 0.0 },
      uFocusMix: { value: 0 },
    };
    const bg = new THREE.Mesh(
      new THREE.SphereGeometry(28, 40, 24),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: this.bgUniforms,
        vertexShader: `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          varying vec3 vDir;
          uniform float uTime;
          uniform float uReducedMotion;
          uniform float uFocusMix;
          void main() {
            vec3 d = normalize(vDir);
            float t = uReducedMotion > 0.5 ? 0.0 : uTime * 0.28;
            float wave = 0.5 + 0.5 * sin(d.x * 2.2 + t) * cos(d.z * 1.8 - t * 0.7);

            vec3 colTop = vec3(0.880, 0.835, 0.964);
            vec3 colMid = vec3(0.800, 0.848, 0.956);
            vec3 colLow = vec3(0.635, 0.755, 0.934);
            vec3 colFocusTint = vec3(0.790, 0.888, 0.972);

            float yMix = clamp(d.y * 0.5 + 0.5, 0.0, 1.0);
            vec3 grad = mix(colLow, colMid, smoothstep(0.06, 0.52, yMix));
            grad = mix(grad, colTop, smoothstep(0.48, 0.96, yMix));
            grad = mix(grad, mix(colMid, colFocusTint, 0.55), (wave - 0.5) * 0.14 + uFocusMix * 0.24);

            gl_FragColor = vec4(grad, 1.0);
          }
        `,
      }),
    );
    bg.renderOrder = -10;
    this.scene.add(bg);

    // 얇은 받침대와 발밑 접촉 그림자
    this.podium = new THREE.Group();
    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(0.426, 0.440, 0.016, 96),
      new THREE.MeshPhysicalMaterial({
        color: 0xf4f8ff,
        roughness: 0.26,
        metalness: 0,
        clearcoat: 0.80,
        clearcoatRoughness: 0.16,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
      }),
    );
    disc.position.y = -0.010;
    disc.renderOrder = 1;
    this.podium.add(disc);
    const ringGeo = new THREE.RingGeometry(0.414, 0.427, 96);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x36b7ef, transparent: true, opacity: 0.28, depthWrite: false });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = -0.001;
    ring.renderOrder = 2;
    this.podium.add(ring);

    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(128, 128, 10, 128, 128, 126);
    grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
    grad.addColorStop(0.55, 'rgba(255, 255, 255, 0.34)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 256);
    const shadowGeo = new THREE.PlaneGeometry(1, 1);
    shadowGeo.rotateX(-Math.PI / 2);
    this.shadowTexture = new THREE.CanvasTexture(c);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: this.shadowTexture, color: 0x354462, transparent: true, opacity: 0.15, depthWrite: false,
    });
    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.scale.set(1.30, 1, 1.04);
    shadow.position.y = -0.016;
    this.podium.add(shadow);
    const contactMat = shadowMat.clone();
    contactMat.opacity = 0.43;
    this.contactShadows = [0, 1].map(() => {
      const contact = new THREE.Mesh(shadowGeo, contactMat);
      contact.renderOrder = 3;
      this.podium.add(contact);
      return contact;
    });
    this.scene.add(this.podium);
  }

  _updateContactShadows() {
    const positions = this.bodyEngine.skinGeo.attributes.position;
    const footBounds = [new THREE.Box3(), new THREE.Box3()];
    const soleBand = this.bodyEngine.lastHeightM * 0.045;
    const point = new THREE.Vector3();
    for (let i = 0; i < positions.count; i++) {
      if (positions.getY(i) > soleBand) continue;
      point.fromBufferAttribute(positions, i);
      footBounds[point.x < 0 ? 0 : 1].expandByPoint(point);
    }
    footBounds.forEach((bounds, i) => {
      const contact = this.contactShadows[i];
      contact.visible = !bounds.isEmpty();
      if (!contact.visible) return;
      bounds.getCenter(contact.position);
      contact.position.y = 0.001;
      const size = bounds.getSize(point);
      contact.scale.set(size.x * 1.65, 1, size.z * 1.27);
    });
  }

  _initMannequin() {
    this.bodyGroup = new THREE.Group();
    this.muscleMeshes = {};
    this.muscleMats = {};
    this.muscleUniforms = {
      uFiberStrength: { value: 0.08 },
      uCavityStrength: { value: 0.5 },
      uBulk: { value: 0 },
    };

    for (const id of REGION_IDS) {
      const selectedUniform = { value: 0.0 };
      const hoverUniform = { value: 0.0 };
      const mat = new THREE.MeshStandardMaterial({
        color: COLOR_MUSCLE.clone(),
        emissive: EMISSIVE_OFF.clone(),
        emissiveIntensity: 0,
        roughness: 0.66,
        metalness: 0,
        envMapIntensity: 0.44,
      });
      mat.userData.selectedUniform = selectedUniform;
      mat.userData.hoverUniform = hoverUniform;
      const fiberSlope = { chest: -0.34, back: 0.55, abs: 0.08, glutes: -0.6 }[id];
      const fiberExpr = fiberSlope === undefined
        ? '(abs(vMusclePosition.x) + vMusclePosition.z * 0.55 + 0.006 * sin(vMusclePosition.y * 18.0))'
        : `(vMusclePosition.y + abs(vMusclePosition.x) * ${fiberSlope.toFixed(2)} + 0.008 * sin(abs(vMusclePosition.x) * 22.0))`;
      mat.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, this.muscleUniforms, { uSelected: selectedUniform, uHover: hoverUniform });
        shader.vertexShader = `attribute float aCavity;
          uniform float uBulk;
          varying float vCavity;
          varying vec3 vMusclePosition;
          varying vec3 vMuscleNormal;
          varying vec3 vMuscleView;
          ${shader.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
            // 근육량: 캐비티가 얕은(볼록한) 곳일수록 법선 방향으로 더 부푼다
            transformed += normalize(objectNormal) * uBulk * (0.35 + 0.65 * aCavity);
            vCavity = aCavity;
            vMusclePosition = transformed;
            vMuscleNormal = normalize(normalMatrix * objectNormal);`)
          .replace('#include <project_vertex>', `#include <project_vertex>
            vMuscleView = -mvPosition.xyz;`);
        shader.fragmentShader = `uniform float uFiberStrength;
          uniform float uCavityStrength;
          uniform float uSelected;
          uniform float uHover;
          varying float vCavity;
          varying vec3 vMusclePosition;
          varying vec3 vMuscleNormal;
          varying vec3 vMuscleView;
          ${shader.fragmentShader}`.replace('#include <color_fragment>', `#include <color_fragment>
            float fiberPhase = ${fiberExpr} * 2200.0;
            float fiberAA = 1.0 - smoothstep(0.7, 2.2, fwidth(fiberPhase));
            float fibers = (0.5 + 0.5 * sin(fiberPhase)) * fiberAA;
            // 호버 프리뷰에서는 캐비티를 얕게 눌러 쇄골선 같은 어두운 줄이 생기지 않게 한다
            diffuseColor.rgb *= mix(1.0, clamp(vCavity, 0.2, 1.0), uCavityStrength * (1.0 - 0.6 * uHover));
            diffuseColor.rgb *= 1.0 - uFiberStrength * fibers;
            float mFresnel = pow(1.0 - abs(dot(normalize(vMuscleNormal), normalize(vMuscleView))), 2.2);
            float mCavity = clamp(1.0 - vCavity, 0.0, 1.0);
            // 호버: 선택보다 한 톤 맑고 연한 블러시 핑크
            vec3 blushMid = vec3(0.860, 0.400, 0.500);
            vec3 blushDeep = vec3(0.600, 0.320, 0.480);
            vec3 blushRim = vec3(0.960, 0.720, 0.820);
            vec3 blush = mix(blushMid, blushDeep, mCavity * 0.55);
            blush *= 1.0 - fibers * (0.05 + uFiberStrength * 0.30);
            blush = mix(blush, blushRim, mFresnel * 0.50);
            diffuseColor.rgb = mix(diffuseColor.rgb, blush, uHover * (1.0 - uSelected));
            // 선택: 코랄 로즈 미드톤 + 플럼-모브 캐비티 + 펄-로즈 림(핏빛·진적색 없이)
            vec3 roseMid = vec3(0.560, 0.092, 0.160);
            vec3 roseDeep = vec3(0.150, 0.042, 0.120);
            vec3 roseRim = vec3(0.900, 0.470, 0.610);
            vec3 sculpted = mix(roseMid, roseDeep, mCavity * (0.62 + uCavityStrength * 0.36));
            sculpted *= 1.0 - fibers * (0.18 + uFiberStrength * 0.55);
            sculpted = mix(sculpted, roseRim, mFresnel * 0.42);
            diffuseColor.rgb = mix(diffuseColor.rgb, sculpted, uSelected);`)
          .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
            roughnessFactor = clamp(roughnessFactor + fibers * uFiberStrength * 0.35, 0.25, 0.9);`);
      };
      mat.customProgramCacheKey = () => `soma-light-muscle-${id}-rose-v3`;
      const mesh = new THREE.Mesh(this.bodyEngine.muscleGeos[id], mat);
      mesh.userData.regionId = id;
      mesh.renderOrder = 1;
      this.muscleMats[id] = mat;
      this.muscleMeshes[id] = mesh;
      this.bodyGroup.add(mesh);
    }

    this.shellUniforms = {
      uWindowMix: { value: 0 },
      uWindowCenters: { value: [new THREE.Vector3(), new THREE.Vector3()] },
      uWindowRadii: { value: [new THREE.Vector3(1, 1, 1), new THREE.Vector3(1, 1, 1)] },
      uSkinOpacity: { value: 0.93 },
      uWindowOpacity: { value: 0.045 },
      uRimStrength: { value: 0.28 },
    };
    // 새틴 바탕은 넓게 빛을 받고, 그 위의 얇은 코팅만 선명하게 반사한다.
    this.skinMat = new THREE.MeshPhysicalMaterial({
      color: 0xe7e8ed,
      roughness: 0.52,
      metalness: 0,
      clearcoat: 0.78,
      clearcoatRoughness: 0.19, // 0.115는 팔·허벅지에 좁은 플라스틱 줄을 만들었다. 넓혀 유리-펄 광택으로.
      iridescence: 0.46,
      iridescenceIOR: 1.32,
      iridescenceThicknessMinimum: 180,
      iridescenceThicknessMaximum: 480,
      sheen: 0.16,
      sheenColor: new THREE.Color(0xeaf5ff),
      sheenRoughness: 0.34,
      envMapIntensity: 0.80,
      side: THREE.FrontSide,
      transparent: true,
      depthWrite: false,
    });
    this.skinMat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.shellUniforms);
      shader.vertexShader = `varying vec3 vShellPosition;
        varying vec3 vShellNormal;
        varying vec3 vShellView;
        varying float vShellBack;
        ${shader.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
          vShellPosition = transformed;
          vShellNormal = normalize(normalMatrix * objectNormal);
          vShellBack = normalize(mat3(modelMatrix) * objectNormal).z;`)
        .replace('#include <project_vertex>', `#include <project_vertex>
          vShellView = -mvPosition.xyz;`);
      shader.fragmentShader = `uniform float uWindowMix;
        uniform vec3 uWindowCenters[2];
        uniform vec3 uWindowRadii[2];
        uniform float uSkinOpacity;
        uniform float uWindowOpacity;
        uniform float uRimStrength;
        varying vec3 vShellPosition;
        varying vec3 vShellNormal;
        varying vec3 vShellView;
        varying float vShellBack;
        ${shader.fragmentShader}`.replace('#include <color_fragment>', `#include <color_fragment>
          float windowMask = 0.0;
          for (int i = 0; i < 2; i++) {
            vec3 delta = (vShellPosition - uWindowCenters[i]) / uWindowRadii[i];
            windowMask = max(windowMask, 1.0 - smoothstep(0.76, 1.18, length(delta)));
          }
          windowMask *= uWindowMix;
          vec3 shellN = normalize(vShellNormal);
          float shellFacing = max(0.0, 1.0 - abs(dot(shellN, normalize(vShellView))));
          float shellRim = pow(shellFacing, 3.0);
          diffuseColor.a = mix(uSkinOpacity, uWindowOpacity + shellRim * uRimStrength, windowMask);`)
        .replace('#include <opaque_fragment>', `
          // 히어로 흉상(hero-scene-soma.js)과 같은 밀크 화이트 오팔 펄. 시선·법선에 따라 아이스블루와 연라일락 사이를 오간다.
          // 오목부(허벅지 안쪽·서혜부·겨드랑이)에 마젠타가 고이지 않게 채도를 낮추고, 음영의 밝기는 그대로 따라가게 한다.
          float phase = dot(shellN.xy, vec2(0.75, 0.65)) + 1.6 * shellFacing;
          vec3 opalTint = mix(vec3(0.60, 0.80, 1.00), vec3(0.80, 0.76, 1.00), 0.5 + 0.5 * sin(phase * 2.4));
          float pFresnel = pow(shellFacing, 1.7);
          vec3 pearlTint = mix(vec3(0.94, 0.96, 1.00), opalTint, 0.50 + pFresnel * 0.50);
          float shellLuma = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722));
          pearlTint *= clamp(shellLuma * 1.10 + 0.14, 0.46, 1.02);
          // 후면은 펄을 덜 섞어 등·둔부 굴곡의 음영이 하얗게 날아가지 않게 한다
          float backFacing = smoothstep(0.15, -0.65, vShellBack);
          float pearl = (0.16 + pFresnel * 0.56) * mix(1.0, 0.66, backFacing) * (1.0 - windowMask);
          outgoingLight = mix(outgoingLight, pearlTint, pearl);
          // 근육 창 테두리: 로즈 근육과 어울리는 연한 로즈-라일락 림
          outgoingLight = mix(outgoingLight, vec3(0.700, 0.420, 0.640), clamp(shellRim * uRimStrength * windowMask * 2.2, 0.0, 0.6));
          #include <opaque_fragment>`);
    };
    this.skinMat.customProgramCacheKey = () => 'soma-opal-pearl-shell-v4';

    this.skinDepthMesh = new THREE.Mesh(this.bodyEngine.skinGeo, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true }));
    this.skinDepthMesh.renderOrder = 2;
    this.bodyGroup.add(this.skinDepthMesh);
    this.skinMesh = new THREE.Mesh(this.bodyEngine.skinGeo, this.skinMat);
    this.skinMesh.renderOrder = 3;
    this.bodyGroup.add(this.skinMesh);
    this.scene.add(this.bodyGroup);
  }

  _initEnvironment() {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    return new Promise((resolve) => {
      let settled = false;
      const done = (tex) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.scene.environment = tex;
        this.scene.environmentIntensity = 0.80;
        pmrem.dispose();
        resolve();
      };
      const fallback = () => {
        if (!settled) done(pmrem.fromScene(new RoomEnvironment(), 0.04).texture);
      };
      const timer = setTimeout(fallback, 2500);
      new HDRLoader().load(
        this.envUrl,
        (hdr) => {
          if (settled) { hdr.dispose(); return; }
          const rt = pmrem.fromEquirectangular(hdr);
          hdr.dispose();
          done(rt.texture);
        },
        undefined,
        fallback,
      );
    });
  }

  _ndc(e) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
  }

  /** 카메라를 마주 보는 근육 면만 집는다(뒷면을 뚫고 반대쪽 근육이 잡히지 않게). */
  _pickRegion(e) {
    this._raycaster.setFromCamera(this._ndc(e), this.camera);
    const hits = this._raycaster.intersectObjects(Object.values(this.muscleMeshes), false);
    const dir = this._raycaster.ray.direction;
    for (const hit of hits) {
      if (!hit.face) continue;
      const n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
      if (n.dot(dir) < 0) return hit.object.userData.regionId || null;
    }
    return null;
  }

  _bindEvents() {
    this._resizeObserver = new ResizeObserver(() => this.resize());
    this._resizeObserver.observe(this.container);
    if (this.toolbar) this._resizeObserver.observe(this.toolbar);

    const dom = this.renderer.domElement;
    this._onPointerDown = (e) => {
      this._pressed = true;
      this._pointerDown = e.button === 0 && e.isPrimary ? { x: e.clientX, y: e.clientY } : null;
    };
    this._onPointerUp = (e) => {
      this._pressed = false;
      const down = this._pointerDown;
      this._pointerDown = null;
      const moved = down ? Math.hypot(e.clientX - down.x, e.clientY - down.y) : Infinity;
      if (moved <= 6 && this.onMuscleSelect) {
        const id = this._pickRegion(e);
        if (id) { this.onMuscleSelect(id); return; }
      }
      // 드래그가 끝나면 몸이 돌아가 있으므로 지금 포인터 아래를 다시 집어 잔상을 없앤다.
      if (e.pointerType !== 'touch') this._syncPointerHover(e);
    };
    this._onPointerMove = (e) => {
      const down = this._pointerDown;
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) {
        // 드래그 시작: 호버 프리뷰와 손가락 커서를 내린다
        this._pointerDown = null;
        this._setMeshCursor(false);
        this.setHoveredRegion(null);
      }
      if (e.buttons || e.pointerType === 'touch') return;
      this._syncPointerHover(e);
    };
    this._onPointerCancel = () => {
      this._pressed = false;
      this._pointerDown = null;
      this._setMeshCursor(false);
    };
    this._onPointerLeave = () => {
      this._setMeshCursor(false);
      this.setHoveredRegion(null);
    };
    dom.addEventListener('pointerdown', this._onPointerDown);
    dom.addEventListener('pointerup', this._onPointerUp);
    dom.addEventListener('pointermove', this._onPointerMove);
    dom.addEventListener('pointercancel', this._onPointerCancel);
    dom.addEventListener('pointerleave', this._onPointerLeave);

    this._onVisibility = () => (document.hidden ? this.stop() : this.start());
    document.addEventListener('visibilitychange', this._onVisibility);
    this._onMotionChange = () => {
      this.controls.enableDamping = !this.reducedMotion;
      this.bgUniforms.uReducedMotion.value = this.reducedMotion ? 1 : 0;
      if (this.reducedMotion) {
        this.camTween?.progress(1);
        this.setDrawerOffset(this.stageMode === 'focus', true);
      }
    };
    this.motionQuery.addEventListener('change', this._onMotionChange);
  }

  /** 포인터 아래 근육으로 커서와 호버 프리뷰를 맞춘다. 이미 선택된 부위는 다시 눌러도 바뀌지 않으므로 손가락 커서를 주지 않는다. */
  _syncPointerHover(e) {
    const id = this._pickRegion(e);
    // 선택된 부위를 다시 누르면 전신으로 돌아가므로 그 위에서도 손가락 커서를 준다.
    this._setMeshCursor(!!id);
    if (this.stageMode === 'explore') this.setHoveredRegion(id);
  }

  /** OrbitControls(0.187)가 캔버스 style.cursor를 직접 쓰므로 CSS 대신 인라인으로 맞춘다. 누르고 있는 동안은 grabbing을 그대로 둔다. */
  _setMeshCursor(on) {
    const dom = this.renderer.domElement;
    dom.classList.toggle('is-muscle-hover', on);
    if (!this._pressed) dom.style.cursor = on ? 'pointer' : 'grab';
  }

  setDrawerOffset(open, immediate = false) {
    gsap.killTweensOf(this._drawerMix);
    const value = open ? 1 : 0;
    if (immediate || this.reducedMotion || this._drawerMix.value === value) {
      this._drawerMix.value = value;
      this._applyViewOffset();
      return;
    }
    gsap.to(this._drawerMix, {
      value, duration: CAMERA_DURATION, ease: 'power3.inOut',
      onUpdate: () => this._applyViewOffset(),
    });
  }

  _applyViewOffset() {
    const { w, h } = this._viewport;
    const x = (w - this._drawerFrame.w) * this._drawerMix.value * 0.5;
    const fullBodyInset = w <= 800 ? Math.min(55, h * 0.075) : 0;
    const drawerInset = Math.max(fullBodyInset, (h - this._drawerFrame.h) * 0.5) + this._safeCenterShift();
    const y = THREE.MathUtils.lerp(fullBodyInset, drawerInset, this._drawerMix.value);
    if (x || y) {
      this.camera.setViewOffset(w, h, x, y, w, h);
    } else {
      this.camera.clearViewOffset();
    }
  }

  /** 데스크톱 확대 시 캔버스 중심과 가시 영역(헤더 아래~하단 조작부 위) 중심의 차이(px). 양수면 피사체를 위로 올린다. */
  _safeCenterShift() {
    if (this._viewport.w <= 800) return 0;
    const rect = this.container.getBoundingClientRect();
    if (!rect.height) return 0;
    const top = Math.max(rect.top, SAFE_TOP);
    const bottom = Math.min(rect.bottom, window.innerHeight - SAFE_BOTTOM);
    if (bottom <= top) return 0;
    return (rect.top + rect.bottom) / 2 - (top + bottom) / 2;
  }

  /** 가시 영역 안에서 쓸 수 있는 세로·가로 비율(뷰포트 대비). */
  _safeFrameFraction() {
    const { w, h } = this._viewport;
    if (w <= 800) return { fy: Math.min(1, this._drawerFrame.h / h), fx: 1 };
    const rect = this.container.getBoundingClientRect();
    const top = Math.max(rect.top, SAFE_TOP);
    const bottom = Math.min(rect.bottom, window.innerHeight - SAFE_BOTTOM);
    return { fy: Math.max(0.3, (bottom - top) / h), fx: Math.max(0.3, (this._drawerFrame.w - 48) / w) };
  }

  /**
   * 부위별 중근접 프레이밍. 근육 경계 상자로 타깃과 거리를 정하고, 프로필 배율(2.0~2.5배)을 쓰되
   * 근육이 가시 영역의 FOCUS_MAX_FILL을 넘지 않게 거리를 늘린다.
   */
  _focusFraming(regionId, region) {
    const profile = FOCUS_PROFILE[regionId] || { zoom: 2.2 };
    const { azimuthDeg, polarDeg } = region.camAngles;
    const { degToRad } = THREE.MathUtils;
    const geo = this.bodyEngine.muscleGeos[regionId];
    if (!geo.boundingBox) geo.computeBoundingBox();
    const box = geo.boundingBox.clone();
    const target = new THREE.Vector3();
    const size = new THREE.Vector3();
    const camSideX = Math.sin(degToRad(azimuthDeg));
    const win = this.bodyEngine.muscles[regionId]?.windows;
    if (profile.side && win) {
      // 카메라가 보는 쪽 팔의 근육 상자(창 여유분 제외)를 겨냥한다
      const w = win[camSideX >= 0 ? 1 : 0];
      const pad = new THREE.Vector3(0.045, 0.035, 0.09);
      target.copy(w.center);
      size.copy(w.radius).sub(pad).multiplyScalar(2).max(new THREE.Vector3(0.06, 0.08, 0.06));
      target.z *= 0.85;
    } else {
      box.getCenter(target);
      box.getSize(size);
      target.x = 0; // 좌우 대칭 부위는 몸 중심선에 맞춘다
      target.z *= 0.5;
    }
    const tanHalf = Math.tan(degToRad(this.camera.fov) / 2);
    const { fy, fx } = this._safeFrameFraction();
    // 카메라 방위에서 보이는 가로 폭(정면이면 x, 옆이면 z가 크게 보인다)
    const az = degToRad(azimuthDeg);
    const horiz = Math.abs(size.x * Math.cos(az)) + Math.abs(size.z * Math.sin(az));
    const fitV = size.y / (FOCUS_MAX_FILL * fy * 2 * tanHalf);
    const fitH = horiz / (FOCUS_MAX_FILL * fx * 2 * tanHalf * this.camera.aspect);
    const distance = Math.max(this._fullBodyDistance() / profile.zoom, fitV, fitH, this.controls.minDistance * 1.2);
    const pos = new THREE.Vector3().setFromSphericalCoords(distance, degToRad(polarDeg), az).add(target);
    return { target, pos, distance };
  }

  resize() {
    const { w, h } = this._size();
    const sizeChanged = w !== this._viewport.w || h !== this._viewport.h;
    const previousDistance = this._fullBodyDistance();
    this._viewport = { w, h };
    this._drawerFrame = { w, h };
    if (this.drawer?.offsetWidth) {
      // 데스크톱에서는 드로어 왼쪽, 모바일에서는 드로어 위쪽을 사용한다.
      const { offsetTop, offsetLeft, offsetWidth } = this.drawer;
      if (offsetWidth > w * 0.55 && offsetTop > h * 0.25) {
        const toolsTop = this.toolbar?.offsetHeight ? this.toolbar.offsetTop : offsetTop - 120;
        this._drawerFrame.h = Math.max(h * 0.3, Math.min(offsetTop, toolsTop));
      } else if (offsetLeft > w * 0.25) {
        this._drawerFrame.w = offsetLeft;
      }
    }
    this.camera.aspect = w / Math.max(1, h);
    const distance = this._fullBodyDistance();
    this.controls.maxDistance = Math.max(4.6, distance * 1.12);
    if (sizeChanged && distance !== previousDistance) {
      this.camera.position.sub(this.controls.target).multiplyScalar(distance / previousDistance).add(this.controls.target);
    }
    this._applyViewOffset();
    if (sizeChanged) this.renderer.setSize(w, h);
  }

  _moveCamera(pos, target, immediate = false) {
    this.camTween?.kill();
    this.camTween = null;
    const startPos = this.camera.position.clone();
    const startTarget = this.controls.target.clone();
    this.controls.enableDamping = false;
    this.controls.update();
    this.controls.enableDamping = !this.reducedMotion;
    if (immediate || this.reducedMotion) {
      this.camera.position.copy(pos);
      this.controls.target.copy(target);
      this.controls.update();
      return;
    }
    this.camera.position.copy(startPos);
    const start = new THREE.Spherical().setFromVector3(startPos.sub(startTarget));
    const end = new THREE.Spherical().setFromVector3(pos.clone().sub(target));
    const distance = this._fullBodyDistance();
    // 앞·뒤 전환에서 카메라가 몸 안으로 직진하지 않도록 피사체를 중심으로 선회한다.
    const { euclideanModulo, lerp } = THREE.MathUtils;
    const turn = euclideanModulo(end.theta - start.theta + Math.PI, 2 * Math.PI) - Math.PI;
    const progress = { value: 0 };
    this.camTween = gsap.to(progress, {
      value: 1,
      duration: CAMERA_DURATION,
      ease: 'power3.inOut',
      onUpdate: () => {
        const t = progress.value;
        this.controls.target.lerpVectors(startTarget, target, t);
        // 크게 도는 전환(앞 → 뒤)에서는 중간에 살짝 물러나 몸을 스치지 않고 공간감 있게 돈다
        const lift = 1 + 0.22 * Math.sin(Math.PI * t) * Math.min(1, Math.abs(turn) / Math.PI);
        const radius = lerp(start.radius, end.radius, t) * lift * this._fullBodyDistance() / distance;
        this.camera.position
          .setFromSphericalCoords(radius, lerp(start.phi, end.phi, t), start.theta + t * turn)
          .add(this.controls.target);
        this.controls.update();
      },
      onComplete: () => { this.camTween = null; },
    });
  }

  _updateHighlights(duration = 0.28) {
    const isFocus = this.stageMode === 'focus' && !!this.activeRegionId;
    const dur = this.reducedMotion ? 0 : duration;
    for (const id of REGION_IDS) {
      const mat = this.muscleMats[id];
      const selected = isFocus && id === this.activeRegionId;
      const hovered = !isFocus && id === this.hoveredRegionId;
      const col = selected ? COLOR_SELECTED : hovered ? COLOR_HOVER : isFocus ? COLOR_MUSCLE_MUTED : COLOR_MUSCLE;
      const emissive = selected ? EMISSIVE_SELECTED : hovered ? EMISSIVE_HOVER : EMISSIVE_OFF;
      const emissiveIntensity = selected ? 0.08 : hovered ? 0.12 : 0;
      const selVal = selected ? 1.0 : 0.0;
      const hovVal = hovered ? 1.0 : 0.0;
      const { selectedUniform, hoverUniform } = mat.userData;
      if (dur === 0) {
        gsap.killTweensOf([mat.color, mat.emissive, mat, selectedUniform, hoverUniform]);
        mat.color.copy(col);
        mat.emissive.copy(emissive);
        mat.emissiveIntensity = emissiveIntensity;
        selectedUniform.value = selVal;
        hoverUniform.value = hovVal;
      } else {
        gsap.to(mat.color, { r: col.r, g: col.g, b: col.b, duration: dur, ease: 'power2.out', overwrite: 'auto' });
        gsap.to(mat.emissive, { r: emissive.r, g: emissive.g, b: emissive.b, duration: dur, ease: 'power2.out', overwrite: 'auto' });
        gsap.to(mat, { emissiveIntensity, duration: dur, ease: 'power2.out', overwrite: 'auto' });
        gsap.to(selectedUniform, { value: selVal, duration: dur, ease: 'power2.out', overwrite: 'auto' });
        gsap.to(hoverUniform, { value: hovVal, duration: dur, ease: 'power2.out', overwrite: 'auto' });
      }
    }
    const regionId = isFocus ? this.activeRegionId : this.hoveredRegionId;
    const muscle = this.bodyEngine.muscles[regionId];
    if (muscle) {
      this.shellUniforms.uWindowCenters.value = muscle.windows.map((w) => w.center);
      this.shellUniforms.uWindowRadii.value = muscle.windows.map((w) => w.radius);
    }
    const mix = muscle ? 1 : 0;
    const skinOp = isFocus ? 0.88 : 0.94;
    const bgMix = isFocus ? 1 : 0;
    if (dur === 0) {
      gsap.killTweensOf([this.shellUniforms.uWindowMix, this.shellUniforms.uSkinOpacity, this.bgUniforms.uFocusMix]);
      this.shellUniforms.uWindowMix.value = mix;
      this.shellUniforms.uSkinOpacity.value = skinOp;
      this.bgUniforms.uFocusMix.value = bgMix;
    } else {
      gsap.to(this.shellUniforms.uWindowMix, { value: mix, duration: dur, overwrite: true });
      gsap.to(this.shellUniforms.uSkinOpacity, { value: skinOp, duration: dur, overwrite: 'auto' });
      gsap.to(this.bgUniforms.uFocusMix, { value: bgMix, duration: 0.45, overwrite: 'auto' });
    }
  }

  /** 근육량 0~1. 모프는 bodyEngine.updateShape가, 부피·결·음영은 여기서 바꾼다. */
  setMuscleAmount(amount) {
    const m = THREE.MathUtils.clamp(Number(amount) || 0, 0, 1);
    this.muscleAmount = m;
    this.muscleUniforms.uBulk.value = THREE.MathUtils.lerp(-0.0035, 0.0065, m);
    this.muscleUniforms.uFiberStrength.value = THREE.MathUtils.lerp(0.03, 0.16, m);
    this.muscleUniforms.uCavityStrength.value = THREE.MathUtils.lerp(0.3, 0.82, m);
    // 근육이 많을수록 선택 창 둘레 림을 조금 더 세워 굴곡이 보이게 한다
    this.shellUniforms.uRimStrength.value = THREE.MathUtils.lerp(0.2, 0.36, m);
    this.skinMat.sheen = THREE.MathUtils.lerp(0.10, 0.24, m);
    this._updateContactShadows();
  }

  /** 근육량 슬라이더를 움직이는 동안 외피를 잠깐 옅게 해 근육 부피 변화를 보여 준다. */
  setXrayPreview(on) {
    const opacity = this.shellUniforms.uSkinOpacity;
    const value = on ? 0.62 : this.stageMode === 'focus' ? 0.88 : 0.94;
    if (this.reducedMotion) {
      gsap.killTweensOf(opacity);
      opacity.value = value;
    } else {
      gsap.to(opacity, { value, duration: on ? 0.2 : 0.6, overwrite: true });
    }
  }

  _fullBodyDistance() {
    const H = this.bodyEngine.lastHeightM || 1.72;
    const bounds = this.bodyEngine.skinGeo.boundingBox;
    const width = bounds ? bounds.max.x - bounds.min.x : H * 0.65;
    const fov = THREE.MathUtils.degToRad(this.camera.fov);
    const heightMargin = this._viewport.w <= 800 ? 1.40 : 1.30;
    const frustumHeight = Math.max(H * heightMargin, width * 1.14 / this.camera.aspect);
    return frustumHeight / (2 * Math.tan(fov / 2));
  }

  goToExplore(immediate = false) {
    this.stageMode = 'explore';
    this.activeRegionId = null;
    this.hoveredRegionId = null;
    this.setDrawerOffset(false, immediate);
    this.isFlippedBack = false;
    this._updateHighlights(HIGHLIGHT_FOCUS_DURATION);
    const H = this.bodyEngine.lastHeightM || 1.72;
    const dist = this._fullBodyDistance();
    this.controls.maxDistance = Math.max(4.6, dist * 1.12);
    const target = new THREE.Vector3(0, H * 0.48, 0);
    const pos = new THREE.Vector3(0.14, H * 0.54, dist);
    this._moveCamera(pos, target, immediate);
  }

  focusRegion(regionId, immediate = false) {
    const region = MUSCLE_BY_ID[regionId];
    if (!region || this.activeRegionId === regionId) return;
    this.stageMode = 'focus';
    this.activeRegionId = regionId;
    this.hoveredRegionId = null;
    this._setMeshCursor(false);
    this.resize();
    this.setDrawerOffset(true, immediate);
    this._updateHighlights(HIGHLIGHT_FOCUS_DURATION);

    const { target, pos } = this._focusFraming(regionId, region);
    this.isFlippedBack = Math.abs(region.camAngles.azimuthDeg) > 90;
    this._moveCamera(pos, target, immediate);
  }

  flipView() {
    const t = this.controls.target.clone();
    const off = this.camera.position.clone().sub(t);
    off.x = -off.x;
    off.z = -off.z;
    this.isFlippedBack = off.z < 0;
    this._moveCamera(t.clone().add(off), t);
  }

  /**
   * 3D 메쉬·핫스팟·하단 부위 버튼이 같은 프리뷰를 쓴다. 부위를 고른 상태(focus)에서는 프리뷰를 띄우지 않는다.
   * @param {string|null} regionId
   */
  setHoveredRegion(regionId) {
    if (this.stageMode !== 'explore' || !MUSCLE_BY_ID[regionId]) regionId = null;
    if (this.hoveredRegionId === regionId) return;
    this.hoveredRegionId = regionId;
    this._updateHighlights();
  }

  /**
   * 10부위 핫스팟을 화면 좌표로 바꾼다. visible=false면 카메라 반대쪽(또는 화면 밖)이라 누를 수 없게 해야 한다.
   * 판정 1: 표면 법선 · (핫스팟→카메라) > HOTSPOT_MIN_DOT
   * 판정 2: 부위 facing이 front면 카메라가 몸 앞쪽(z>0), back이면 뒤쪽(z<0)에 있어야 한다.
   */
  projectHotspots() {
    const hotspots = this.bodyEngine.getHotspotPositions();
    const { w, h } = this._viewport;
    const frame = this.stageMode === 'focus' ? this._drawerFrame : this._viewport;
    const cam = this.camera.position;
    const camSide = cam.z - this.controls.target.z;
    const out = [];
    for (const region of MUSCLE_REGIONS) {
      const item = hotspots[region.id];
      if (!item) continue;
      const toCam = cam.clone().sub(item.pos).normalize();
      const facingDot = item.normal.dot(toCam);
      const sideOk = region.facing === 'front' ? camSide > 0.05
        : region.facing === 'back' ? camSide < -0.05
        : true;
      const p = item.pos.clone().project(this.camera);
      const x = (p.x * 0.5 + 0.5) * w;
      const y = (-p.y * 0.5 + 0.5) * h;
      const onScreen = p.z < 1 && x >= 20 && x <= frame.w - 20 && y >= 20 && y <= Math.min(frame.h - 16, h - 84);
      out.push({
        id: region.id,
        x: Math.round(x * 10) / 10,
        y: Math.round(y * 10) / 10,
        facingDot,
        visible: onScreen && sideOk && facingDot > HOTSPOT_MIN_DOT,
      });
    }
    return out;
  }

  start() {
    if (this._running) return;
    this._running = true;
    const loop = () => {
      if (!this._running) return;
      this._raf = requestAnimationFrame(loop);
      const sec = (performance.now() - this._t0) / 1000;
      this.bgUniforms.uTime.value = sec;
      this.controls.update();
      const isBack = this.camera.position.z < this.controls.target.z;
      if (!this.camTween && this.isFlippedBack !== isBack) {
        this.isFlippedBack = isBack;
        this.onOrientation?.();
      }
      this.renderer.render(this.scene, this.camera);
      this.onFrame?.(sec);
    };
    loop();
  }

  stop() {
    this._running = false;
    cancelAnimationFrame(this._raf);
  }

  dispose() {
    this.stop();
    this._resizeObserver?.disconnect();
    document.removeEventListener('visibilitychange', this._onVisibility);
    this.motionQuery.removeEventListener('change', this._onMotionChange);
    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this._onPointerDown);
    dom.removeEventListener('pointerup', this._onPointerUp);
    dom.removeEventListener('pointermove', this._onPointerMove);
    dom.removeEventListener('pointercancel', this._onPointerCancel);
    dom.removeEventListener('pointerleave', this._onPointerLeave);
    this.camTween?.kill();
    gsap.killTweensOf(this._drawerMix);
    this.controls.dispose();
    this.shadowTexture.dispose();
    this.renderer.dispose();
    dom.remove();
  }
}
