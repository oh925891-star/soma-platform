// faults.js - 동작별 실수 목록. 각 exercises/*.js 가 내보내는 faults 정의(순서 = 지적 우선순위)를 그대로 쓴다.
// feedback.js(안내 문구)·report.js(요약)·live.js(화면)가 같은 곳을 본다. 회차(rep)에 exercise id 가 없으면 스쿼트로 본다(옛 분석기 호환).

import { getExercise, EXERCISE_REGISTRY } from './exercises/index.js';
import { faultSegments as squatSegments } from './exercises/squat.js';

export const DEFAULT_EXERCISE = 'squat';
export const isExerciseId = (id) => typeof id === 'string' && Object.hasOwn(EXERCISE_REGISTRY, id);

const cache = new Map();
/** { order: [id...], byId: { id: {id,label,cue,...} } } */
export function faultCatalog(exerciseId) {
  const id = isExerciseId(exerciseId) ? exerciseId : DEFAULT_EXERCISE;
  if (!cache.has(id)) {
    const faults = getExercise(id).faults;
    cache.set(id, { id, exercise: getExercise(id), order: faults.map((f) => f.id), byId: Object.fromEntries(faults.map((f) => [f.id, f])) });
  }
  return cache.get(id);
}

/** 오버레이에서 빨갛게 칠할 선분 (랜드마크 번호 쌍). side 'L'|'R', view 'FRONT'|'SIDE'|'DIAGONAL' */
export function faultSegmentsFor(exerciseId, id, side, view) {
  const catalog = faultCatalog(exerciseId);
  if (catalog.id === DEFAULT_EXERCISE) return squatSegments(id, side, view);
  return catalog.byId[id]?.segments?.(side, view) ?? [];
}
