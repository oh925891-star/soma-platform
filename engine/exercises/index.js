import { SQUAT_EXERCISE } from './squat.js';
import { GOOD_MORNING_CONFIG } from './good-morning.js';
import { SIDE_LUNGE_CONFIG } from './side-lunge.js';
import { JUMPING_JACK_CONFIG } from './jumping-jack.js';
import { createTracker } from '../core/tracker.js';

export const EXERCISES = [SQUAT_EXERCISE, GOOD_MORNING_CONFIG, SIDE_LUNGE_CONFIG, JUMPING_JACK_CONFIG];
export const EXERCISE_REGISTRY = Object.fromEntries(EXERCISES.map(exercise => [exercise.id, exercise]));
export function getExercise(id) {
  const exercise = EXERCISE_REGISTRY[id];
  if (!Object.hasOwn(EXERCISE_REGISTRY, id)) throw new RangeError(`Unknown exercise: ${id}`);
  return exercise;
}
export function createExerciseTracker(id) { return createTracker(getExercise(id)); }
