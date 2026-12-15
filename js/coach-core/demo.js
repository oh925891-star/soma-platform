import { createStudioShell } from './studio-shell.js';
import { savePendingVideo } from './file-handoff.js';
import { faultCatalog } from '../../engine/faults.js';
import { frameIndexAt, completedReps, phaseAt } from './session.mjs';
import { clipFor } from './clips.mjs';
import { UI_TABLE, motionProgress } from './run-ui.mjs';

const $ = selector => document.querySelector(selector);
const video = $('#video');
const startButton = $('#start');
const pauseButton = $('#pause');
const moreButton = $('#more');
const calibration = $('#calibration');
const params = new URLSearchParams(location.search);
const qEx = params.get('exercise');
const EX = ['squat', 'good-morning', 'side-lunge', 'jumping-jack'].includes(qEx) ? qEx : 'squat';
const CLIP = clipFor(EX), UI = UI_TABLE[EX];
$('#mode-link').href = ['squat', 'good-morning', 'side-lunge', 'jumping-jack'].includes(qEx) ? `run.html?exercise=${qEx}` : 'run.html';
$('#mode-link').textContent = '내 카메라로 운동하기 →';
$('#demo-note').textContent = '시연 영상 · 첫 회차는 교정 표현을 위한 예시예요';
const GOAL = 3, studio = createStudioShell(EX, GOAL), catalog = faultCatalog(EX);
video.setAttribute('aria-label', CLIP.label);
$('#welcome .panel-description').textContent = UI.intro;
let data, rest, mediaUrl, countdownTimer, warningTimer;
let loopReps = 0, lastRenderedTime = -1, lastRenderedState;
let state = 'loading';
let hasStarted = false;
let previousCount = 0;
let previousTime = 0;
let resumeAfterDialog = false;
let playbackRequest = 0;

function setState(value) {
  state = value;
  document.body.dataset.state = value;
}

function speak(text) {
  if (!hasStarted || !('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'ko-KR';
  utterance.rate = 1;
  const voice = speechSynthesis.getVoices().find(item => item.lang.startsWith('ko'));
  if (voice) utterance.voice = voice;
  speechSynthesis.speak(utterance);
}

function stopSpeech() {
  if ('speechSynthesis' in window) speechSynthesis.cancel();
}

async function setPaused(paused) {
  if (!['running', 'paused'].includes(state) || calibration.open) return;
  const request = ++playbackRequest;
  if (paused) {
    video.pause();
    stopSpeech();
    setState('paused');
    studio.setPaused(true);
  } else {
    try {
      await video.play();
      if (request !== playbackRequest) return;
      setState('running');
      studio.setPaused(false);
    } catch {
      if (request !== playbackRequest) return;
      setState('paused');
      studio.setPaused(true);
      showWarning('재생을 시작하지 못했어요. 이어서 하기를 눌러 주세요.');
    }
  }
}

function showWarning(text = '어깨부터 발끝까지 화면에 들어오게 해 주세요') {
  const toast = $('#warning');
  clearTimeout(warningTimer);
  toast.querySelector('span').textContent = text;
  toast.hidden = false;
  warningTimer = setTimeout(() => { toast.hidden = true; }, 4200);
}

function render() {
  if (!data) return;
  const time = video.currentTime;
  if (time === lastRenderedTime && state === lastRenderedState) return;
  lastRenderedTime = time; lastRenderedState = state;
  const active = ['running', 'paused'].includes(state);
  const count = Math.min(GOAL, loopReps + completedReps(data.reps, time));
  if (count > previousCount && active) $('#announcement').textContent = count + '회 완료';
  previousCount = count;
  if (!active) {
    studio.render({ reps: count });
    return;
  }
  const frame = data.frames[frameIndexAt(data, time)], m = frame.m;
  const progress = motionProgress(EX, { knee: m.bentAngle ?? m.kneeAngle, hipAngle: m.hipAngle,
    depthRatio: EX === 'squat' ? (m.hipY - rest.hipY) / Math.max(1, m.kneeY - rest.hipY) : undefined,
    arms: m.armMin, feet: m.feetRatio }, rest);
  const rep = data.reps.findLast(rep => time >= rep.startT);
  const phase = rep && phaseAt(rep, time);
  const catalogFault = rep?.demo && catalog.byId[rep.faultId ?? 'depth'];
  const fault = catalogFault && time >= rep.bottomT - .15 && time <= rep.endT + .9 ? catalogFault : null;
  const good = !rep?.demo && (progress >= 1 || (rep && time >= rep.endT && time < rep.endT + .9));
  studio.render({ frame, progress, tone: fault ? 'fault' : good ? 'good' : 'guide', fault, reps: count,
    phase: phase?.toUpperCase() ?? 'STANDING' });
  if (catalogFault && !video.paused && previousTime < rep.endT && time >= rep.endT) {
    $('#announcement').textContent = count + '회, ' + catalogFault.label + '. ' + catalogFault.cue;
    speak(catalogFault.cue);
  }
  previousTime = time;
  if (state === 'running' && count === GOAL) complete();
}

function tick() {
  render();
  requestAnimationFrame(tick);
}

async function seek(time) {
  time = Math.max(0, Math.min(video.duration, time));
  if (Math.abs(video.currentTime - time) > .001) {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { clean(); reject(new Error('영상 위치 이동 시간 초과')); }, 5000);
      const clean = () => { clearTimeout(timer); video.removeEventListener('seeked', done); };
      const done = () => { clean(); resolve(); };
      video.addEventListener('seeked', done, { once: true });
      video.currentTime = time;
    });
  }
  previousTime = video.currentTime;
  render();
}

function countDown(number) {
  const countdown = $('#countdown');
  countdown.textContent = number;
  speak(String(number));
  countdownTimer = setTimeout(async () => {
    if (state !== 'countdown') return;
    if (number > 1) { countDown(number - 1); return; }
    countdown.hidden = true;
    setState('paused');
    pauseButton.disabled = false;
    await setPaused(false);
    if (['running', 'paused'].includes(state)) pauseButton.focus({ preventScroll: true });
  }, 1000);
}

function begin() {
  if (state !== 'ready') return;
  hasStarted = true;
  setState('countdown');
  startButton.disabled = true;
  $('#welcome').hidden = true;
  $('#countdown').hidden = false;
  countDown(3);
}

// 시연 영상을 끝까지 본 결과도 리포트가 읽을 수 있게 같은 모양으로 남긴다. 틀린 회차(rep.demo)는 그 회차의 실수(스쿼트는 깊이 부족)로 센다.
function saveDemoSet() {
  const done = data.reps.filter(rep => video.currentTime >= rep.endT).slice(0, GOAL - loopReps);
  const total = loopReps + done.length, bad = done.filter(rep => rep.demo).length;
  if (!total) return;
  const wrong = data.reps.find(rep => rep.demo), fault = EX === 'squat' ? { id: 'depth', label: '깊이 부족' } : { id: wrong?.faultId, label: wrong?.judgement };
  const record = { exercise: EX, name: UI.name, total, good: total - bad, faultReps: bad, held: 0,
    faults: bad ? [{ id: fault.id, label: fault.label, count: bad }] : [], input: 'demo', endedAt: new Date().toISOString() };
  for (const store of ['sessionStorage', 'localStorage']) { try { window[store].setItem('baro-last-set', JSON.stringify(record)); } catch { /* 저장 불가 */ } }
}

function complete() {
  if (state === 'complete') return;
  playbackRequest++;
  clearTimeout(countdownTimer);
  video.pause();
  stopSpeech();
  studio.closeMenu();
  if (calibration.open) calibration.close();
  saveDemoSet();
  setState('complete');
  $('#welcome').hidden = true;
  $('#countdown').hidden = true;
  $('#paused-message').hidden = true;
  $('#warning').hidden = true;
  $('#complete-description').textContent = `${Math.min(GOAL, loopReps + completedReps(data.reps, video.currentTime))}회 움직임을 돌아보고, 다음에 고칠 한 가지를 확인해 보세요.`;
  $('#complete').hidden = false;
  studio.setPaused(false);
  render();
  $('#complete a').focus({ preventScroll: true });
}

startButton.addEventListener('click', begin);
pauseButton.addEventListener('click', () => setPaused(state === 'running'));
$('#recalibrate').addEventListener('click', async () => {
  resumeAfterDialog = state === 'running';
  await setPaused(true);
  studio.closeMenu();
  calibration.showModal();
  calibration.querySelector('button').focus();
});
calibration.addEventListener('close', () => {
  if (state === 'complete') return;
  pauseButton.focus();
  if (resumeAfterDialog) setPaused(false);
});
$('#finish').addEventListener('click', () => complete());
video.addEventListener('ended', async () => {
  if (state !== 'running') return;
  if (loopReps + data.reps.length >= GOAL) { complete(); return; }
  const request = playbackRequest;
  loopReps += data.reps.length;
  await seek(0);
  if (request !== playbackRequest || state !== 'running') return;
  await setPaused(false);
});
$('#video-file').addEventListener('change', async event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  if (await savePendingVideo(file)) {
    location.href = 'run.html?exercise=' + EX + '&input=file&autostart=1';
  } else showWarning('영상 파일을 저장하지 못했어요. 세트 준비로 돌아가 다시 시도해 주세요.');
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && ['running', 'paused'].includes(state)) setPaused(true);
});
document.addEventListener('keydown', event => {
  if (!calibration.open && event.code === 'KeyW' && !event.repeat && !event.target.closest('input, textarea, [contenteditable="true"]')) showWarning();
  if (event.target.closest('button, a, input') || calibration.open) return;
  if (event.code === 'Space' && !event.repeat) {
    event.preventDefault();
    if (state === 'ready') begin();
    else setPaused(state === 'running');
  }
});

try {
  const [dataResponse, videoResponse] = await Promise.all([
    fetch(CLIP.json), fetch(CLIP.mp4)
  ]);
  if (!dataResponse.ok || !videoResponse.ok) throw new Error('시연 파일을 불러오지 못했어요');
  data = await dataResponse.json();
  if (!data.meta?.fps || !data.frames?.length || !data.reps?.length) throw new Error('시연 좌표 파일을 확인해 주세요');
  mediaUrl = URL.createObjectURL(await videoResponse.blob());
  await new Promise((resolve, reject) => {
    video.addEventListener('loadeddata', resolve, { once: true });
    video.addEventListener('error', () => reject(new Error('영상을 재생할 수 없어요')), { once: true });
    video.src = mediaUrl;
  });
  const m = data.frames[data.meta.standFrame ?? 0].m;
  rest = { hipAngle: m.hipAngle, hipY: m.hipY, knee: m.bentAngle ?? m.kneeAngle, arms: m.armMin, feet: m.feetRatio };
  studio.setMedia(video.videoWidth, video.videoHeight, { cover: true, side: data.meta.side });
  setState('ready');
  startButton.disabled = false;
  startButton.textContent = '시작';
  moreButton.disabled = false;
  requestAnimationFrame(tick);

  window.__run = {
    seek, setPaused,
    get state() { return state; },
    async showScene(scene, time = 0) {
      playbackRequest++;
      loopReps = 0;
      lastRenderedTime = -1;
      clearTimeout(countdownTimer);
      video.pause();
      stopSpeech();
      studio.closeMenu();
      $('#welcome').hidden = scene !== 'ready';
      $('#complete').hidden = true;
      $('#countdown').hidden = true;
      $('#paused-message').hidden = true;
      setState(scene === 'ready' ? 'ready' : 'paused');
      startButton.disabled = false;
      pauseButton.disabled = scene === 'ready';
      studio.setPaused(false);
      await seek(scene === 'complete' ? video.duration : time);
      if (scene === 'complete') complete();
      else render();
      await new Promise(resolve => requestAnimationFrame(resolve));
    }
  };
  window.__runReady = true;
  if (params.get('autostart') === '1') begin();
} catch (error) {
  console.error(error);
  $('#welcome').hidden = false;
  $('#welcome-title').textContent = '화면을 준비하지 못했어요';
  $('.panel-description').textContent = '인터넷 연결과 시연 파일을 확인하고 다시 열어 주세요.';
  startButton.textContent = '다시 불러오기';
  startButton.disabled = false;
  startButton.addEventListener('click', () => location.reload(), { once: true });
  $('#demo-note').textContent = error.message;
}
window.addEventListener('pagehide', event => {
  stopSpeech();
  if (event.persisted) {
    if (['running', 'paused'].includes(state)) setPaused(true);
    clearTimeout(countdownTimer);
    return;
  }
  clearTimeout(countdownTimer);
  clearTimeout(warningTimer);
  studio.destroy();
  if (mediaUrl) URL.revokeObjectURL(mediaUrl);
});
window.addEventListener('pageshow', event => {
  if (event.persisted && state === 'countdown') countDown(Number($('#countdown').textContent));
});
