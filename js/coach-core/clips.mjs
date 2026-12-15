// 동작별 시연 영상·좌표(Pexels, 출처는 test-videos/public/pexels/SOURCE.md). 세트 준비(setup.js)와 시연 운동 화면(demo.js)이 읽는다.
// 굿모닝 시연은 같은 힙힌지인 루마니안 데드리프트 영상이다(사용자 승인 2026-11-18).
export const CLIPS = {
  squat: { id: 'squat', json: 'assets/coach/squat-5034334.json', mp4: 'assets/coach/squat-5034334.mp4', label: '스쿼트 시연 영상', reference: 'assets/coach/reference-squat.jpg' },
  'good-morning': { id: 'good-morning', json: 'assets/coach/good-morning-7674502.json', mp4: 'assets/coach/good-morning-7674502.mp4', label: '힙힌지 시연 영상(루마니안 데드리프트 예시)', reference: 'assets/coach/reference-good-morning.jpg' },
  'side-lunge': { id: 'side-lunge', json: 'assets/coach/side-lunge-6525512.json', mp4: 'assets/coach/side-lunge-6525512.mp4', label: '사이드 런지 시연 영상', reference: 'assets/coach/reference-side-lunge.jpg' },
  'jumping-jack': { id: 'jumping-jack', json: 'assets/coach/jumping-jack-7299359.json', mp4: 'assets/coach/jumping-jack-7299359.mp4', label: '점핑잭 시연 영상', reference: 'assets/coach/reference-jumping-jack.jpg' },
};
export const clipFor = id => CLIPS[id] || CLIPS.squat;
