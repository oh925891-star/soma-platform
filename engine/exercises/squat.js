// squat.js - 스쿼트 순수 로직 (DOM 없음, Node에서 합성 프레임으로 테스트 가능)
//
// frame 형식 (pose.js 가 만들어 준다):
//   { aspect, lm: [{x,y,z,v} x33]  // 정규화 이미지 좌표 (x,y 0~1, v = 가시성)
//             wl: [{x,y,z,v} x33]  // 월드 좌표 (미터, 엉덩이 중심 기준) }
// 각도는 월드 좌표(3D)로, 깊이선·무릎 모임·프레임 확인은 이미지 좌표(비율 보정)로 계산한다.

import {
  LM, angle3D, angleFromVertical3D, signedAngleFromHorizontal2D,
  toImagePlane, dist2D, mean,
} from '../geometry.js';
import { CAMERA_DEFAULTS, GOOD_REP_SCORE } from '../core/defaults.js';
import { createRepMachine } from '../core/rep-machine.js';
import { createDriftingBaseline } from '../core/calibration.js';
import { jointsVisible, holdEvaluation, VIEW_UNAVAILABLE } from '../core/confidence.js';

// ============================================================================
// 설정: 모든 임계값은 여기에만 둔다.
// ============================================================================
export const SQUAT_CONFIG = {
  ...CAMERA_DEFAULTS,
  view: { ...CAMERA_DEFAULTS.view },

  // --- 반복 동작 상태 기계 (히스테리시스) ---
  phase: {
    descendKneeDrop: 15,   // 서 있을 때 무릎각보다 15도 이상 줄면 내려가기 시작
    descendHipDrop: 0.08,  // 또는 엉덩이가 다리 길이의 8% 이상 내려가면 시작
    ascendRise: 5,         // 최저 무릎각에서 5도 이상 펴지면 올라오기
    completeKneeDrop: 10,  // 서 있을 때 무릎각 - 10도 보다 커지고
    completeHipDrop: 0.05, // 엉덩이 내려감이 다리 길이의 5% 미만이면 1회 완료
    bottomDwellMs: 120,    // 최저점이 이 시간(ms) 동안 1도 넘게 갱신되지 않으면 바닥 구간으로 본다
    bottomMinDrop: 25,     // 바닥 구간 인정 최소 깊이 (서 있을 때 무릎각 - 25도 이하)
    onsetKneeDrop: 5,      // 내려가기 시간 측정 시작점: 서 있을 때 무릎각 - 5도 지점
    minKneeToCount: 140,   // 최저 무릎각이 140도 이상이면 횟수로 세지 않음 (얕은 흔들림)
    minRepMs: 600,         // 전체 동작이 0.6초 미만이면 횟수로 세지 않음
    lostAbortMs: 1000,     // 동작 중 무릎각을 이 시간 이상 못 구하면 그 회차 중단
    preBufferFrames: 12,   // 시작 직전 프레임 보관 개수 (내려가기 시작점 찾기용)
  },

  // --- 서 있는 기준(엉덩이 높이·다리 길이) 천천히 다시 잡기 ---
  // 서 있는 동안(무릎각이 기준-5도 이상, 회차 밖) 이 시간상수(ms)로 기준을 따라가 사람이 조금 움직여도 신호가 0 밑으로 돌아오게 한다.
  drift: {
    tauMs: 2000,
    standingKneeMargin: 5,
  },

  // --- 횟수 신호: 'knee' = 서 있을 때 대비 3D 무릎각 감소만(방향에 안 흔들림), 'knee+hip' = 거기에 엉덩이 하강(다리 길이 대비)을 더해 큰 값 ---
  // 11-17 'knee'로 변경: 엉덩이 높이는 사람이 카메라 쪽으로 걸어오거나 화면에서 내려오면 기준이 어긋나 신호가 0 밑으로 안 돌아와 회차가 끝나지 않는다(RepCount 65개 재생: 정확 17→21, 평균 오차 3.07→1.74).
  signalMode: 'knee',

  // --- 평가 구간 ---
  eval: {
    zoneKneeDrop: 25,  // 서 있을 때 무릎각 - 25도 이하인 프레임을 "깊은 구간"으로 보고 평가
    bottomBand: 8,     // 최저 무릎각 + 8도 이내를 "바닥" 구간으로 본다
    bottomReachDeg: 5, // 내려가기 시간의 끝 / 올라오기 시간의 시작: 최저 무릎각 + 5도 이내 구간의 처음 / 마지막 프레임
    minFrames: 3,      // 순간 노이즈 방지: 이 프레임 수 이상 지속돼야 지적
  },

  // --- 1. 깊이 (최우선) ---
  depth: {
    // 측면/대각선: 허벅지 각도(엉덩이->무릎 벡터와 수평선, 이미지 평면). 0 이하 = 평행보다 깊음
    deepThighDeg: 0,       // <= 0도: 깊음
    parallelThighDeg: 15,  // <= 15도: 평행 근처
    shallowThighDeg: 25,   // > 25도: 얕음(지적). 15~25도는 "약간 얕음"(지적 안 함, 작은 감점)
    // 정면: 허벅지 각도를 믿기 어려우니 월드 무릎각으로 대체
    frontDeepKnee: 65,     // <= 65도: 깊음
    frontParallelKnee: 80, // <= 80도: 평행 근처 (정강이가 25~35도 기울면 평행은 약 55~75도)
    frontShallowKnee: 100, // > 100도: 얕음(지적)
    // 정면·45도: 엉덩이-무릎 세로 거리 / 서 있을 때 그 거리 = sin(허벅지 각도). 카메라 좌우 회전에 안 흔들린다(세로 거리만 쓴다).
    // 옆 모습의 허벅지 각도 기준 0/15/25도를 그대로 옮긴 값: sin 0 = 0, sin 15 = .259, sin 25 = .423
    deepRatio: 0,
    parallelRatio: 0.259,
    shallowRatio: 0.423,
  },

  // --- 2. 무릎 안쪽 모임 (정면/대각선) ---
  valgus: {
    ratioFactor: 0.85,     // (무릎 너비/발목 너비)가 서 있을 때 기준의 85% 미만이면 지적
  },

  // --- 3. 상체 과도한 기울기 (측면/대각선) ---
  torso: {
    maxDiffFromShin: 20,   // 상체 기울기 - 정강이 기울기 > 20도 이고
    minTorsoDeg: 52,       // 상체 기울기 > 52도 이면 지적 (수직선 기준, 월드 3D; 12-01 맨몸 스쿼트 RepCount 중앙값 51.2°·팀 2차 반영 45→52)
  },

  // --- 4. 좌우 비대칭 / 체중 쏠림 (정면) ---
  asymmetry: {
    kneeDiffDeg: 15,       // 바닥에서 왼쪽/오른쪽 무릎각 차이 > 15도
    hipShiftRatio: 0.10,   // 골반 중심이 발목 중심에서 벗어난 정도가 기준(서 있을 때)보다 발목 너비의 10% 초과
    // 11-17 다각도: 골반 쏠림은 카메라가 정면에서 조금만 돌아가도(몸이 뒤로 갈 때 가로 위치가 밀려) 커지므로 기본으로 끈다.
    // RepCount 정면 회차 173개 중 36%가 이 기준으로 발동했고 대부분 정면에 가장 가까운 경계(어깨/몸통 0.61~0.64) 영상이었다. 무릎각 차이(3D)만 쓴다.
    useHipShift: false,
  },

  // --- 5. 뒤꿈치 들림 (측면, 참고) ---
  heel: {
    liftRatio: 0.12,       // 발끝 대비 뒤꿈치가 서 있을 때 기준보다 다리 길이의 12% 넘게 올라가면 참고 표시
                           // 11-17 AI Hub 71422 옆 카메라: 0.03은 정상 22/26 오탐(정밀도 42%), 0.12는 정밀도 우선. 12-01 heelDy 기립 drift 추가(AI Hub 6/16·정상 1/26·정밀도 86%, 팀 2차 정상 0/20·뒤꿈치 5/5).
  },

  // --- 6. 템포 ---
  tempo: {
    minDescentMs: 500,     // 평행 깊이까지 내려가는 기준 시간. 짧은 하강은 이동 각도에 비례해 평가한다.
  },

  // --- 점수: 100 - 가중 감점 ---
  weights: {
    depth: 30,
    depthBorderline: 8,    // "약간 얕음"(15~25도 / 정면 80~100도)일 때 감점
    valgus: 20,
    torso: 15,
    asymmetry: 12,
    tempo: 8,
    heel: 4,
  },
  goodRepScore: GOOD_REP_SCORE,        // 이 점수 이상이면 "좋은 자세"로 센다
};

// 지적 우선순위 (앞에 있을수록 중요)
export const FAULT_ORDER = ['depth', 'valgus', 'torso', 'asymmetry', 'tempo', 'heel'];

export const GRADE_LABEL = {
  deep: '깊음',
  parallel: '평행 근처',
  near: '약간 얕음',
  shallow: '얕음',
  unknown: '측정 불가',
};

const LEG = {
  L: { shoulder: LM.L_SHOULDER, hip: LM.L_HIP, knee: LM.L_KNEE, ankle: LM.L_ANKLE, heel: LM.L_HEEL, foot: LM.L_FOOT },
  R: { shoulder: LM.R_SHOULDER, hip: LM.R_HIP, knee: LM.R_KNEE, ankle: LM.R_ANKLE, heel: LM.R_HEEL, foot: LM.R_FOOT },
};

/** 오버레이에서 빨갛게 칠할 선분 (랜드마크 번호 쌍) */
function segmentsFor(id, side, view) {
  const S = LEG[side] || LEG.L;
  const both = (k1, k2) => [[LEG.L[k1], LEG.L[k2]], [LEG.R[k1], LEG.R[k2]]];
  switch (id) {
    case 'depth': return view === 'FRONT' ? both('hip', 'knee') : [[S.hip, S.knee]];
    case 'valgus': return [...both('hip', 'knee'), ...both('knee', 'ankle')];
    case 'torso': return [[S.hip, S.shoulder]];
    case 'asymmetry': return [[LM.L_HIP, LM.R_HIP], ...both('hip', 'knee')];
    case 'heel': return [[S.ankle, S.heel], [S.heel, S.foot]];
    case 'tempo': return view === 'FRONT' ? both('hip', 'knee') : [[S.hip, S.knee], [S.knee, S.ankle]];
    default: return [];
  }
}

export const FAULTS = {
  depth: { id: 'depth', priority: 1, label: '깊이 부족', cue: '조금 더 깊이 앉아 주세요' },
  valgus: { id: 'valgus', priority: 2, label: '무릎이 안쪽으로 모임', cue: '무릎을 발끝 방향으로 보내 주세요' },
  torso: { id: 'torso', priority: 3, label: '상체 과도한 기울기', cue: '가슴을 더 세워 주세요' },
  asymmetry: { id: 'asymmetry', priority: 4, label: '좌우 불균형', cue: '체중을 양쪽에 고르게 실어 주세요' },
  tempo: { id: 'tempo', priority: 5, label: '너무 빠른 하강', cue: '천천히 내려가세요' },
  heel: { id: 'heel', priority: 6, label: '뒤꿈치 들림 (참고)', cue: '발뒤꿈치를 바닥에 붙여 주세요' },
};

export function faultSegments(id, side, view) { return segmentsFor(id, side, view); }

/**
 * 카메라 방향별로 켜지는 검사 (11-17 다각도 전환: 횟수는 어느 각도에서나 세고, 실수는 믿을 수 있는 것만 켠다).
 * 옆: 깊이·상체 숙임·뒤꿈치·템포 / 정면: 깊이(엉덩이-무릎 높이)·무릎 모임·좌우 비대칭·템포.
 * 45도(DIAGONAL)는 화면상 각도가 찌그러져 실제 영상으로 확인하기 전까지 전부 끈다. 의도한 목록은 PENDING_CHECKS.
 * 정면 깊이는 11-17 AI Hub 71422 정면 카메라에서 정상 14개 중 10개에 떠서(내려다보는 카메라 영향 추정) 끈다.
 */
export const PENDING_CHECKS = { DIAGONAL: ['depth', 'valgus', 'torso'], FRONT: ['depth'] };
export function activeChecksForView(view) {
  const on = (...ids) => Object.fromEntries(FAULT_ORDER.map((id) => [id, ids.includes(id)]));
  if (view === 'SIDE') return on('depth', 'torso', 'heel', 'tempo');
  if (view === 'FRONT') return on('valgus', 'asymmetry', 'tempo');
  return on();
}

// ============================================================================
// 프레임 측정
// ============================================================================

/** 보이는 정도가 더 높은 쪽(왼/오른)을 고른다. prev가 있으면 작은 차이로는 바꾸지 않는다. */
export function chooseSide(frame, prev) {
  const avg = (s) => mean([LEG[s].shoulder, LEG[s].hip, LEG[s].knee, LEG[s].ankle].map((i) => frame.lm[i]?.v ?? 0));
  const l = avg('L'), r = avg('R');
  if (prev && Math.abs(l - r) < 0.05) return prev;
  return l >= r ? 'L' : 'R';
}

/**
 * 한 프레임에서 필요한 값을 전부 계산한다. 믿을 수 없는 값은 null (추측하지 않음).
 * view: 'FRONT' | 'SIDE' | 'DIAGONAL', side: 'L' | 'R'
 */
export function measureFrame(frame, view, side, cfg = SQUAT_CONFIG) {
  const { lm, wl, aspect } = frame;
  const T = cfg.minVisibility;
  const ok = (i) => !!(lm[i] && wl[i] && lm[i].v >= T);
  const img = (i) => toImagePlane(lm[i], aspect);
  const S = LEG[side];
  const m = { side, view };

  const kneeOf = (L) => (ok(L.hip) && ok(L.knee) && ok(L.ankle) ? angle3D(wl[L.hip], wl[L.knee], wl[L.ankle]) : null);
  m.kneeL = kneeOf(LEG.L);
  m.kneeR = kneeOf(LEG.R);
  const kneeSide = side === 'L' ? m.kneeL : m.kneeR;
  m.knee = view === 'FRONT' ? mean([m.kneeL, m.kneeR]) : kneeSide;

  const hipOf = (L) => (ok(L.shoulder) && ok(L.hip) && ok(L.knee) ? angle3D(wl[L.shoulder], wl[L.hip], wl[L.knee]) : null);
  m.hipAngle = view === 'FRONT' ? mean([hipOf(LEG.L), hipOf(LEG.R)]) : hipOf(S);

  // 허벅지 각도: 이미지 평면, 엉덩이->무릎, 수평선 기준 (아래로 향하면 +)
  m.thigh = ok(S.hip) && ok(S.knee) ? signedAngleFromHorizontal2D(img(S.hip), img(S.knee)) : null;
  // 상체/정강이 기울기: 수직 기준, 월드 3D
  m.torso = ok(S.hip) && ok(S.shoulder) ? angleFromVertical3D(wl[S.hip], wl[S.shoulder]) : null;
  m.shin = ok(S.knee) && ok(S.ankle) ? angleFromVertical3D(wl[S.ankle], wl[S.knee]) : null;

  // 엉덩이/발목 기준점: 정면은 양쪽 평균, 그 외는 선택한 쪽
  const sides = view === 'FRONT' ? ['L', 'R'] : [side];
  const hipPts = sides.filter((s) => ok(LEG[s].hip)).map((s) => img(LEG[s].hip));
  const ankPts = sides.filter((s) => ok(LEG[s].ankle)).map((s) => img(LEG[s].ankle));
  m.hipY = hipPts.length ? mean(hipPts.map((p) => p.y)) : null;
  m.legLen = hipPts.length && ankPts.length
    ? dist2D({ x: mean(hipPts.map((p) => p.x)), y: m.hipY }, { x: mean(ankPts.map((p) => p.x)), y: mean(ankPts.map((p) => p.y)) })
    : null;

  // 엉덩이 -> 무릎 세로 거리 (이미지 y, 서 있을 때는 허벅지 길이, 평행이면 0). 정면은 양쪽 평균.
  const kneeYs = sides.filter((s) => ok(LEG[s].knee)).map((s) => img(LEG[s].knee).y);
  m.thighV = hipPts.length && kneeYs.length ? mean(kneeYs) - m.hipY : null;

  // 무릎/발목 너비 (이미지 가로 거리)
  const kneeW = ok(LM.L_KNEE) && ok(LM.R_KNEE) ? Math.abs(img(LM.L_KNEE).x - img(LM.R_KNEE).x) : null;
  const ankW = ok(LM.L_ANKLE) && ok(LM.R_ANKLE) ? Math.abs(img(LM.L_ANKLE).x - img(LM.R_ANKLE).x) : null;
  m.kneeWidth = kneeW;
  m.ankleWidth = ankW;
  m.kneeRatio = kneeW != null && ankW != null && ankW > 0.02 ? kneeW / ankW : null;

  // 골반 중심의 발목 중심 대비 가로 쏠림 (발목 너비 기준)
  m.hipShift = ok(LM.L_HIP) && ok(LM.R_HIP) && ankW != null && ankW > 0.02
    ? ((img(LM.L_HIP).x + img(LM.R_HIP).x) / 2 - (img(LM.L_ANKLE).x + img(LM.R_ANKLE).x) / 2) / ankW
    : null;

  // 뒤꿈치-발끝 높이차 (이미지 y, 뒤꿈치가 들리면 값이 작아진다)
  m.heelDy = ok(S.heel) && ok(S.foot) ? img(S.heel).y - img(S.foot).y : null;

  return m;
}

/** 프레임 단위 검사 상태: 켜짐/꺼짐(해당 없음)/건너뜀(랜드마크 신뢰 불가) */
export function checkStatus(view, m) {
  const active = activeChecksForView(view);
  const need = {
    depth: view === 'FRONT' || view === 'DIAGONAL' ? (m.thighV != null || m.knee != null) : m.thigh != null,
    valgus: m.kneeRatio != null,
    torso: m.torso != null && m.shin != null,
    asymmetry: m.kneeL != null && m.kneeR != null,
    heel: m.heelDy != null,
    tempo: m.knee != null,
  };
  const reasonOff = {};
  const out = {};
  for (const id of FAULT_ORDER) {
    if (!active[id]) out[id] = { state: 'off', reason: VIEW_UNAVAILABLE };
    else if (!need[id]) out[id] = { state: 'skipped', reason: '필요한 관절이 잘 안 보여 건너뜀' };
    else out[id] = { state: 'active', reason: '' };
  }
  return out;
}

// ============================================================================
// 한 회차 평가
// ============================================================================

function gradeThigh(v, c) {
  if (v <= c.deepThighDeg) return 'deep';
  if (v <= c.parallelThighDeg) return 'parallel';
  if (v > c.shallowThighDeg) return 'shallow';
  return 'near';
}
function gradeKnee(v, c) {
  if (v <= c.frontDeepKnee) return 'deep';
  if (v <= c.frontParallelKnee) return 'parallel';
  if (v > c.frontShallowKnee) return 'shallow';
  return 'near';
}
function gradeRatio(v, c) {
  if (v <= c.deepRatio) return 'deep';
  if (v <= c.parallelRatio) return 'parallel';
  if (v > c.shallowRatio) return 'shallow';
  return 'near';
}
const nn = (v) => v != null && Number.isFinite(v);
const countIf = (arr, fn) => arr.reduce((n, x) => n + (fn(x) ? 1 : 0), 0);

/**
 * samples: 한 회차 동안의 측정값 배열 ({t, knee, ...} = measureFrame 결과 + t + hipDrop)
 * onsetT: 내려가기 시작 시각(ms)
 * 반환: { metrics, checks, faults(우선순위 순 id), score } 또는 null
 */
function evaluateVisibleRep(samples, cal, onsetT, cfg = SQUAT_CONFIG) {
  const view = cal.view;
  const active = activeChecksForView(view);
  const withKnee = samples.filter((s) => nn(s.knee));
  if (!withKnee.length) return null;

  let minS = withKnee[0];
  for (const s of withKnee) if (s.knee < minS.knee) minS = s;
  const minKnee = minS.knee;
  const tEnd = samples[samples.length - 1].t;

  let zone = withKnee.filter((s) => s.knee <= cal.kneeAngle - cfg.eval.zoneKneeDrop);
  const bottom = withKnee.filter((s) => s.knee <= minKnee + cfg.eval.bottomBand);
  if (!zone.length) zone = bottom;
  const N = cfg.eval.minFrames;

  const checks = {};
  const faults = [];
  let depthGrade = 'unknown';
  let bottomThigh = null;
  let depthSource = null;

  // 1. 깊이: 옆은 허벅지 각도, 정면·45도는 엉덩이-무릎 세로 거리 비율(회전에 안 흔들림). 기준 거리가 없으면 예전 방식.
  let bottomRatio = null;
  if (view !== 'SIDE' && nn(cal.thighV) && cal.thighV > 1e-3) {
    const ratios = zone.map((s) => (nn(s.thighV) ? s.thighV / cal.thighV : null)).filter(nn);
    if (!ratios.length) {
      checks.depth = { state: 'skipped', reason: '엉덩이·무릎이 잘 안 보임' };
    } else {
      depthSource = 'hipHeight';
      bottomRatio = Math.min(...ratios);
      depthGrade = gradeRatio(bottomRatio, cfg.depth);
      checks.depth = { state: depthGrade === 'shallow' ? 'fault' : 'ok', value: bottomRatio, grade: depthGrade };
    }
  } else if (view === 'FRONT') {
    depthSource = 'knee';
    depthGrade = gradeKnee(minKnee, cfg.depth);
    checks.depth = { state: depthGrade === 'shallow' ? 'fault' : 'ok', value: minKnee, grade: depthGrade };
  } else {
    const thighs = zone.map((s) => s.thigh).filter(nn);
    if (!thighs.length) {
      checks.depth = { state: 'skipped', reason: '엉덩이·무릎이 잘 안 보임' };
    } else {
      depthSource = 'thigh';
      bottomThigh = Math.min(...thighs);
      depthGrade = gradeThigh(bottomThigh, cfg.depth);
      checks.depth = { state: depthGrade === 'shallow' ? 'fault' : 'ok', value: bottomThigh, grade: depthGrade };
    }
  }
  // 이 각도에서 끈 깊이 판정은 값만 남기고 지적하지 않는다(정면: 11-17 AI Hub에서 정상 10/14 오탐).
  if (!active.depth) { checks.depth = { state: 'off', reason: VIEW_UNAVAILABLE, value: checks.depth.value ?? null }; depthGrade = 'unknown'; }
  if (checks.depth.state === 'fault') faults.push('depth');

  // 2. 무릎 안쪽 모임
  if (!active.valgus) checks.valgus = { state: 'off', reason: VIEW_UNAVAILABLE };
  else if (!nn(cal.kneeAnkleRatio)) checks.valgus = { state: 'skipped', reason: '기준 비율 없음' };
  else {
    const ratios = zone.map((s) => s.kneeRatio).filter(nn);
    if (!ratios.length) checks.valgus = { state: 'skipped', reason: '무릎·발목이 잘 안 보임' };
    else {
      const thr = cal.kneeAnkleRatio * cfg.valgus.ratioFactor;
      const bad = countIf(ratios, (r) => r < thr);
      checks.valgus = { state: bad >= N ? 'fault' : 'ok', value: Math.min(...ratios), threshold: thr };
    }
  }
  if (checks.valgus.state === 'fault') faults.push('valgus');

  // 3. 상체 기울기 (최대 기울기는 지표로 항상 기록)
  const torsos = samples.map((s) => s.torso).filter(nn);
  const maxTorso = torsos.length ? Math.max(...torsos) : null;
  if (!active.torso) checks.torso = { state: 'off', reason: VIEW_UNAVAILABLE };
  else {
    const pairs = zone.filter((s) => nn(s.torso) && nn(s.shin));
    if (!pairs.length) checks.torso = { state: 'skipped', reason: '어깨·엉덩이·무릎·발목이 잘 안 보임' };
    else {
      const bad = countIf(pairs, (s) => s.torso - s.shin > cfg.torso.maxDiffFromShin && s.torso > cfg.torso.minTorsoDeg);
      checks.torso = { state: bad >= N ? 'fault' : 'ok', value: maxTorso };
    }
  }
  if (checks.torso.state === 'fault') faults.push('torso');

  // 4. 좌우 비대칭 (정면)
  let maxKneeDiff = null;
  if (!active.asymmetry) checks.asymmetry = { state: 'off', reason: VIEW_UNAVAILABLE };
  else {
    const diffs = bottom.filter((s) => nn(s.kneeL) && nn(s.kneeR)).map((s) => Math.abs(s.kneeL - s.kneeR));
    const shifts = nn(cal.hipShift) ? zone.map((s) => s.hipShift).filter(nn).map((v) => Math.abs(v - cal.hipShift)) : [];
    if (!diffs.length && !shifts.length) checks.asymmetry = { state: 'skipped', reason: '양쪽 다리가 잘 안 보임' };
    else {
      if (diffs.length) maxKneeDiff = Math.max(...diffs);
      const badKnee = countIf(diffs, (d) => d > cfg.asymmetry.kneeDiffDeg) >= N;
      const badShift = cfg.asymmetry.useHipShift && countIf(shifts, (d) => d > cfg.asymmetry.hipShiftRatio) >= N;
      checks.asymmetry = {
        state: badKnee || badShift ? 'fault' : 'ok',
        value: maxKneeDiff,
        shift: shifts.length ? Math.max(...shifts) : null,
      };
    }
  }
  if (checks.asymmetry.state === 'fault') faults.push('asymmetry');

  // 5. 뒤꿈치 들림 (측면, 참고)
  if (!active.heel) checks.heel = { state: 'off', reason: VIEW_UNAVAILABLE };
  else if (!nn(cal.heelDy) || !cal.legLength) checks.heel = { state: 'skipped', reason: '기준값 없음' };
  else {
    const lifts = zone.map((s) => s.heelDy).filter(nn).map((v) => (cal.heelDy - v) / cal.legLength);
    if (!lifts.length) checks.heel = { state: 'skipped', reason: '발이 잘 안 보임' };
    else {
      const bad = countIf(lifts, (l) => l > cfg.heel.liftRatio);
      checks.heel = { state: bad >= N ? 'fault' : 'ok', value: Math.max(...lifts) };
    }
  }

  // 6. 템포
  // 내려가기: 서 있을 때 -5도 지점 ~ 최저 +5도 첫 도달 / 올라오기: 최저 +5도 마지막 ~ 1회 완료 시점
  // (최저점 프레임 하나는 노이즈에 따라 바닥 정지 구간 안에서 움직이므로 쓰지 않는다)
  const nearMin = withKnee.filter((s) => s.knee <= minKnee + cfg.eval.bottomReachDeg);
  const descentMs = nearMin[0].t - onsetT;
  const ascentMs = tEnd - nearMin[nearMin.length - 1].t;
  // Compare the same angular speed for a partial squat and a parallel squat, excluding both endpoint bands.
  const timedKnee = cal.kneeAngle - cfg.phase.onsetKneeDrop - cfg.eval.bottomReachDeg;
  const parallelTravel = timedKnee - cfg.depth.frontParallelKnee;
  const travelRatio = parallelTravel > 0 ? Math.max(0, Math.min(1, (timedKnee - minKnee) / parallelTravel)) : 1;
  const tempoLimitMs = cfg.tempo.minDescentMs * travelRatio;
  checks.tempo = { state: descentMs < tempoLimitMs ? 'fault' : 'ok', value: descentMs, threshold: tempoLimitMs };
  if (checks.tempo.state === 'fault') faults.push('tempo');
  if (checks.heel.state === 'fault') faults.push('heel');

  const ordered = FAULT_ORDER.filter((id) => faults.includes(id));

  // 점수
  const w = cfg.weights;
  let score = 100;
  for (const id of ordered) score -= w[id] || 0;
  if (depthGrade === 'near') score -= w.depthBorderline;
  score = Math.max(0, Math.min(100, Math.round(score)));

  const hipAngles = samples.map((s) => s.hipAngle).filter(nn);

  const result = {
    faults: ordered,
    checks,
    score,
    metrics: {
      minKnee,
      maxHipFlexion: hipAngles.length ? 180 - Math.min(...hipAngles) : null,
      bottomThigh,
      bottomRatio,
      depthGrade,
      depthSource,
      maxTorso,
      maxKneeDiff,
      descentMs,
      ascentMs,
      durationMs: tEnd - onsetT,
    },
  };
  // 이 각도에서 켜진 검사가 하나도 없으면(예: 45도, 실제 영상 확인 전) 칭찬도 지적도 하지 않고 판정 보류로 센다.
  return Object.values(active).some(Boolean) ? result : holdEvaluation(result, VIEW_UNAVAILABLE);
}

// ============================================================================
// 분석기 (상태 기계)
// ============================================================================

/**
 * update(frame, calibration, timestampMs) -> { phase, liveMetrics, completedRep, liveWarnings, discarded }
 * phase: 'STANDING' | 'DESCENDING' | 'BOTTOM' | 'ASCENDING'
 * calibration: setup.js 가 만든 값 (view, kneeAngle, hipY, legLength, kneeAnkleRatio, hipShift, heelDy, side)
 */
export function createSquatAnalyzer(config = SQUAT_CONFIG) {
  const P = config.phase;
  const machine = createRepMachine(squatPhase(config));
  const drift = createDriftingBaseline({ keys: ['hipY', 'legLength', 'heelDy'], tauMs: (config.drift || SQUAT_CONFIG.drift).tauMs,
    when: (m, base) => nn(m.knee) && m.knee >= base.kneeAngle - (config.drift || SQUAT_CONFIG.drift).standingKneeMargin });
  let reps = [], side = null;
  function update(frame, calibration, t) {
    let m = null, cal = calibration;
    if (frame && calibration) {
      if (!side || machine.getPhase() === 'STANDING') side = chooseSide(frame, side || calibration.side);
      m = squatSample(frame, calibration.view, side, config);
      cal = drift.update(calibration, m, t, !machine.getActive());
      m.hipDrop = nn(m.hipY) && cal.legLength ? (m.hipY - cal.hipY) / cal.legLength : null;
      m.signal = squatSignal(m, cal, config);
    }
    const state = machine.update(m, t);
    let completedRep = null;
    if (state.completed && cal) {
      const cycle = state.completed;
      const minKnee = Math.min(...cycle.samples.map(s => s.knee).filter(nn));
      if (minKnee >= P.minKneeToCount) state.discarded = { reason: '얕은 흔들림', minKnee };
      else {
        let ev = evaluateRep(cycle.samples, cal, cycle.tStart, config);
        if (ev) {
          if (cycle.held) ev = holdEvaluation(ev);
          completedRep = { index: reps.length + 1, tStart: cycle.tStart, tEnd: t,
            view: cal.view, side, held: false, ...ev.metrics, ...ev };
          reps.push(completedRep);
        }
      }
    }
    return { phase: state.phase, completedRep, discarded: state.discarded,
      held: state.held, reason: state.held ? '잘 안 보여요' : '', liveWarnings: [],
      liveMetrics: m ? { ...m, kneeAngle: m.knee, hipAngle: m.hipAngle,
        checks: checkStatus(cal.view, m), repElapsedMs: machine.getActive() ? t - machine.getActive().tStart : 0 } : null };
  }
  return { update, abortRep: machine.abortRep,
    resetSet() { reps = []; side = null; machine.reset(); drift.reset(); },
    getReps: () => reps.slice(), getPhase: machine.getPhase, config };
}

/** Preserve the existing checks, but never accuse after an unreliable frame in the cycle. */
export function evaluateRep(samples, cal, onsetT, cfg = SQUAT_CONFIG) {
  const result = evaluateVisibleRep(samples, cal, onsetT, cfg);
  return result && !result.held && samples.some(s => s.visible === false) ? holdEvaluation(result) : result;
}

function squatSample(frame, view, side, cfg = SQUAT_CONFIG) {
  const m = measureFrame(frame, view, side, cfg);
  const leg = LEG[side];
  const joints = view === 'FRONT' ? [11, 12, 23, 24, 25, 26, 27, 28]
    : [leg.shoulder, leg.hip, leg.knee, leg.ankle];
  return { ...m, visible: jointsVisible(frame, joints, cfg.minVisibility),
    restSignal: m.knee, standing: nn(m.knee) && m.knee >= 150 };
}

// One scalar preserves the old knee OR hip entry, knee AND hip return thresholds.
function squatSignal(m, cal, cfg = SQUAT_CONFIG) {
  if (!nn(m.knee)) return null;
  const P = cfg.phase;
  const knee = (cal.kneeAngle - m.knee - P.completeKneeDrop) / (P.descendKneeDrop - P.completeKneeDrop);
  const hipDrop = nn(m.hipY) && cal.legLength ? (m.hipY - cal.hipY) / cal.legLength : null;
  const hip = nn(hipDrop) && cfg.signalMode !== 'knee' ? (hipDrop - P.completeHipDrop) / (P.descendHipDrop - P.completeHipDrop) : -Infinity;
  return Math.max(knee, hip);
}

function squatPhase(cfg = SQUAT_CONFIG) {
  const P = cfg.phase;
  return { enter: 1, exit: 0, minAmplitude: 1, minRepMs: P.minRepMs,
    lostAbortMs: P.lostAbortMs, rise: P.ascendRise / (P.descendKneeDrop - P.completeKneeDrop),
    dwellMs: P.bottomDwellMs, onset: (P.onsetKneeDrop - P.completeKneeDrop) / (P.descendKneeDrop - P.completeKneeDrop) };
}

/**
 * New-path sample: every view-dependent value exists in a near-side and a both-legs form, so the standing baseline can be
 * taken before the camera view is known. resolve() later maps the right form onto the canonical keys for the locked view.
 */
function squatSampleAllViews(frame, view, side, cfg = SQUAT_CONFIG) {
  const near = measureFrame(frame, 'SIDE', side, cfg), both = measureFrame(frame, 'FRONT', side, cfg), leg = LEG[side];
  const joints = view === 'front' ? [23, 24, 25, 26, 27, 28] : [leg.shoulder, leg.hip, leg.knee, leg.ankle];
  return { ...near, kneeBoth: both.knee, hipYBoth: both.hipY, legLenBoth: both.legLen, thighVBoth: both.thighV,
    hipAngleBoth: both.hipAngle, visible: jointsVisible(frame, joints, cfg.minVisibility),
    restSignal: near.knee, standing: nn(near.knee) && near.knee >= 150 };
}
const pick = (a, b) => (nn(a) ? a : b);

export const SQUAT_EXERCISE = {
  id: 'squat', name: '스쿼트', view: 'side', requiredJoints: ['shoulder', 'hip', 'knee', 'ankle'],
  limitations: ['옆모습에서는 무릎이 안으로 모이는지 판단할 수 없어요', '정면에서는 깊이·상체 숙임·뒤꿈치 들림을 판단할 수 없어요', '허리 말림은 이 관절점만으로 판단할 수 없어요'],
  gradeLabels: GRADE_LABEL, positiveText: '좋아요, 그 깊이 유지하세요',
  get goodRepScore() { return SQUAT_CONFIG.goodRepScore; },
  setupMeasure(frame, prev, view, cfg) {
    const side = chooseSide(frame, prev), m = measureFrame(frame, view, side);
    return { ...m, kneeAngle: m.knee, legLength: m.legLen, kneeAnkleRatio: m.kneeRatio,
      visible: m.knee != null && m.hipY != null && !!m.legLen, standing: m.knee >= cfg.calibMinKnee };
  },
  phase: squatPhase(), faults: FAULT_ORDER.map(id => FAULTS[id]), thresholds: SQUAT_CONFIG,
  // 각도별로 켜진 실수(activeChecksForView와 같은 표). 45도는 실제 영상 확인 전까지 꺼 둠(의도한 목록은 pendingByView).
  checksByView: Object.fromEntries(['side', 'front', 'diagonal'].map(v => [v, FAULT_ORDER.filter(id => activeChecksForView(v.toUpperCase())[id])])),
  pendingByView: { diagonal: PENDING_CHECKS.DIAGONAL, front: PENDING_CHECKS.FRONT },
  drift: { keys: ['hipY', 'legLen', 'thighV', 'heelDy'], tauMs: SQUAT_CONFIG.drift.tauMs,
    when: (s, cal) => nn(s.knee) && nn(cal.knee) && s.knee >= cal.knee - SQUAT_CONFIG.drift.standingKneeMargin },
  measure(frame, side = null, view = 'side') { return squatSampleAllViews(frame, view, side || chooseSide(frame, null)); },
  resolve(v, view) {
    if (view !== 'front') return v;
    return { ...v, knee: pick(v.kneeBoth, v.knee), hipY: pick(v.hipYBoth, v.hipY), legLen: pick(v.legLenBoth, v.legLen),
      thighV: pick(v.thighVBoth, v.thighV), hipAngle: pick(v.hipAngleBoth, v.hipAngle) };
  },
  signal(s, cal) { return squatSignal(s, { kneeAngle: cal.knee, hipY: cal.hipY, legLength: cal.legLen }); },
  accept(cycle) {
    return Math.min(...cycle.samples.map(s => s.knee).filter(nn)) < SQUAT_CONFIG.phase.minKneeToCount ? null : 'too_shallow';
  },
  evaluate(samples, cal, cycle) {
    return evaluateRep(samples, { ...cal, view: (cal.view || 'side').toUpperCase(), kneeAngle: cal.knee, legLength: cal.legLen,
      kneeAnkleRatio: cal.kneeRatio, thighV: cal.thighV }, cycle.tStart);
  },
};
