// phone.js — 폰 듀얼 카메라 화면. site/js/phone.js를 플랫폼 다크 화면으로 옮겼다(연결 약속은 coach-core/phone-protocol.js 그대로).
import { PROTOCOL_VERSION, ROOM_LEN, RETRY_MS, PEER_OPTIONS, normalizeRoomId, hostPeerId, getPeerCtor, PHONE_PLACE_KEY, PHONE_LENS_KEY, PLACE_HOLD_MS, placeGroup } from './coach-core/phone-protocol.js';
import { orientationFromGravity, isLevel } from './coach-core/phone-sensor.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const debug = ['debugOrient', 'debugScreen', 'debugPitch', 'debugRoll'].some((key) => params.has(key));
const cardinal = (n) => ((Math.round(n / 90) * 90 % 360) + 360) % 360;
const debugNumber = (key, fallback) => params.has(key) && params.get(key).trim() !== '' && Number.isFinite(Number(params.get(key))) ? Number(params.get(key)) : fallback;
let room = normalizeRoomId(params.get('room'));
let stream = null;
let lenses = [];
let lensIndex = 0;
let peer = null;
let data = null;
let call = null;
let retryTimer = null;
let connectTimeout = null;
let orientTimer = null;
let wakeLock = null;
let starting = false;
let switching = false;
let stopped = false;
let everConnected = false;
let guideReceived = false;
let gravity = null;
let motionTime = -Infinity;
let wasLevel = false;
let placeOkSince = null;
let placeSaved = false;
let places = {};
try {
  const stored = JSON.parse(localStorage.getItem(PHONE_PLACE_KEY));
  if (stored && typeof stored === 'object' && !Array.isArray(stored)) places = stored;
} catch { /* 저장 공간을 못 써도 카메라는 계속 쓴다. */ }

function status(text, connected = false) {
  $('status').textContent = text;
  document.body.dataset.connected = String(connected);
}

function send(message) {
  if (!data?.open) return;
  try { data.send(message); } catch { scheduleRetry('연결이 끊겼어요'); }
}

function hello() {
  const settings = stream?.getVideoTracks()[0]?.getSettings() || {};
  const lens = lenses[lensIndex]?.label || '후면 카메라';
  // 초광각 근거(줌 0.x 적용 또는 장치 이름)가 있으면 ultra, 기본 후면·1배 이상 줌은 main, 이름 없는 다른 후면은 모름.
  const lensKind = /초광각/.test(lens) ? 'ultra' : (lens === '후면 카메라' || /배$/.test(lens)) ? 'main' : 'unknown';
  send({ type: 'hello', v: PROTOCOL_VERSION, lens, lensKind,
    lenses: lenses.map(({ id, label }) => ({ id, label })),
    track: { width: settings.width, height: settings.height, frameRate: settings.frameRate } });
}

function receive(message) {
  if (!message || typeof message !== 'object') return;
  if (message.type === 'guide' && typeof message.text === 'string') {
    guideReceived = true;
    document.body.dataset.guiding = 'true';
    $('guide-stand').textContent = typeof message.stand === 'string' ? message.stand : '';
    $('guide').dataset.stage = message.stage === 'stand' ? 'stand' : 'phone';
    const arrows = { back: '↓', forward: '↑', left: '←', right: '→', 'tilt-up': '⤴', 'tilt-down': '⤵', raise: '⇧' };
    $('guide-text').textContent = message.text;
    const arrow = Object.hasOwn(arrows, message.arrow) ? arrows[message.arrow] : '';
    $('guide-arrow').textContent = arrow;
    $('guide-arrow').hidden = !arrow;
    $('guide').dataset.ok = String(message.ok === true);
    if (message.ok === true) {
      if (placeOkSince === null) placeOkSince = performance.now();
    } else {
      placeOkSince = null;
      placeSaved = false;
    }
  } else if (message.type === 'buzz' && Number.isFinite(message.ms)) {
    navigator.vibrate?.(Math.max(0, Math.min(1000, message.ms)));
  } else if (message.type === 'reset') {
    // 노트북이 "폰 연결 다시 하기"를 눌렀다. 카메라는 그대로 두고 자리 안내 상태를 지운 뒤 다시 건다. room 이 있으면 그 번호로 바꾼다.
    reconnect(typeof message.room === 'string' ? message.room : null, '노트북이 연결을 다시 해요');
  }
}

// 자리 안내 상태(문구·자리 저장 타이머)를 지운다. 연결을 다시 할 때 옛 안내가 남지 않게 한다.
function clearGuideState() {
  placeOkSince = null;
  placeSaved = false;
  guideReceived = false;
  document.body.dataset.guiding = 'false';
  $('guide-text').textContent = '노트북 연결을 기다려 주세요';
  $('guide-arrow').hidden = true;
  $('guide-stand').textContent = '';
  $('guide').dataset.ok = 'false';
  delete $('guide').dataset.stage;
}

// 카메라 stream 은 그대로 두고 연결만 끊었다 다시 잇는다(권한을 다시 묻지 않는다). newRoom 이 있으면 그 번호로 바꿔서 건다.
function reconnect(newRoom = null, reason = '다시 잇는 중') {
  if (!stream || stopped) { start(); return; }
  if (newRoom !== null) {
    const next = normalizeRoomId(newRoom);
    if (next.length === ROOM_LEN) {
      room = next;
      const url = new URL(location.href);
      url.searchParams.set('room', room);
      history.replaceState(null, '', url);
      $('room-label').textContent = `방 ${room}`;
    }
  }
  clearTimeout(retryTimer);
  retryTimer = null;
  clearGuideState();
  closeLinks();
  const oldPeer = peer;
  peer = null;
  oldPeer?.destroy();
  everConnected = false;
  status(`다시 잇는 중 · ${reason}`);
  $('room-form').hidden = true;
  retryTimer = setTimeout(() => { retryTimer = null; if (!stopped && !peer) createPeer(); }, RETRY_MS);
}

function closeLinks() {
  placeOkSince = null;
  placeSaved = false;
  clearTimeout(connectTimeout);
  const oldData = data;
  const oldCall = call;
  data = null;
  call = null;
  oldData?.close();
  oldCall?.close();
}

function scheduleRetry(reason) {
  if (stopped || !stream) return;
  status(`다시 잇는 중 · ${reason}`);
  document.body.dataset.guiding = 'false';
  $('guide-text').textContent = '노트북 연결을 기다려 주세요';
  $('guide-arrow').hidden = true;
  $('guide').dataset.ok = 'false';
  if (retryTimer) return;
  closeLinks();
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (!peer || peer.destroyed) createPeer();
    else if (peer.disconnected) {
      try { peer.reconnect(); } catch { createPeer(); }
    } else if (peer.open) connect();
    else createPeer();
  }, RETRY_MS);
}

function connectionStatus() {
  const pc = call?.peerConnection;
  const mediaReady = pc?.connectionState === 'connected' || ['connected', 'completed'].includes(pc?.iceConnectionState);
  if (data?.open && mediaReady) {
    clearTimeout(connectTimeout);
    status('연결됨', true);
    if (!guideReceived) $('guide-text').textContent = '폰을 옆에 세워 주세요';
    everConnected = true;
  }
}

function makeCall() {
  const oldCall = call;
  call = null;
  oldCall?.close();
  const next = peer.call(hostPeerId(room), stream);
  if (!next) throw new Error('영상 통화를 시작하지 못했어요');
  call = next;
  next.on('close', () => { if (call === next) scheduleRetry('영상 연결 끊김'); });
  next.on('error', () => { if (call === next) scheduleRetry('영상 연결 실패'); });
  const pc = next.peerConnection;
  const check = () => {
    if (call !== next) return;
    if (['failed', 'disconnected', 'closed'].includes(pc.connectionState) || ['failed', 'disconnected', 'closed'].includes(pc.iceConnectionState)) scheduleRetry('영상 연결 끊김');
    else connectionStatus();
  };
  pc?.addEventListener('connectionstatechange', check);
  pc?.addEventListener('iceconnectionstatechange', check);
}

function connect() {
  if (stopped || !peer?.open || !stream || switching) return;
  clearTimeout(retryTimer);
  retryTimer = null;
  closeLinks();
  guideReceived = false;
  document.body.dataset.guiding = 'false';
  status(everConnected ? '다시 잇는 중' : '연결 중');
  try {
    const next = peer.connect(hostPeerId(room), { reliable: true });
    data = next;
    next.on('open', () => {
      if (data !== next) return;
      try { makeCall(); hello(); connectionStatus(); }
      catch { scheduleRetry('영상 연결 실패'); }
    });
    next.on('data', (message) => { if (data === next) receive(message); });
    next.on('close', () => { if (data === next) scheduleRetry('데이터 연결 끊김'); });
    next.on('error', () => { if (data === next) scheduleRetry('방 번호를 확인해 주세요'); });
    connectTimeout = setTimeout(() => scheduleRetry('노트북의 방 번호를 확인해 주세요'), 10000);
  } catch { scheduleRetry('연결을 시작하지 못했어요'); }
}

function createPeer() {
  const Peer = getPeerCtor();
  if (!Peer) {
    status('연결 도구를 불러오지 못했어요');
    $('retry').hidden = false;
    return;
  }
  closeLinks();
  const oldPeer = peer;
  peer = null;
  oldPeer?.destroy();
  try {
    const next = new Peer(undefined, PEER_OPTIONS);
    peer = next;
    next.on('open', () => { if (peer === next) connect(); });
    next.on('disconnected', () => { if (peer === next) scheduleRetry('서버 연결 끊김'); });
    next.on('close', () => { if (peer === next) scheduleRetry('서버 연결 종료'); });
    next.on('error', (error) => {
      if (peer !== next) return;
      const reason = error.type === 'peer-unavailable' ? '방 번호를 확인해 주세요' : error.type === 'webrtc' ? '영상 연결 실패' : '연결 서버 응답 없음';
      scheduleRetry(reason);
    });
    connectTimeout = setTimeout(() => scheduleRetry('연결 서버 응답 없음'), 10000);
  } catch { scheduleRetry('연결 도구 시작 실패'); }
}

const cameraConstraints = (deviceId) => ({ audio: false, video: {
  ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: 'environment' } }),
  width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 },
} });

function useStream(next) {
  stream = next;
  $('preview').srcObject = next;
  $('preview').play().catch(() => {});
  next.getVideoTracks()[0].addEventListener('ended', () => {
    if (stream !== next || switching || stopped) return;
    stop();
    status('카메라가 멈췄어요 · 다시 허용해 주세요');
    $('retry').hidden = false;
  });
}

async function discoverLenses() {
  let track = stream.getVideoTracks()[0];
  const caps = track.getCapabilities?.() || {};
  let zoomApplied = false;
  if (Number.isFinite(caps.zoom?.min) && caps.zoom.min < 1) {
    try { await track.applyConstraints({ advanced: [{ zoom: caps.zoom.min }] }); zoomApplied = true; } catch { /* 장치별 줌 미지원은 다음 후보로 넘긴다. */ }
  }
  const devices = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter((d) => d.kind === 'videoinput');
  if (!zoomApplied) {
    const wide = devices.find((d) => /ultra|wide|초광각|0[.,]5/i.test(d.label) && !/front|user|전면|앞면|selfie/i.test(d.label));
    if (wide && wide.deviceId !== track.getSettings().deviceId) {
      // Android에서 다른 카메라를 열려면 기존 트랙을 먼저 놓아야 한다.
      stream.getTracks().forEach((t) => t.stop());
      try { useStream(await navigator.mediaDevices.getUserMedia(cameraConstraints(wide.deviceId))); }
      catch { useStream(await navigator.mediaDevices.getUserMedia(cameraConstraints())); }
      track = stream.getVideoTracks()[0];
    }
  }
  const settings = track.getSettings();
  const active = devices.find((d) => d.deviceId === settings.deviceId) || { deviceId: settings.deviceId, label: '후면 카메라' };
  const rear = devices.filter((d) => d.deviceId !== active.deviceId && /back|rear|environment|후면|뒤|ultra|wide|초광각|0[.,]5/i.test(d.label) && !/front|user|전면|앞면|selfie/i.test(d.label));
  lenses = lensOptions(active, track);
  lenses.push(...rear.map((d, i) => ({ id: d.deviceId, deviceId: d.deviceId, label: /ultra|초광각|0[.,]5/i.test(d.label) ? '후면 초광각' : `후면 카메라 ${i + 2}` })));
  lensIndex = Math.max(0, lenses.findIndex((lens) => lens.zoom === settings.zoom));
  let savedLabel = null;
  try { savedLabel = localStorage.getItem(PHONE_LENS_KEY); } catch { /* 렌즈 기억은 선택 사항이다. */ }
  const savedIndex = lenses.findIndex((lens) => lens.label === savedLabel);
  if (savedIndex >= 0 && savedIndex !== lensIndex) {
    const previous = lenses[lensIndex];
    const next = lenses[savedIndex];
    const changedDevice = next.deviceId !== settings.deviceId;
    try {
      if (changedDevice) {
        stream.getTracks().forEach((t) => t.stop());
        useStream(await navigator.mediaDevices.getUserMedia(cameraConstraints(next.deviceId)));
      }
      if (next.zoom !== undefined) await stream.getVideoTracks()[0].applyConstraints({ advanced: [{ zoom: next.zoom }] });
      lensIndex = savedIndex;
    } catch {
      if (changedDevice) {
        useStream(await navigator.mediaDevices.getUserMedia(cameraConstraints(previous.deviceId)));
        if (previous.zoom !== undefined) {
          try { await stream.getVideoTracks()[0].applyConstraints({ advanced: [{ zoom: previous.zoom }] }); } catch { /* 복원 전 카메라를 유지한다. */ }
        }
      }
    }
  }
  updateLens();
}

function lensOptions(device, track) {
  const caps = track.getCapabilities?.() || {};
  const settings = track.getSettings();
  const zooms = caps.zoom ? [...new Set([caps.zoom.min, 1, 2].filter((z) => Number.isFinite(z) && z >= caps.zoom.min && z <= caps.zoom.max))] : [];
  if (Number.isFinite(settings.zoom) && !zooms.includes(settings.zoom)) zooms.push(settings.zoom);
  return zooms.length ? zooms.map((zoom) => ({ id: `${device.deviceId}:${zoom}`, deviceId: device.deviceId, zoom, label: `후면 ${zoom < 1 ? '초광각 ' : ''}${Number(zoom.toFixed(2))}배` }))
    : [{ id: device.deviceId || 'rear', deviceId: device.deviceId, label: /ultra|초광각|0[.,]5/i.test(device.label) ? '후면 초광각' : '후면 카메라' }];
}

function updateLens() {
  $('lens-label').textContent = lenses[lensIndex]?.label || '후면 카메라';
  $('switch-lens').disabled = switching || lenses.length < 2;
}

async function switchLens() {
  if (switching || !stream || lenses.length < 2) return;
  placeOkSince = null;
  placeSaved = false;
  switching = true;
  updateLens();
  const previous = lenses[lensIndex];
  const nextIndex = (lensIndex + 1) % lenses.length;
  const next = lenses[nextIndex];
  let changedDevice = false;
  try {
    if (next.deviceId !== stream.getVideoTracks()[0].getSettings().deviceId) {
      changedDevice = true;
      stream.getTracks().forEach((track) => track.stop());
      useStream(await navigator.mediaDevices.getUserMedia(cameraConstraints(next.deviceId)));
    }
    if (next.zoom !== undefined) await stream.getVideoTracks()[0].applyConstraints({ advanced: [{ zoom: next.zoom }] });
    if (changedDevice) {
      const track = stream.getVideoTracks()[0];
      const options = lensOptions(next, track);
      const first = lenses.findIndex((lens) => lens.deviceId === next.deviceId);
      const count = lenses.filter((lens) => lens.deviceId === next.deviceId).length;
      lenses.splice(first, count, ...options);
      lensIndex = first + Math.max(0, options.findIndex((lens) => lens.zoom === track.getSettings().zoom));
    } else lensIndex = nextIndex;
    try { localStorage.setItem(PHONE_LENS_KEY, lenses[lensIndex].label); } catch { /* 저장 실패는 렌즈 전환에 영향이 없다. */ }
    $('notice').textContent = '';
  } catch {
    $('notice').textContent = '렌즈를 바꾸지 못했어요';
    if (changedDevice) {
      try {
        useStream(await navigator.mediaDevices.getUserMedia(cameraConstraints(previous.deviceId)));
        if (previous.zoom !== undefined) await stream.getVideoTracks()[0].applyConstraints({ advanced: [{ zoom: previous.zoom }] });
      } catch {
        stop();
        status('카메라를 다시 열어 주세요');
        $('retry').hidden = false;
      }
    }
  } finally {
    switching = false;
    updateLens();
  }
  if (stopped) return;
  if (data?.open && peer?.open) {
    try {
      send({ type: 'lens', label: lenses[lensIndex].label });
      makeCall();
      hello();
      status('연결 중 · 렌즈 바꾸는 중');
      clearTimeout(connectTimeout);
      connectTimeout = setTimeout(() => scheduleRetry('새 렌즈 연결 실패'), 10000);
    } catch { scheduleRetry('새 렌즈 연결 실패'); }
  } else scheduleRetry('렌즈를 다시 연결해요');
}

window.addEventListener('devicemotion', (event) => {
  if (debug) return;
  const a = event.accelerationIncludingGravity;
  if (!a || ![a.x, a.y, a.z].every(Number.isFinite) || Math.hypot(a.x, a.y, a.z) < 0.1) return;
  gravity = orientationFromGravity(a.x, a.y, a.z, gravity);
  motionTime = performance.now();
});

function orientationTick() {
  const screenAngle = cardinal(debugNumber('debugScreen', screen.orientation?.angle || 0));
  const sensor = !debug && performance.now() - motionTime < 1500;
  const angles = debug ? {
    physical: cardinal(debugNumber('debugOrient', screenAngle)),
    pitch: debugNumber('debugPitch', 0), roll: debugNumber('debugRoll', 0),
  } : sensor ? gravity : { physical: screenAngle, pitch: 0, roll: 0 };
  send({ type: 'orient', ...angles, screen: screenAngle, sensor });
  const known = sensor || debug;
  if (known && !placeSaved && placeOkSince !== null && performance.now() - placeOkSince > PLACE_HOLD_MS) {
    const lens = lenses[lensIndex]?.label || '후면 카메라';
    places[placeGroup(angles.physical)] = { pitch: angles.pitch, roll: angles.roll, lens, savedAt: Date.now() };
    placeSaved = true;
    try {
      localStorage.setItem(PHONE_PLACE_KEY, JSON.stringify(places));
      localStorage.setItem(PHONE_LENS_KEY, lens);
    } catch { /* 저장 공간을 못 써도 수평계는 계속 표시한다. */ }
  }
  const good = known && isLevel(angles);
  $('level').dataset.good = String(good);
  $('pitch').textContent = known ? Math.round(angles.pitch) : '—';
  $('roll').textContent = known ? Math.round(angles.roll) : '—';
  $('level-note').textContent = !known ? '센서 없음 · 화면 방향으로 연결' : good ? '수평이 좋아요' : '좌우 5° · 앞뒤 20° 안으로';
  const saved = places[placeGroup(angles.physical)];
  if (known && Number.isFinite(saved?.pitch) && Number.isFinite(saved?.roll)) {
    $('level-note').textContent = Math.abs(saved.pitch - angles.pitch) <= 3 && Math.abs(saved.roll - angles.roll) <= 3
      ? '지난번 각도와 같아요' : `지난번 앞뒤 ${Math.round(saved.pitch)}° · 지금 ${Math.round(angles.pitch)}°`;
  }
  const x = known ? Math.max(-36, Math.min(36, angles.roll * 1.5)) : 0;
  const y = known ? Math.max(-36, Math.min(36, angles.pitch)) : 0;
  $('level-bubble').style.transform = `translate(-50%, -50%) translate(${x}px, ${y}px)`;
  if (good && !wasLevel) navigator.vibrate?.(80);
  wasLevel = good;
}

async function keepAwake() {
  if (!navigator.wakeLock || document.visibilityState !== 'visible' || !stream || stopped || wakeLock) return;
  try {
    const lock = await navigator.wakeLock.request('screen');
    if (stopped) { await lock.release(); return; }
    wakeLock = lock;
    lock.addEventListener('release', () => { if (wakeLock === lock) wakeLock = null; });
  } catch { $('notice').textContent = '화면이 꺼지면 다시 켜주세요'; }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') keepAwake(); });

function stop() {
  stopped = true;
  clearTimeout(retryTimer);
  retryTimer = null;
  clearInterval(orientTimer);
  closeLinks();
  const oldPeer = peer;
  peer = null;
  oldPeer?.destroy();
  stream?.getTracks().forEach((track) => track.stop());
  stream = null;
  $('preview').srcObject = null;
  const lock = wakeLock;
  wakeLock = null;
  lock?.release().catch(() => {});
}

async function start() {
  if (starting) return;
  if (!isSecureContext) {
    status('HTTPS 주소로 열어 주세요');
    $('notice').textContent = '보안 연결에서만 카메라를 쓸 수 있어요';
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia) { status('이 브라우저는 카메라를 지원하지 않아요'); return; }
  if (room.length !== ROOM_LEN) { $('room-form').hidden = false; $('room').focus(); return; }
  starting = true;
  stop();
  stopped = false;
  $('room-form').hidden = true;
  $('retry').hidden = true;
  $('room-label').textContent = `방 ${room}`;
  $('notice').textContent = '';
  status('카메라를 허용해 주세요');
  try {
    useStream(await navigator.mediaDevices.getUserMedia(cameraConstraints()));
    await discoverLenses();
    $('camera-panel').hidden = false;
    wasLevel = false;
    orientationTick();
    orientTimer = setInterval(orientationTick, 200);
    keepAwake();
    status('연결 중');
    createPeer();
  } catch (error) {
    stop();
    const reasons = { NotAllowedError: '카메라 권한을 허용해 주세요', NotFoundError: '후면 카메라를 찾지 못했어요', NotReadableError: '다른 앱의 카메라를 꺼주세요', OverconstrainedError: '이 카메라 설정을 쓸 수 없어요' };
    status(reasons[error.name] || '카메라를 열지 못했어요');
    $('retry').hidden = false;
  } finally { starting = false; }
}

$('room').value = room;
$('room').addEventListener('input', () => { $('room').value = normalizeRoomId($('room').value); });
$('room-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const next = normalizeRoomId($('room').value);
  if (next.length !== ROOM_LEN) { status('방 번호 6자리를 입력해 주세요'); return; }
  if (stream && !stopped) { reconnect(next, '방 번호를 바꿨어요'); return; } // 카메라가 이미 켜져 있으면 연결만 새 방으로 옮긴다
  room = next;
  const url = new URL(location.href);
  url.searchParams.set('room', room);
  history.replaceState(null, '', url);
  start();
});
$('relink').addEventListener('click', () => reconnect(null, '내가 눌렀어요'));
$('change-room').addEventListener('click', () => { $('room-form').hidden = false; $('room').value = room; $('room').focus(); status('새 방 번호 6자리를 입력해 주세요'); });
$('switch-lens').addEventListener('click', switchLens);
$('clear-place').addEventListener('click', () => {
  for (const key of [PHONE_PLACE_KEY, PHONE_LENS_KEY]) {
    try { localStorage.removeItem(key); } catch { /* 저장 공간 접근이 막혀도 화면의 기억은 지운다. */ }
  }
  places = {};
  placeOkSince = null;
  placeSaved = false;
  orientationTick();
});
$('retry').addEventListener('click', start);
window.addEventListener('pagehide', stop);
window.addEventListener('pageshow', (event) => { if (event.persisted && room.length === ROOM_LEN) start(); });
if (room.length === ROOM_LEN || !isSecureContext) start();
