// phone-protocol.js — 휴대폰(phone.html) ↔ 노트북(setup-v2·run) 연결 약속. 두 쪽이 모두 이 파일을 import 한다.
// 이 파일이 약속의 원본이다. 바꿀 때는 양쪽 코드를 함께 고친다. (작성: Claude, 2026-11-18)
//
// 연결 흐름
// 1. 노트북이 방 번호를 만들고(makeRoomId) Peer(hostPeerId(room))로 PeerJS 공개 서버에 등록한다. 방 번호는 localStorage[ROOM_KEY]에 저장해
//    setup → run 처럼 페이지가 바뀌어도 같은 번호로 다시 등록한다. 등록 실패(unavailable-id: 이전 페이지의 등록이 서버에 남음)는 2초 뒤 다시 시도한다.
// 2. 노트북은 phoneUrl(room)을 QR로 보여 주고 방 번호 6자리도 글자로 보여 준다(QR이 안 읽힐 때 phone.html에 직접 입력).
// 3. 휴대폰은 임의 id로 Peer를 만들고 hostPeerId(room)에 ① 데이터 연결(connect) ② 영상 통화(call, 카메라 스트림)를 건다.
//    노트북은 call.answer()만 한다(노트북은 영상을 보내지 않는다).
// 4. 연결이 끊기면 휴대폰이 RETRY_MS마다 ①②를 다시 건다. 노트북이 페이지를 옮기는 동안 끊기는 것은 정상이다.
// 5. 메시지는 데이터 연결로 JSON 객체를 보낸다(PeerJS 기본 직렬화). 모든 메시지에 type이 있다. 모르는 type은 무시한다.

export const PROTOCOL_VERSION = 1;
export const ROOM_KEY = 'kfc.phoneRoom';
export const ROOM_LEN = 6;
export const RETRY_MS = 2000;
export const PEERJS_URL = 'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js'; // <script>로 넣는다
export const QR_URL = 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js'; // 노트북 쪽만, 전역 qrcode
export const PEER_OPTIONS = { debug: 1 }; // PeerJS 기본 공개 서버(0.peerjs.com)를 쓴다
export const UNAVAILABLE_LIMIT = 3;       // 노트북: 방 번호 등록이 이 횟수만큼 연달아 막히면(unavailable-id, 다른 창이 같은 번호를 씀) 새 방 번호로 바꾼다

const ROOM_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789'; // 헷갈리는 0·o·1·l·i 제외
export function makeRoomId() {
  const a = new Uint32Array(ROOM_LEN); crypto.getRandomValues(a);
  return Array.from(a, (n) => ROOM_CHARS[n % ROOM_CHARS.length]).join('');
}
export function normalizeRoomId(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, ROOM_LEN); }
export function hostPeerId(room) { return 'kongju-fit-' + normalizeRoomId(room); }
/** pageUrl: 노트북 페이지의 location.href. phone.html은 같은 폴더에 있다. */
export function phoneUrl(room, pageUrl = location.href) { return new URL('phone.html?room=' + normalizeRoomId(room), pageUrl).href; }
/** peerjs.min.js가 붙이는 전역 이름이 판마다 달라 둘 다 본다. */
export function getPeerCtor() { return window.Peer || (window.peerjs && window.peerjs.Peer) || null; }

// ── 휴대폰 → 노트북 ─────────────────────────────────────────────
// hello  연결 직후 1번, 렌즈를 바꾸면 다시 1번
//   { type:'hello', v:PROTOCOL_VERSION, lens:'후면 초광각', lensKind:'ultra'|'main'|'unknown', lenses:[{id,label}], track:{width,height,frameRate} }
//   track = 휴대폰에서 videoTrack.getSettings()로 읽은 값(휴대폰 기준 가로세로).
//   lensKind = 초광각을 고른 근거(zoom.min<1 적용 또는 이름 일치)가 있으면 'ultra', 기본 후면이면 'main'. 없으면 노트북은 'unknown'으로 본다.

// ── 원근 보정 (노트북 화면 표시만, 11-18 사용자 요청) ─────────────────
// 카메라가 제자리에서 pitch·roll만큼 기운 왜곡은 깊이와 무관한 회전 호모그래피 H = K·R·K⁻¹ 로 되돌릴 수 있다.
// 초점거리 f(px)는 대각 화각으로 추정한다(실측 아님): f = 대각선px / 2 / tan(대각화각/2).
export const LENS_DIAG_FOV = { ultra: 120, main: 78, unknown: 78 }; // 도, [추정]
export function focalPx(width, height, lensKind = 'unknown') {
  const fov = (LENS_DIAG_FOV[lensKind] || LENS_DIAG_FOV.unknown) * Math.PI / 180;
  return Math.hypot(width, height) / 2 / Math.tan(fov / 2);
}
// orient 센서 값, 초당 5번 (값이 안 바뀌어도 보낸다 = 살아 있음 신호)
//   { type:'orient', physical:0|90|180|270, screen:<screen.orientation.angle>, pitch:<도>, roll:<도>, sensor:true|false }
//   physical = 자동 회전이 켜져 있고 네 방향이 다 허용될 때 screen.orientation.angle이 가질 값.
//              0 = 세로 똑바로, 90 = 휴대폰 위쪽이 왼쪽으로 가게 반시계로 눕힘, 180 = 거꾸로, 270 = 위쪽이 오른쪽.
//              중력(accelerationIncludingGravity x,y)으로 구한다: round(atan2(x, y)°)를 90° 단위로, 경계 ±15°는 이전 값 유지(흔들림 방지).
//   pitch  = 화면이 수직에서 앞뒤로 기운 각도. 0 = 똑바로 섬, + = 카메라가 위를 봄(뒤로 기댐), - = 아래를 봄.
//   roll   = physical 기준에서 좌우로 더 기운 각도(-45~45). 0이면 수평. + = physical이 커지는 쪽(반시계)으로 더 돌아감
//            → 영상 속 장면은 시계 방향으로 기울어 보이므로, 바로 세우려면 회전 규칙과 같은 방향(반시계)으로 roll°를 더 돌린다.
//   sensor = 센서를 실제로 읽었는지. 디버그 파라미터로 넣은 값이면 false.
// lens   렌즈를 바꾸는 중 { type:'lens', label } (이어서 새 call과 hello가 온다)
//
// ── 노트북 → 휴대폰 ─────────────────────────────────────────────
// guide  거리·자리 안내, 바뀔 때만. 휴대폰은 크게 보여 준다(소리는 노트북이 낸다).
//   { type:'guide', text:'폰에서 한 걸음 멀어져 주세요', arrow:'back'|'forward'|'left'|'right'|'tilt-up'|'tilt-down'|'raise'|null, ok:true|false, bodyPct:<0~100|null>,
//     stage:'phone'|'stand', stand:'폰 쪽으로 몸을 비스듬히(45도) 돌려 서세요' }
//   tilt-up = 카메라가 더 위를 보게(pitch 커짐), tilt-down = 더 아래를 보게, raise = 폰을 더 높은 곳에 올림.
//   stage = 'phone'(세팅 첫 단계: 폰을 놓고 기울이는 안내, 문장의 주어가 폰) | 'stand'(그 뒤: 폰은 그대로 두고 사람이 움직이는 안내, 문장의 주어가 사람).
//   한 단계 안에서는 주어를 섞지 않는다. 폰 영상에서는 왼쪽/오른쪽 문구를 쓰지 않는다(옆에 둔 폰에서는 영상의 가로가 사람의 앞뒤다). stand = 이 운동에서 서는 방향 한 줄.
// state  노트북 화면 단계 { type:'state', page:'setup'|'run', step:'<자유 문자열>' }
// buzz   짧은 진동 요청(준비 완료 등) { type:'buzz', ms:120 }
// reset  연결 다시 하기(11-18 사용자 요청) { type:'reset', room?:'<새 방 번호 6자리>' }
//   노트북이 "폰 연결 다시 하기"를 눌렀을 때 보낸다. 휴대폰은 카메라 stream 은 그대로 두고(권한을 다시 묻지 않는다)
//   ① 자리 안내 상태(guide 문구, 자리 저장 타이머)를 지우고 ② 데이터 연결·영상 통화·Peer 를 닫은 뒤 ③ 잠시 뒤 다시 건다.
//   room 이 있으면 휴대폰은 그 번호로 바꿔서 건다(주소의 ?room= 도 같이 바꾼다). 없으면 같은 방 번호로 다시 건다.
//
// ── 회전 규칙 (노트북) ─────────────────────────────────────────
// 휴대폰 브라우저가 화면 방향(screen)만큼은 이미 영상을 세워서 보낸다고 보고, 남은 차이만 돌린다.
//   rot = rotationNeeded(physical, screen)  → 받은 영상을 반시계 방향으로 rot° 돌린 뒤 MediaPipe에 넣는다.
// 자동 회전이 이미 세운 경우는 physical === screen 이라 rot = 0 (이중 회전 없음).
// 센서가 틀릴 때를 대비해 노트북 화면에 "돌리기(90°)" 버튼을 두고 manualOffset을 더한다.
export function rotationNeeded(physical, screen, manualOffset = 0) {
  return (((physical - screen + manualOffset) % 360) + 360) % 360;
}

// ── 위치 기억 ⑥ (11-18 사용자 요청) ─────────────────────────────
// 기준 순간: 노트북이 guide ok:true 를 2초 넘게 이어 보낸 때. 메시지는 따로 없다(각자 받은 값으로 저장).
// 묶음 키: physical % 180 === 0 ? 'portrait' : 'landscape' (세로·가로를 따로 기억).
// 휴대폰 localStorage: PHONE_PLACE_KEY = { portrait:{pitch,roll,lens,savedAt}, landscape:{…} }, PHONE_LENS_KEY = 마지막 렌즈 label.
//   → 다음에 열 때 그 렌즈를 다시 고르고, 수평계에 "지난번 앞뒤 12° · 지금 9°"를 보여 준다.
// 노트북 localStorage: LAPTOP_PLACE_KEY = { portrait:{pitch,lens,lensKind,bodyPct,rotOffset,savedAt}, landscape:{…} }
//   → 연결되면 "지난번 자리" 카드를 보여 준다.
export const PHONE_PLACE_KEY = 'kfc.phonePlace';
export const PHONE_LENS_KEY = 'kfc.phoneLens';
export const LAPTOP_PLACE_KEY = 'kfc.phonePlacement';
export const PLACE_HOLD_MS = 2000;
export function placeGroup(physical) { return (((physical % 180) + 180) % 180) === 0 ? 'portrait' : 'landscape'; }

// ── 휴대폰 디버그 파라미터 (검사 도구·센서 없는 PC용) ───────────────
// phone.html?room=xxxxxx&debugOrient=90&debugScreen=0&debugPitch=10&debugRoll=0
// 이 값이 있으면 센서 대신 이 값을 보낸다(sensor:false).
// 헤드리스 Chrome은 --use-fake-device-for-media-stream --use-fake-ui-for-media-stream 으로 가짜 카메라를 연다.
