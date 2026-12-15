# SOMA.

Spatial Glass 스타일의 운동·식단 코칭 웹 플랫폼입니다. 웹캠으로 자세를 분석하고, 3D 모델로 근육과 동작을 보여 줍니다.

## 화면

| 파일 | 내용 |
| :-- | :-- |
| `index.html` | 홈 대시보드 |
| `workout.html` | 3D 근육 탐색, 운동 준비(카메라 설정) |
| `coach.html` | 실시간 자세 코치(3D 기준 동작, 음성 피드백) |
| `report.html` | 운동 리포트 |
| `meals.html` | 식사 기록 |
| `history.html` | 운동·식사 기록 |
| `profile.html` | 프로필 |
| `phone.html` | 폰을 보조 카메라로 연결 |

## 실행

Node.js 18 이상이 필요합니다. 의존성 설치는 없습니다.

```bash
node server.mjs --port 4173
```

브라우저에서 `http://127.0.0.1:4173` 을 엽니다. 카메라 기능은 `localhost`나 HTTPS에서만 동작합니다.

## 폴더 구조

- `css/` 디자인 토큰, 셸, 화면별 스타일
- `js/` 화면별 스크립트, `coach-core`, `dsd2`(3D 장면), `meals-core`
- `engine/` 운동 판정 엔진(`core`, `exercises`)
- `assets/` 3D 모델, 코치 영상, 식사 이미지
- `data/` 번역표와 시드 세션
- `server.mjs` 정적 파일 서버와 기록 API

## 참고

- 식사 분석 API 키는 저장소에 포함하지 않았습니다. `server.mjs`가 읽는 `key.env` 경로는 로컬 환경에 맞게 고쳐 쓰세요.
- `data/records.json`은 실행 중 생성되는 개인 기록이라 제외했습니다.
- `assets/coach`의 영상은 외부 스톡 영상으로 보이며, 재사용 전에 해당 사이트의 라이선스를 확인하세요.
