// setup.js - 준비 상태 확인 + 보정(calibration) 상태 기계 (DOM 없음)
// NO_PERSON -> NOT_FULL_BODY -> CALIBRATING -> READY

import { LM, median, dist2D, toImagePlane } from './geometry.js';
import { CAMERA_DEFAULTS } from './core/defaults.js';
import { faultCatalog } from './faults.js';

export const SETUP_STATES = {
  NO_PERSON: 'NO_PERSON',
  NOT_FULL_BODY: 'NOT_FULL_BODY',
  CALIBRATING: 'CALIBRATING',
  READY: 'READY',
};

export const VIEW_LABEL = { FRONT: '정면', SIDE: '측면', DIAGONAL: '대각선(45도)' };

function viewNote(exercise, view) {
  const ids = exercise.checksByView[view.toLowerCase()];
  const labels = exercise.faults.filter(f => ids.includes(f.id)).map(f => f.label);
  return VIEW_LABEL[view] + (labels.length ? '에서 확인하는 항목은 ' + labels.join(' · ') + '예요.' : '에서는 횟수만 세고 자세 판정은 보류해요.');
}
export const VIEW_NOTE = Object.fromEntries(Object.keys(VIEW_LABEL).map(v => [v, viewNote(faultCatalog().exercise, v)]));

export const SETUP_CONFIG = {
  ...CAMERA_DEFAULTS,
  margin: 0.015,           // 화면 가장자리 여유 (1.5%)
  minPresentLandmarks: 6,  // 신뢰할 수 있는 랜드마크가 이 개수 이상이면 "사람 있음"
  // 어깨~발끝 높이가 화면 높이의 28% 미만이면 너무 멂.
  // 스쿼트 분석에 머리는 필요 없어 어깨~발끝만 본다. (어깨~발끝 ≈ 코~발끝의 0.8배 이므로 기존 0.35 -> 0.28)
  minBodySpan: 0.28,
  calibMs: 1500,           // 가만히 서 있어야 하는 시간
  calibMinFrames: 8,
  calibMotionRange: 0.02,  // 보정 중 몸 위치 변화 허용 범위 (화면 높이 대비)
  calibMinKnee: 150,       // 보정은 무릎을 펴고 서 있을 때만 (월드 무릎각)
  lostGraceMs: 1000,       // READY 중 전신이 이 시간 이상 안 보이면 설정 단계로 복귀
  notFullBodyGraceMs: 300, // 보정 중 전신 확인이 이 시간 이상 깨지면 NOT_FULL_BODY 로 복귀
};

const REQUIRED_PAIRS = [
  [LM.L_SHOULDER, LM.R_SHOULDER],
  [LM.L_HIP, LM.R_HIP],
  [LM.L_KNEE, LM.R_KNEE],
  [LM.L_ANKLE, LM.R_ANKLE],
];
const FOOT_IDX = [LM.L_FOOT, LM.R_FOOT];
const ANKLES = [LM.L_ANKLE, LM.R_ANKLE];

/**
 * 전신이 화면 안에 충분히 보이는지 확인한다.
 * lenient=true (READY 이후): 가시성 기준을 느슨하게 (스쿼트 중 깜빡임 방지)
 * 반환: { present, ok, issues[], message }
 */
export function evaluateFraming(frame, cfg = SETUP_CONFIG, lenient = false) {
  const lm = frame && frame.lm;
  const T = cfg.minVisibility ?? CAMERA_DEFAULTS.minVisibility;
  const loose = cfg.looseVisibility ?? CAMERA_DEFAULTS.looseVisibility;
  if (!lm) return { present: false, ok: false, issues: ['no_person'], message: '카메라 앞에 서 주세요' };
  const nVisible = lm.reduce((n, p) => n + (p && p.v >= T ? 1 : 0), 0);
  if (nVisible < cfg.minPresentLandmarks) {
    return { present: false, ok: false, issues: ['no_person'], message: '사람이 보이지 않아요. 카메라 앞에 서 주세요' };
  }

  const m = cfg.margin;
  const issues = [];
  const get = (i) => lm[i];

  // 위치 확인 (화면 안쪽 여유 1.5%). 머리는 보지 않는다: 어깨부터 발끝까지만 화면 안에 있으면 된다
  const shoulderYs = [LM.L_SHOULDER, LM.R_SHOULDER].map((i) => get(i)?.y ?? -1);
  const shoulderOut = shoulderYs.some((y) => y < m);
  const feetOut = [...ANKLES, ...FOOT_IDX].some((i) => !get(i) || get(i).y > 1 - m);
  const required = [...REQUIRED_PAIRS.flat(), ...FOOT_IDX];
  const sideOut = required.some((i) => !get(i) || get(i).x < m || get(i).x > 1 - m);
  if (shoulderOut) issues.push('shoulder_out');
  if (feetOut) issues.push('feet_out');
  if (sideOut) issues.push('side_out');

  // 가시성 확인: 가까운 쪽은 0.5 이상, 반대쪽(측면에서 가려짐)은 0.3 이상
  let lowVis = false;
  for (const [a, b] of REQUIRED_PAIRS) {
    const va = get(a)?.v ?? 0, vb = get(b)?.v ?? 0;
    if (lenient ? Math.max(va, vb) < loose : (Math.max(va, vb) < T || Math.min(va, vb) < loose)) lowVis = true;
  }
  if (Math.max(...FOOT_IDX.map((i) => get(i)?.v ?? 0)) < loose) lowVis = true;
  if (lowVis) issues.push('low_vis');

  // 너무 멀리 있음
  if (!shoulderOut && !feetOut) {
    const footY = Math.max(...[...ANKLES, ...FOOT_IDX].map((i) => get(i).y));
    if (footY - Math.min(...shoulderYs) < cfg.minBodySpan) issues.push('too_far');
  }

  let message = '';
  if (shoulderOut && feetOut) message = '한 걸음 뒤로 가 주세요. 어깨부터 발끝까지 보여야 해요';
  else if (feetOut) message = '발끝까지 화면에 보이게 해 주세요';
  else if (shoulderOut) message = '어깨가 잘려요. 한 걸음 뒤로 가 주세요';
  else if (sideOut) message = '화면 가운데로 이동해 주세요';
  else if (lowVis) message = '전신이 잘 안 보여요. 밝은 곳에서 한 걸음 뒤로 가 주세요';
  else if (issues.includes('too_far')) message = '조금만 가까이 와 주세요';

  return { present: true, ok: issues.length === 0, issues, message };
}

/** 2D 어깨 너비 / 2D 몸통 길이 */
export function viewRatio(frame) {
  const lm = frame.lm;
  const loose = CAMERA_DEFAULTS.looseVisibility;
  const idx = [LM.L_SHOULDER, LM.R_SHOULDER, LM.L_HIP, LM.R_HIP];
  if (idx.some((i) => !lm[i] || lm[i].v < loose)) return null;
  const p = (i) => toImagePlane(lm[i], frame.aspect);
  const sw = dist2D(p(LM.L_SHOULDER), p(LM.R_SHOULDER));
  const hw = dist2D(p(LM.L_HIP), p(LM.R_HIP));
  const sm = { x: (p(LM.L_SHOULDER).x + p(LM.R_SHOULDER).x) / 2, y: (p(LM.L_SHOULDER).y + p(LM.R_SHOULDER).y) / 2 };
  const hm = { x: (p(LM.L_HIP).x + p(LM.R_HIP).x) / 2, y: (p(LM.L_HIP).y + p(LM.R_HIP).y) / 2 };
  const tl = dist2D(sm, hm);
  if (tl < 1e-6) return null;
  return { ratio: sw / tl, hipRatio: hw / tl, shoulderWidth: sw, torsoLength: tl };
}

export function classifyView(ratio, cfg = CAMERA_DEFAULTS, hipRatio = null) {
  const v = cfg.view;
  if (ratio < v.sideRatio) return 'SIDE';
  if (ratio > v.frontRatio) return 'FRONT';
  if (Number.isFinite(hipRatio) && ratio >= v.frontShoulderMin && hipRatio > v.frontHipRatio) return 'FRONT';
  return 'DIAGONAL';
}

export function createSetup(cfg = SETUP_CONFIG, exerciseId) {
  const { exercise } = faultCatalog(exerciseId);
  const readyText = '준비 완료! ' + exercise.name + ' 시작하세요';
  const measure = (frame, side, view) => exercise.setupMeasure
    ? exercise.setupMeasure(frame, side, view, cfg) : exercise.measure(frame, side, view.toLowerCase());
  let state = SETUP_STATES.NO_PERSON;
  let calibration = null;
  let buf = [];        // 보정용 연속 정지 구간 [{t, frame, mot}]
  let badSince = null;
  let sideHint = null;

  function resetCalib() { buf = []; }

  function motionSample(frame, t) {
    const p = (i) => toImagePlane(frame.lm[i], frame.aspect);
    const mid = (a, b) => ({ x: (p(a).x + p(b).x) / 2, y: (p(a).y + p(b).y) / 2 });
    const h = mid(LM.L_HIP, LM.R_HIP), s = mid(LM.L_SHOULDER, LM.R_SHOULDER), a = mid(LM.L_ANKLE, LM.R_ANKLE);
    return { t, frame, mot: [h.x, h.y, s.x, s.y, a.x, a.y] };
  }

  function isStill() {
    for (let k = 0; k < 6; k++) {
      const v = buf.map((b) => b.mot[k]);
      if (Math.max(...v) - Math.min(...v) > cfg.calibMotionRange) return false;
    }
    return true;
  }

  function finalize() {
    const last = buf[buf.length - 1].frame;
    const ratios = buf.map((b) => viewRatio(b.frame)).filter(Boolean);
    if (!ratios.length) return null;
    const ratio = median(ratios.map((r) => r.ratio));
    const hipRatio = median(ratios.map((r) => r.hipRatio));
    const view = classifyView(ratio, CAMERA_DEFAULTS, hipRatio);
    const ms = buf.map(b => measure(b.frame, sideHint, view));
    if (!ms.at(-1).visible) return null;
    const cal = { ...ms.at(-1) };
    for (const key of Object.keys(cal)) {
      if (ms.some(m => Number.isFinite(m[key]))) cal[key] = median(ms.map(m => m[key]));
    }
    const enabled = exercise.checksByView[view.toLowerCase()];
    return { ...cal, view, ratio,
      torsoLength: median(ratios.map(r => r.torsoLength)), shoulderWidth: median(ratios.map(r => r.shoulderWidth)),
      activeChecks: Object.fromEntries(exercise.faults.map(f => [f.id, enabled.includes(f.id)])),
      note: viewNote(exercise, view), createdAt: last.t ?? null };
  }

  function result(message, progress = 0, issues = [], frame = null) {
    let previewView = null;
    if (frame && frame.lm) {
      const vr = viewRatio(frame);
      if (vr) previewView = { ratio: vr.ratio, view: classifyView(vr.ratio, CAMERA_DEFAULTS, vr.hipRatio) };
    }
    return { state, message, progress, issues, calibration, previewView };
  }

  function update(frame, t) {
    const fr = evaluateFraming(frame, cfg, state === SETUP_STATES.READY);

    if (state === SETUP_STATES.READY) {
      if (fr.ok) badSince = null;
      else {
        if (badSince == null) badSince = t;
        if (t - badSince > cfg.lostGraceMs) {
          calibration = null;
          state = fr.present ? SETUP_STATES.NOT_FULL_BODY : SETUP_STATES.NO_PERSON;
          resetCalib();
          badSince = null;
          return result(fr.message || '전신이 안 보여요. 다시 설정할게요', 0, fr.issues, frame);
        }
      }
      return result(readyText, 1, [], frame);
    }

    if (!fr.present) {
      state = SETUP_STATES.NO_PERSON;
      resetCalib();
      badSince = null;
      return result(fr.message, 0, fr.issues);
    }

    if (!fr.ok) {
      if (state === SETUP_STATES.CALIBRATING) {
        if (badSince == null) badSince = t;
        if (t - badSince > cfg.notFullBodyGraceMs) {
          state = SETUP_STATES.NOT_FULL_BODY;
          resetCalib();
          badSince = null;
        } else {
          return result('가만히 서 계세요', buf.length ? Math.min(1, (t - buf[0].t) / cfg.calibMs) : 0, fr.issues, frame);
        }
      } else {
        state = SETUP_STATES.NOT_FULL_BODY;
      }
      return result(fr.message, 0, fr.issues, frame);
    }

    // 전신 확인 통과 -> 보정
    badSince = null;
    if (state !== SETUP_STATES.CALIBRATING) { state = SETUP_STATES.CALIBRATING; resetCalib(); }

    // 서 있는 자세인지 (무릎을 편 상태) 확인
    const quick = measure(frame, sideHint, 'SIDE');
    sideHint = quick.side;
    if (!quick.visible) {
      resetCalib();
      return result('관절이 잘 안 보여요. 전신이 보이게 서 주세요', 0, ['legs_unclear'], frame);
    }
    if (!quick.standing) {
      resetCalib();
      return result('기준 자세로 똑바로 서 주세요', 0, ['not_standing'], frame);
    }

    buf.push(motionSample(frame, t));
    if (!isStill()) {
      buf = [buf[buf.length - 1]];
      return result('움직이지 말고 가만히 서 주세요', 0, ['moving'], frame);
    }
    const elapsed = t - buf[0].t;
    if (elapsed >= cfg.calibMs && buf.length >= cfg.calibMinFrames) {
      const cal = finalize();
      if (cal) {
        calibration = cal;
        state = SETUP_STATES.READY;
        return result(readyText, 1, [], frame);
      }
      resetCalib();
      return result('기준 자세를 잡지 못했어요. 다시 가만히 서 주세요', 0, ['calib_failed'], frame);
    }
    return result('가만히 서 계세요', Math.min(1, elapsed / cfg.calibMs), [], frame);
  }

  function recalibrate() {
    state = SETUP_STATES.NO_PERSON;
    calibration = null;
    resetCalib();
    badSince = null;
  }

  return {
    update,
    recalibrate,
    getState: () => state,
    getCalibration: () => calibration,
  };
}
