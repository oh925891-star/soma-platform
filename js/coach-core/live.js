import { createStudioShell } from './studio-shell.js';
import { loadPendingVideo } from './file-handoff.js';
import { displayFrame, bottomSample } from './live-frame.mjs';
import { describeMediaError, PoseTracker } from '../../engine/pose.js';
import { evaluateFraming, SETUP_CONFIG } from '../../engine/setup.js';
import { createExerciseTracker, getExercise } from '../../engine/exercises/index.js';
import { DEFAULT_EXERCISE, isExerciseId, faultCatalog, faultSegmentsFor } from '../../engine/faults.js';
import { summarize } from '../../engine/report.js';
import { createCueState, selectCue, screenCue } from '../../engine/feedback.js';
import { PhoneLink, restartLink } from './phone-link.js';
import { focalPx, UNAVAILABLE_LIMIT } from './phone-protocol.js';
import { standFor } from './placement.js';
import { PerspectiveDriver, AngleFilter, rectifyFrame } from './perspective.js';
import { UI_TABLE, motionProgress } from './run-ui.mjs';

const $ = selector => document.querySelector(selector);
const video = $('#video'), start = $('#start'), filePicker = $('#video-file');
const welcomeFile = $('#welcome-file');
const params = new URLSearchParams(location.search);
// ?exercise=<id>: 없거나 틀린 id 는 스쿼트. 동작마다 tracker 하나(기준 자세·방향 잠금·횟수는 tracker 가 맡는다).
const exerciseId = isExerciseId(params.get('exercise')) ? params.get('exercise') : DEFAULT_EXERCISE;
const exercise = getExercise(exerciseId), analyzer = createExerciseTracker(exerciseId), catalog = faultCatalog(exerciseId);
// 동작별 화면 문구·게이지(run-ui.mjs 와 같은 표를 시연 화면도 쓴다).
const UI = UI_TABLE[exerciseId];
const studio = createStudioShell(exerciseId, 10);
const cfg = { ...SETUP_CONFIG };
const autostart = params.get('autostart') === '1';
let source = ['phone', 'file', 'video'].includes(params.get('input')) ? params.get('input') : 'webcam';
let phoneInput = source === 'phone', testVideo = source === 'video';
let fileBlob = null, goodUntil = -Infinity;
document.body.dataset.input = source;
video.dataset.mirror = String(source === 'webcam');
$('#mode-link').href = '?exercise=' + exerciseId + '&mode=demo';
// 개발용: 시험 영상 주소. 같은 서버 안의 경로만 받는다(서버 밖 주소·다른 사이트는 쓰지 않는다).
const testVideoSrc = /^\/?[\w./-]+\.(mp4|webm|mov)$/i.test(params.get('src') || '') && !(params.get('src') || '').includes('..') ? params.get('src') : 'assets/squat-live-test.mp4';
const cueState = createCueState();
let state = 'ready', started = false, seenReady = false, sample = null, correction = null, badSince = null;
let lastFrame = null, lastStatus = '', lastSpoken = '', lastSpeechAt = -Infinity, lastSide = 'L';
let link = null, phoneStream = null, phoneStatusTimer;
let shownW = 0, shownH = 0, phoneGone = false;
let perspOn = true, lastPersp = ''; const perspDriver = new PerspectiveDriver(), measureAngles = new AngleFilter();
let relinking = false;
// 화면에 쓰는 영상 크기. 휴대폰은 돌린 뒤 크기(가로세로가 바뀔 수 있다).
const dims = () => { const c = tracker.cameraInfo(); return c ? [c.width, c.height] : [video.videoWidth, video.videoHeight]; };
function setState(value) { state = value; document.body.dataset.state = value; }
function speak(text, selectedCue = false) {
  if (!started || !('speechSynthesis' in window)) return;
  if (!selectedCue && (text === lastSpoken || performance.now() - lastSpeechAt < 3000)) return;
  lastSpoken = text; lastSpeechAt = performance.now();
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text); u.lang = 'ko-KR'; speechSynthesis.speak(u);
}
function status(text) {
  $('#demo-note').textContent = text;
  if (['ready', 'loading', 'checking'].includes(state) && $('#welcome').hidden) studio.render({ message: text });
}
function warning(text) { $('#warning span').textContent = text; $('#warning').hidden = false; }
function resize() {
  const [vw, vh] = dims();
  studio.setMedia(vw, vh, { mirror: source === 'webcam', side: lastSide === 'R' ? 'right' : 'left' });
}
video.addEventListener('resize', resize);
// 진행 중인 회차만 취소한다. 기준 자세는 tracker 가 짧은 소실이면 그대로 두고, 길면(LOSS_KEEP_MS) 스스로 버린다.
function interrupt() { analyzer.abortRep(); sample = null; correction = null; badSince = null; goodUntil = -Infinity; }
function paintExercise() {
  $('#welcome .panel-description').textContent = UI.intro;
  video.setAttribute('aria-label', { webcam: '내 카메라 영상', phone: '휴대폰 카메라 영상', video: '개발 검증용 영상 입력', file: '업로드한 운동 영상' }[source]);
}
function pause(manual = true) {
  if (!['running', 'lost', 'checking'].includes(state)) return;
  interrupt(); setState(manual ? 'paused' : 'lost');
  if (manual) {
    $('#pause').disabled = false;
    studio.setPaused(true);
    if (tracker.mode === 'file') video.pause();
    window.speechSynthesis?.cancel();
  }
}
let rewound = false;
function handleFrame(frame, ts) {
  lastFrame = frame;
  if (phoneInput && phoneGone) return; // 휴대폰이 끊긴 동안은 남은 프레임으로 상태를 바꾸지 않는다
  const [vw, vh] = dims(), mirror = source === 'webcam';
  if (phoneInput && (vw !== shownW || vh !== shownH)) { shownW = vw; shownH = vh; resize(); } // 첫 프레임에서 돌린 크기가 정해지거나 방향이 바뀌면 화면 틀을 다시 맞춘다
  // 개발용 영상 입력: 첫 추론(모델 예열)이 느려 그 사이 영상이 앞서 가므로, 첫 프레임이 처리되면 한 번만 처음으로 되감는다. 시계는 pose.js 가 이어 붙인다.
  if ((testVideo || source === 'file') && !rewound) { rewound = true; if (video.currentTime > .05) video.currentTime = 0; }
  if (document.hidden) { pause(); return; }
  if (['ready','loading','complete','error'].includes(state)) return;
  if (state === 'paused') return;
  // 전신 확인은 화면 안내용이다. 세트 중에는 잠깐(lostGraceMs) 깨져도 그대로 세고, 그보다 길면 "사람이 안 보임"으로 tracker 에 알린다.
  // 폰 카메라 기울기 보정이 켜져 있으면(perspOn) 관절 좌표(lm·wl)에도 회전 보정을 적용해 높이·기울기 왜곡을 줄인다.
  let measured = frame;
  const o = link?.orient;
  if (phoneInput && perspOn && o && o.sensor !== false && vw && vh) {
    const ang = measureAngles.update(ts, o.pitch, o.roll);
    measured = rectifyFrame(frame, { pitchDeg: ang.pitch, rollDeg: ang.roll, f: focalPx(vw, vh, link.lensKind()), width: vw, height: vh });
  } else measureAngles.reset();
  const framing = evaluateFraming(measured, cfg, state === 'running');
  if (framing.ok) badSince = null; else badSince ??= ts;
  const seen = framing.ok || (state === 'running' && ts - badSince <= cfg.lostGraceMs);
  const a = analyzer.update(seen ? measured : null, ts);
  lastSide = a.liveMetrics?.side || a.calibration?.side || lastSide;
  if (!seen || a.phase === 'CALIBRATING') {
    // 기준 자세를 잡는 중이거나(처음·긴 소실 뒤·다시 보정), 사람이 안 보이는 중. 진행 중인 회차는 취소하고 센 횟수는 그대로 둔다.
    if (state === 'running') { analyzer.abortRep(); sample = null; correction = null; setState('lost'); }
    const text = !framing.ok ? (framing.message || '전신이 안 보여요') : a.reason || '가만히 서 주세요';
    if (seenReady && state !== 'checking') warning(text); else status(text);
    if (text !== lastStatus) { speak(text); lastStatus = text; }
    studio.render({ frame: displayFrame(frame, vw, vh, lastSide, mirror), phase: a.phase, message: text });
    return;
  }
  if (state !== 'running') {
    seenReady = true;
    setState('running'); $('#welcome').hidden = true; $('#warning').hidden = true;
    $('#pause').disabled = false; studio.setPaused(false);
    speak(`준비 완료. ${UI.start} 시작하세요`);
  }
  const shown = displayFrame(frame, vw, vh, lastSide, mirror);
  const metrics = a.liveMetrics ?? {};
  const signal = metrics.signal;
  const base = a.calibration?.hipY * vh;
  const depthFrame = measured === frame ? shown : displayFrame(measured, vw, vh, lastSide, false);
  const depthRatio = exerciseId === 'squat' && ['side', 'diagonal'].includes(a.view) && depthFrame && Number.isFinite(base)
    ? (depthFrame.m.hipY - base) / Math.max(1, depthFrame.m.kneeY - base) : undefined;
  const progress = motionProgress(exerciseId, { ...metrics, depthRatio }, a.calibration ?? {});
  let reps;
  // 교정 그림은 힘이 가장 많이 들어간(신호가 가장 큰) 순간의 프레임으로 그린다.
  if (a.phase !== 'STANDING' && shown) sample = bottomSample(sample, shown, Number.isFinite(signal) ? -signal : null);
  if (a.discarded) sample = null;
  if (a.completedRep) {
    const rep = a.completedRep;
    reps = rep.index; $('#announcement').textContent = `${rep.index}회 완료${rep.held ? '. ' + screenCue(rep).text : ''}`;
    if (rep.held) status(screenCue(rep).text);
    const fault = rep.held ? null : catalog.byId[rep.faults[0]];
    if (!rep.held && !fault) goodUntil = ts + 1200;
    correction = fault ? { id: fault.id, bottom: sample?.frame ?? shown, count: rep.index, label: fault.label, cue: fault.cue,
      segments: faultSegmentsFor(exerciseId, fault.id, rep.side || lastSide, rep.view), showDepth: exerciseId === 'squat' && fault.id === 'depth' && rep.view !== 'FRONT',
      correction: { bottomHipY: sample?.frame.m.hipY, targetDepthY: sample?.frame.m.kneeY, endT: ts/1000 }, until: ts + 3000 } : null;
    const cue = selectCue(rep, cueState);
    if (cue) speak(cue.text, true);
    sample = null;
  }
  const fault = correction && ts < correction.until ? correction : null;
  const good = !a.held && (progress >= 1 || ts < goodUntil);
  studio.render({ frame: shown, progress, tone: fault ? 'fault' : good ? 'good' : 'guide', fault, reps, phase: a.phase,
    side: lastSide === 'R' ? 'right' : 'left', message: a.completedRep?.held ? screenCue(a.completedRep).text : undefined });
  if (reps >= 10) finish();
}
const tracker = new PoseTracker({ onFrame: handleFrame, onStatus: status });
async function begin() {
  if (!['ready','error'].includes(state)) return;
  if (source === 'file' && !fileBlob) { filePicker.click(); return; }
  $('#welcome').hidden = true;
  rewound = false;
  started = true; start.disabled = true; welcomeFile.disabled = true; $('#more').disabled = true; setState('loading');
  try {
    if (source === 'webcam' && (!window.isSecureContext || !navigator.mediaDevices)) throw new Error('카메라는 localhost 또는 HTTPS에서 열어 주세요.');
    let usedStream = null;
    if (source === 'webcam') status('카메라 권한을 허용해 주세요');
    if (phoneInput) {
      if (!phoneStream) throw new Error('휴대폰 영상이 아직 오지 않았어요. 휴대폰에서 연결해 주세요.');
      usedStream = phoneStream; await attachPhone(usedStream);
    } else if (testVideo) {
      const response = await fetch(testVideoSrc);
      if (!response.ok) throw new Error('개발용 시험 영상이 없어요. check-live.mjs 안내를 확인해 주세요.');
      await tracker.useFile(video, await response.blob());
    } else if (source === 'file') await tracker.useFile(video, fileBlob);
    else await tracker.useWebcam(video);
    if (source === 'webcam') video.srcObject?.getVideoTracks().forEach(track => track.addEventListener('ended', () => {
      if (source === 'webcam' && state !== 'complete') fail(new Error('카메라 연결이 끊겼어요. 다시 시작해 주세요.'));
    }));
    await tracker.init();
    if (phoneInput && phoneStream && phoneStream !== usedStream) await attachPhone(phoneStream); // 모델을 기다리는 사이 휴대폰이 다시 연결됐다
    resize(); setState('checking'); start.hidden = true; welcomeFile.hidden = true; $('#mode-link').hidden = true;
    $('#welcome-title').textContent = '가만히 서 주세요';
    $('.panel-description').textContent = phoneInput ? `어깨부터 발끝까지 · ${standFor(exerciseId).text}` : '어깨부터 발끝까지 · 정면·45도·옆 어디서든 · 약 2m · 허리보다 조금 낮은 카메라';
    $('#more').disabled = false;
    status('무릎을 펴고 가만히 서 주세요');
    if (tracker.mode === 'file') await video.play();
    tracker.start();
  } catch (e) { fail(e); }
}

/* ---------- 휴대폰 카메라 ---------- */
// AR과 영상은 같은 요소에서 변환한다. 판정 좌표는 rectifyFrame으로 보정한다.
function applyPersp() {
  let css = '';
  const o = link?.orient, fr = $('#video-frame'), [vw, vh] = dims();
  if (phoneInput && perspOn && o && o.sensor !== false && vw && vh && fr.clientWidth && fr.clientHeight) {
    const scale = Math.min(fr.clientWidth / vw, fr.clientHeight / vh);
    const f = focalPx(vw, vh, link.lensKind()) * scale;
    css = perspDriver.update({ now: performance.now(), pitch: o.pitch, roll: o.roll, width: fr.clientWidth, height: fr.clientHeight, f });
  } else perspDriver.reset();
  if (css !== lastPersp) { lastPersp = css; $('#persp').style.transform = css; }
}
function paintPhoneMenu() {
  $('#rotate-phone').hidden = !phoneInput; $('#persp-toggle').hidden = !phoneInput; $('#relink-phone').hidden = !phoneInput; $('#relink-wait').hidden = !phoneInput;
  $('#persp-toggle').textContent = perspOn ? '원근 보정 켬' : '원근 보정 끔'; $('#persp-toggle').setAttribute('aria-pressed', String(perspOn));
}
function attachPhone(stream) {
  return tracker.useStream(video, stream, { getRotation: () => link.rotation(), onRotate: onPhoneRotate, display: $('#video-rot') });
}
// 방향이 바뀌면 기준 자세를 다시 잡는다. 센 횟수는 analyzer 가 그대로 가지고 있다(recalibrate 는 횟수를 지우지 않는다).
function onPhoneRotate() { interrupt(); analyzer.recalibrate(); resize(); lastStatus = ''; if (state === 'checking') status('화면 방향이 바뀌었어요. 가만히 서 주세요'); }
async function onPhoneStream(stream) {
  if (!phoneInput) return;
  phoneStream = stream; phoneGone = false;
  if (['ready', 'error'].includes(state)) { start.disabled = false; start.textContent = '시작 · 휴대폰 카메라'; if (autostart && !started) begin(); return; }
  if (!started || ['loading', 'error', 'complete'].includes(state)) return;
  try { await attachPhone(stream); resize(); tracker.start(); if (state === 'lost') warning('다시 이어졌어요. 잠깐 서 계세요'); }
  catch (e) { fail(e); }
}
function onPhoneLost() {
  if (!phoneInput) return;
  phoneStream = null; phoneGone = true;
  if (!started) { start.disabled = true; start.textContent = '휴대폰 기다리는 중…'; status('휴대폰을 기다리는 중…'); return; }
  const text = '휴대폰 연결이 끊겼어요. 다시 잇는 중…';
  if (['running', 'lost'].includes(state)) { pause(false); warning(text); } else if (state === 'checking') status(text);
  if (text !== lastStatus) { speak(text); lastStatus = text; }
}
// 폰 연결 다시 하기(운동 화면): 폰이 붙어 있는데 멈춰 있으면 영상만 다시 쓰고(가벼운 단계), 아니면 폰에 reset 을 보내고 연결을 새로 만든다(확실한 단계).
// 수동 회전 값은 지운다. 새 방 번호로 바꾸는 일은 QR 이 있는 세트 준비 화면에서만 한다(여기서 바꾸면 폰이 따라올 길이 reset 뿐이다).
async function relinkPhone() {
  studio.closeMenu();
  if (relinking || !link) return;
  if (link.stream && link.status === 'connected' && (phoneGone || ['ready', 'error'].includes(state))) { status('폰 영상을 다시 쓰는 중이에요…'); onPhoneStream(link.stream); return; }
  relinking = true;
  try {
    link.resetOffset();
    onPhoneLost();
    status('폰 연결을 다시 하는 중이에요. 폰이 곧 붙어요. 안 붙으면 폰 화면의 "다시 시도"를 눌러 주세요.');
    const next = await restartLink(link, {});
    if (phoneInput) link = next; else next?.destroy();
  } catch (e) { status('다시 연결하지 못했어요. 세트 준비 화면에서 다시 연결해 주세요.'); console.error(e); }
  finally { relinking = false; }
}
function fail(error) {
  tracker.stop(); window.speechSynthesis?.cancel(); setState('error');
  interrupt(); analyzer.recalibrate();
  studio.setPaused(false); studio.render(); $('#warning').hidden = true; $('#more').disabled = true;
  $('#welcome').hidden = false; $('#welcome-title').textContent = source === 'file' ? '영상 파일을 확인해 주세요' : '입력을 확인해 주세요';
  status(error.name === 'Error' ? error.message : describeMediaError(error));
  start.hidden = false; start.disabled = phoneInput && !phoneStream;
  start.textContent = start.disabled ? '휴대폰 기다리는 중…' : '다시 시작';
  welcomeFile.hidden = false; welcomeFile.disabled = false;
  $('#mode-link').hidden = false; $('#pause').disabled = true;
}
// 리포트(report-v2)가 읽을 마지막 세트 결과. 회차가 하나도 없으면 이전 기록을 덮지 않는다. 저장이 막혀도(비공개 창 등) 진행에는 영향이 없다.
function saveSet(s, reps) {
  if (!s.total) return;
  const faults = Object.entries(s.faultCounts).map(([id, count]) => ({ id, label: catalog.byId[id]?.label || id, count }))
    .sort((a, b) => b.count - a.count || catalog.order.indexOf(a.id) - catalog.order.indexOf(b.id)).slice(0, 3);
  const record = { exercise: exerciseId, name: exercise.name, total: s.total, good: s.goodCount, faultReps: reps.filter(r => !r.held && r.faults?.length).length,
    held: s.heldCount, faults, input: source === 'webcam' ? 'cam' : source, endedAt: new Date().toISOString() };
  if (exerciseId === 'side-lunge') record.repSides = reps.map(r => r.side);
  for (const store of ['sessionStorage', 'localStorage']) { try { window[store].setItem('baro-last-set', JSON.stringify(record)); } catch { /* 저장 불가 */ } }
  try { localStorage.setItem('baro-last-exercise', exerciseId); } catch { /* 저장 불가 */ }
}
function finish() {
  if (state === 'complete') return;
  const reps = analyzer.getReps(), s = summarize(reps);
  saveSet(s, reps);
  tracker.stop(); window.speechSynthesis?.cancel(); studio.closeMenu(); setState('complete');
  link?.send({ type: 'state', page: 'run', step: 'complete', reps: s.total });
  $('#welcome').hidden = true; $('#warning').hidden = true; $('#complete').hidden = false;
  $('#complete-description').textContent = s.total
    ? `${s.total}회 완료. ${s.evaluatedCount ? s.topFault ? `다음에는 ${s.topFault.label}에 집중해 보세요.` : '판정한 회차에서 눈에 띄는 실수가 없었어요.' : '자세를 판정한 회차가 없어요.'}${s.heldCount ? ` ${s.heldCount}회는 잘 안 보이거나 이 각도에서 확인하기 어려워 자세 판정을 보류했어요.` : ''} ${UI.note}`
    : `아직 완료한 회차가 없어요. 새 세트에서 다시 시작해 보세요. ${UI.note}`;
  studio.setPaused(false); studio.render(); $('#complete a').focus();
}
start.addEventListener('click', begin);
$('#pause').addEventListener('click', async () => {
  if (['running', 'lost'].includes(state)) { pause(); return; }
  if (state !== 'paused') return;
  try {
    if (tracker.mode === 'file') await video.play();
    if (state !== 'paused') return;
    studio.setPaused(false);
    setState('lost'); warning('잠깐 서 계세요. 자세를 다시 맞출게요.');
  } catch (error) { fail(error); }
});
document.addEventListener('keydown', e => {
  if (e.code === 'Space' && !e.repeat && !e.target.closest('button,a,input')) { e.preventDefault(); state === 'ready' ? start.click() : $('#pause').click(); }
});
$('#finish').addEventListener('click', finish);
$('#recalibrate').addEventListener('click', async () => {
  interrupt(); analyzer.recalibrate(); studio.closeMenu(true); setState('checking');
  studio.setPaused(false);
  $('#warning').hidden = true;
  status('무릎을 펴고 가만히 서 주세요');
  if (tracker.mode === 'file') {
    try { await video.play(); } catch (error) { fail(error); }
  }
});
$('#rotate-phone').addEventListener('click', () => { link?.rotateManual(); studio.closeMenu(true); });
$('#relink-phone').addEventListener('click', relinkPhone);
$('#relink-wait').addEventListener('click', relinkPhone);
$('#persp-toggle').addEventListener('click', () => { perspOn = !perspOn; PhoneLink.perspectiveOn = perspOn; paintPhoneMenu(); });
filePicker.addEventListener('change', () => {
  const selected = filePicker.files[0];
  filePicker.value = '';
  if (!selected || state === 'loading' || state === 'complete') return;
  tracker.stop();
  tracker.landmarker?.close(); tracker.landmarker = null;
  source = 'file'; phoneInput = false; testVideo = false; fileBlob = selected;
  clearInterval(phoneStatusTimer);
  link?.destroy(); link = null; phoneStream = null;
  document.body.dataset.input = source;
  video.dataset.mirror = 'false';
  $('#persp').style.transform = ''; lastPersp = '';
  analyzer.resetSet(); interrupt(); rewound = false; seenReady = false; goodUntil = -Infinity;
  $('#warning').hidden = true; $('#pause').disabled = true;
  studio.setPaused(false); studio.render({ reps: 0 });
  paintPhoneMenu(); paintExercise();
  $('#welcome').hidden = true;
  setState('ready'); begin();
});
video.addEventListener('ended', () => { if (source === 'file' && ['running', 'checking', 'lost'].includes(state)) finish(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) { pause(); window.speechSynthesis?.cancel(); } });
window.addEventListener('pagehide', e => { clearInterval(phoneStatusTimer); link?.destroy(); tracker.stop(); window.speechSynthesis?.cancel(); if (!e.persisted) { studio.destroy(); tracker.landmarker?.close(); } });
window.addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
try {
  start.disabled = false; start.textContent = '시작 · 카메라 켜기'; setState('ready');
  paintExercise();
  if (phoneInput) {
    perspOn = PhoneLink.perspectiveOn; paintPhoneMenu();
    studio.setMedia(9, 16);
    video.setAttribute('aria-label', '휴대폰 카메라 영상');
    start.disabled = true; start.textContent = '휴대폰 기다리는 중…'; status('휴대폰을 기다리는 중…');
    // autoRenew 끔: 여기서 방 번호를 바꾸면 폰이 찾아올 길이 없다. 같은 번호가 막히면 안내만 한다.
    link = new PhoneLink({ onStream: onPhoneStream, autoRenew: false, onEnd: onPhoneLost, onStatus: (s, info) => {
      if (!phoneInput || state === 'complete') return;
      if (s === 'lost') onPhoneLost();
      else if (s === 'error' && !phoneStream) fail(new Error(info || '휴대폰 연결을 확인해 주세요.'));
      else if (s === 'starting' && info === 'blocked' && link && link.unavailable >= UNAVAILABLE_LIMIT) {
        $('#welcome').hidden = false;
        status('다른 창이 같은 방 번호를 쓰고 있어요. 다른 탭을 닫거나 세트 준비 화면에서 폰을 다시 연결해 주세요.');
      }
    } });
    link.start();
    phoneStatusTimer = setInterval(() => link?.send({ type: 'state', page: 'run', step: state, reps: analyzer.getReps().length }), 2000);
  }
  if (testVideo) status('개발 검증용 영상 입력 · 실제 웹캠이 아니에요');
  if (phoneInput) {
    function tick() { if (!phoneInput || state === 'complete') return; applyPersp(); requestAnimationFrame(tick); }
    requestAnimationFrame(tick);
  }
  window.__live = { getState: () => ({ state, exercise: exerciseId, phase: analyzer.getPhase(), view: analyzer.getView(), reps: analyzer.getReps(), source, rotation: tracker.rotation, persp: $('#persp').style.transform, link: link && { status: link.status, room: link.room } }),
    get state() { return state; }, get exercise() { return exerciseId; }, get reps() { return analyzer.getReps(); }, get correction() { return correction; }, get frame() { return lastFrame; },
    get stats() { return { ...tracker.stats }; }, get phase() { return analyzer.getPhase(); }, get view() { return analyzer.getView(); } };
  if (source === 'file') {
    start.disabled = true; welcomeFile.disabled = true; start.textContent = '영상 준비 중…';
    fileBlob = (await loadPendingVideo())?.blob ?? null;
    start.disabled = false; welcomeFile.disabled = false; welcomeFile.hidden = !fileBlob;
    start.textContent = fileBlob ? '시작 · 영상 분석' : '영상 파일 선택';
    status(fileBlob ? '선택한 영상을 분석해요.' : '분석할 운동 영상을 선택해 주세요.');
    if (!fileBlob) $('#welcome').hidden = false;
  } else if (testVideo) start.textContent = '시작 · 검증 영상';
  window.__runReady = true;
  if (autostart && !phoneInput && (source !== 'file' || fileBlob)) begin();
} catch (e) { fail(e); }
