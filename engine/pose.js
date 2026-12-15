// pose.js - 웹캠/영상 파일 입력 + MediaPipe Pose Landmarker + One Euro 보정 + 가시성 처리
// 출력 frame: { t(ms, 단조 증가), aspect, lm:[{x,y,z,v}x33] (정규화 이미지), wl:[{x,y,z,v}x33] (월드, 미터) }
// 모든 좌표는 "카메라가 본 원본" 기준이다. 웹캠 거울 표시는 화면(CSS·오버레이)에서만 처리하므로
// 왼쪽/오른쪽 판정 로직에 영향을 주지 않는다.

export const POSE_CONFIG = {
  bundleUrl: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs',
  wasmUrl: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm',
  modelUrl: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task',
  // One Euro 필터 (정규화 이미지 좌표 / 월드 좌표 각각)
  // minCutoff 낮을수록 떨림 감소(지연 증가), beta 높을수록 빠른 움직임에 빨리 반응
  smoothing: {
    image: { minCutoff: 1.0, beta: 1.0, dCutoff: 1.0 },
    world: { minCutoff: 1.0, beta: 2.0, dCutoff: 1.0 },
  },
  numLandmarks: 33,
};

// ---------------------------------------------------------------------------
// One Euro Filter (Casiez et al. 2012)
// ---------------------------------------------------------------------------
class LowPass {
  constructor() { this.y = null; }
  filter(x, alpha) {
    this.y = this.y == null ? x : alpha * x + (1 - alpha) * this.y;
    return this.y;
  }
  reset() { this.y = null; }
}

const alphaFor = (cutoff, dt) => 1 / (1 + 1 / (2 * Math.PI * cutoff) / dt);

export class OneEuroFilter {
  constructor({ minCutoff = 1.0, beta = 1.0, dCutoff = 1.0 } = {}) {
    this.minCutoff = minCutoff; this.beta = beta; this.dCutoff = dCutoff;
    this.x = new LowPass(); this.dx = new LowPass();
    this.lastX = null; this.lastT = null;
  }
  /** value: 측정값, tSec: 시각(초) */
  filter(value, tSec) {
    if (this.lastT == null) {
      this.lastT = tSec; this.lastX = value;
      return this.x.filter(value, 1);
    }
    const dt = tSec - this.lastT;
    if (dt <= 0) return this.x.y; // 같은 시각 / 역행 시각 입력은 무시
    const rawDx = (value - this.lastX) / dt;
    const edx = this.dx.filter(rawDx, alphaFor(this.dCutoff, dt));
    const cutoff = this.minCutoff + this.beta * Math.abs(edx);
    this.lastT = tSec; this.lastX = value;
    return this.x.filter(value, alphaFor(cutoff, dt));
  }
  reset() { this.x.reset(); this.dx.reset(); this.lastT = null; this.lastX = null; }
}

/** 랜드마크 33개 x 좌표 3개 각각에 필터를 하나씩 둔다. 가시성은 필터링하지 않고 그대로 전달한다. */
export class LandmarkSmoother {
  constructor(cfg = POSE_CONFIG) {
    const make = (c) => Array.from({ length: cfg.numLandmarks }, () => [0, 1, 2].map(() => new OneEuroFilter(c)));
    this.img = make(cfg.smoothing.image);
    this.world = make(cfg.smoothing.world);
  }
  _apply(bank, pts, tSec) {
    return pts.map((p, i) => ({
      x: bank[i][0].filter(p.x, tSec),
      y: bank[i][1].filter(p.y, tSec),
      z: bank[i][2].filter(p.z ?? 0, tSec),
      v: p.visibility ?? p.v ?? 0,
    }));
  }
  smooth(lm, wl, tSec) {
    return { lm: this._apply(this.img, lm, tSec), wl: this._apply(this.world, wl, tSec) };
  }
  reset() {
    for (const bank of [this.img, this.world]) for (const row of bank) for (const f of row) f.reset();
  }
}

/** 가로세로 비율을 "4:3" 같은 이름으로 (가까운 흔한 비율이 없으면 소수) */
export function describeAspect(w, h) {
  if (!w || !h) return '-';
  const a = w / h;
  const known = [[4 / 3, '4:3'], [16 / 9, '16:9'], [16 / 10, '16:10'], [3 / 2, '3:2'], [1, '1:1'], [3 / 4, '3:4'], [9 / 16, '9:16']];
  for (const [v, name] of known) if (Math.abs(a - v) < 0.02) return name;
  return a.toFixed(2) + ':1';
}

/** 카메라 접근 오류를 한국어 안내로 바꾼다 */
export function describeMediaError(err) {
  const name = err && err.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') return '카메라 권한이 거부되었어요. 브라우저 주소창의 카메라 아이콘에서 허용해 주세요. (https 또는 localhost 에서만 동작해요)';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return '사용할 수 있는 카메라를 찾지 못했어요.';
  if (name === 'NotReadableError') return '카메라를 다른 프로그램이 쓰고 있어요. 다른 앱을 닫고 다시 시도해 주세요.';
  return '카메라를 시작하지 못했어요: ' + (err && err.message ? err.message : String(err));
}

// ---------------------------------------------------------------------------
// PoseTracker
// ---------------------------------------------------------------------------
export class PoseTracker {
  /**
   * @param {object} opts
   *  onStatus(msg)        모델 로딩 등 진행 안내
   *  onFrame(frame|null, tMs)  프레임마다 호출 (사람이 없으면 frame=null)
   *  onRestart()          영상이 처음으로 되감겼을 때 (재생 반복·탐색)
   */
  constructor({ onStatus = () => {}, onFrame = () => {}, onRestart = () => {} } = {}, cfg = POSE_CONFIG) {
    this.cfg = cfg;
    this.onStatus = onStatus; this.onFrame = onFrame; this.onRestart = onRestart;
    this.landmarker = null;
    this.delegate = null;
    this.vision = null;
    this.smoother = new LandmarkSmoother(cfg);
    this.video = null;
    this.mode = null;        // 'webcam' | 'file' | 'stream'(휴대폰 등 받은 영상)
    this.stream = null;      // 이 추적기가 연 웹캠 스트림(stop 할 때 닫는다). 'stream' 모드의 받은 영상은 닫지 않는다.
    this._getRotation = () => 0; this._onRotate = () => {}; this._rot = null; this._rotCanvas = null; this._rotCtx = null;
    this.fileUrl = null;
    this.running = false;
    this._offset = 0; this._lastTs = -1; this._lastRaw = -1;
    this._lastProcessed = -1;
    this.stats = { fps: 0, inferMs: 0, delegate: null };
    this._fpsLast = 0;
  }

  /** 모델 로드. 먼저 GPU, 실패하면 CPU. */
  async init() {
    if (this.landmarker) return;
    this.onStatus('MediaPipe 불러오는 중…');
    this.vision = await import(/* @vite-ignore */ this.cfg.bundleUrl);
    const fileset = await this.vision.FilesetResolver.forVisionTasks(this.cfg.wasmUrl);
    this.fileset = fileset;
    this.onStatus('자세 인식 모델 불러오는 중… (처음엔 몇 초 걸려요)');
    try {
      this.landmarker = await this._create('GPU');
      this.delegate = 'GPU';
    } catch (e) {
      console.warn('GPU delegate 실패, CPU 로 전환', e);
      this.onStatus('GPU를 쓸 수 없어 CPU로 실행해요 (조금 느릴 수 있어요)');
      this.landmarker = await this._create('CPU');
      this.delegate = 'CPU';
    }
    this.stats.delegate = this.delegate;
    this.onStatus('모델 준비 완료 (' + this.delegate + ')');
  }

  _create(delegate) {
    const { PoseLandmarker } = this.vision;
    return PoseLandmarker.createFromOptions(this.fileset, {
      baseOptions: { modelAssetPath: this.cfg.modelUrl, delegate },
      runningMode: 'VIDEO',
      numPoses: 1,
    });
  }

  _resetClock() {
    this._offset = 0; this._lastTs = -1; this._lastRaw = -1; this._lastProcessed = -1;
    this.smoother.reset();
  }

  async useWebcam(video) {
    this.stop();
    this._resetClock();
    this.video = video; this.mode = 'webcam';
    this.stream = await this._openWebcam();
    video.srcObject = this.stream;
    video.muted = true; video.playsInline = true;
    await video.play();
  }

  /**
   * 이미 받은 MediaStream(휴대폰 카메라 등)을 입력으로 쓴다. 거울 처리는 하지 않는다.
   * getRotation(): 0|90|180|270 을 돌려주는 함수. 프레임마다 읽고, 0이 아니면 영상을 반시계 방향으로 그만큼 돌린 그림에서 추론한다.
   *   (돌린 그림이 곧 frame 좌표계다: aspect·cameraInfo 도 돌린 뒤 크기)
   * onRotate(rot): 돌림 각도가 바뀐 프레임에서 한 번 호출. 보정기는 이미 reset 된 뒤다. 첫 프레임은 부르지 않는다.
   * display: 돌린 그림을 그릴 <canvas>(선택). 주면 화면에도 이 canvas 로 보여 주면 영상과 추적선이 항상 맞는다. 비워 두면 내부 canvas 를 쓴다.
   */
  async useStream(video, stream, { getRotation = () => 0, onRotate = () => {}, display = null } = {}) {
    this.stop();
    this._resetClock();
    this.video = video; this.mode = 'stream';
    this._getRotation = getRotation; this._onRotate = onRotate; this._rot = null;
    this._rotCanvas = display || this._rotCanvas || document.createElement('canvas');
    this._rotCtx = this._rotCanvas.getContext('2d');
    video.srcObject = stream;
    video.muted = true; video.playsInline = true;
    await video.play();
  }

  get rotation() { return this._rot || 0; }

  _currentRotation() {
    let r = 0;
    try { r = Number(this._getRotation()) || 0; } catch (_) { r = 0; }
    return (((Math.round(r / 90) * 90) % 360) + 360) % 360;
  }

  /**
   * 먼저 4:3(1280x960)을 요청한다. 많은 노트북 센서가 4:3 이라 16:9 요청은 위아래가 잘려 시야가 좁아진다.
   * ideal 이므로 센서가 4:3 을 못 주면 16:9 가 와도 그대로 쓴다. 첫 호출이 예외를 던질 때만 기존 제약(1280x720)으로 한 번 더 시도한다.
   * 권한 거부는 다시 시도하지 않는다.
   */
  async _openWebcam() {
    const md = navigator.mediaDevices;
    try {
      return await md.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 960 }, aspectRatio: { ideal: 4 / 3 } },
        audio: false,
      });
    } catch (e) {
      if (e && (e.name === 'NotAllowedError' || e.name === 'SecurityError' || e.name === 'NotFoundError' || e.name === 'NotReadableError')) throw e;
      console.warn('4:3 요청 실패, 1280x720 으로 다시 시도', e);
      return md.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
    }
  }

  /** 실제로 받은 영상 크기·비율. 예) { width:1280, height:960, aspect:1.333, ratio:'4:3', label:'1280×960 (4:3)' } */
  cameraInfo() {
    const v = this.video;
    if (!v || !v.videoWidth) return null;
    const swap = this.mode === 'stream' && (this._rot === 90 || this._rot === 270);
    const width = swap ? v.videoHeight : v.videoWidth, height = swap ? v.videoWidth : v.videoHeight;
    const ratio = describeAspect(width, height);
    return { width, height, aspect: width / height, ratio, label: `${width}×${height} (${ratio})` };
  }

  async useFile(video, file) {
    this.stop();
    this._resetClock();
    this.video = video; this.mode = 'file';
    this.fileUrl = URL.createObjectURL(file);
    video.srcObject = null;
    video.src = this.fileUrl;
    video.muted = true; video.playsInline = true; video.loop = false;
    await new Promise((resolve, reject) => {
      video.onloadeddata = () => resolve();
      video.onerror = () => reject(new Error('영상 파일을 열 수 없어요'));
    });
  }

  /** 영상 파일을 처음부터 다시 재생 */
  async replay() {
    if (this.mode !== 'file' || !this.video) return;
    this.video.currentTime = 0;
    await this.video.play();
  }

  start() {
    if (this.running || !this.video) return;
    this.running = true;
    this._gen = (this._gen || 0) + 1; // 이전 루프의 대기 중 콜백이 겹쳐 돌지 않게 세대 번호를 둔다
    this._schedule(this._gen);
  }

  stop() {
    this.running = false;
    if (this.stream) { this.stream.getTracks().forEach((t) => t.stop()); this.stream = null; }
    if (this.fileUrl) { URL.revokeObjectURL(this.fileUrl); this.fileUrl = null; }
    if (this.video) { try { this.video.pause(); } catch (_) { /* 무시 */ } }
  }

  _schedule(gen) {
    if (!this.running || gen !== this._gen) return;
    const v = this.video;
    // 받은 영상(stream)은 화면에서 숨겨 둘 수 있어 rVFC 가 멈출 수 있다. rAF 로 돌리고 currentTime 이 바뀐 프레임만 처리한다.
    if (v.requestVideoFrameCallback && this.mode !== 'stream') v.requestVideoFrameCallback(() => this._tick(gen));
    else requestAnimationFrame(() => this._tick(gen));
  }

  _timestamp(v) {
    // 영상 파일은 video.currentTime*1000, 웹캠은 performance.now(). detectForVideo 에는 단조 증가 값이 필요하다.
    const raw = this.mode === 'file' ? v.currentTime * 1000 : performance.now();
    if (this.mode === 'file' && this._lastRaw >= 0 && raw + 50 < this._lastRaw) {
      this._offset += this._lastTs - raw + 33; // 되감김: 시계를 이어 붙인다
      this.smoother.reset();
      this.onRestart();
    }
    this._lastRaw = raw;
    let ts = raw + this._offset;
    if (ts <= this._lastTs) ts = this._lastTs + 1;
    this._lastTs = ts;
    return ts;
  }

  _tick(gen) {
    if (!this.running || gen !== this._gen) return;
    const v = this.video;
    try {
      if (this.landmarker && v.readyState >= 2 && v.videoWidth > 0 && !(v.paused && this.mode === 'file') && v.currentTime !== this._lastProcessed) {
        this._lastProcessed = v.currentTime;
        const ts = this._timestamp(v);
        const t0 = performance.now();
        const frame = this._detect(v, ts);
        const t1 = performance.now();
        this.stats.inferMs = this.stats.inferMs * 0.9 + (t1 - t0) * 0.1;
        if (this._fpsLast) this.stats.fps = this.stats.fps * 0.9 + (1000 / Math.max(1, t1 - this._fpsLast)) * 0.1;
        this._fpsLast = t1;
        this.onFrame(frame, ts);
      }
    } catch (e) {
      console.error(e);
      this.onStatus('프레임 처리 오류: ' + (e && e.message ? e.message : e));
    }
    this._schedule(gen);
  }

  /** stream 모드: 영상을 반시계로 rot° 돌려 canvas 에 그리고 그 canvas 를 돌려준다. 가로세로가 바뀌면 canvas 크기도 바뀐다. */
  _rotated(video) {
    const rot = this._currentRotation();
    if (this._rot !== null && rot !== this._rot) {
      this._rot = rot; this.smoother.reset(); this._onRotate(rot);
    }
    this._rot = rot;
    const vw = video.videoWidth, vh = video.videoHeight, swap = rot === 90 || rot === 270;
    const k = Math.min(1, 1280 / Math.max(vw, vh)); // 긴 변 1280px 까지만: 모델은 어차피 작게 줄여 쓴다
    const cw = Math.round((swap ? vh : vw) * k), ch = Math.round((swap ? vw : vh) * k);
    const c = this._rotCanvas;
    if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch; }
    const g = this._rotCtx;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.translate(cw / 2, ch / 2);
    g.rotate(-rot * Math.PI / 180); // canvas 는 양수가 시계 방향이라 음수가 반시계
    g.drawImage(video, -(vw * k) / 2, -(vh * k) / 2, vw * k, vh * k);
    return { source: c, aspect: swap ? vh / vw : vw / vh };
  }

  _detect(video, ts) {
    let res, source = video, aspect = video.videoWidth / video.videoHeight;
    if (this.mode === 'stream') ({ source, aspect } = this._rotated(video));
    try {
      res = this.landmarker.detectForVideo(source, ts);
    } catch (e) {
      if (this.delegate === 'GPU') { // 실행 중 GPU 오류 -> CPU 로 재생성
        this.delegate = 'CPU'; this.stats.delegate = 'CPU';
        this.landmarker = null;
        this._create('CPU').then((l) => { this.landmarker = l; this.onStatus('GPU 오류로 CPU로 전환했어요'); });
        return null;
      }
      throw e;
    }
    if (!res || !res.landmarks || !res.landmarks.length) return null;
    const sm = this.smoother.smooth(res.landmarks[0], res.worldLandmarks[0], ts / 1000);
    return { t: ts, aspect, lm: sm.lm, wl: sm.wl };
  }
}
