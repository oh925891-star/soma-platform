import { angleFromVertical2D, median } from '../geometry.js';
import { body, nearSide, SIDES } from '../core/body.js';
import { evaluateForView, verdict } from '../core/tracker.js';

// 오버레이에서 빨갛게 칠할 선분: 가까운 쪽 다리(무릎) 또는 몸통+허벅지(힌지).
const legSegments = (side, trunk) => { const [shoulder, hip, knee, ankle] = SIDES[side] || SIDES.L; return trunk ? [[shoulder, hip], [hip, knee]] : [[hip, knee], [knee, ankle]]; };

// A side-on hinge closes the hip angle and inclines the trunk together. Whole-body sway alone only inclines the trunk.
function sideFlexion(sample, cal) {
  if (cal.view !== 'side' || ![sample.imageHip, cal.imageHip, sample.imageLean, cal.imageLean].every(Number.isFinite)) return 0;
  return Math.min(cal.imageHip - sample.imageHip, sample.imageLean - cal.imageLean);
}

// shortcut: thresholds are engineering starting values, not validated clinical or exercise standards.
export const GOOD_MORNING_CONFIG = {
  id: 'good-morning', name: '굿모닝', view: 'side', requiredJoints: ['shoulder', 'hip', 'knee', 'ankle'],
  phaseLabels: { DESCENDING: '숙이는 중', BOTTOM: '숙인 자세', ASCENDING: '펴는 중' },
  limitations: ['등이 굽는지는 이 관절점만으로 판단할 수 없어요', '옆모습이 아니면 횟수만 세고 실수는 판정하지 않아요'],
  // 횟수는 고관절 3D 각도라 어느 각도에서나 센다. 실수는 옆에서만(엉덩이 뒤로 이동은 이미지 가로 거리, 무릎각은 앞뒤로 굽는 면이 필요).
  // 정면·45도는 실제 영상으로 확인하기 전까지 꺼 둔다(의도한 목록은 pending).
  checksByView: { side: ['knee_bend', 'hinge'], front: [], diagonal: [] },
  pendingByView: { front: ['knee_bend'], diagonal: ['knee_bend', 'hinge'] },
  phase: { enter: 15, exit: 10, minAmplitude: 5, minRepMs: 600, rise: 5 },
  thresholds: { fullFlexion: 35, shallowHoldMs: 200, kneeFlexionMax: 30, hipBackMin: .12 },
  faults: [
    { id: 'knee_bend', label: '무릎을 너무 굽힘', cue: '무릎은 살짝만 굽혀 주세요', segments: side => legSegments(side, false) },
    { id: 'hinge', label: '힌지 부족', cue: '엉덩이를 더 뒤로 빼 주세요', segments: side => legSegments(side, true) },
  ],
  measure(frame, side = null) {
    side ||= nearSide(frame);
    const b = body(frame), [shoulder, hip, knee, ankle] = SIDES[side];
    const hipAngle = b.angle(shoulder, hip, knee), kneeAngle = b.angle(hip, knee, ankle);
    const imageHip = b.imageAngle(shoulder, hip, knee), imageKnee = b.imageAngle(hip, knee, ankle);
    const imageLean = b.visible([shoulder, hip]) ? angleFromVertical2D(b.image(shoulder), b.image(hip)) : null;
    const torsoLength = b.distance(shoulder, hip);
    const hipOffset = b.visible([hip, ankle]) && torsoLength > 1e-6
      ? (b.image(hip).x - b.image(ankle).x) / torsoLength : null;
    const torsoDirection = b.visible([shoulder, hip]) ? Math.sign(b.image(shoulder).x - b.image(hip).x) : 0;
    return { side, hipAngle, kneeAngle, imageHip, imageKnee, imageLean, hipOffset, torsoDirection,
      visible: b.visible(SIDES[side]), restSignal: hipAngle,
      standing: hipAngle >= 150 && kneeAngle >= 150 };
  },
  signal(s, cal) {
    if (!Number.isFinite(s.hipAngle)) return null;
    const flexion = cal.hipAngle - s.hipAngle;
    // Keep the original standing/return criterion even if the image-plane baseline is offset.
    return flexion <= this.phase.exit ? flexion : Math.max(flexion, sideFlexion(s, cal));
  },
  accept(cycle, cal) {
    if (cycle.samples.some(s => Number.isFinite(s.hipAngle) && cal.hipAngle - s.hipAngle >= this.thresholds.fullFlexion)) return null;
    let since = null;
    for (const s of cycle.samples) {
      if (!s.visible || sideFlexion(s, cal) < this.phase.enter) since = null;
      else {
        since ??= s.t;
        if (s.t - since >= this.thresholds.shallowHoldMs) return null;
      }
    }
    return 'too_small';
  },
  evaluate(samples, cal) {
    const peak = Math.min(...samples.map(s => s.hipAngle).filter(Number.isFinite));
    const bottom = samples.filter(s => Number.isFinite(s.hipAngle) && s.hipAngle <= peak + 8);
    const knee = median(bottom.map(s => s.kneeAngle));
    const imageKnee = median(bottom.map(s => s.imageKnee));
    const hipBack = median(bottom.map(s => Number.isFinite(cal.hipOffset) && Number.isFinite(s.hipOffset) && s.torsoDirection
      ? -(s.hipOffset - cal.hipOffset) * s.torsoDirection : null));
    const c = this.thresholds;
    // Side-view projection corroborates the inferred 3D bend relative to this person's standing knees.
    const flexion = Number.isFinite(knee) && Number.isFinite(cal.kneeAngle) ? cal.kneeAngle - knee : null;
    const observedBend = Number.isFinite(flexion) && Number.isFinite(imageKnee) && Number.isFinite(cal.imageKnee)
      ? Math.min(flexion, cal.imageKnee - imageKnee) : flexion;
    return evaluateForView(this, cal.view, { knee_bend: verdict(observedBend, v => v > c.kneeFlexionMax),
      hinge: verdict(hipBack, v => v < c.hipBackMin) }, { minHipAngle: peak, bottomKnee: knee, hipBack });
  },
};
