import { CAMERA_DEFAULTS } from './defaults.js';
import { dist2D, toImagePlane } from '../geometry.js';

export function jointsVisible(frame, joints, threshold = CAMERA_DEFAULTS.minVisibility) {
  return !!frame?.lm && joints.every(i => {
    const p = frame.lm[i];
    return p && Number.isFinite(p.x) && Number.isFinite(p.y) && p.v >= threshold
      && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;
  });
}

/** Same shoulder-width / torso-length thresholds as the existing setup screen. */
export function cameraView(frame) {
  if (!jointsVisible(frame, [11, 12, 23, 24], CAMERA_DEFAULTS.looseVisibility) || !(frame.aspect > 0)) return null;
  const p = i => toImagePlane(frame.lm[i], frame.aspect);
  const mid = (a, b) => ({ x: (p(a).x + p(b).x) / 2, y: (p(a).y + p(b).y) / 2 });
  const torso = dist2D(mid(11, 12), mid(23, 24));
  if (torso < 1e-6) return null;
  const v = CAMERA_DEFAULTS.view;
  const ratio = dist2D(p(11), p(12)) / torso;
  if (ratio < v.sideRatio) return 'side';
  if (ratio > v.frontRatio) return 'front';
  const hipRatio = dist2D(p(23), p(24)) / torso;
  return ratio >= v.frontShoulderMin && hipRatio > v.frontHipRatio ? 'front' : 'diagonal';
}

export function checkCamera(frame, expected) {
  const actual = cameraView(frame);
  return { actual, ok: actual === expected, reason: actual === expected ? '' : !actual
    ? '잘 안 보여요' : expected === 'side' ? '카메라에 옆모습을 보여 주세요' : '카메라를 정면으로 바라봐 주세요' };
}

/**
 * Camera-view estimate with a short memory (1-second majority of per-frame views; ties keep the previous view).
 * The tracker locks this at the start of a set: the view picks which mistakes are judged, never whether reps are counted.
 */
export function createViewEstimator({ windowMs = 1000 } = {}) {
  let votes = [], stable = null, lastT = null;
  return {
    update(frame, t) {
      if (lastT != null && t < lastT) { votes = []; stable = null; }
      lastT = t;
      const instant = frame ? cameraView(frame) : null;
      if (instant) votes.push({ t, view: instant });
      while (votes.length && t - votes[0].t > windowMs) votes.shift();
      const counts = {};
      for (const vote of votes) counts[vote.view] = (counts[vote.view] || 0) + 1;
      const top = Math.max(0, ...Object.values(counts));
      const leaders = Object.keys(counts).filter(view => counts[view] === top);
      stable = !leaders.length ? null : leaders.includes(stable) ? stable : leaders[0];
      return { instant, stable, votes: votes.length };
    },
    stable: () => stable,
    reset() { votes = []; stable = null; lastT = null; },
  };
}

/**
 * Legacy "expected view only" gate, kept for callers that still want to require one direction (the tracker no longer uses it).
 * A frame passes when its own view is the expected one OR the 1-second majority is; a frame that names no view is held.
 */
export function createViewGate(expected, { windowMs = 1000 } = {}) {
  const estimator = createViewEstimator({ windowMs });
  const reason = actual => !actual ? '잘 안 보여요' : expected === 'side' ? '카메라에 옆모습을 보여 주세요' : '카메라를 정면으로 바라봐 주세요';
  return {
    update(frame, t) {
      const { instant, stable } = estimator.update(frame, t);
      const ok = !!instant && (instant === expected || stable === expected);
      return { actual: stable, instant, ok, reason: ok ? '' : reason(stable) };
    },
    reset() { estimator.reset(); },
  };
}

/** Shown on a check that this camera angle cannot judge reliably. State 'off' keeps every existing consumer working. */
export const VIEW_UNAVAILABLE = '이 각도에서는 확인하기 어려워요';

/** Turns checks that the locked view does not allow into 'off' so they can never raise a fault. allowed = array of check ids or null (all). */
export function allowChecks(checks, allowed) {
  if (!allowed) return checks;
  return Object.fromEntries(Object.entries(checks).map(([id, check]) =>
    [id, allowed.includes(id) || check.state === 'off' ? check : { state: 'off', reason: VIEW_UNAVAILABLE }]));
}

export function holdEvaluation(evaluation, reason = '잘 안 보여요') {
  return { ...evaluation, held: true, reason, faults: [], score: null,
    checks: Object.fromEntries(Object.entries(evaluation.checks).map(([id, check]) =>
      [id, check.state === 'off' ? check : { state: 'skipped', reason }])) };
}
