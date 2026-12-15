// geometry.js - 순수 수학 도구 (DOM·브라우저 의존 없음)
// 좌표 규칙: 점은 {x, y, z?}. 이미지 좌표는 y가 아래로 커진다.
// 이미지 평면 각도를 구할 때는 먼저 toImagePlane()으로 가로 세로 비율을 보정해야 한다.

const RAD2DEG = 180 / Math.PI;

/** MediaPipe Pose 랜드마크 번호 */
export const LM = {
  NOSE: 0,
  L_SHOULDER: 11, R_SHOULDER: 12,
  L_HIP: 23, R_HIP: 24,
  L_KNEE: 25, R_KNEE: 26,
  L_ANKLE: 27, R_ANKLE: 28,
  L_HEEL: 29, R_HEEL: 30,
  L_FOOT: 31, R_FOOT: 32,
};

/** 몸통 위주 연결선 (오버레이용) */
export const SKELETON_EDGES = [
  [11, 12], [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [24, 26], [26, 28],
  [27, 29], [29, 31], [27, 31], [28, 30], [30, 32], [28, 32],
  [11, 13], [13, 15], [12, 14], [14, 16],
];

export function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
export function lerp(a, b, t) { return a + (b - a) * t; }
export function toDeg(rad) { return rad * RAD2DEG; }
export function toRad(deg) { return deg / RAD2DEG; }

export function mean(arr) {
  const v = arr.filter((x) => x != null && Number.isFinite(x));
  if (!v.length) return null;
  return v.reduce((s, x) => s + x, 0) / v.length;
}

export function median(arr) {
  const v = arr.filter((x) => x != null && Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

export function midpoint(a, b) {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: ((a.z ?? 0) + (b.z ?? 0)) / 2 };
}

/** 정규화 이미지 좌표 -> 비율 보정 좌표 (y 단위 = 화면 높이). aspect = 폭/높이 */
export function toImagePlane(p, aspect) {
  return { x: p.x * aspect, y: p.y };
}

export function dist2D(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function dist3D(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));
}

/** 2D에서 b를 꼭짓점으로 하는 a-b-c 사이각 (도, 0~180) */
export function angle2D(a, b, c) {
  const v1x = a.x - b.x, v1y = a.y - b.y;
  const v2x = c.x - b.x, v2y = c.y - b.y;
  const n = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y);
  if (n === 0) return null;
  return toDeg(Math.acos(clamp((v1x * v2x + v1y * v2y) / n, -1, 1)));
}

/** 3D에서 b를 꼭짓점으로 하는 a-b-c 사이각 (도, 0~180) */
export function angle3D(a, b, c) {
  const v1 = [a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0)];
  const v2 = [c.x - b.x, c.y - b.y, (c.z ?? 0) - (b.z ?? 0)];
  const n = Math.hypot(...v1) * Math.hypot(...v2);
  if (n === 0) return null;
  const dot = v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2];
  return toDeg(Math.acos(clamp(dot / n, -1, 1)));
}

/**
 * 2D 벡터 a->b 가 수직선과 이루는 각 (도, 0~90, 부호 없음).
 * 0 = 완전히 수직, 90 = 수평.
 */
export function angleFromVertical2D(a, b) {
  const dx = Math.abs(b.x - a.x), dy = Math.abs(b.y - a.y);
  if (dx === 0 && dy === 0) return null;
  return toDeg(Math.atan2(dx, dy));
}

/**
 * 3D 벡터 a->b 가 수직축(y축)과 이루는 각 (도, 0~90, 부호 없음).
 * 월드 좌표에서 y축이 위/아래 어느 쪽이든 절댓값을 쓰므로 방향과 무관하다.
 */
export function angleFromVertical3D(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, dz = (b.z ?? 0) - (a.z ?? 0);
  const n = Math.hypot(dx, dy, dz);
  if (n === 0) return null;
  return toDeg(Math.acos(clamp(Math.abs(dy) / n, 0, 1)));
}

/**
 * 이미지 평면에서 벡터 a->b 의 수평선 기준 부호 있는 각 (도).
 * b가 a보다 아래(이미지 y가 큼)면 양수, 위면 음수.
 * 예) 엉덩이->무릎: 서 있으면 +90, 평행이면 0, 엉덩이가 무릎보다 낮으면 음수.
 * 입력은 toImagePlane()으로 비율 보정된 점이어야 한다.
 */
export function signedAngleFromHorizontal2D(a, b) {
  const dx = Math.abs(b.x - a.x), dy = b.y - a.y;
  if (dx === 0 && dy === 0) return null;
  return toDeg(Math.atan2(dy, dx));
}
