export const EXERCISE_IDS = ['squat', 'good-morning', 'side-lunge', 'jumping-jack'];

export const SUPPORTED_EXERCISES = {
  squat: {
    id: 'squat',
    name: '스쿼트',
    fullName: '맨몸 스쿼트',
    view: '옆모습',
    viewCode: 'side',
    orientation: 'landscape',
    metricLabel: '앉는 깊이',
    gaugeLabel: '엉덩이 깊이',
    unit: '°',
    targetRange: { min: 78, max: 105, ideal: 92, label: '무릎각 85~100° · 허벅지 수평' },
    defaultReps: 10,
    clipMp4: 'assets/coach/squat-5034334.mp4',
    clipJson: 'assets/coach/squat-5034334.json',
    referenceImg: 'assets/coach/reference-squat.jpg',
    attribution: '스쿼트 시연 영상 · Pexels 5034334',
    primaryMuscles: ['대퇴사두근', '둔근'],
    secondaryMuscles: ['코어', '척추기립근'],
    setupCues: [
      '카메라가 옆모습 전신을 비추도록 머리부터 발끝까지 2m 이상 거리를 맞춰 주세요.',
      '발은 어깨너비로 벌리고, 앉을 때 엉덩이가 무릎 높이와 나란해지도록 내려갑니다.',
    ],
    mistakeHint: '허리 말림은 측정하지 못하며, 깊이 부족과 상체 과도 숙임을 우선 교정합니다.',
  },
  'good-morning': {
    id: 'good-morning',
    name: '굿모닝',
    fullName: '굿모닝 (힙힌지)',
    view: '옆모습',
    viewCode: 'side',
    orientation: 'landscape',
    metricLabel: '고관절 접힘',
    gaugeLabel: '상체 숙임 각도',
    unit: '°',
    targetRange: { min: 95, max: 125, ideal: 110, label: '고관절 105~125° · 무릎 150° 이상 유지' },
    defaultReps: 10,
    clipMp4: 'assets/coach/good-morning-7674502.mp4',
    clipJson: 'assets/coach/good-morning-7674502.json',
    referenceImg: 'assets/coach/reference-good-morning.jpg',
    attribution: '힙힌지 시연 영상(루마니안 데드리프트 예시) · Pexels 7674502',
    primaryMuscles: ['햄스트링', '둔근'],
    secondaryMuscles: ['척추기립근'],
    setupCues: [
      '옆모습으로 서서 무릎을 완전히 잠그지 않고 10~15°만 가볍게 굽혀 주세요.',
      '상체를 숙일 때 엉덩이를 뒤 벽 쪽으로 밀며 햄스트링 당김을 확인합니다.',
    ],
    mistakeHint: '등 굽힘 자체 대신 무릎이 과도하게 접히거나 힙힌지가 얕은 경우를 감지합니다.',
  },
  'side-lunge': {
    id: 'side-lunge',
    name: '사이드 런지',
    fullName: '사이드 런지',
    view: '정면',
    viewCode: 'front',
    orientation: 'portrait',
    metricLabel: '무릎 굽힘 · 좌우',
    gaugeLabel: '앉은 쪽 무릎 굽힘',
    unit: '°',
    targetRange: { min: 85, max: 115, ideal: 98, label: '내디딘 무릎 90~110° · 상체 중앙 유지' },
    defaultReps: 8,
    clipMp4: 'assets/coach/side-lunge-6525512.mp4',
    clipJson: 'assets/coach/side-lunge-6525512.json',
    referenceImg: 'assets/coach/reference-side-lunge.jpg',
    attribution: '사이드 런지 시연 영상 · Pexels 6525512',
    primaryMuscles: ['대퇴사두근', '둔근'],
    secondaryMuscles: ['햄스트링', '내전근'],
    setupCues: [
      '카메라 정면에 서서 양옆으로 크게 한 걸음씩 내디딜 수 있는 폭을 확보해 주세요.',
      '내디딘 쪽 발끝과 무릎 방향을 맞춘 뒤 반대쪽 다리는 곧게 편 상태를 유지합니다.',
    ],
    mistakeHint: '정면이 흐트러지면 횟수만 세고 좌우 각도 판정은 보류합니다.',
  },
  'jumping-jack': {
    id: 'jumping-jack',
    name: '점핑잭',
    fullName: '점핑잭',
    view: '정면',
    viewCode: 'front',
    orientation: 'portrait',
    metricLabel: '팔 · 다리 벌림',
    gaugeLabel: '팔 올림과 발 너비',
    unit: '°',
    targetRange: { min: 145, max: 175, ideal: 158, label: '팔 150° 이상 · 발 어깨너비 밖 착지' },
    defaultReps: 15,
    clipMp4: 'assets/coach/jumping-jack-7299359.mp4',
    clipJson: 'assets/coach/jumping-jack-7299359.json',
    referenceImg: 'assets/coach/reference-jumping-jack.jpg',
    attribution: '점핑잭 시연 영상 · Pexels 7299359',
    primaryMuscles: ['삼각근', '종아리'],
    secondaryMuscles: ['코어'],
    setupCues: [
      '양팔을 머리 위로 끝까지 벌려도 손목이 화면 위쪽에서 잘리지 않게 거리를 띄워 주세요.',
      '다리를 벌릴 때 양팔이 머리 위 150° 이상까지 동시에 올라가는 리듬을 맞춥니다.',
    ],
    mistakeHint: '화면 밖으로 손목이 벗어나면 팔 높이를 판정하지 않고 보류 처리합니다.',
  },
};

export function isSupportedExercise(id) {
  return typeof id === 'string' && Object.hasOwn(SUPPORTED_EXERCISES, id);
}

export function getExercise(id) {
  return isSupportedExercise(id) ? SUPPORTED_EXERCISES[id] : null;
}

export function workoutUrl(regionId = '') {
  return regionId ? `workout.html?region=${encodeURIComponent(regionId)}` : 'workout.html';
}

export function setupUrl(exId, task = '') {
  const safe = isSupportedExercise(exId) ? exId : 'squat';
  const params = new URLSearchParams({ tab: 'setup', exercise: safe });
  if (task) params.set('task', task);
  return `workout.html?${params.toString()}`;
}

export function coachUrl(exId, mode = 'demo', opts = {}) {
  const safe = isSupportedExercise(exId) ? exId : 'squat';
  const params = new URLSearchParams({ exercise: safe, mode });
  if (opts.autostart) params.set('autostart', '1');
  if (opts.reps) params.set('reps', String(opts.reps));
  if (opts.input) params.set('input', String(opts.input));
  return `coach.html?${params.toString()}`;
}

export function reportUrl(sessionId = '') {
  return sessionId ? `report.html?sessionId=${encodeURIComponent(sessionId)}` : 'report.html';
}
