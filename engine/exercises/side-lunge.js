import { median } from '../geometry.js';
import { createStandingCalibration } from '../core/calibration.js';
import { createRepMachine } from '../core/rep-machine.js';
import { body } from '../core/body.js';
import { evaluateForView, verdict } from '../core/tracker.js';

// 오버레이에서 빨갛게 칠할 선분: 굽힌 쪽 다리(엉덩이-무릎-발목).
const bentLeg = side => side === 'R' ? [[24, 26], [26, 28]] : [[23, 25], [25, 27]];

// Feed each leg's effort to a separate hysteresis machine. Crossing the centre unloads
// the first leg even when neither knee fully straightens between lunges.
// In front view, monocular 3D knee flexion is underestimated during shallow/valgus lunges;
// combine 2D bent-vs-trailing leg shortening (1 - d_bent / d_straight) with lateral pelvis shift.
function createLungeMachine(phase) {
  const legs = { L: createRepMachine(phase), R: createRepMachine(phase) };
  const active = () => legs.L.getActive() ? legs.L : legs.R;
  return {
    update(sample, t, cal) {
      const states = ['L', 'R'].map(side => {
        let signal = sample?.signal;
        if (Number.isFinite(signal)) {
          if (cal.view === 'front') {
            const shortKey = side === 'L' ? 'legShortL' : 'legShortR';
            if (Number.isFinite(sample.shiftLR) && Number.isFinite(sample[shortKey])) {
              const kneeKey = side === 'L' ? 'kneeL' : 'kneeR';
              const kneeDrop = Number.isFinite(sample[kneeKey]) && Number.isFinite(cal[kneeKey]) ? cal[kneeKey] - sample[kneeKey] : 0;
              const depth = Math.max(sample[shortKey] * 300, kneeDrop);
              const baseShift = Number.isFinite(cal.shiftLR) ? cal.shiftLR : 0;
              const shiftDeg = (side === 'L' ? sample.shiftLR - baseShift : baseShift - sample.shiftLR) * 140;
              signal = Math.min(depth, shiftDeg);
            } else {
              const gap = (sample.kneeR - sample.kneeL) - (cal.kneeR - cal.kneeL);
              signal = Math.min(signal, side === 'L' ? gap : -gap);
            }
          } else if (side === 'R') signal = 0;
        }
        const out = legs[side].update(sample && { ...sample, signal }, t);
        if (out.completed) out.completed.side = side;
        return out;
      });
      return { phase: active().getPhase(), held: states.some(s => s.held),
        completed: states.find(s => s.completed)?.completed, discarded: states.find(s => s.discarded)?.discarded };
    },
    getPhase: () => active().getPhase(), getActive: () => active().getActive(),
    reset() { legs.L.reset(); legs.R.reset(); },
    abortRep() { legs.L.abortRep(); legs.R.abortRep(); },
  };
}

// A clip can begin in a deep lunge. Observe a complete weight transfer before using
// its most balanced frame as the centre. The partial opening lunge does not count.
function createLungeCalibration() {
  const standing = createStandingCalibration();
  let from = null, centre = null, value = null;
  const clear = () => { from = null; centre = null; };
  return {
    update(s, t) {
      if (value) return value;
      value = standing.update(s, t);
      if (value) return value;
      if (!s?.visible || !Number.isFinite(s.kneeL) || !Number.isFinite(s.kneeR)) { clear(); return null; }
      const gap = s.kneeR - s.kneeL, side = Math.sign(gap), loaded = Math.abs(gap) >= SIDE_LUNGE_CONFIG.minKneeGap;
      if (loaded && (!from || side === from)) { from = side; centre = null; }
      else if (from) {
        if (!centre || Math.abs(gap) < Math.abs(centre.kneeR - centre.kneeL)) centre = { ...s, t };
        if (loaded) {
          if (Math.abs(centre.kneeR - centre.kneeL) <= SIDE_LUNGE_CONFIG.phase.exit) value = centre;
          from = side; centre = null;
        }
      }
      return value;
    },
    get: () => value,
    reset() { standing.reset(); clear(); value = null; },
  };
}

// shortcut: thresholds are provisional; frontal world-depth/torso estimates need real-video validation.
export const SIDE_LUNGE_CONFIG = {
  id: 'side-lunge', name: '사이드 런지', view: 'front',
  requiredJoints: ['leftShoulder', 'rightShoulder', 'leftHip', 'rightHip', 'leftKnee', 'rightKnee', 'leftAnkle', 'rightAnkle'],
  phaseLabels: { DESCENDING: '옆으로 앉는 중', BOTTOM: '굽힌 자세', ASCENDING: '돌아오는 중' },
  limitations: ['정면 영상의 앞뒤 기울기는 추정값이라 정확도가 떨어질 수 있어요', '정면이 아니면 횟수만 세고 실수는 판정하지 않아요'],
  // 횟수는 굽힌 쪽 무릎각(3D)과 두 무릎의 굽힘 차이로 센다: 어느 각도에서나. 실수는 정면에서만 켠다.
  // 옆·45도는 실제 영상으로 확인하기 전까지 꺼 둔다(의도한 목록은 pending).
  checksByView: { front: ['depth', 'valgus', 'torso'], diagonal: [], side: [] },
  pendingByView: { diagonal: ['depth', 'torso'], side: ['depth', 'torso'] },
  // 정면 밖에서는 어깨 폭이 0에 가까워 골반 좌우 이동을 못 재므로, 두 무릎각 차이(굽힌 다리 vs 편 다리)로 런지임을 확인한다.
  minKneeGap: 25,
  createMachine: createLungeMachine, createCalibration: createLungeCalibration,
  drift: { keys: ['knee', 'kneeL', 'kneeR', 'hipShift', 'shiftLR'], tauMs: 2000,
    when: s => s.standing && (!Number.isFinite(s.shiftLR) || Math.abs(s.shiftLR) < .25) },
  phase: { enter: 15, exit: 10, minAmplitude: 25, minRepMs: 600, rise: 5 },
  thresholds: { kneeDepth: 110, dyShortMin: .30, kneeDeepEnough: 95, hipShiftMin: .10, kneeInward: .20, torsoMax: 45 },
  faults: [
    { id: 'depth', label: '깊이 부족', cue: '굽힌 다리 쪽으로 조금 더 앉아 주세요', segments: side => bentLeg(side) },
    { id: 'valgus', label: '무릎이 안쪽으로 모임', cue: '굽힌 무릎을 발끝 방향으로 보내 주세요', segments: side => bentLeg(side) },
    { id: 'torso', label: '상체를 너무 숙임', cue: '가슴을 조금 더 세워 주세요', segments: side => side === 'R' ? [[24, 12]] : [[23, 11]] },
  ],
  measure(frame) {
    const b = body(frame), kneeL = b.angle(23, 25, 27), kneeR = b.angle(24, 26, 28);
    const knee = Number.isFinite(kneeL) && Number.isFinite(kneeR) ? Math.min(kneeL, kneeR) : null;
    const side = kneeL <= kneeR ? 'L' : 'R';
    const width = b.width(11, 12), usable = width > 1e-6 && b.visible([23, 24, 25, 26, 27, 28]);
    const center = usable ? b.midpoint(27, 28).x : 0;
    const hipShift = usable ? (b.midpoint(23, 24).x - center) / width : null;
    const dir = usable ? (Math.sign(b.image(27).x - b.image(28).x) || 1) : 1;
    const shiftLR = usable ? hipShift * dir : null;
    const dL = usable ? b.distance(23, 27) : null, dR = usable ? b.distance(24, 28) : null;
    const legShortL = dL > 1e-6 && dR > 1e-6 ? Math.max(0, 1 - dL / dR) : null;
    const legShortR = dL > 1e-6 && dR > 1e-6 ? Math.max(0, 1 - dR / dL) : null;
    const dyL = usable ? b.image(27).y - b.image(23).y : null;
    const dyR = usable ? b.image(28).y - b.image(24).y : null;
    const dyShortL = dyL != null && dR > 1e-6 ? Math.max(0, 1 - dyL / dR) : null;
    const dyShortR = dyR != null && dL > 1e-6 ? Math.max(0, 1 - dyR / dL) : null;
    const kneeInwardL = usable ? (b.image(27).x - b.image(25).x) * Math.sign(b.image(27).x - center) / width : null;
    const kneeInwardR = usable ? (b.image(28).x - b.image(26).x) * Math.sign(b.image(28).x - center) / width : null;
    const kneeInward = side === 'L' ? kneeInwardL : kneeInwardR;
    const torsoL = b.lean(23, 11), torsoR = b.lean(24, 12);
    const torso = side === 'L' ? torsoL : torsoR;
    return { knee, kneeL, kneeR, side, hipShift, shiftLR, legShortL, legShortR, dyShortL, dyShortR,
      kneeInward, kneeInwardL, kneeInwardR, torso, torsoL, torsoR,
      visible: b.visible([11, 12, 23, 24, 25, 26, 27, 28]), restSignal: knee, standing: knee >= 150 };
  },
  signal: (s, cal) => Number.isFinite(s.knee) ? cal.knee - s.knee : null,
  accept(cycle, cal) {
    if (cal.view !== 'front') {
      return cycle.samples.some(s => Number.isFinite(s.kneeL) && Number.isFinite(s.kneeR) && Math.abs(s.kneeL - s.kneeR) >= this.minKneeGap)
        ? null : 'no_single_leg_bend';
    }
    return cycle.samples.some(s => Number.isFinite(s.hipShift) && Math.abs(s.hipShift - cal.hipShift) >= this.thresholds.hipShiftMin)
      ? null : 'no_lateral_shift';
  },
  evaluate(samples, cal, cycle) {
    const s = cal.view === 'front' ? cycle.side : null;
    const kneeOf = x => s === 'L' && Number.isFinite(x.kneeL) ? x.kneeL : s === 'R' && Number.isFinite(x.kneeR) ? x.kneeR : x.knee;
    const inwOf = x => s === 'L' && Number.isFinite(x.kneeInwardL) ? x.kneeInwardL : s === 'R' && Number.isFinite(x.kneeInwardR) ? x.kneeInwardR : x.kneeInward;
    const torOf = x => s === 'L' && Number.isFinite(x.torsoL) ? x.torsoL : s === 'R' && Number.isFinite(x.torsoR) ? x.torsoR : x.torso;
    const dyShortOf = x => s === 'L' ? x.dyShortL : s === 'R' ? x.dyShortR : null;
    const peakSig = Math.max(...samples.map(x => x.signal).filter(Number.isFinite));
    const bottom = samples.filter(x => x.signal >= peakSig - 8);
    const minKnee = Math.min(...samples.map(kneeOf).filter(Number.isFinite));
    const kneeMed = median(bottom.map(kneeOf)), dyShort = median(bottom.map(dyShortOf));
    const c = this.thresholds;
    // Front monocular 3D knee flexion is underestimated during knee-in or heavy torso lean; use 2D vertical leg shortening when available.
    const depth = Number.isFinite(dyShort)
      ? verdict(dyShort, v => v < c.dyShortMin && (!Number.isFinite(kneeMed) || kneeMed > c.kneeDeepEnough))
      : verdict(kneeMed, v => v > c.kneeDepth);
    return evaluateForView(this, cal.view, { depth,
      valgus: verdict(median(bottom.map(inwOf)), v => v > c.kneeInward),
      torso: verdict(median(bottom.map(torOf)), v => v > c.torsoMax) }, { minKnee, side: s || bottom[0]?.side });
  },
};
