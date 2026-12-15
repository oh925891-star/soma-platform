// scene-stage-dark.js — 운동 탭 3D 근육 탐색용 다크 스튜디오.
// 원본: DSD2-12.13/1202/src/scene-stage.js. 바뀐 점
//  - 밝은 파스텔 돔 → 다크 아키텍처 스튜디오(가장자리 #14171D, 가운데 스포트라이트 #1B1F27) + 키 1 + 림 3.
//  - 외피: 새틴 차콜-진주 톤. 선택 부위 근육만 #6EA0FF로 발광, 나머지 근육은 어둡게 가라앉힌다.
//  - 근육량(0~1): 모프 외에 셰이더로 근육 부피(법선 방향 팽창)·근섬유·캐비티 음영을 함께 바꾼다.
//  - 핫스팟: 표면 법선과 카메라 방향의 내적 + 부위의 앞/뒷면 정보로 카메라 반대쪽 핫스팟을 숨긴다.
//  - 인트로·스캔 연출 제거, 환경맵(studio.hdr)은 한 번만 읽는다.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import gsap from 'gsap';
import { REGION_IDS } from './body-engine.js';
import { MUSCLE_BY_ID, MUSCLE_REGIONS } from './muscle-data-platform.js';

const COLOR_MUSCLE = new THREE.Color(0x8a5a52);
const COLOR_MUSCLE_MUTED = new THREE.Color(0x3b3436);
const COLOR_SELECTED = new THREE.Color(0x2e6bf0);
const EMISSIVE_SELECTED = new THREE.Color(0x6ea0ff);
const EMISSIVE_OFF = new THREE.Color(0x000000);
const HOTSPOT_MIN_DOT = 0.12; // 이보다 카메라를 덜 마주 보면(옆으로 돌아간 면 포함) 숨긴다

export class DarkStudioStage {
  /**
   * @param {HTMLElement} container 캔버스를 넣을 상자(크기는 CSS가 정한다)
   * @param {import('./body-engine.js').ParametricBodyEngine} bodyEngine
   */
  constructor(container, bodyEngine, { reducedMotion = false, onMuscleSelect = null, onFrame = null, envUrl = 'assets/dsd2/env/studio.hdr' } = {}) {
    this.container = container;
    this.bodyEngine = bodyEngine;
    this.reducedMotion = reducedMotion;
    this.onMuscleSelect = onMuscleSelect;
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

    this._initRenderer();
    this._initLights();
    this._initBackdrop();
    this._initMannequin();
    this.envReady = this._initEnvironment();
    this._bindEvents();
  }

  _size() {
    return {
      w: this.container.clientWidth || 768,
      h: this.container.clientHeight || 640,
    };
  }

  _initRenderer() {
    const { w, h } = this._size();
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(30, w / h, 0.05, 60);
    // WebGL을 못 쓰면 여기서 예외가 난다. workout.js가 받아서 10부위 목록으로 넘어간다.
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(0x14171d, 1);
    this.renderer.domElement.setAttribute('aria-hidden', 'true');
    this.container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false;
    this.controls.rotateSpeed = 0.8;
    this.controls.zoomSpeed = 0.85;
    this.controls.minDistance = 0.7;
    this.controls.maxDistance = 4.6;
    this.controls.minPolarAngle = Math.PI * 0.12;
    this.controls.maxPolarAngle = Math.PI * 0.86;
    this.controls.addEventListener('start', () => {
      this.camTween?.kill();
      this.camTween = null;
    });
  }

  _initLights() {
    // 약한 반구광 + 따뜻한 키 + 차가운 림 3개. 다크 배경에서 외피 윤곽이 끊기지 않게 림을 세 방향에서 준다.
    this.scene.add(new THREE.HemisphereLight(0xc9d6ff, 0x0b0d11, 0.35));
    const key = new THREE.DirectionalLight(0xfff4e8, 1.6);
    key.position.set(1.8, 3.6, 2.8);
    this.scene.add(key);
    const rims = [
      { color: 0x6ea0ff, intensity: 1.25, pos: [-2.6, 2.2, -2.4] },
      { color: 0xd8e2ff, intensity: 0.9, pos: [2.7, 2.0, -2.2] },
      { color: 0x9fb8ff, intensity: 0.55, pos: [0, 3.4, -3.0] },
    ];
    for (const r of rims) {
      const light = new THREE.DirectionalLight(r.color, r.intensity);
      light.position.set(...r.pos);
      this.scene.add(light);
    }
  }

  _initBackdrop() {
    // 가운데가 밝은 스포트라이트 돔. 눈에 띄는 노이즈·움직임 없이 그라데이션만 쓴다.
    this.bgUniforms = { uFocusMix: { value: 0 } };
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
          uniform float uFocusMix;
          void main() {
            vec3 d = normalize(vDir);
            vec3 edge = vec3(0.078, 0.090, 0.114);   // #14171D
            vec3 center = vec3(0.106, 0.122, 0.153); // #1B1F27
            float horizon = 1.0 - abs(d.y);
            float spot = smoothstep(0.15, 1.0, horizon) * (0.75 + 0.25 * smoothstep(-1.0, 1.0, -d.z));
            vec3 col = mix(edge, center, spot);
            col = mix(col, col * 0.86, uFocusMix);
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      }),
    );
    bg.renderOrder = -10;
    this.scene.add(bg);

    // 바닥: 어두운 원판 + 코발트 고리 + 부드러운 그림자
    this.podium = new THREE.Group();
    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(0.46, 0.49, 0.02, 72),
      new THREE.MeshStandardMaterial({ color: 0x1e222a, roughness: 0.42, metalness: 0.15 }),
    );
    disc.position.y = -0.011;
    this.podium.add(disc);
    const ringGeo = new THREE.RingGeometry(0.455, 0.47, 72);
    ringGeo.rotateX(-Math.PI / 2);
    this.ringMat = new THREE.MeshBasicMaterial({ color: 0x6ea0ff, transparent: true, opacity: 0.32, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(ringGeo, this.ringMat);
    ring.position.y = 0.0005;
    this.podium.add(ring);

    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(128, 128, 10, 128, 128, 126);
    grad.addColorStop(0, 'rgba(0,0,0,0.55)');
    grad.addColorStop(0.6, 'rgba(0,0,0,0.18)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 256);
    const shadowGeo = new THREE.PlaneGeometry(1.6, 1.6);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadow = new THREE.Mesh(shadowGeo, new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
    shadow.position.y = -0.024;
    this.podium.add(shadow);
    this.scene.add(this.podium);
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
      const mat = new THREE.MeshStandardMaterial({
        color: COLOR_MUSCLE.clone(),
        emissive: EMISSIVE_OFF.clone(),
        emissiveIntensity: 0,
        roughness: 0.66,
        metalness: 0,
        envMapIntensity: 0.4,
      });
      const fiberSlope = { chest: -0.34, back: 0.55, abs: 0.08, glutes: -0.6 }[id];
      const fiberExpr = fiberSlope === undefined
        ? '(abs(vMusclePosition.x) + vMusclePosition.z * 0.55 + 0.006 * sin(vMusclePosition.y * 18.0))'
        : `(vMusclePosition.y + abs(vMusclePosition.x) * ${fiberSlope.toFixed(2)} + 0.008 * sin(abs(vMusclePosition.x) * 22.0))`;
      mat.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, this.muscleUniforms);
        shader.vertexShader = `attribute float aCavity;
          uniform float uBulk;
          varying float vCavity;
          varying vec3 vMusclePosition;
          ${shader.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
            // 근육량: 캐비티가 얕은(볼록한) 곳일수록 법선 방향으로 더 부푼다
            transformed += normalize(objectNormal) * uBulk * (0.35 + 0.65 * aCavity);
            vCavity = aCavity;
            vMusclePosition = transformed;`);
        shader.fragmentShader = `uniform float uFiberStrength;
          uniform float uCavityStrength;
          varying float vCavity;
          varying vec3 vMusclePosition;
          ${shader.fragmentShader}`.replace('#include <color_fragment>', `#include <color_fragment>
            float fiberPhase = ${fiberExpr} * 2200.0;
            float fiberAA = 1.0 - smoothstep(0.7, 2.2, fwidth(fiberPhase));
            float fibers = (0.5 + 0.5 * sin(fiberPhase)) * fiberAA;
            diffuseColor.rgb *= mix(1.0, clamp(vCavity, 0.2, 1.0), uCavityStrength);
            diffuseColor.rgb *= 1.0 - uFiberStrength * fibers;`)
          .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
            roughnessFactor = clamp(roughnessFactor + fibers * uFiberStrength * 0.35, 0.25, 0.9);`);
      };
      mat.customProgramCacheKey = () => `baro-dark-muscle-${id}-v1`;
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
      uSkinOpacity: { value: 0.94 },
      uWindowOpacity: { value: 0.1 },
      uRimStrength: { value: 0.35 },
    };
    // 새틴 차콜-진주: 어두운 바탕색 + 밝은 쉰(sheen)으로 굴곡이 빛을 받게 한다.
    this.skinMat = new THREE.MeshPhysicalMaterial({
      color: 0x353a44,
      roughness: 0.46,
      metalness: 0.05,
      clearcoat: 0.35,
      clearcoatRoughness: 0.38,
      sheen: 0.5,
      sheenColor: new THREE.Color(0xe7ecf7),
      sheenRoughness: 0.42,
      envMapIntensity: 0.9,
      side: THREE.FrontSide,
      transparent: true,
      depthWrite: false,
    });
    this.skinMat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.shellUniforms);
      shader.vertexShader = `varying vec3 vShellPosition;
        varying vec3 vShellNormal;
        varying vec3 vShellView;
        ${shader.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
          vShellPosition = transformed;
          vShellNormal = normalize(normalMatrix * objectNormal);`)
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
        ${shader.fragmentShader}`.replace('#include <color_fragment>', `#include <color_fragment>
          float windowMask = 0.0;
          for (int i = 0; i < 2; i++) {
            vec3 delta = (vShellPosition - uWindowCenters[i]) / uWindowRadii[i];
            windowMask = max(windowMask, 1.0 - smoothstep(0.72, 1.18, length(delta)));
          }
          windowMask *= uWindowMix;
          float shellRim = pow(1.0 - abs(dot(normalize(vShellNormal), normalize(vShellView))), 3.0);
          diffuseColor.a = mix(uSkinOpacity, uWindowOpacity + shellRim * uRimStrength, windowMask);`)
        .replace('#include <opaque_fragment>', `
          outgoingLight += vec3(0.43, 0.63, 1.0) * shellRim * uRimStrength * windowMask;
          #include <opaque_fragment>`);
    };
    this.skinMat.customProgramCacheKey = () => 'baro-dark-satin-shell-v1';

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
        this.scene.environmentIntensity = 0.55;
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

    const dom = this.renderer.domElement;
    this._onPointerDown = (e) => { this._pointerDown = { x: e.clientX, y: e.clientY }; };
    this._onPointerUp = (e) => {
      if (!this._pointerDown || !this.onMuscleSelect) return;
      const moved = Math.hypot(e.clientX - this._pointerDown.x, e.clientY - this._pointerDown.y);
      this._pointerDown = null;
      if (moved > 6) return;
      const id = this._pickRegion(e);
      if (id) this.onMuscleSelect(id);
    };
    this._onPointerMove = (e) => {
      if (this.stageMode !== 'explore' || e.buttons) return;
      this.setHoveredRegion(this._pickRegion(e));
    };
    this._onPointerLeave = () => this.setHoveredRegion(null);
    dom.addEventListener('pointerdown', this._onPointerDown);
    dom.addEventListener('pointerup', this._onPointerUp);
    dom.addEventListener('pointermove', this._onPointerMove);
    dom.addEventListener('pointerleave', this._onPointerLeave);

    this._onVisibility = () => (document.hidden ? this.stop() : this.start());
    document.addEventListener('visibilitychange', this._onVisibility);
  }

  resize() {
    const { w, h } = this._size();
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  _moveCamera(pos, target, duration = 0.9, immediate = false) {
    this.camTween?.kill();
    this.camTween = null;
    if (immediate || this.reducedMotion) {
      this.camera.position.copy(pos);
      this.controls.target.copy(target);
      const damping = this.controls.enableDamping;
      this.controls.enableDamping = false;
      this.controls.update();
      this.controls.enableDamping = damping;
      return;
    }
    const s = {
      px: this.camera.position.x, py: this.camera.position.y, pz: this.camera.position.z,
      tx: this.controls.target.x, ty: this.controls.target.y, tz: this.controls.target.z,
    };
    this.camTween = gsap.to(s, {
      px: pos.x, py: pos.y, pz: pos.z, tx: target.x, ty: target.y, tz: target.z,
      duration,
      ease: 'power3.inOut',
      onUpdate: () => {
        this.camera.position.set(s.px, s.py, s.pz);
        this.controls.target.set(s.tx, s.ty, s.tz);
      },
      onComplete: () => { this.camTween = null; },
    });
  }

  _updateHighlights() {
    const isFocus = this.stageMode === 'focus' && !!this.activeRegionId;
    const dur = this.reducedMotion ? 0 : 0.35;
    for (const id of REGION_IDS) {
      const mat = this.muscleMats[id];
      const selected = isFocus && id === this.activeRegionId;
      const hovered = !isFocus && id === this.hoveredRegionId;
      const col = selected ? COLOR_SELECTED : isFocus ? COLOR_MUSCLE_MUTED : COLOR_MUSCLE;
      const emissive = selected || hovered ? EMISSIVE_SELECTED : EMISSIVE_OFF;
      const emissiveIntensity = selected ? 0.42 : hovered ? 0.22 : 0;
      if (dur === 0) {
        mat.color.copy(col);
        mat.emissive.copy(emissive);
        mat.emissiveIntensity = emissiveIntensity;
      } else {
        gsap.to(mat.color, { r: col.r, g: col.g, b: col.b, duration: dur, ease: 'power2.out', overwrite: 'auto' });
        gsap.to(mat.emissive, { r: emissive.r, g: emissive.g, b: emissive.b, duration: dur, ease: 'power2.out', overwrite: 'auto' });
        gsap.to(mat, { emissiveIntensity, duration: dur, ease: 'power2.out', overwrite: 'auto' });
      }
    }
    const regionId = isFocus ? this.activeRegionId : this.hoveredRegionId;
    const muscle = this.bodyEngine.muscles[regionId];
    if (muscle) {
      this.shellUniforms.uWindowCenters.value = muscle.windows.map((w) => w.center);
      this.shellUniforms.uWindowRadii.value = muscle.windows.map((w) => w.radius);
    }
    const mix = muscle ? 1 : 0;
    const ring = isFocus ? 0.6 : 0.32;
    const bgMix = isFocus ? 1 : 0;
    if (dur === 0) {
      this.shellUniforms.uWindowMix.value = mix;
      this.ringMat.opacity = ring;
      this.bgUniforms.uFocusMix.value = bgMix;
    } else {
      gsap.to(this.shellUniforms.uWindowMix, { value: mix, duration: dur, overwrite: true });
      gsap.to(this.ringMat, { opacity: ring, duration: dur, overwrite: 'auto' });
      gsap.to(this.bgUniforms.uFocusMix, { value: bgMix, duration: 0.5, overwrite: 'auto' });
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
    this.shellUniforms.uRimStrength.value = THREE.MathUtils.lerp(0.25, 0.5, m);
    this.skinMat.sheen = THREE.MathUtils.lerp(0.45, 0.8, m);
  }

  /** 근육량 슬라이더를 움직이는 동안 외피를 잠깐 옅게 해 근육 부피 변화를 보여 준다. */
  setXrayPreview(on) {
    const value = on ? 0.62 : 0.94;
    if (this.reducedMotion) this.shellUniforms.uSkinOpacity.value = value;
    else gsap.to(this.shellUniforms.uSkinOpacity, { value, duration: on ? 0.2 : 0.6, overwrite: true });
  }

  goToExplore(immediate = false, { resetFlip = true } = {}) {
    this.stageMode = 'explore';
    this.activeRegionId = null;
    this.hoveredRegionId = null;
    if (resetFlip) this.isFlippedBack = false;
    this._updateHighlights();
    const H = this.bodyEngine.lastHeightM || 1.72;
    const fov = THREE.MathUtils.degToRad(this.camera.fov);
    const dist = (H * 1.3) / (2 * Math.tan(fov / 2));
    const z = this.isFlippedBack ? -1 : 1;
    const target = new THREE.Vector3(0, H * 0.48, 0);
    const pos = new THREE.Vector3(this.isFlippedBack ? -0.14 : 0.14, H * 0.54, z * dist);
    this._moveCamera(pos, target, 0.9, immediate);
  }

  focusRegion(regionId, immediate = false) {
    const region = MUSCLE_BY_ID[regionId];
    if (!region) return;
    this.stageMode = 'focus';
    this.activeRegionId = regionId;
    this.hoveredRegionId = null;
    this._updateHighlights();

    const anchor = this.bodyEngine.getMuscleAnchor(regionId);
    const H = this.bodyEngine.lastHeightM || 1.72;
    const az = THREE.MathUtils.degToRad(region.camAngles.azimuthDeg);
    const pol = THREE.MathUtils.degToRad(region.camAngles.polarDeg);
    const dist = region.camAngles.distance * 2.05 * (H / 1.75);
    this.isFlippedBack = Math.abs(region.camAngles.azimuthDeg) > 90;
    const offset = new THREE.Vector3(
      dist * Math.sin(pol) * Math.sin(az),
      dist * Math.cos(pol),
      dist * Math.sin(pol) * Math.cos(az),
    );
    const target = new THREE.Vector3(anchor.x * 0.58, anchor.y, anchor.z * 0.35);
    this._moveCamera(target.clone().add(offset), target, 0.9, immediate);
  }

  flipView() {
    this.isFlippedBack = !this.isFlippedBack;
    if (this.stageMode === 'explore') {
      this.goToExplore(false, { resetFlip: false });
      return;
    }
    const t = this.controls.target.clone();
    const off = this.camera.position.clone().sub(t);
    off.x = -off.x;
    off.z = -off.z;
    this._moveCamera(t.clone().add(off), t, 0.75);
  }

  setHoveredRegion(regionId) {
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
    const { w, h } = this._size();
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
      const onScreen = p.z < 1 && x >= 20 && x <= w - 20 && y >= 20 && y <= h - 72;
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
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
      this.onFrame?.((performance.now() - this._t0) / 1000);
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
    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this._onPointerDown);
    dom.removeEventListener('pointerup', this._onPointerUp);
    dom.removeEventListener('pointermove', this._onPointerMove);
    dom.removeEventListener('pointerleave', this._onPointerLeave);
    this.camTween?.kill();
    this.controls.dispose();
    this.renderer.dispose();
    dom.remove();
  }
}
