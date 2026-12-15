// setup-calibration.js — 자세 코치 준비(모드 B)의 실시간 자리 맞추기.
// 무대(카메라 창·흐린 방 배경·받침대·꺾쇠·방향 화살표·발목 점), 점검 3줄(몸통 / 전신 / 거리), 폰 연결을 맡는다.
// 무대 표시는 점검 3줄과 1:1 이다: ① 몸통 ↔ 받침대 화살표, ② 전신 ↔ 머리·발 꺾쇠, ③ 거리 ↔ 받침대. 판정 기준은 site/js/setup.js 와 같다.
// 종목·입력 탭·횟수·코치 링크는 workout.js 가 맡고, 이 모듈은 onChange / onInputSync 로만 알린다.
//   const calib = createSetupCalibration({ getGoUrl, onChange(snapshot), onInputSync(input) });
//   calib.open({ exerciseId, input })  종목·입력이 바뀔 때마다 부른다(첫 호출이 곧 시작)
//   calib.chooseFile(file)             올릴 영상을 골랐을 때
//   calib.prepareNavigate()            코치 화면으로 넘어가기 직전(카메라를 놓고 폰에 알린다)
//   calib.close()                      3D 탐색으로 돌아가거나 페이지를 떠날 때
import { LiveTracker } from './coach-core/live-tracker.js';
import { describeMediaError } from '../engine/pose.js';
import { evaluateFraming, viewRatio, classifyView, SETUP_CONFIG } from '../engine/setup.js';
import { PhoneLink, restartLink } from './coach-core/phone-link.js';
import { LAPTOP_PLACE_KEY, PLACE_HOLD_MS, placeGroup } from './coach-core/phone-protocol.js';
import {
  placementMeasure, placementGuide, readPlaces, makePlaceRecord, savePlace, clearPlace, describePlace,
  standFor, ghostTarget, bodyRangeText, GuideSmoother,
} from './coach-core/placement.js';
import { clipFor } from './coach-core/clips.mjs';
import { savePendingVideo, clearPendingVideo } from './coach-core/file-handoff.js';
import { getExercise } from './exercises.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const reduceMq = matchMedia('(prefers-reduced-motion: reduce)');

/* ───────── 기준값 (site/js/setup.js 와 같은 값) ───────── */

const KEYS = ['view', 'full', 'dist'];
const RATIO_OK = [0.82, 1.2], DX_OK = 0.14;          // 내 어깨~발끝 길이 / 잔상 길이, 잔상 가운데에서 벗어난 폭(화면 폭 대비)
const HOLD_ON = 300, HOLD_OFF = 700, HOLD_READY = 600; // ms
const CAM_G = { h: 0.76, cx: 0.5, fy: 0.9 };          // 웹캠·올린 영상에서 서야 할 자리(fy 는 받침대 그림 위치일 뿐 판정에는 안 쓴다)
const SPEAK_GAP_MS = 3000;
const STATUS_GAP_MS = 1200;                           // 상태 문구(라이브 영역)가 너무 자주 바뀌지 않게
const TRACE_SEC = 1.1, WALK_DELAY = 0.6, WALK_SEC = 4.2;
const VIEW_KEY = { FRONT: 'front', SIDE: 'side', DIAGONAL: 'diag' };
const VIEW_NAME = { FRONT: '정면', SIDE: '옆', DIAGONAL: '45도' };
const DIRECTION = { front: '정면', side: '옆모습', diag: '45도' };
const VIEW_HINT = {
  FRONT: '정면이에요. 깊이·무릎 모임·좌우 균형을 봐요',
  SIDE: '옆모습이에요. 깊이·상체·뒤꿈치를 봐요',
  DIAGONAL: '45도예요. 횟수만 세고 자세 판정은 보류해요',
};
const SOURCE_LABEL = { cam: '웹캠', phone: '폰 카메라', file: '올린 영상' };
const LINK_TEXT = {
  starting: ['연결 준비 중', 'accent'],
  waiting: ['폰을 기다리는 중', 'accent'],
  linking: ['폰 연결하는 중...', 'warn'],
  connected: ['연결됨', 'ok'],
  lost: ['끊김 · 다시 잇는 중', 'warn'],
  error: ['연결 실패 · 새로고침 후 다시 시도해 주세요', 'err'],
};
const WEBCAM_ERROR = {
  NotAllowedError: '브라우저 주소창의 카메라 권한을 허용으로 바꿔 주세요.',
  NotFoundError: '연결된 웹캠을 찾지 못했어요. 폰 카메라로 연결해 보세요.',
  NotReadableError: '다른 앱이 카메라를 쓰고 있어요. 그 앱을 닫고 다시 켜 주세요.',
};

/* ───────── 무대 좌표 ───────── */

// MediaPipe 33점 -> 무대 표시가 쓰는 COCO 번호
const COCO_MAP = [[0, 0], [5, 11], [6, 12], [7, 13], [8, 14], [9, 15], [10, 16], [11, 23], [12, 24], [13, 25], [14, 26], [15, 27], [16, 28], [17, 31], [19, 29], [20, 32], [22, 30]];
const FEET = [15, 16, 17, 19, 20, 22];
const REQUIRED = [5, 6, 11, 12, 13, 14, 15, 16, 17, 19, 20, 22];
const IDLE_G = { h: 0.6, cx: 0.5, fy: 0.86 };        // 영상이 없을 때 받침대 자리(가운데 안내 카드 아래)
const ROOM_W = 96, ROOM_GAP_MS = 100;                 // 흐린 방 배경: 아주 작게 그려 CSS 로 늘린다(초당 10번)

/** 영상 좌표(VW×VH) → 무대 좌표. 카메라 창은 영상 비율을 따르므로 보통 contain 과 cover 가 같다. */
function geometry(W, H, VW, VH, node) {
  const cs = getComputedStyle(node);
  const pos = (cs.objectPosition || '50% 50%').split(' ').map(parseFloat);
  const s = cs.objectFit === 'contain' ? Math.min(W / VW, H / VH) : Math.max(W / VW, H / VH);
  const ox = (W - VW * s) * ((pos[0] ?? 50) / 100), oy = (H - VH * s) * ((pos[1] ?? 50) / 100);
  return { W, H, s, ox, oy, map: (x, y) => [x * s + ox, y * s + oy] };
}

const fx = (v) => (Math.round(v * 10) / 10).toString();
function ellipse(el, cx, cy, rx, ry) {
  el.setAttribute('cx', fx(cx)); el.setAttribute('cy', fx(cy));
  el.setAttribute('rx', fx(Math.max(0, rx))); el.setAttribute('ry', fx(Math.max(0, ry)));
}

/** 받침대 위 방향 화살표. 옆모습 운동은 좌우 양쪽(옆으로 서기), 정면 운동은 카메라 쪽(화면 아래)을 가리킨다. */
function arrowPath(view, cx, fy, rx, ry) {
  const a = clamp(rx * 0.15, 7, 13);
  if (view === 'side') {
    const y = fy + ry * 0.48, x1 = cx - rx * 0.7, x2 = cx + rx * 0.7, t = a * 0.62;
    return `M${fx(x1)} ${fx(y)}H${fx(x2)}M${fx(x1 + a)} ${fx(y - t)}L${fx(x1)} ${fx(y)}L${fx(x1 + a)} ${fx(y + t)}`
      + `M${fx(x2 - a)} ${fx(y - t)}L${fx(x2)} ${fx(y)}L${fx(x2 - a)} ${fx(y + t)}`;
  }
  const y1 = fy - ry * 0.2, y2 = fy + ry * 1.3, w = a * 1.25, t = a * 0.72;
  return `M${fx(cx)} ${fx(y1)}V${fx(y2)}M${fx(cx - w)} ${fx(y2 - t)}L${fx(cx)} ${fx(y2)}L${fx(cx + w)} ${fx(y2 - t)}`;
}

/** 머리·발 꺾쇠: 네 모서리의 깔끔한 L자(가로·세로 팔 길이가 같다). 위는 머리, 아래는 발 높이 */
function bracketPath(top, bottom, L, R) {
  const a = clamp(Math.min(R - L, bottom - top) * 0.12, 14, 24), v = a;
  return `M${fx(L)} ${fx(top + v)}V${fx(top)}H${fx(L + a)}M${fx(R - a)} ${fx(top)}H${fx(R)}V${fx(top + v)}`
    + `M${fx(L)} ${fx(bottom - v)}V${fx(bottom)}H${fx(L + a)}M${fx(R - a)} ${fx(bottom)}H${fx(R)}V${fx(bottom - v)}`;
}

/** 내 발에서 받침대 쪽으로 가리키는 화살표 하나 */
function movePath(x, y, vx, vy, len) {
  const n = Math.hypot(vx, vy) || 1, ux = vx / n, uy = vy / n, a = 8;
  const ex = x + ux * len, ey = y + uy * len;
  const px = -uy, py = ux;
  return `M${fx(x + ux * 10)} ${fx(y + uy * 10)}L${fx(ex)} ${fx(ey)}`
    + `M${fx(ex - ux * a + px * a * 0.7)} ${fx(ey - uy * a + py * a * 0.7)}L${fx(ex)} ${fx(ey)}L${fx(ex - ux * a - px * a * 0.7)} ${fx(ey - uy * a - py * a * 0.7)}`;
}

/** 좌표 자료의 윤곽이 다리 중간에서 끊겨 있으면(점핑잭 영상) 같은 프레임의 무릎·발목·발 관절점으로 발끝까지 잇는다. */
function completeLegs(frame) {
  const k = frame.kpts, points = frame.contour.flat();
  const top = Math.min(...points.map((p) => p[1])), bottom = Math.max(...points.map((p) => p[1]));
  const foot = Math.max(...FEET.map((i) => k[i][1])), H = foot - top;
  if (foot - bottom < 0.06 * H) return frame;
  const poly = frame.contour.find((c) => c.some((p) => p[1] === bottom));
  const at = poly.findIndex((p, i) => p[1] >= bottom - 4 && poly[(i + 1) % poly.length][1] >= bottom - 4); // 잘린 자리의 가로 변
  if (at < 0) return frame;
  const L = k[15][0] < k[16][0] ? { knee: 13, ankle: 15, feet: [17, 18, 19] } : { knee: 14, ankle: 16, feet: [20, 21, 22] };
  const R = L.knee === 13 ? { knee: 14, ankle: 16, feet: [20, 21, 22] } : { knee: 13, ankle: 15, feet: [17, 18, 19] };
  const sole = foot + 0.01 * H;
  const side = ({ knee, ankle, feet }, dir) => { // 바깥선: 종아리 -> 발목 -> 발끝 -> 발바닥
    const [kx, ky] = k[knee], [ax, ay] = k[ankle];
    const toe = feet.map((i) => k[i]).reduce((m, p) => ((p[0] - m[0]) * dir > 0 ? p : m));
    return [
      [kx + (ax - kx) * 0.35 + dir * 0.03 * H, ky + (ay - ky) * 0.35], [ax + dir * 0.019 * H, ay],
      [toe[0] + dir * 0.008 * H, toe[1]], [toe[0], sole],
    ].filter((p) => p[1] > bottom);
  };
  const down = side(L, -1), up = side(R, 1);
  const leftFirst = poly[at][0] < poly[(at + 1) % poly.length][0];
  const added = leftFirst ? [...down, ...up.reverse()] : [...up, ...down.reverse()];
  const joined = [...poly.slice(0, at + 1), ...added, ...poly.slice(at + 1)];
  return { ...frame, contour: frame.contour.map((c) => (c === poly ? joined : c)) };
}

/** 서 있는 한 프레임에서 잔상에 필요한 값(윤곽 범위, 어깨~발끝 길이)을 뽑는다. */
function ghostInfo(frame) {
  let t = Infinity, b = -Infinity, l = Infinity, r = -Infinity;
  for (const poly of frame.contour) for (const [x, y] of poly) { t = Math.min(t, y); b = Math.max(b, y); l = Math.min(l, x); r = Math.max(r, x); }
  const k = frame.kpts;
  let footY = -Infinity;
  for (let i = 15; i <= 22; i++) if (k[i] && k[i][2] > 0.3) footY = Math.max(footY, k[i][1]);
  return { frame, t, b, l, r, h: b - t, cx: (l + r) / 2, spanPx: footY - Math.min(k[5][1], k[6][1]) };
}

/* ───────── 서는 방향 그림: 위에서 본 카메라(오른쪽 막대)와 사람(원 + 바라보는 화살표) ───────── */

export function renderStandDiagram(exId) {
  const svg = $('setup-stand-ic');
  const ex = getExercise(exId);
  if (!svg || !ex) return;
  const stand = standFor(exId);
  const a = ({ front: 0, diag: -45, side: -90 }[stand.view] ?? 0) * Math.PI / 180;
  const cx = 34, cy = 32, r = 12, reach = r + 15;
  const at = (d, ang = a) => [cx + Math.cos(ang) * d, cy + Math.sin(ang) * d];
  const n = (p) => p.map((v) => v.toFixed(1)).join(' ');
  const tip = at(reach), wing = (d) => [tip[0] - 7.5 * Math.cos(a + d), tip[1] - 7.5 * Math.sin(a + d)];
  svg.innerHTML = `<path d="M98 32L${cx} 12V52Z" fill="#93C5FD" fill-opacity=".22"/>`
    + `<path d="M${cx + r} ${cy}H98" fill="none" stroke="#2E6BF0" stroke-opacity=".62" stroke-width="1.5" stroke-dasharray="3 4"/>`
    + '<rect x="98" y="18" width="10" height="28" rx="3" fill="#14233D"/><circle cx="100.5" cy="32" r="1.6" fill="#93C5FD"/>'
    + `<circle cx="${cx}" cy="${cy}" r="${r + 4}" fill="#93B7FF" fill-opacity=".28"/>`
    + `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#93B7FF" stroke="#1764E8" stroke-width="2"/>`
    + `<path d="M${n(at(r - 5))}L${n(at(reach - 4))}" stroke="#1764E8" stroke-width="3.2" stroke-linecap="round"/>`
    + `<path d="M${n(tip)}L${n(wing(0.52))}L${n(wing(-0.52))}Z" fill="#1764E8" stroke="#1764E8" stroke-width="1.4" stroke-linejoin="round"/>`;
  svg.setAttribute('aria-label', `${ex.name}: ${stand.text}`);
}

/* ───────── 추적기 ───────── */

// 준비 화면은 추적기 하나를 웹캠·폰·올린 영상에 돌려 쓴다. MediaPipe(VIDEO 모드)는 시각이 되돌아가면 거부하므로
// 입력이 무엇이든 performance.now() 로 시각을 준다(엔진 파일은 바꾸지 않는다).
class SetupTracker extends LiveTracker {
  ready() {
    this._ready ||= this.init().catch((e) => { this._ready = null; throw e; });
    return this._ready;
  }
  /** 권한 창이 떠 있는 동안 다른 입력으로 바뀌면 방금 연 카메라를 바로 놓는다. 영상 요소는 건드리지 않는다. */
  async openWebcam(video, isCurrent) {
    this.stop();
    this._resetClock();
    this.mode = 'webcam';
    const stream = await this._openWebcam();
    if (!isCurrent()) { stream.getTracks().forEach((t) => t.stop()); return false; }
    this.video = video; this.stream = stream;
    video.srcObject = stream; video.muted = true; video.playsInline = true;
    await video.play();
    return isCurrent();
  }
  _timestamp(v) {
    if (this.mode === 'file') {
      const raw = v.currentTime * 1000;
      if (this._lastRaw >= 0 && raw + 50 < this._lastRaw) this.smoother.reset(); // 반복 재생으로 되감김
      this._lastRaw = raw;
    }
    this._lastTs = Math.max(performance.now(), this._lastTs + 1);
    return this._lastTs;
  }
}

function waitVideo(video) {
  if (video.readyState >= 2) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, 8000);
    video.addEventListener('loadeddata', () => { clearTimeout(timer); resolve(); }, { once: true });
    video.addEventListener('error', () => { clearTimeout(timer); reject(new Error('영상을 불러오지 못했어요')); }, { once: true });
  });
}

function seekVideo(video, t) {
  if (Math.abs(video.currentTime - t) < 0.004) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => { clearTimeout(timer); video.removeEventListener('seeked', done); resolve(); };
    const timer = setTimeout(done, 900);
    video.addEventListener('seeked', done);
    video.currentTime = t;
  });
}

/* ───────── 본체 ───────── */

export function createSetupCalibration({ getGoUrl = () => '', onChange = () => {}, onInputSync = () => {} } = {}) {
  const stage = $('setup-stage'), feed = $('setup-feed'), video = $('setup-video'), camrot = $('setup-camrot');
  const panel = $('panel-setup'), pane = $('phone-pane'), phoneBar = $('setup-phone-bar'), statusEl = $('setup-status');
  const guideEl = $('setup-guide'), guideNum = $('setup-guide-num'), guideKicker = $('setup-guide-kicker');
  const chip = $('setup-chip'), distTag = $('setup-dist-tag'), dockBtn = $('setup-dock-action'), dockLabel = $('setup-dock-action-label');
  const room = $('setup-room-feed'), rctx = room.getContext('2d', { willReadFrequently: true }); // 1초에 한 번 밝기를 읽는다(96px라 CPU 캔버스가 더 싸다)
  const marks = $('setup-marks');
  const M = {
    shadow: marks.querySelector('.mk-podium-shadow'),
    podium: [...marks.querySelectorAll('.mk-podium')],
    rim: marks.querySelector('.mk-podium-rim'),
    ripple: marks.querySelector('.mk-ripple'),
    arrow: [...marks.querySelectorAll('.mk-arrow-under, .mk-arrow')],
    bracket: [...marks.querySelectorAll('.mk-bracket-under, .mk-bracket')],
    move: [...marks.querySelectorAll('.mk-move-under, .mk-move')],
    ankles: [...marks.querySelectorAll('.mk-ankle')],
    group: Object.fromEntries(KEYS.map((k) => [k, marks.querySelector(`.mk-${k}`)])),
  };
  const lit = [document.querySelector('.setup-stage-frame'), document.querySelector('.setup-console'), panel];
  const rows = Object.fromEntries(KEYS.map((k) => {
    const li = document.querySelector(`.setup-ck[data-k="${k}"]`);
    return [k, { li, title: li.querySelector('.ck-title'), sub: li.querySelector('.ck-sub'), state: li.querySelector('.ck-state') }];
  }));
  const CHECK_NAME = { view: () => '몸통 방향', full: () => '전신', dist: () => (input === 'phone' ? '서는 자리' : '거리·위치') };
  stage.tabIndex = -1; // 눌린 버튼이 사라질 때 초점을 받는 자리

  let active = false, exId = 'squat', stand = standFor(exId), input = 'demo';
  let gen = 0;              // 입력·종목이 바뀔 때마다 올려 늦게 도착한 결과를 버린다
  let liveKind = null;      // 켜는 중이거나 켜져 있는 카메라: 'cam' | 'phone' | null
  let src = 'none', step = 'idle', loading = false, raf = 0, lastTick = 0;
  let ghosts = null, ghostsLoading = null;
  const clips = new Map();
  let clip = null;          // 지금 종목의 시연 자료 { JG, w, h, t, url }
  let VW = 1920, VH = 1080, G = IDLE_G, geo = null, W = 0, H = 0;
  let camDraw = null, tracker = null;
  const GA = { a: 0 }, D = { p: 1 };
  let demoT = 0, playing = false, dockAct = null;
  let ready = false, readyAcc = 0, readyTickAt = null, readyOffSince = null, lastPaint = '';
  let CK = {}, lastFrameAt = 0, countdownBadSince = null;
  let statusWant = '', statusAt = 0, shownGuide = '';
  const NO_GUIDE = { state: 'info', num: '', kicker: '' };
  // 대기 중에도 안내 막대 자리를 비우지 않는다(창·안내·유리 막대가 한 덩어리로 보이게)
  const IDLE_GUIDE = { text: '받침대 위에 서면 세 가지를 자동으로 확인해요', kicker: '자리 확인 준비' };
  let guideWant = NO_GUIDE;
  // 무대 표시: tgt = 받침대 자리(무대 픽셀), br = 지금 꺾쇠 높이, distNow = 마지막 거리 판정 재료
  let tgt = null, br = null, distNow = null, marksReady = false, roomAt = 0, roomLive = false, roomN = 0, roomFog = -1;
  let fileReady = false, pendingSave = null, cleanup = Promise.resolve();
  // 폰
  let link = null, beat = 0, relinking = false, offsetRestored = false;
  const guideSm = new GuideSmoother();
  let placeStage = 'phone', gShown = null, spokenText = null, lastSpeakAt = -Infinity, standSpoken = false;
  let okSince = null, okSaved = false, lastReadyBuzz = false, autoTimer = 0, autoCount = null;

  /* ── 자료 ── */

  function ensureGhosts() {
    ghostsLoading ||= fetch('assets/coach/stand-ghost.json')
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((d) => { ghosts = { front: ghostInfo(d.front), side: ghostInfo(d.side) }; if (active) layout(); })
      .catch((e) => { ghostsLoading = null; console.error('[setup] 잔상 자료 실패', e); throw e; });
    return ghostsLoading;
  }

  // 영상은 통째로 받아 Blob 주소로 쓴다. Range 를 안 받는 서버에서도 탐색이 되게 하려는 것이다.
  function loadClip(id) {
    if (!clips.has(id)) {
      const c = clipFor(id);
      const job = Promise.all([
        fetch(c.json).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }),
        fetch(c.mp4).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.blob(); }).then((b) => URL.createObjectURL(b)).catch(() => c.mp4),
      ]).then(([data, url]) => {
        const stood = completeLegs(data.frames[data.meta.standFrame ?? 0]);
        const JG = ghostInfo(stood), w = data.meta.width, h = data.meta.height;
        // 사람이 가까이 있다가 물러나는 것처럼 보이는 확대의 기준점(발 높이)
        const O = id === 'squat' ? { x: 0.538, y: 0.9 } : { x: JG.cx / w, y: JG.b / h };
        return { id, JG, w, h, t: stood.t, url, O };
      });
      job.catch(() => clips.delete(id));
      clips.set(id, job);
    }
    return clips.get(id);
  }

  /* ── 서야 할 자리(판정 기준)와 배치 ── */

  // 잔상 그림은 없앴지만 잔상 자료의 크기(어깨~발끝 길이)는 거리 판정의 기준으로 그대로 쓴다.
  const ghostNow = () => (src === 'demo' ? clip?.JG : ghosts?.[stand.ghost]) || null;
  const ghostSpanN = () => { const g = ghostNow(); return g ? g.spanPx / g.h * G.h : 0; };

  function pickTarget() {
    if (src === 'phone') return ghostTarget(exId);
    if (src === 'demo') return { h: clip.JG.h / clip.h, cx: clip.JG.cx / clip.w, fy: clip.JG.b / clip.h };
    if (src === 'none') return IDLE_G; // 가운데 안내 카드 아래에 받침대만 둔다
    return CAM_G;
  }

  function setSrc(kind) {
    src = kind;
    stage.dataset.src = kind;
    const info = kind === 'phone' ? tracker?.cameraInfo() : null; // 폰은 돌린 뒤 크기
    if (kind === 'demo') { VW = clip.w; VH = clip.h; }
    else if (kind === 'none') { VW = 1920; VH = 1080; }
    else { VW = info?.width || video.videoWidth || 1280; VH = info?.height || video.videoHeight || 960; }
    // 카메라 창은 카메라가 실제로 보는 범위 그대로다: 창의 비율을 영상 비율에 맞추고 바깥은 흐린 방이 채운다
    panel.style.setProperty('--feed-ar', String(+(VW / VH).toFixed(4)));
    panel.dataset.feedShape = VW >= VH ? 'landscape' : 'portrait';
    phoneBar.hidden = kind !== 'phone';
    rows.dist.title.textContent = input === 'phone' ? '서는 자리' : '거리 약 2m';
    lastPaint = '';
    layout();
  }

  function layout() {
    W = stage.clientWidth; H = stage.clientHeight;
    if (!W || !H) return;
    G = pickTarget();
    geo = geometry(W, H, VW, VH, src === 'phone' ? camrot : video);
    if (clip) {
      const [ox, oy] = geo.map(clip.O.x * VW, clip.O.y * VH);
      feed.style.transformOrigin = `${ox.toFixed(1)}px ${oy.toFixed(1)}px`;
    }
    applyDemo();
    layoutMarks();
    layoutRoom();
  }

  /** 흐린 방은 카메라 창을 중심으로 같은 영상을 크게 늘린 것: 창 안의 사람은 창 뒤에 가려지고 벽·바닥만 바깥으로 번진다 */
  function layoutRoom() {
    const p = panel.getBoundingClientRect(), s = stage.getBoundingClientRect();
    if (!p.width || !s.width) return;
    const cx = s.left - p.left + s.width / 2, cy = s.top - p.top + s.height / 2;
    const k = Math.max(1.6, 2 * Math.max(cx, p.width - cx) / s.width, 2 * Math.max(cy, p.height - cy) / s.height) * 1.04;
    const w = s.width * k, h = s.height * k;
    room.style.width = `${Math.round(w)}px`; room.style.height = `${Math.round(h)}px`;
    room.style.transform = `translate(${Math.round(cx - w / 2)}px, ${Math.round(cy - h / 2)}px)`;
  }

  /* ── 무대 표시: 받침대(③) · 꺾쇠(②) · 방향 화살표(①) · 발목 빛 점 ── */

  function layoutMarks() {
    marks.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const [cx, fy] = geo.map(G.cx * VW, G.fy * VH);
    const headY = geo.map(0, (G.fy - G.h) * VH)[1], h = fy - headY;
    // 받침대 반지름은 좌우 허용 폭(DX_OK)에 맞추되 몸 크기에 어울리게 묶는다
    const rx = clamp(DX_OK * VW * geo.s, 0.2 * h, 0.34 * h), ry = rx * 0.27;
    tgt = { cx, fy, headY, h, rx, ry };
    ellipse(M.shadow, cx, fy + ry * 0.38, rx * 1.1, ry * 1.12);
    for (const e of [...M.podium, M.rim, M.ripple]) ellipse(e, cx, fy, rx, ry);
    const d = arrowPath(stand.view, cx, fy, rx, ry);
    for (const p of M.arrow) p.setAttribute('d', d);
    // "약 2m" 이름표는 받침대 오른쪽(자리가 없으면 왼쪽)
    distTag.hidden = input === 'phone' || !active;
    if (!distTag.hidden) {
      const w = distTag.offsetWidth || 52, hh = distTag.offsetHeight || 24;
      const right = cx + rx + 12 + w <= W - 10;
      const x = right ? cx + rx + 12 : cx - rx - 12 - w;
      distTag.style.transform = `translate(${Math.round(x)}px, ${Math.round(fy - hh / 2)}px)`;
    }
    br = null; // 꺾쇠는 목표 자리에서 다시 시작
    drawMarks(0);
  }

  /** 지금 몸의 머리·발 높이와 두 발목(무대 픽셀). 시연은 확대 이동을 똑같이 적용한다. */
  function bodyNow() {
    if (!geo || step !== 'checking') return null;
    if (src === 'demo' && clip) {
      const J = clip.JG, f = J.frame.kpts, O = clip.O, { k, tx } = demoK();
      const P = (x, y) => geo.map((O.x + (x / VW - O.x) * k + tx) * VW, (O.y + (y / VH - O.y) * k) * VH);
      const xs = f.filter(Boolean).map((p) => p[0]);
      return { head: P(0, J.t)[1], foot: P(0, Math.max(...FEET.map((i) => f[i][1])))[1], ankles: [15, 16].map((i) => P(f[i][0], f[i][1])),
        left: P(Math.min(...xs), 0)[0], right: P(Math.max(...xs), 0)[0] };
    }
    if (!camDraw) return null;
    const k = camDraw.kpts, ok = (i) => k[i] && k[i][2] > 0.3;
    const feet = FEET.filter(ok).map((i) => k[i][1]);
    let head = null;
    const pts = camDraw.contour.flat();
    if (pts.length) head = Math.min(...pts.map((p) => p[1]));
    else if (ok(0) && ok(5) && ok(6)) { const sh = (k[5][1] + k[6][1]) / 2; head = k[0][1] - 0.6 * (sh - k[0][1]); }
    const xs = pts.length ? pts.map((p) => p[0]) : k.filter((p, i) => ok(i)).map((p) => p[0]);
    const xr = xs.length ? [geo.map(Math.min(...xs), 0)[0], geo.map(Math.max(...xs), 0)[0]].sort((p, q) => p - q) : [null, null];
    return {
      left: xr[0], right: xr[1],
      head: head == null ? null : geo.map(0, head)[1],
      foot: feet.length ? geo.map(0, Math.max(...feet))[1] : null,
      ankles: [15, 16].map((i) => (ok(i) ? geo.map(k[i][0], k[i][1]) : null)),
    };
  }

  function drawMarks(dt) {
    if (!tgt || !geo) return;
    const phase = step !== 'checking' ? 'idle' : ready ? 'ready' : 'checking';
    if (marks.dataset.phase !== phase) marks.dataset.phase = phase;
    marks.style.opacity = String(+GA.a.toFixed(3));
    for (const k of KEYS) {
      const c = CK[k], g = M.group[k];
      g.classList.toggle('is-on', !!c?.on);
      g.classList.toggle('is-fading', !!(c?.on && c.off != null)); // 700ms 유예 동안 서서히 흰색으로
    }
    // 준비 완료로 바뀌는 순간 받침대 가운데에서 빛 물결이 한 번 퍼진다
    const isReady = phase === 'ready';
    if (isReady && !marksReady && !reduceMq.matches && M.ripple.animate) {
      M.ripple.animate([{ opacity: 0.9, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(1.9)' }], { duration: 1100, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
    }
    marksReady = isReady;
    const body = bodyNow();
    // ② 꺾쇠: 기다릴 때는 목표 머리·발 높이(흰 L자), 통과하면 내 몸 둘레에 붙는다(에메랄드 L자)
    const snap = CK.full?.on && body?.head != null && body?.foot != null;
    const snapX = snap && body.left != null && body.right != null;
    const bodyCx = snapX ? (body.left + body.right) / 2 : 0;
    const bodyHalf = snapX ? Math.max((body.right - body.left) / 2 + 22, (body.foot - body.head) * 0.16) : 0;
    const want = {
      top: (snap ? body.head : tgt.headY) - 10,
      bottom: (snap ? body.foot : tgt.fy) + tgt.ry + 8,
      l: snapX ? bodyCx - bodyHalf : tgt.cx - tgt.rx - 16,
      r: snapX ? bodyCx + bodyHalf : tgt.cx + tgt.rx + 16,
    };
    const f = reduceMq.matches || !br ? 1 : 1 - Math.exp(-dt * 11);
    br = br ? Object.fromEntries(Object.keys(want).map((key) => [key, br[key] + (want[key] - br[key]) * f])) : want;
    const bp = bracketPath(clamp(br.top, 4, H - 40), clamp(br.bottom, 40, H - 4), clamp(br.l, 4, W - 40), clamp(br.r, 40, W - 4));
    for (const p of M.bracket) p.setAttribute('d', bp);
    // 내 위치: 발목 빛 점 두 개
    const inside = (p) => p && p[0] >= 0 && p[0] <= W && p[1] >= 0 && p[1] <= H;
    const ankles = body ? body.ankles : [null, null];
    M.ankles.forEach((c, i) => {
      const p = ankles[i], show = inside(p);
      c.style.visibility = show ? 'visible' : 'hidden';
      if (show) { c.setAttribute('cx', fx(p[0])); c.setAttribute('cy', fx(p[1])); }
    });
    // 받침대에서 벗어나 있으면 받침대 쪽 화살표 하나
    let mv = '';
    const seen = ankles.filter(inside);
    if (seen.length && distNow && distNow.framed && !CK.dist?.on) {
      const x = seen.reduce((a, p) => a + p[0], 0) / seen.length, y = seen.reduce((a, p) => a + p[1], 0) / seen.length;
      const vx = Math.abs(distNow.dx) > DX_OK ? -Math.sign(distNow.dx) : 0;
      const vy = distNow.toward; // +1 = 카메라 쪽(앞으로), -1 = 뒤로
      if (vx || vy) mv = movePath(x, y, vx, vy * 0.62, vx ? clamp(Math.abs(tgt.cx - x) - 6, 34, 72) : 46);
    }
    for (const p of M.move) p.setAttribute('d', mv);
  }

  /* ── 흐린 방 배경: 같은 영상을 96px 로 그려 늘린다(블러 필터를 큰 면에 걸지 않는다) ── */

  function drawRoom(now) {
    if (now - roomAt < ROOM_GAP_MS) return;
    roomAt = now;
    const source = src === 'phone' && stage.dataset.camrotReady === 'true' ? camrot : video;
    const live = src !== 'none' && (source !== video || video.readyState >= 2);
    if (live !== roomLive) { roomLive = live; panel.dataset.room = live ? 'live' : 'idle'; }
    if (!live) return;
    const w = ROOM_W, h = Math.max(24, Math.round(ROOM_W * VH / VW));
    if (room.width !== w || room.height !== h) { room.width = w; room.height = h; }
    const ox = w * 0.1, oy = h * 0.1;
    // 채도를 크게 낮추고, 좌우를 뒤집은 같은 장면을 반만 겹쳐 방이 좌우 대칭으로 보이게 한다(웹캠 거울 여부와 무관)
    rctx.save();
    rctx.filter = 'blur(3px) saturate(0.38) brightness(1.18)';
    try {
      rctx.globalAlpha = 1;
      rctx.drawImage(source, -ox, -oy, w + 2 * ox, h + 2 * oy);
      rctx.translate(w, 0); rctx.scale(-1, 1);
      rctx.globalAlpha = 0.5;
      rctx.drawImage(source, -ox, -oy, w + 2 * ox, h + 2 * oy);
    } catch { /* 아직 그릴 프레임이 없다 */ }
    rctx.restore();
    if (roomN++ % 10 === 0) tuneRoomFog(w, h); // 1초에 한 번
  }

  /** 어두운 영상일수록 안개를 짙게: 방이 회색으로 가라앉지 않고 SOMA 블루-라벤더로 보이게 한다 */
  function tuneRoomFog(w, h) {
    let px;
    try { px = rctx.getImageData(0, 0, w, h).data; } catch { return; } // 다른 출처 영상이면 기본 안개
    let sum = 0;
    for (let i = 0; i < px.length; i += 16) sum += 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
    const luma = sum / (px.length / 16) / 255;
    const fog = Math.round(clamp(0.5 + (0.78 - luma) * 0.9, 0.5, 0.82) * 100) / 100;
    if (fog !== roomFog) { roomFog = fog; panel.style.setProperty('--room-fog', String(fog)); }
  }

  /* ── 시연: 가까이 서 있다가 자리를 찾아가는 모습 ── */

  const demoK = () => { const left = (1 - D.p) * (1 - D.p); return { k: 1 + 0.5 * left, tx: 0.22 * left }; };
  function applyDemo() {
    if (src !== 'demo' || !geo) { feed.style.transform = ''; return; }
    const { k, tx } = demoK();
    feed.style.transform = `translate(${(tx * VW * geo.s).toFixed(1)}px, 0) scale(${k.toFixed(4)})`;
  }

  function demoObs() {
    const f = clip.JG.frame.kpts, O = clip.O, { k, tx } = demoK();
    const nx = (x) => O.x + (x / VW - O.x) * k + tx, ny = (y) => O.y + (y / VH - O.y) * k;
    const m = SETUP_CONFIG.margin;
    const shY = Math.min(ny(f[5][1]), ny(f[6][1])), footY = Math.max(...FEET.map((i) => ny(f[i][1])));
    const shoulderOut = shY < m, feetOut = footY > 1 - m, sideOut = REQUIRED.some((i) => nx(f[i][0]) < m || nx(f[i][0]) > 1 - m);
    let message = '';
    if (shoulderOut && feetOut) message = '한 걸음 뒤로 가 주세요. 어깨부터 발끝까지 보여야 해요';
    else if (feetOut) message = '발끝까지 화면에 보이게 해 주세요';
    else if (shoulderOut) message = '어깨가 잘려요. 한 걸음 뒤로 가 주세요';
    else if (sideOut) message = '화면 가운데로 이동해 주세요';
    const sw = Math.hypot(f[5][0] - f[6][0], f[5][1] - f[6][1]);
    const sm = [(f[5][0] + f[6][0]) / 2, (f[5][1] + f[6][1]) / 2], hm = [(f[11][0] + f[12][0]) / 2, (f[11][1] + f[12][1]) / 2];
    const tl = Math.hypot(sm[0] - hm[0], sm[1] - hm[1]);
    return { present: true, view: classifyView(sw / tl), fr: { ok: !shoulderOut && !feetOut && !sideOut, message }, spanN: footY - shY, cxN: nx(hm[0]) };
  }

  function setDemoTime(t) {
    demoT = t;
    D.p = clamp((t - WALK_DELAY) / WALK_SEC);
    applyDemo();
  }

  /** 아래 유리 막대 왼쪽 원형 버튼: 시연은 일시정지/다시 보기, 올린 영상은 다른 영상 고르기 */
  function setDockAction(act) {
    dockAct = act;
    dockBtn.hidden = !act;
    if (!act) return;
    const label = { pause: '일시정지', replay: '다시 보기', file: '다른 영상 고르기' }[act];
    dockBtn.dataset.act = act;
    dockBtn.title = label;
    if (dockLabel.textContent !== label) dockLabel.textContent = label; // 이름이 바뀌는 버튼이라 aria-pressed 는 쓰지 않는다
  }

  function syncDemoButton() {
    if (dockAct === 'pause' || dockAct === 'replay') setDockAction(playing ? 'pause' : 'replay');
    stage.dataset.playing = String(playing);
  }

  function replayDemo() {
    resetChecks();
    if (reduceMq.matches) { playing = false; finishDemo(); } else { playing = true; setDemoTime(0); }
    syncDemoButton();
  }

  function finishDemo() {
    playing = false; GA.a = 1;
    setDemoTime(WALK_DELAY + WALK_SEC);
    observe(demoObs(), true);
  }

  /* ── 카메라 프레임 ── */

  function adaptFrame(frame) {
    const X = (x) => (src === 'cam' ? 1 - x : x) * VW, Y = (y) => y * VH; // 웹캠만 거울
    const kpts = [];
    for (const [ci, mi] of COCO_MAP) { const p = frame.lm[mi]; kpts[ci] = [X(p.x), Y(p.y), p.v]; }
    return { kpts, contour: (frame.contour || []).map((poly) => poly.map(([x, y]) => [X(x), Y(y)])) };
  }

  function camObs(frame) {
    const fr = evaluateFraming(frame, SETUP_CONFIG);
    if (!fr.present) return { present: false };
    const vr = viewRatio(frame), lm = frame.lm;
    const ys = [27, 28, 29, 30, 31, 32].map((i) => lm[i]).filter((p) => p && p.v > 0.3).map((p) => p.y);
    const spanN = ys.length ? Math.max(...ys) - Math.min(lm[11].y, lm[12].y) : 0;
    const hx = (lm[23].x + lm[24].x) / 2;
    return { present: true, view: vr ? classifyView(vr.ratio) : null, fr, spanN, cxN: src === 'cam' ? 1 - hx : hx };
  }

  function onCamFrame(frame) {
    if (!active || step !== 'checking' || !['cam', 'file', 'phone'].includes(src)) return;
    lastFrameAt = performance.now();
    if (src === 'phone') { // 돌린 뒤 크기가 바뀌면(첫 프레임, 회전) 자리를 다시 잡는다
      stage.dataset.camrotReady = 'true';
      const info = tracker.cameraInfo();
      if (info && (info.width !== VW || info.height !== VH)) setSrc('phone');
    }
    camDraw = frame ? adaptFrame(frame) : null;
    const obs = frame ? camObs(frame) : { present: false };
    if (src !== 'phone') { observe(obs); return; }
    const r = phoneGuideStep(obs.present ? frame : null);
    obs.guide = r.guide;
    observe(obs);
    phoneFeedback(r.guide, r.changed);
  }

  /* ── 폰 거리 안내: 체크줄·폰 화면·소리가 모두 guideSm.shown 하나를 쓴다 ── */

  function knownPitch() {
    const o = link?.orient;
    if (!o || !Number.isFinite(o.pitch)) return null;
    return o.sensor === false && o.pitch === 0 ? null : o.pitch; // 센서 없는 폰은 0 을 보내 온다
  }

  function phoneGuideStep(frame) {
    const raw = frame
      ? placementGuide({ ...placementMeasure(frame.lm), pitch: knownPitch(), cx: (frame.lm[23].x + frame.lm[24].x) / 2, exercise: exId, stage: placeStage, prev: guideSm.shown })
      : { text: '화면 안에 서 주세요', arrow: null, ok: false, bodyPct: null, silent: true, rule: 0, stage: placeStage, stand: stand.text };
    const r = guideSm.update(raw, performance.now());
    if (r.guide?.ok && placeStage === 'phone') { placeStage = 'stand'; standSpoken = false; }
    return r;
  }

  const guideMsg = (g) => ({ type: 'guide', text: g.text, arrow: g.arrow, ok: g.ok, bodyPct: g.bodyPct, stage: g.stage || placeStage, stand: stand.text });

  function hush() { try { window.speechSynthesis?.cancel(); } catch { /* 소리를 못 멈춰도 진행에는 문제없다 */ } }
  function speak(text) {
    if (!('speechSynthesis' in window)) return false;
    try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.lang = 'ko-KR'; speechSynthesis.speak(u); } catch { /* 소리가 안 나도 화면 안내는 된다 */ }
    return true;
  }
  function speakGuide(text, now) {
    if (now - lastSpeakAt < SPEAK_GAP_MS || !speak(text)) return false;
    lastSpeakAt = now;
    return true;
  }

  const group = () => placeGroup(link?.orient?.physical || 0);

  function rememberPlace(g, now) {
    if (!g.ok) { okSince = null; okSaved = false; return; }
    okSince ??= now;
    if (okSaved || now - okSince < PLACE_HOLD_MS || !link) return;
    okSaved = true;
    savePlace(localStorage, LAPTOP_PLACE_KEY, group(), makePlaceRecord({ guide: g, orient: link.orient, hello: link.hello, rotOffset: link.offset }));
    paintPlace();
  }

  function phoneFeedback(g, changed) {
    if (!g) return;
    const now = performance.now();
    gShown = g;
    rememberPlace(g, now);
    if (autoCount !== null) return; // 초읽기 중에는 초읽기 문구와 소리만 낸다
    if (changed) link?.send(guideMsg(g));
    if (!g.silent && g.text !== spokenText) { if (speakGuide(g.text, now)) spokenText = g.text; }
    else if (placeStage === 'stand' && !standSpoken && g.ok && speakGuide(stand.text, now)) standSpoken = true;
  }

  function resetGuide() {
    cancelAutoStart();
    guideSm.reset();
    gShown = null; placeStage = 'phone'; spokenText = null; standSpoken = false; okSince = null; okSaved = false; lastReadyBuzz = false;
    hush();
  }

  /* ── 폰: 준비가 이어지면 3초를 세고 시작한다 ── */

  function cancelAutoStart() {
    clearInterval(autoTimer); autoTimer = 0;
    countdownBadSince = null;
    if (autoCount === null) return;
    autoCount = null; lastPaint = '';
    emit();
  }

  function announceAutoCount(sec) {
    speak(String(sec));
    link?.send({ type: 'guide', text: `${sec}초 뒤 시작해요`, arrow: null, ok: true, bodyPct: gShown?.bodyPct ?? null, stage: 'stand', stand: stand.text });
    setStatus(`좋아요 · ${sec}초 뒤 자동으로 시작해요`, { state: 'good', num: String(sec), kicker: '자리 확인 완료 · 자동 시작' });
    emit();
  }

  function startAutoStart() {
    if (autoTimer) return;
    autoCount = 3;
    countdownBadSince = null;
    announceAutoCount(autoCount);
    autoTimer = setInterval(() => {
      if (src !== 'phone' || step !== 'checking' || !ready || performance.now() - lastFrameAt > 700) {
        cancelAutoStart();
        return;
      }
      autoCount -= 1;
      if (autoCount <= 0) {
        clearInterval(autoTimer); autoTimer = 0; autoCount = null;
        speak('시작');
        go();
        return;
      }
      announceAutoCount(autoCount);
    }, 1000);
  }

  /* ── 점검 3줄 ── */

  function stepCheck(c, cond, now, force) {
    if (force) { c.on = cond; c.since = c.off = null; return; }
    if (cond) {
      c.off = null;
      if (!c.on) { c.since ??= now; if (now - c.since >= HOLD_ON) { c.on = true; c.since = null; } }
    } else {
      c.since = null;
      if (c.on) { c.off ??= now; if (now - c.off >= HOLD_OFF) { c.on = false; c.off = null; } }
    }
  }

  function hintsFor(obs, r, dx) {
    if (!obs.present) {
      const t = step === 'checking' ? '카메라 앞에 서 주세요' : '';
      return { view: t, full: t, dist: t };
    }
    const phone = src === 'phone', framed = obs.fr.ok;
    const view = phone && placeStage === 'stand' && obs.view
      ? (VIEW_KEY[obs.view] === stand.view ? `${stand.label} 방향이 맞아요` : `지금은 ${VIEW_NAME[obs.view]}이에요. ${stand.text}`)
      : VIEW_HINT[obs.view] || '몸통이 잘 안 보여요';
    const full = framed ? '어깨부터 발끝까지 보여요' : (obs.fr.message || '전신이 잘 안 보여요');
    let dist;
    if (phone) dist = obs.guide?.ok === false ? obs.guide.text : !framed ? '전신이 보이면 확인해요' : obs.guide?.bodyPct == null ? '서는 자리를 재고 있어요' : `몸이 화면 높이의 ${obs.guide.bodyPct}%예요`;
    else if (!framed) dist = '전신이 보이면 확인해요';
    else if (r < RATIO_OK[0]) dist = '한 걸음 앞으로 와 주세요';
    else if (r > RATIO_OK[1]) dist = '한 걸음 뒤로 가 주세요';
    else if (Math.abs(dx) > DX_OK) dist = `받침대 쪽으로 조금 ${dx > 0 ? '왼쪽' : '오른쪽'}으로 가 주세요`;
    else dist = '받침대 위에 섰어요';
    return { view, full, dist };
  }

  function observe(obs, force = false) {
    const now = performance.now(), span = ghostSpanN();
    const framed = !!(obs.present && obs.fr.ok);
    const r = framed && span > 0 ? obs.spanN / span : 0;
    const dx = obs.present ? obs.cxN - G.cx : 0;
    const cond = {
      view: !!(obs.present && obs.view), // 방향은 막지 않는다: 어떤 실수를 볼지만 정한다
      full: framed,
      dist: src === 'phone' ? framed && !!obs.guide?.ok : framed && r >= RATIO_OK[0] && r <= RATIO_OK[1] && Math.abs(dx) <= DX_OK,
    };
    for (const k of KEYS) stepCheck(CK[k], cond[k], now, force);
    const all = KEYS.every((k) => CK[k].on);
    const dt = readyTickAt == null ? 0 : clamp(now - readyTickAt, 0, 250);
    readyTickAt = now;
    if (force) { ready = all; readyAcc = all ? HOLD_READY : 0; readyOffSince = null; }
    else if (all) { readyOffSince = null; readyAcc = Math.min(HOLD_READY, readyAcc + dt); ready = readyAcc >= HOLD_READY; }
    else {
      readyOffSince ??= now;
      if (now - readyOffSince >= HOLD_OFF) { readyAcc = Math.max(0, readyAcc - dt); ready = false; }
    }
    // 받침대 쪽 화살표 재료: 좌우는 dx, 앞뒤는 크기 비율(폰은 폰 안내의 화살표)
    const toward = src === 'phone' ? ({ back: -1, forward: 1 }[obs.guide?.arrow] || 0)
      : !framed ? 0 : r < RATIO_OK[0] ? 1 : r > RATIO_OK[1] ? -1 : 0;
    distNow = { framed, dx: src === 'phone' ? 0 : dx, toward };
    paint(hintsFor(obs, r, dx), !!obs.present, KEYS.find((k) => !cond[k]));
    if (src === 'phone' && step === 'checking') {
      const allCond = cond.view && cond.full && cond.dist;
      if (autoCount !== null) {
        if (allCond) countdownBadSince = null;
        else {
          countdownBadSince ??= now;
          if (now - countdownBadSince >= 250) cancelAutoStart();
        }
      } else if (ready) {
        startAutoStart();
      }
    }
  }

  function defaultSub(k) {
    if (k === 'view') return `받침대 화살표처럼 ${DIRECTION[stand.view]}으로 서 주세요`;
    if (k === 'full') return '어깨부터 발끝까지 화면 안에';
    return input === 'phone' ? `몸이 화면 높이의 ${bodyRangeText(exId)}` : '받침대 위에 서기';
  }

  function paint(hint, present, todo) { // todo = 지금 안 맞는 첫 항목. 상태 문구에는 고칠 것 하나만 보인다
    const key = `${todo}|${KEYS.map((k) => `${+CK[k].on}${hint[k]}`).join('|')}|${ready}|${step}|${present}|${src}|${exId}`;
    if (key === lastPaint) return;
    lastPaint = key;
    for (const k of KEYS) {
      const { li, sub, state } = rows[k], on = CK[k].on;
      li.classList.toggle('is-on', on);
      li.classList.toggle('is-need', !on && present && !!hint[k]);
      const text = step === 'checking' && hint[k] ? hint[k] : defaultSub(k);
      if (sub.textContent !== text) sub.textContent = text;
      const word = on ? '확인됨' : '대기';
      if (state.textContent !== word) state.textContent = word;
    }
    if (step === 'checking' && autoCount === null) {
      // 안내 막대: 고칠 것 하나만 문장으로, 몇 번째 확인인지는 번호로(드로어 체크와 같은 번호)
      const done = KEYS.filter((k) => CK[k].on).length;
      if (ready) {
        statusWant = '준비됐어요 · 이 자리예요';
        guideWant = { state: 'good', num: '', kicker: '자리 확인 완료 · 3/3' };
      } else {
        const k = todo || KEYS.find((x) => !CK[x].on) || 'dist';
        statusWant = todo ? hint[todo] : '좋아요, 그대로 있어 주세요';
        guideWant = { state: 'guide', num: String(KEYS.indexOf(k) + 1), kicker: `자리 확인 ${done}/3 · ${CHECK_NAME[k]()}` };
      }
    }
    if (src === 'phone' && ready !== lastReadyBuzz) { lastReadyBuzz = ready; if (ready) link?.send({ type: 'buzz', ms: 120 }); }
    const calib = step !== 'checking' ? 'idle' : ready ? 'ready' : 'checking';
    for (const n of lit) if (n.dataset.calib !== calib) n.dataset.calib = calib;
    emit();
  }

  let lastEmit = '';
  function snapshot() { return { ready: ready && step === 'checking', step, src, input, fileReady, countdown: autoCount }; }
  function emit() {
    const s = snapshot(), key = JSON.stringify(s);
    if (key === lastEmit) return;
    lastEmit = key;
    onChange(s);
  }

  function resetChecks() {
    cancelAutoStart();
    CK = Object.fromEntries(KEYS.map((k) => [k, { on: false, since: null, off: null }]));
    ready = false; readyAcc = 0; readyTickAt = null; readyOffSince = null; lastPaint = '';
    observe({ present: false }, true);
  }

  /* ── 문구·버튼 ── */

  const guideKey = () => { const g = statusWant ? guideWant : NO_GUIDE; return `${statusWant}|${g.state}|${g.num}|${g.kicker}`; };

  /** 안내 막대에 지금 문구를 바로 보인다. 문장은 라이브 영역(#setup-status) 하나로만 읽힌다. */
  function showStatus() {
    const g = statusWant ? guideWant : { ...NO_GUIDE, kicker: IDLE_GUIDE.kicker };
    shownGuide = guideKey();
    const text = statusWant || IDLE_GUIDE.text;
    if (statusEl.textContent !== text) statusEl.textContent = text;
    const state = statusWant ? g.state : 'idle';
    if (guideEl.dataset.state !== state) guideEl.dataset.state = state;
    if (guideNum.textContent !== g.num) guideNum.textContent = g.num;
    if (guideKicker.textContent !== g.kicker) guideKicker.textContent = g.kicker;
    statusAt = performance.now();
  }

  function setStatus(text, guide = NO_GUIDE) { // 바로 바꾸는 문구(불러오는 중 등)
    statusWant = text || '';
    guideWant = guide;
    showStatus();
  }

  /** 왼쪽 위 흰 유리 상태 캡슐: 무엇을 보고 있는지 + 지금 단계 */
  function paintChip() {
    let text = '', tone = 'wait';
    if (step !== 'idle' && src !== 'none') {
      const what = src === 'demo' ? `${getExercise(exId).name} 시연` : SOURCE_LABEL[src];
      const phase = autoCount !== null ? `${autoCount}초 뒤 시작` : step !== 'checking' ? '준비 중' : ready ? '준비 완료' : '자리 찾는 중';
      text = `${what} · ${phase}`;
      tone = step !== 'checking' ? 'wait' : ready ? 'ok' : 'live';
    }
    chip.hidden = !text;
    if (chip.textContent !== text) chip.textContent = text;
    if (chip.dataset.tone !== tone) chip.dataset.tone = tone;
  }

  function setOverlay({ title = '', text = '', actions = [], center = false } = {}) {
    const ov = $('setup-overlay'), hadFocus = ov.contains(document.activeElement);
    $('setup-overlay-title').textContent = title;
    $('setup-overlay-text').textContent = text;
    $('setup-overlay-actions').replaceChildren(...actions);
    ov.dataset.center = String(center);
    ov.hidden = !title && !text && !actions.length;
    if (hadFocus) (actions[0] || stage).focus({ preventScroll: true });
  }

  function actionButton(label, onClick) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'btn-secondary'; b.textContent = label;
    b.addEventListener('click', onClick);
    return b;
  }

  const standForCamera = (t) => t.replaceAll('폰을', '카메라를'); // 폰이 아닌 입력에서는 "카메라"라고 부른다
  const pickFile = () => $('setup-file').click();

  /* ── 입력 바꾸기 ── */

  function forgetFile() {
    if (fileReady || pendingSave) cleanup = Promise.resolve(pendingSave).then(clearPendingVideo);
    fileReady = false; pendingSave = null;
  }

  function cancelAll() {
    gen += 1;
    cancelAutoStart();
    forgetFile();
    tracker?.stop();
    liveKind = null; loading = false; playing = false; camDraw = null;
    setDockAction(null);
    camrot.getContext('2d')?.clearRect(0, 0, camrot.width, camrot.height);
    delete stage.dataset.camrotReady;
    video.pause();
    video.srcObject = null; video.removeAttribute('src'); video.load();
    video.controls = false; video.loop = false;
    delete video.dataset.live; delete video.dataset.mirror; delete video.dataset.fit;
    delete stage.dataset.playing;
    const hadFocusInPane = !pane.hidden && pane.contains(document.activeElement);
    if (!pane.hidden) pane.hidden = true;
    if (hadFocusInPane) stage.focus({ preventScroll: true });
  }

  function rest(nextStep = 'idle') { // 영상 없는 기본 무대
    step = nextStep;
    setSrc('none');
    resetChecks();
    setStatus('');
    setOverlay();
  }

  function syncInput(next) {
    if (input === next) return;
    input = next;
    stage.dataset.mode = next;
    onInputSync(next);
  }

  function openInput() {
    if (input === 'demo') { startDemo(); return; }
    if (input === 'phone' && phoneAlive()) { startPhone(link.stream); return; }
    cancelAll();
    rest();
    if (input === 'webcam') showWebcamIntro();
    else if (input === 'file') showFileIntro();
    else showPhonePane();
  }

  function fail(title, text, retry) {
    cancelAll();
    rest();
    setOverlay({ title, text, actions: retry ? [actionButton('다시 시도', retry)] : [], center: true });
  }

  async function startDemo() {
    syncInput('demo');
    cancelAll();
    const my = gen, id = exId;
    rest('starting');
    loading = true;
    setStatus('시연 영상을 불러오는 중...');
    try {
      const c = await loadClip(id);
      if (my !== gen) return;
      clip = c;
      video.dataset.fit = getExercise(id).orientation === 'landscape' ? 'cover' : 'contain';
      stage.dataset.orientation = getExercise(id).orientation;
      video.src = c.url;
      await waitVideo(video);
      if (my !== gen) return;
      await seekVideo(video, c.t); // 시연은 서 있는 자세 한 프레임에서 시작한다
      if (my !== gen) return;
      video.pause();
    } catch (e) {
      if (my !== gen) return;
      console.error('[setup] 시연 영상 실패', e);
      fail('시연 영상을 불러오지 못했어요', '인터넷 연결을 확인하거나 웹캠으로 진행해 주세요.', startDemo);
      return;
    }
    D.p = 0;
    step = 'checking'; loading = false;
    setSrc('demo');
    setOverlay();
    setDockAction('pause');
    replayDemo();
    showStatus();
  }

  function showWebcamIntro() {
    setOverlay({
      title: '웹캠으로 서는 자리 맞추기',
      text: `${standForCamera(stand.short)}. 카메라 영상은 이 기기 안에서만 처리해요.`,
      actions: [actionButton('웹캠 켜기', startCamera)],
      center: true,
    });
  }

  const getTracker = () => (tracker ||= new SetupTracker({ onFrame: onCamFrame, onStatus: (s) => { if (step === 'starting') setStatus(s); } }));

  function beginChecking() {
    step = 'checking'; loading = false;
    stage.dataset.playing = 'true';
    resetChecks();
    tracker.start();
  }

  async function startCamera() {
    syncInput('webcam');
    cancelAll();
    const my = gen, current = () => my === gen;
    rest('starting');
    loading = true; liveKind = 'cam';
    setOverlay({ title: '카메라 권한을 허용해 주세요', center: true });
    let opened = false;
    try {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        fail('이 브라우저는 웹캠을 쓸 수 없어요', '시연 영상이나 폰 카메라로 진행해 주세요.');
        return;
      }
      const t = getTracker();
      if (!await t.openWebcam(video, current)) return;
      opened = true;
      video.dataset.live = 'true'; video.dataset.mirror = 'true';
      for (const track of video.srcObject.getVideoTracks()) {
        track.addEventListener('ended', () => { if (current()) fail('카메라 연결이 끊겼어요', '카메라를 확인하고 다시 켜 주세요.', startCamera); });
      }
      setOverlay();
      setSrc('cam');
      setStatus('자세 인식 모델을 불러오는 중... (처음엔 몇 초 걸려요)');
      await Promise.all([t.ready(), ensureGhosts()]);
      if (current()) beginChecking();
    } catch (e) {
      if (!current()) return;
      console.error('[setup] 웹캠 실패', e);
      if (opened) fail('자세 인식을 시작하지 못했어요', '인터넷 연결을 확인해 주세요. 자리 확인을 건너뛰고 바로 시작할 수도 있어요.', startCamera);
      else fail('웹캠을 켜지 못했어요', WEBCAM_ERROR[e?.name] || describeMediaError(e), startCamera);
    }
  }

  function showFileIntro() {
    setOverlay({
      title: '운동한 영상으로 점검하기',
      text: `${standForCamera(stand.short)}. 머리부터 발끝까지 보이는 영상을 골라 주세요. 영상은 서버로 보내지 않아요.`,
      actions: [actionButton('영상 고르기', pickFile)],
      center: true,
    });
  }

  async function chooseFile(file) {
    if (!file || !active) return;
    syncInput('file');
    cancelAll();
    const my = gen, current = () => my === gen;
    rest('starting');
    loading = true;
    setStatus('영상을 준비하는 중...');
    try {
      if (file.type && !file.type.startsWith('video/')) throw new Error('동영상 파일이 아니에요');
      const t = getTracker();
      await t.useFile(video, file);
      if (!current()) return;
      video.loop = true; video.controls = true;
      setSrc('file');
      setOverlay();
      setDockAction('file');
    } catch (e) {
      if (!current()) return;
      fail('영상을 열지 못했어요', '다른 동영상 파일을 골라 주세요.', pickFile);
      return;
    }
    await cleanup;
    if (!current()) return;
    pendingSave = savePendingVideo(file);
    const saved = await pendingSave;
    if (!current()) return;
    pendingSave = null; fileReady = saved;
    emit();
    if (!saved) {
      fail('영상을 코치 화면으로 넘기지 못해요', '이 브라우저의 저장 공간을 쓸 수 없어요. 시연 영상이나 웹캠으로 진행해 주세요.', pickFile);
      return;
    }
    try {
      setStatus('자세 인식 모델을 불러오는 중... (처음엔 몇 초 걸려요)');
      await Promise.all([tracker.ready(), ensureGhosts()]);
      if (!current()) return;
      await video.play();
      if (current()) beginChecking();
    } catch (e) {
      if (!current()) return;
      console.error('[setup] 영상 점검 실패', e);
      step = 'idle'; loading = false;
      resetChecks();
      setStatus('자세 인식을 시작하지 못했어요. 자리 확인을 건너뛰고 시작할 수 있어요');
    }
  }

  /* ── 폰 연결 ── */

  const phoneAlive = () => !!(link && link.stream && link.status === 'connected');

  function showPhonePane() {
    pane.hidden = false;
    paintPlace(); paintRelink();
  }

  function paintRelink() {
    $('setup-relink').textContent = phoneAlive() ? '폰 영상 보기' : '폰 연결 다시 하기';
  }

  function paintLink(s, info) {
    const badge = $('phone-status'), [text, tone] = LINK_TEXT[s] || [String(s), 'accent'];
    const shown = s === 'error' && typeof info === 'string' ? info
      : s === 'starting' && info === 'blocked' ? '다른 창이 같은 번호를 쓰는지 확인 중...'
        : s === 'starting' && info === 'renewed' ? '새 방 번호로 준비 중' : text;
    if (badge.textContent !== shown) badge.textContent = shown;
    badge.dataset.tone = tone;
    paintPlace(); paintRelink();
    if (s === 'lost' && liveKind === 'phone') { resetGuide(); openInput(); }
  }

  function paintRoom() {
    if (!link) return;
    $('phone-room').textContent = link.room.toUpperCase();
    $('phone-open-link').href = link.url;
    link.renderQr($('phone-qr')).then((ok) => {
      if (!ok) $('phone-qr').setAttribute('aria-label', 'QR을 그리지 못했어요. 폰에서 방 번호를 입력해 주세요');
    });
  }

  function relinkNote(text) { $('relink-note').textContent = text || ''; }

  function paintPlace() {
    let rec = null;
    try { rec = link?.status === 'connected' ? readPlaces(localStorage, LAPTOP_PLACE_KEY)[group()] : null; } catch { rec = null; }
    $('pl-place').hidden = !rec;
    if (!rec) return;
    const text = describePlace(group(), rec, link.hello?.lens || null), node = $('pl-place-text');
    if (node.textContent !== text) node.textContent = text;
  }

  function paintRotation() {
    const rot = link ? link.rotation() : 0, text = rot ? `화면 ${rot}° 돌려서 봐요` : '', node = $('pl-rotv');
    if (node.textContent !== text) node.textContent = text;
  }

  function onPhoneMsg(msg) {
    if (msg.type === 'hello') paintPlace();
    if (msg.type !== 'orient' || !link) return;
    if (!offsetRestored) { // 돌리기 값이 따로 없으면 저장된 자리의 값을 이어받는다
      offsetRestored = true;
      const rec = readPlaces(localStorage, LAPTOP_PLACE_KEY)[placeGroup(msg.physical || 0)];
      if (rec && !link.hasStoredOffset() && Number.isFinite(rec.rotOffset) && rec.rotOffset) link.setOffset(rec.rotOffset);
    }
    paintPlace(); paintRotation();
  }

  function onRoomChange(_room, reason) {
    paintRoom();
    relinkNote(reason === 'conflict' ? '다른 창이 같은 방 번호를 쓰고 있어서 새 방 번호로 바꿨어요. 폰에서 QR을 다시 읽어 주세요.' : '새 방 번호로 바꿨어요. 폰에서 QR을 다시 읽어 주세요.');
  }

  async function startPhone(stream) {
    if (!active || !stream) return;
    syncInput('phone');
    cancelAll(); resetGuide();
    const my = gen, current = () => my === gen;
    rest('starting');
    loading = true; liveKind = 'phone';
    relinkNote('');
    setStatus('폰 영상을 불러오는 중...');
    try {
      const t = getTracker();
      await t.useStream(video, stream, {
        getRotation: () => link?.rotation() ?? 0,
        onRotate: () => { camDraw = null; resetGuide(); resetChecks(); },
        display: camrot,
      });
      if (!current()) return;
      video.dataset.live = 'true';
      setSrc('phone');
      setStatus('자세 인식 모델을 불러오는 중... (처음엔 몇 초 걸려요)');
      await Promise.all([t.ready(), ensureGhosts()]);
      if (!current()) return;
      beginChecking();
      link?.send({ type: 'state', page: 'setup', step: 'checking' });
    } catch (e) {
      if (!current()) return;
      console.error('[setup] 폰 영상 실패', e);
      cancelAll(); rest(); showPhonePane();
      relinkNote('폰 영상으로 자리를 확인하지 못했어요. 다시 시도하거나 자리 확인을 건너뛰고 시작해 주세요.');
    }
  }

  // 폰은 붙어 있는데 다른 화면을 보고 있으면 영상으로 돌아가고, 아니면 폰에 reset 을 보내고 연결을 새로 만든다.
  async function relinkPhone() {
    if (relinking || !link) return;
    if (phoneAlive() && !(src === 'phone' && step === 'checking')) { startPhone(link.stream); return; }
    relinking = true;
    const old = link, newRoom = old.unavailable > 0 || old.status === 'error';
    const buttons = [$('setup-relink'), $('setup-live-relink')];
    buttons.forEach((b) => b.setAttribute('aria-disabled', 'true'));
    try {
      old.resetOffset(); offsetRestored = true;
      resetGuide();
      if (input === 'phone') { cancelAll(); rest(); showPhonePane(); stage.focus({ preventScroll: true }); }
      relinkNote('폰 연결을 다시 하는 중이에요...');
      const next = await restartLink(old, { newRoom });
      if (!active || link !== old) { next.destroy(); return; }
      link = next;
      if (newRoom) paintRoom();
      paintRotation();
      relinkNote(newRoom ? '새 방 번호로 바꿨어요. 폰에서 QR을 다시 읽어 주세요.' : '다시 연결하는 중이에요. 안 붙으면 폰 화면의 "다시 시도"를 눌러 주세요.');
    } catch (e) {
      console.error('[setup] 폰 다시 연결 실패', e);
      relinkNote('다시 연결하지 못했어요. 페이지를 새로 열어 주세요.');
    } finally {
      relinking = false;
      buttons.forEach((b) => b.removeAttribute('aria-disabled'));
    }
  }

  function rotatePhone() { if (link) { link.rotateManual(); paintRotation(); } }

  function startLink() {
    offsetRestored = false;
    link = new PhoneLink({ onStream: startPhone, onStatus: paintLink, onMessage: onPhoneMsg, onRoom: onRoomChange });
    paintRoom(); paintRotation(); relinkNote('');
    paintLink(link.status);
    link.start();
    beat = setInterval(() => { // 폰이 다시 붙었을 때를 위해 상태와 안내를 2초마다 다시 보낸다
      link?.send({ type: 'state', page: 'setup', step: ready ? 'ready' : step });
      if (src === 'phone' && gShown && autoCount === null) link?.send(guideMsg(gShown));
    }, 2000);
  }

  /* ── 화면 갱신 ── */

  function tick(now) {
    raf = requestAnimationFrame(tick);
    const dt = Math.min(0.1, (now - lastTick) / 1000);
    lastTick = now;
    if (GA.a < 1 && ghostNow()) GA.a = reduceMq.matches ? 1 : Math.min(1, GA.a + dt / TRACE_SEC); // 무대 표시가 서서히 나타난다
    if (src === 'demo' && step === 'checking') {
      const moving = playing;
      if (playing) {
        if (reduceMq.matches) finishDemo(); else setDemoTime(demoT + dt);
        if (D.p >= 1) playing = false;
        if (!playing) syncDemoButton();
      }
      if (moving || !ready) observe(demoObs());
    }
    drawMarks(dt);
    drawRoom(now);
    if (src === 'phone' && autoCount !== null && now - lastFrameAt > 700) cancelAutoStart();
    if (guideKey() !== shownGuide && (ready || now - statusAt > STATUS_GAP_MS)) showStatus();
    paintChip();
  }

  /* ── 열고 닫기 ── */

  function open({ exerciseId, input: nextInput }) {
    const first = !active, exChanged = first || exerciseId !== exId, inputChanged = first || nextInput !== input;
    if (!exChanged && !inputChanged) return;
    active = true;
    exId = exerciseId; stand = standFor(exId); input = nextInput;
    stage.dataset.mode = input;
    if (first) {
      GA.a = reduceMq.matches ? 1 : 0;
      ensureGhosts().catch(() => {});
      lastTick = performance.now(); raf = requestAnimationFrame(tick);
      startLink();
    }
    // 카메라가 켜져 있으면 그대로 두고 잔상과 점검만 새 종목으로 바꾼다
    const keeps = !inputChanged && ((liveKind === 'cam' && input === 'webcam') || (liveKind === 'phone' && input === 'phone'));
    if (keeps) { resetGuide(); setSrc(src); resetChecks(); return; }
    openInput();
  }

  function close() {
    if (!active) return;
    active = false;
    resetGuide();
    cancelAll();
    rest();
    cancelAnimationFrame(raf);
    clearInterval(beat);
    link?.destroy(); link = null;
    chip.hidden = true; distTag.hidden = true;
  }

  function prepareNavigate() {
    cancelAutoStart();
    if (src === 'phone') link?.send({ type: 'state', page: 'run', step: 'starting' });
    tracker?.stop();
  }

  function go() { prepareNavigate(); location.href = getGoUrl(); }

  /* ── 연결 ── */

  resetChecks();
  $('pl-rot').addEventListener('click', rotatePhone);
  $('setup-live-rot').addEventListener('click', rotatePhone);
  $('setup-relink').addEventListener('click', relinkPhone);
  $('setup-live-relink').addEventListener('click', relinkPhone);
  $('setup-live-qr').addEventListener('click', () => { resetGuide(); cancelAll(); rest(); showPhonePane(); $('setup-relink').focus(); });
  $('pl-place-clear').addEventListener('click', () => {
    clearPlace(localStorage, LAPTOP_PLACE_KEY, group()); okSaved = false; okSince = null; paintPlace();
    $('setup-relink').focus();
  });
  const dist = $('phone-dist-details');
  dist.addEventListener('toggle', async () => { // 표가 다 펼쳐지면 안내판 안에서 끝까지 보이게 내린다
    if (!dist.open) return;
    await Promise.allSettled(dist.getAnimations({ subtree: true }).map((a) => a.finished));
    if (dist.open) pane.scrollTo({ top: pane.scrollHeight, behavior: reduceMq.matches ? 'auto' : 'smooth' });
  });
  const ro = new ResizeObserver(() => { if (active) layout(); });
  ro.observe(stage); ro.observe(panel);
  document.fonts?.ready.then(() => { if (active && geo) layoutMarks(); }); // 이름표 폭이 글꼴을 따라 바뀐다
  dockBtn.addEventListener('click', () => {
    if (dockAct === 'file') pickFile();
    else if (playing) { playing = false; syncDemoButton(); }
    else replayDemo();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden && src === 'file') video.pause(); });
  addEventListener('pagehide', () => { tracker?.stop(); hush(); }); // 폰 연결은 PhoneLink 가 스스로 닫는다
  addEventListener('pageshow', (e) => { if (e.persisted && active) location.reload(); }); // 되살아난 페이지는 카메라·폰 연결이 이미 닫혀 있다

  const api = { open, close, chooseFile, prepareNavigate, snapshot };

  window.__setup = {
    get ready() { return active && !!ghosts && !!geo; },
    get idle() { return active && !loading && !playing && GA.a >= 1; },
    get src() { return src; },
    get step() { return step; },
    get isReady() { return ready; },
    get checks() { return Object.fromEntries(KEYS.map((k) => [k, CK[k].on])); },
    get goUrl() { return getGoUrl(); },
    get geo() { return geo && { W, H, VW, VH, s: geo.s, ox: geo.ox, oy: geo.oy, G: { ...G } }; },
    get marks() { return tgt && { podium: { cx: Math.round(tgt.cx), fy: Math.round(tgt.fy), rx: Math.round(tgt.rx), ry: Math.round(tgt.ry) }, bracket: br && { top: Math.round(br.top), bottom: Math.round(br.bottom) }, on: Object.fromEntries(KEYS.map((k) => [k, M.group[k].classList.contains('is-on')])), phase: marks.dataset.phase }; },
    get phone() {
      return {
        persp: '', stage: placeStage, status: link?.status ?? null, room: link?.room ?? null,
        rotation: link ? link.rotation() : null, orient: link?.orient ?? null, guide: gShown, countdown: autoCount, alive: phoneAlive(),
      };
    },
    /** 시연 진행(0~1)에 멈춰 세우고 그 순간의 점검 결과를 바로 보인다(검사·촬영용) */
    seek(p) {
      if (src !== 'demo' || step !== 'checking') return false;
      playing = false; GA.a = 1; D.p = clamp(p); demoT = WALK_DELAY + WALK_SEC * D.p;
      applyDemo(); observe(demoObs(), true); br = null; drawMarks(0); syncDemoButton(); showStatus(); paintChip();
      return true;
    },
    startDemo, startCamera, relinkPhone,
  };
  return api;
}
