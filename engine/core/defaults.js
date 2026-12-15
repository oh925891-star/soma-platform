// Camera framing and report defaults shared by the four exercises.
export const CAMERA_DEFAULTS = {
  minVisibility: .5, looseVisibility: .3, // 측면에서 반대쪽 관절은 일부 가려질 수 있다.
  // 어깨 너비 / 몸통 길이(> frontRatio 정면, < sideRatio 옆).
  // 정면에서 손을 모으거나 어깨가 좁아지면 어깨 비율이 줄지만 골반은 단단해 유지되므로,
  // 어깨 비율이 frontShoulderMin 이상이고 골반 너비 / 몸통 길이가 frontHipRatio 초과면 정면으로 본다.
  view: { frontRatio: .65, sideRatio: .30, frontShoulderMin: .55, frontHipRatio: .39 },
};
export const GOOD_REP_SCORE = 85;
