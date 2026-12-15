import { getExercise } from '../../engine/exercises/index.js';
import { clipFor } from './clips.mjs';
import { clamp } from './session.mjs';

export const UI_TABLE = {
  squat: { name: '스쿼트', intro: '무릎과 엉덩이를 천천히 접어 앉으세요.', start: '스쿼트를', note: '허리 말림은 측정하지 못해요.', gauge: '앉는 깊이', gaugeLabel: '엉덩이 깊이', view: '옆모습', startPose: '바르게 선 자세', targetPose: '허벅지 수평' },
  'good-morning': { name: '굿모닝', intro: '무릎은 살짝 접고 엉덩이를 뒤로 보내세요.', start: '굿모닝을', note: '등이 굽는지는 측정하지 못해요.', gauge: '고관절 접힘', gaugeLabel: '상체 숙임', view: '옆모습', startPose: '허리를 편 자세', targetPose: '엉덩이를 뒤로' },
  'side-lunge': { name: '사이드 런지', intro: '한쪽으로 체중을 옮기며 반대쪽 다리를 펴세요.', start: '사이드 런지를', note: '정면이 아니면 횟수만 세고 자세 판정은 보류해요.', gauge: '무릎 굽힘', gaugeLabel: '무릎 굽힘 깊이', view: '정면', startPose: '가운데 선 자세', targetPose: '한쪽 다리로 체중 이동' },
  'jumping-jack': { name: '점핑잭', intro: '리듬에 맞춰 양팔을 머리 위로 크게 벌리세요.', start: '점핑잭을', note: '화면 밖으로 나간 손목은 높이를 판정할 수 없어요.', gauge: '팔·다리 벌림', gaugeLabel: '팔·다리 벌림', view: '정면', startPose: '팔과 발을 모은 자세', targetPose: '팔 150° 이상' },
};

export function motionProgress(exerciseId, metrics, rest = {}) {
  const t = getExercise(exerciseId).thresholds;
  let progress;
  if (exerciseId === 'squat') {
    const standKnee = rest.knee ?? 170;
    progress = Number.isFinite(metrics.depthRatio)
      ? metrics.depthRatio
      : (standKnee - (metrics.knee ?? standKnee)) / Math.max(15, standKnee - t.depth.frontParallelKnee);
  } else if (exerciseId === 'good-morning') {
    const standHip = rest.hipAngle ?? 170;
    progress = (standHip - (metrics.hipAngle ?? standHip)) / t.fullFlexion;
  } else if (exerciseId === 'side-lunge') {
    const standKnee = rest.knee ?? 175;
    progress = (standKnee - (metrics.knee ?? standKnee)) / Math.max(15, standKnee - t.kneeDepth);
  } else {
    const standArms = rest.arms ?? 20, standFeet = rest.feet ?? 1;
    const arms = (metrics.arms - standArms) / Math.max(15, t.armsMin - standArms);
    const feet = (metrics.feet - standFeet) / Math.max(.15, t.feetMin - standFeet);
    progress = Number.isFinite(metrics.arms) && Number.isFinite(metrics.feet)
      ? Math.min(arms, feet)
      : Math.min(.95, metrics.signal ?? 0);
  }
  return Number.isFinite(progress) ? clamp(progress) : 0;
}

export function paintRunHeader(exerciseId, $) {
  const ui = UI_TABLE[exerciseId], clip = clipFor(exerciseId);
  document.title = `${ui.name} · 1세트 — 자세 코치`;
  $('#exercise-title').textContent = ui.name;
  $('#stage').setAttribute('aria-label', `${ui.name} 세트 진행`);
  $('#camera-view-tag').textContent = `${ui.view} 기준`;
  $('#gauge-label').textContent = ui.gauge;
  $('#range-meter').setAttribute('aria-label', ui.gaugeLabel);
  const direction = exerciseId === 'jumping-jack' ? 'up' : 'down';
  $('#gauge-track').dataset.direction = $('#gauge-body').dataset.direction = direction;
  $('#gauge-start-desc').textContent = ui.startPose;
  $('#gauge-target-desc').textContent = ui.targetPose;
  const img = $('#reference-window img');
  img.src = clip.reference;
  img.alt = `${ui.name} 기준 동작 (${ui.view})`;
  $('#reference-window figcaption span').textContent = `${ui.view}에서 보기`;
  $('#complete .eyebrow').textContent = `${ui.name} · 1세트 완료`;
}
