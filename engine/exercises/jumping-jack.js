import { median, dist2D } from '../geometry.js';
import { body } from '../core/body.js';
import { evaluateForView, verdict } from '../core/tracker.js';

// Config structure/150 degree arms and 1.4 foot ratio reference: https://github.com/leonardo-carnevalli/pose-rep-counter/blob/main/src/lib/exercises/catalog.ts
// shortcut: these are unvalidated starting thresholds, not evidence of coaching accuracy.
export const JUMPING_JACK_CONFIG = {
  id: 'jumping-jack', name: '점핑잭', view: 'front',
  requiredJoints: ['leftShoulder', 'rightShoulder', 'leftWrist', 'rightWrist', 'leftHip', 'rightHip', 'leftAnkle', 'rightAnkle'],
  phaseLabels: { DESCENDING: '벌리는 중', BOTTOM: '벌린 자세', ASCENDING: '모으는 중' },
  limitations: ['화면 밖으로 나간 손목은 팔 높이를 판정할 수 없어요', '옆모습에서는 팔 높이·발 간격을 판정할 수 없어요(횟수만 세요)'],
  // 11-17 RepCount-A 정면 부분집합 20개 replay로 .35/.15/.5 -> .5/.35/.4 변경 (docs/coach-quality.md)
  phase: { enter: .5, exit: .35, minAmplitude: .4, minRepMs: 400, rise: .1 },
  calibration: { maxRange: 10 },
  drift: { keys: ['arms', 'armsUp', 'feet'], tauMs: 2000, when: s => s.standing },
  thresholds: { armsMin: 150, feetMin: 1.4 },
  // 발 너비 비율 = 발목 너비 / max(어깨 너비, 몸통 길이 x minShoulderOfTorso), 상한 feetRatioMax.
  // 옆·사선으로 어깨가 겹쳐 너비가 0에 가까워도 비율이 폭주하지 않게 한다. 정면(어깨/몸통 > 0.65)에서는 하한이 작동하지 않는다.
  ratio: { minShoulderOfTorso: .5, feetRatioMax: 4 },
  // 횟수 신호: 팔 각도(2D)는 카메라가 돌아가면 찌그러지므로, 정면 밖에서는 팔 높이(어깨 대비 손목 높이 / 몸통 길이, 세로 거리만 써서 회전에 안 흔들림)를 쓴다.
  signalByView: { front: 'angle+feet', diagonal: 'angle+feet', side: 'up' },
  upScale: 1.8, // armsUp이 내린 팔(약 -1)에서 만세(약 +0.8)까지 움직이는 폭. 팔 각도 신호의 150도 폭과 같은 눈금으로 맞춘다.
  // 실수를 켜는 각도. 45도는 실제 영상으로 확인하기 전까지 꺼 둔다(의도한 목록은 pending).
  checksByView: { front: ['arms', 'feet'], diagonal: [], side: [] },
  pendingByView: { diagonal: ['arms', 'feet'] },
  faults: [
    { id: 'arms', label: '팔 높이 부족', cue: '양손을 머리 위까지 올려 주세요', segments: () => [[11, 13], [13, 15], [12, 14], [14, 16]] },
    { id: 'feet', label: '발 간격 부족', cue: '발을 어깨너비보다 넓게 벌려 주세요', segments: () => [[23, 27], [24, 28]] },
  ],
  measure(frame) {
    const b = body(frame), left = b.imageAngle(23, 11, 15), right = b.imageAngle(24, 12, 16);
    const arms = Number.isFinite(left) && Number.isFinite(right) ? Math.min(left, right) : null;
    const width = b.width(11, 12), ankleWidth = b.width(27, 28);
    const torso = b.visible([11, 12, 23, 24]) ? dist2D(b.midpoint(11, 12), b.midpoint(23, 24)) : null;
    const { minShoulderOfTorso, feetRatioMax } = JUMPING_JACK_CONFIG.ratio;
    const denominator = Number.isFinite(width) ? Math.max(width, Number.isFinite(torso) ? torso * minShoulderOfTorso : 0) : null;
    const feet = denominator > 1e-6 && Number.isFinite(ankleWidth) ? Math.min(feetRatioMax, ankleWidth / denominator) : null;
    // 어깨 대비 손목 높이(위가 +). 두 팔 평균, 한쪽만 보이면 그 팔.
    const ups = torso > 1e-6 ? [[11, 15], [12, 16]].filter(([s, w]) => b.visible([s, w])).map(([s, w]) => (b.image(s).y - b.image(w).y) / torso) : [];
    const armsUp = ups.length ? ups.reduce((a, v) => a + v, 0) / ups.length : null;
    // 횟수는 팔이나 발 중 하나만 보여도 센다(다리가 화면 밖이어도 팔로 센다). 못 본 쪽의 실수는 값이 null이라 '건너뜀'이 된다.
    return { arms, armsUp, feet, visible: Number.isFinite(arms) || Number.isFinite(armsUp) || Number.isFinite(feet),
      restSignal: arms, standing: Number.isFinite(arms) && arms < 40 && feet < 1.3 };
  },
  signal(s, cal) {
    const mode = this.signalByView[cal.view] || 'angle+feet';
    const up = Number.isFinite(s.armsUp) && Number.isFinite(cal.armsUp) ? (s.armsUp - cal.armsUp) / this.upScale : null;
    const angle = Number.isFinite(s.arms) ? (s.arms - cal.arms) / 150 : null;
    const feet = Number.isFinite(s.feet) ? s.feet - cal.feet : null;
    const terms = mode === 'up' ? [up] : mode === 'up+feet' ? [up, feet] : [angle, feet];
    const valid = terms.filter(Number.isFinite);
    return valid.length ? Math.max(...valid) : null;
  },
  evaluate(samples, cal) {
    const peak = Math.max(...samples.map(s => s.signal));
    const open = samples.filter(s => s.signal >= peak - .15), c = this.thresholds;
    const checks = { arms: verdict(median(open.map(s => s.arms)), v => v < c.armsMin),
      feet: verdict(median(open.map(s => s.feet)), v => v < c.feetMin) };
    return evaluateForView(this, cal.view, checks, { openArms: median(open.map(s => s.arms)), openFeet: median(open.map(s => s.feet)) });
  },
};
