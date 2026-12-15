export const PITCH_LIMIT = 20; // 추정값. 실제 설치 각도 검증 뒤 조정한다.
export const ROLL_LIMIT = 5;
const DEGREES = 180 / Math.PI;
const wrap = (angle) => ((angle % 360) + 360) % 360;
const difference = (angle, previous) => wrap(angle - previous + 180) - 180;

/** accelerationIncludingGravity: 세로 똑바로는 +y, 뒤로 기대 카메라가 위를 보면 -z. */
export function orientationFromGravity(x, y, z, previous = null) {
  const validPrevious = previous && [0, 90, 180, 270].includes(previous.physical);
  if (![x, y, z].every(Number.isFinite) || Math.hypot(x, y, z) < 0.1) {
    return validPrevious ? { ...previous } : { physical: 0, pitch: 0, roll: 0 };
  }
  const upright = Math.hypot(x, y);
  const angle = wrap(Math.atan2(x, y) * DEGREES);
  let physical = wrap(Math.round(angle / 90) * 90);
  if (validPrevious && (upright < 0.1 || Math.abs(difference(angle, previous.physical)) <= 60)) {
    physical = previous.physical;
  }
  return {
    physical,
    pitch: Math.atan2(-z, upright) * DEGREES,
    // 경계 유지 중에는 차이가 45°를 넘어도 약속의 roll 범위는 지킨다.
    roll: Math.max(-45, Math.min(45, difference(angle, physical))),
  };
}

export function isLevel({ pitch, roll }) {
  return Number.isFinite(pitch) && Number.isFinite(roll) && Math.abs(pitch) <= PITCH_LIMIT && Math.abs(roll) <= ROLL_LIMIT;
}
