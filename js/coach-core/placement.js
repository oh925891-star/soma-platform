// placement.js — 폰을 어디에 어떻게 놓을지 알려 주는 순수 함수(DOM 없음). 입력은 MediaPipe 프레임(돌린 뒤, 원근 보정 안 한 것)의 정규화 좌표(0~1, 아래가 큼).
// 2026-12-01 개선: 팀 영상 29개 실측과 플립7(1배 렌즈, 가변 높이) 실기 기준으로 필수/권장 분리·높이 강요 제거.
export const BODY_MIN = 0.65, BODY_MAX = 0.95;   // 권장 몸 길이 범위(화면 높이 대비). 통과를 막는 최소 기준은 PLACE_TARGETS.*.minPass
export const HEAD_CUT = 0.02, FEET_CUT = 0.98;    // 머리 윗부분이 이보다 위면, 발 아랫부분이 이보다 아래면 잘린 것
export const CENTER_LOW = 0.62, CENTER_HIGH = 0.38; // 몸 가운데(머리~발의 중간)가 이 밖이면 화면에서 한쪽으로 쏠린 것(권장 안내만)
export const PITCH_MAX = 35;                     // 도(perspective.js PITCH_CLAMP 와 일치). 넘으면 정확도 저하 안내만 하고 통과는 막지 않는다
export const HEAD_EXTRA = 0.5;                   // 정수리 = (코·눈·귀 중 가장 높은 점) - 0.5 x (눈~어깨 거리)
const VIS_HEAD = 0.5, VIS_FOOT = 0.3;

/** 33점 랜드마크 → { headTop, feetBottom, headCut, feetCut }. 안 보이는 쪽은 null 이고 잘린 것으로 본다. */
export function placementMeasure(lm) {
  const head = [0, 1, 2, 3, 4, 5, 6, 7, 8].map(i => lm[i]).filter(p => p && p.v > VIS_HEAD);
  const feet = [27, 28, 29, 30, 31, 32].map(i => lm[i]).filter(p => p && p.v > VIS_FOOT);
  let headTop = null, feetBottom = null;
  if (head.length) {
    const top = Math.min(...head.map(p => p.y));
    const eyes = [2, 5].map(i => lm[i]).filter(p => p && p.v > VIS_HEAD), sh = [11, 12].map(i => lm[i]).filter(p => p && p.v > VIS_HEAD);
    const eyeY = eyes.length ? eyes.reduce((a, p) => a + p.y, 0) / eyes.length : (lm[0] ? lm[0].y : top);
    const shY = sh.length ? sh.reduce((a, p) => a + p.y, 0) / sh.length : null;
    headTop = top - HEAD_EXTRA * (shY != null ? Math.max(0, shY - eyeY) : 0);
  }
  if (feet.length) feetBottom = Math.max(...feet.map(p => p.y));
  return { headTop, feetBottom, headCut: headTop == null || headTop < HEAD_CUT, feetCut: feetBottom == null || feetBottom > FEET_CUT };
}

// ── 운동별 서는 방향과 목표 크기 (사용자 결정 11-18: 운동마다 카메라 방향 고정) ──────────────────────
// 폰은 한 번 놓으면 그대로 두고 사람이 서는 방향을 바꾼다. 거리·몸 비율 숫자는 이 파일 한 곳에만 둔다(setup.js·phone.js 는 읽기만 한다).
// ghost = 서야 할 자리 잔상 실루엣(assets/stand-ghost.json 의 키).
export const STAND = {
  squat: { view: 'side', label: '옆', short: '몸의 옆면이 폰을 향하게 서요', text: '몸의 옆면이 폰을 향하게(옆모습) 서세요', ghost: 'side' },
  'good-morning': { view: 'side', label: '옆', short: '몸의 옆면이 폰을 향하게 서요', text: '몸의 옆면이 폰을 향하게(옆모습) 서세요', ghost: 'side' },
  'side-lunge': { view: 'front', label: '정면', short: '폰을 마주 보고 서요', text: '폰을 마주 보고(정면) 서세요. 옆으로 내딛을 자리를 비워 두세요', ghost: 'front' },
  'jumping-jack': { view: 'front', label: '정면', short: '폰을 마주 보고 서요', text: '폰을 마주 보고(정면) 서세요. 팔을 벌려도 화면에 들어오게 해요', ghost: 'front' },
};
// minPass = 필수 최소 크기(이 미만만 차단). min/max/goal = 권장 범위·잔상 크기(팀 영상 29개 실측 55~80% 반영).
export const PLACE_TARGETS = {
  squat: { minPass: .45, min: BODY_MIN, max: BODY_MAX, goal: .80 },
  'good-morning': { minPass: .45, min: BODY_MIN, max: BODY_MAX, goal: .80 },
  'side-lunge': { minPass: .40, min: .52, max: .85, goal: .68 },
  'jumping-jack': { minPass: .40, min: .48, max: .80, goal: .62 },
};
export const standFor = id => STAND[id] || STAND.squat;
export const targetFor = id => PLACE_TARGETS[id] || PLACE_TARGETS.squat;
/** 폰에서 서야 할 자리(잔상): 머리~발 길이 h, 가운데 cx, 발 위치 fy(모두 화면 대비 0~1) */
export function ghostTarget(id) { const t = targetFor(id); return { h: t.goal, cx: .5, fy: Math.min(.96, .535 + t.goal / 2) }; }
export const bodyRangeText = id => { const t = targetFor(id); return `${Math.round(t.min * 100)}~${Math.round(t.max * 100)}%`; };
export const CX_MAX = 0.22; // 몸 가운데가 화면 가운데에서 가로로 이만큼(화면 폭 대비) 넘게 벗어나면 권장 안내(차단 안 함)

/**
 * 안내 하나를 정한다.
 * 필수 조건(차단, ok=false): 머리·발 화면 안, 최소 크기(minPass) 이상.
 * 권장 조건(안내만, ok=true, advisory=true): 상한 초과, 권장 크기 미만, 상하·좌우 쏠림, 35° 초과 기울기.
 * 높이는 가변이므로 "폰을 올려 주세요" 같은 높이 강요 문구는 쓰지 않는다.
 * 반환: { text, arrow, ok, advisory, bodyPct(0~100|null), rule(1~8), stage, stand }
 */
export function placementGuide({ headTop, feetBottom, pitch, cx, exercise = 'squat', stage = 'phone', prev = null }) {
  const known = Number.isFinite(pitch), phone = stage === 'phone';
  const T = targetFor(exercise);
  // 여유 구간: 지금 통과(ok) 중이면 문턱을 넉넉히(+.03), 방금 그 규칙에 걸려 있었으면 빠져나올 때 더 확실하게(-.02)
  const m = r => (prev && prev.ok ? .03 : prev && prev.rule === r ? -.02 : 0);
  const mc = prev && prev.ok ? .03 : prev && [1, 2, 3].includes(prev.rule) ? -.02 : 0;
  const headCut = headTop == null || headTop < HEAD_CUT - mc, feetCut = feetBottom == null || feetBottom > FEET_CUT + mc;
  const both = headTop != null && feetBottom != null;
  const body = both ? feetBottom - headTop : null, center = both ? (headTop + feetBottom) / 2 : null;
  const bodyPct = body == null ? null : Math.round(Math.min(1.5, Math.max(0, body)) * 100);
  const g = (rule, text, arrow, ok = false, advisory = false) => ({ text, arrow, ok, advisory, bodyPct, rule, stage, stand: standFor(exercise).text });
  const away = (rule, text = '폰에서 한 걸음 멀어져 주세요') => g(rule, text, 'back');
  const closer = rule => g(rule, '폰 쪽으로 한 걸음 다가와 주세요', 'forward');
  const tiltDown = (rule, ok = false) => g(rule, known ? '폰을 조금 아래로 기울여 주세요' : '폰 각도를 조금 바꿔 주세요', 'tilt-down', ok, ok);
  const tiltUp = (rule, ok = false) => g(rule, known ? '폰을 조금 위로 기울여 주세요' : '폰 각도를 조금 바꿔 주세요', 'tilt-up', ok, ok);

  // ── 필수 조건 (통과 차단) ──
  if (headCut && feetCut) return phone ? g(1, '폰을 반 걸음 더 멀리', 'back') : away(1);
  if (feetCut) return phone ? tiltDown(2) : away(2, '발끝까지 보이게 폰에서 한 걸음 멀어져 주세요');
  if (headCut) return phone ? tiltUp(3) : away(3, '머리까지 보이게 폰에서 한 걸음 멀어져 주세요');
  if (body < T.minPass - m(4)) return phone ? g(4, '폰을 조금 더 가까이', 'forward') : closer(4);

  // ── 권장 조건 (안내만, ok=true 로 통과 허용) ──
  if (phone && known && Math.abs(pitch) > PITCH_MAX + m(6)) return g(6, '폰이 많이 기울었어요. 정확도가 낮을 수 있어요', null, true, true);
  if (body > T.max + m(1)) return g(1, phone ? '조금 가까워요. 그대로 시작해도 돼요' : '조금 가까워요. 그대로 시작해도 돼요', 'back', true, true);
  if (body < T.min - m(4)) return g(4, '조금 멀어요. 그대로 시작해도 돼요', 'forward', true, true);
  if (center > CENTER_LOW + m(5)) return g(5, phone ? '화면 아래쪽에 있어요. 그대로 시작해도 돼요' : '화면 아래쪽에 있어요. 그대로 시작해도 돼요', null, true, true);
  if (center < CENTER_HIGH - m(5)) return g(5, phone ? '화면 위쪽에 있어요. 그대로 시작해도 돼요' : '화면 위쪽에 있어요. 그대로 시작해도 돼요', null, true, true);
  if (Number.isFinite(cx) && Math.abs(cx - .5) > CX_MAX + m(8)) return g(8, '화면 가운데에 서면 더 정확해요', null, true, true);
  return g(7, '좋아요, 이 자리예요', null, true, false);
}

// ── 안내가 깜빡이지 않게: 실패 문구 전환은 GUIDE_DWELL_MS·GUIDE_MIN_SHOW_MS 로 안정화하되, 통과(ok)로 바뀔 때는 빠르게 반영한다 ──
export const GUIDE_DWELL_MS = 700, GUIDE_MIN_SHOW_MS = 1500, OK_DWELL_MS = 300;
export class GuideSmoother {
  constructor() { this.reset(); }
  reset() { this.cand = { text: null, ok: false, since: 0 }; this.shown = null; this.shownAt = -Infinity; }
  /** raw(placementGuide 결과)를 넣으면 { guide: 보이는 안내, changed: 문구가 바뀌었나 }. 보이는 안내가 아직 없으면 guide 는 null */
  update(raw, now) {
    if (raw.text !== this.cand.text || !!raw.ok !== this.cand.ok) this.cand = { text: raw.text, ok: !!raw.ok, since: now };
    if (this.shown && raw.text === this.shown.text) { this.shown = { ...raw, silent: this.shown.silent && raw.silent }; return { guide: this.shown, changed: false }; }
    const becomingOk = !!raw.ok && !this.shown?.ok;
    const dwell = becomingOk ? OK_DWELL_MS : GUIDE_DWELL_MS;
    const minWaitOk = becomingOk || !this.shown || now - this.shownAt >= GUIDE_MIN_SHOW_MS;
    if (now - this.cand.since >= dwell && minWaitOk) {
      this.shown = raw; this.shownAt = now;
      return { guide: raw, changed: true };
    }
    return { guide: this.shown, changed: false };
  }
}

// ── 지난번 자리 기억 ⑥ (노트북 localStorage, 키·묶음은 phone-protocol.js) ──────────────
// storage 는 getItem/setItem/(removeItem) 이 있는 것. 읽기·쓰기가 막혀도 동작은 계속한다.
export function readPlaces(storage, key) {
  try { const v = JSON.parse(storage.getItem(key) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}
/** 이번 자리 기록 만들기. orient/hello 는 마지막으로 받은 메시지(없으면 null). */
export function makePlaceRecord({ guide, orient, hello, rotOffset, now = Date.now() }) {
  return {
    pitch: orient && Number.isFinite(orient.pitch) && !(orient.sensor === false && orient.pitch === 0) ? Math.round(orient.pitch) : null,
    lens: (hello && hello.lens) || null, lensKind: (hello && hello.lensKind) || 'unknown',
    bodyPct: guide && Number.isFinite(guide.bodyPct) ? Math.round(guide.bodyPct) : null,
    rotOffset: rotOffset || 0, savedAt: now,
  };
}
export function savePlace(storage, key, group, record) {
  try { storage.setItem(key, JSON.stringify({ ...readPlaces(storage, key), [group]: record })); return true; } catch { return false; }
}
export function clearPlace(storage, key, group) {
  const all = readPlaces(storage, key); delete all[group];
  try { storage.setItem(key, JSON.stringify(all)); return true; } catch { return false; }
}
/** "지난번 자리 · 세로 · 후면 초광각 · 앞뒤 12° · 몸 84%" 한 줄. 지금 렌즈(currentLens)가 다르면 "(지난번엔 ‘…’)"을 붙인다. */
export function describePlace(group, rec, currentLens = null) {
  const lens = currentLens || rec.lens;
  const parts = ['지난번 자리', group === 'portrait' ? '세로' : '가로'];
  parts.push(lens ? (currentLens && rec.lens && currentLens !== rec.lens ? `${currentLens} (지난번엔 ‘${rec.lens}’)` : lens) : '렌즈 모름');
  if (rec.pitch != null) parts.push(`앞뒤 ${rec.pitch}°`);
  if (rec.bodyPct != null) parts.push(`몸 ${rec.bodyPct}%`);
  return parts.join(' · ');
}
