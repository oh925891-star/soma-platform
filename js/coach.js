import { getExercise, coachUrl, reportUrl, setupUrl, workoutUrl } from './exercises.js';
import { renderShell, initDialogs, setFooterAttribution } from './shell.js';
import { initStore, saveWorkoutSession } from './store.js';
import { clipFor } from './coach-core/clips.mjs';
import { clamp, frameIndexAt, phaseAt } from './coach-core/session.mjs';
import { UI_TABLE, motionProgress } from './coach-core/run-ui.mjs';
import { createAROverlay } from './coach-core/ar-overlay.js';
import { createFeedbackBar } from './coach-core/feedback-bar.js';
import { displayFrame } from './coach-core/live-frame.mjs';
import { loadPendingVideo, savePendingVideo, clearPendingVideo } from './coach-core/file-handoff.js';
import { PhoneLink } from './coach-core/phone-link.js';
import { focalPx } from './coach-core/phone-protocol.js';
import { AngleFilter, rectifyFrame } from './coach-core/perspective.js';
import { standFor } from './coach-core/placement.js';
import { PoseTracker, describeMediaError } from '../engine/pose.js';
import { createExerciseTracker } from '../engine/exercises/index.js';
import { evaluateFraming, SETUP_CONFIG } from '../engine/setup.js';
import { faultCatalog } from '../engine/faults.js';
import { createCueState, selectCue, screenCue } from '../engine/feedback.js';
import { summarize } from '../engine/report.js';

const PHASES = { STANDING:'준비 자세', DESCENDING:'움직이는 중', BOTTOM:'목표 구간', ASCENDING:'돌아오는 중' };
const COACH_MODES = { guide:'3D 자세 가이드', good:'목표 자세 · 타깃 활성', fault:'자세 오류 · 동작 미달' };
const SPEECH_GAP_MS = 3000;

const $ = id => document.getElementById(id);
const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
const setAttr = (el, name, value) => { if (el.getAttribute(name) !== value) el.setAttribute(name, value); };
const degrees = n => Number.isFinite(n) ? Math.round(n) + '°' : '—°';
const params = new URLSearchParams(location.search);
const ex = getExercise(params.get('exercise'));
if (!ex) location.replace(workoutUrl());
else boot();

function boot() {
  const id = ex.id;
  const requested = params.get('mode');
  const mode = requested === 'upload' || params.get('input') === 'file' && requested !== 'demo'
    ? 'upload' : requested === 'live' ? 'live' : 'demo';
  const input = mode === 'demo' ? 'demo' : mode === 'upload' ? 'file' : params.get('input') === 'phone' ? 'phone' : 'webcam';
  const demo = input === 'demo', phone = input === 'phone', upload = input === 'file';
  const stance = phone ? standFor(id).text : upload ? '영상의 처음에 잠깐 똑바로 서 있는 구간이 필요해요.' : ex.setupCues[0];
  const auto = params.get('autostart') === '1';
  const requestedReps = Number(params.get('reps'));
  const goal = Number.isSafeInteger(requestedReps) && requestedReps > 0 ? requestedReps : ex.defaultReps;
  const clip = clipFor(id), ui = UI_TABLE[id], faults = faultCatalog(id);
  const goalCue = params.get('task')?.trim() || ui.intro;
  const label = { demo:'시연 영상', webcam:'내 카메라', phone:'휴대폰', file:'업로드 영상' }[input];
  const video = $('video'), dialog = $('confirm'), complete = $('complete');
  const app = $('studio-app');
  const ar = createAROverlay($('ar'), { posX: 0.5, posY: 0.42 });
  const feedbackBar = createFeedbackBar($('feedback-bar-slot'));
  feedbackBar.element.querySelector('.fb-cue').id = 'cue';
  const analyzer = createExerciseTracker(id), tilt = new AngleFilter();
  const storeReady = initStore();
  let state = 'loading', countdown = 0, timer, setNo = 1, sessionId;
  let reps = [], samples = [], feedback, badSince, origin, prevFrame;
  let data, demoIndex = 0, demoModelPeak = 1, rest, animation, tracker, file, link, phoneTimer;
  let model, studio, disposed = false, token = 0;
  let media = null, fit = 'contain', lastBadge = null;
  let voiceOn = true, lastSpoken = '', lastSpeechAt = -Infinity;
  let cueState = createCueState(), posture = 'new';

  renderShell({ activeNav:'workout', pageTitle:ex.name + ' 자세 코치 · SOMA.', attribution:ex.attribution });
  setFooterAttribution(ex.attribution);
  initDialogs();
  $('exercise-title').textContent = ex.name;
  $('goal').textContent = goal;
  $('view').textContent = ex.view + ' 기준';
  $('setup').href = $('panel-setup').href = setupUrl(id);
  $('fallback').href = coachUrl(id, 'demo', { reps:goal, autostart:true });
  $('metric').textContent = ex.metricLabel;
  $('target').textContent = '목표 ' + ex.targetRange.min + '–' + ex.targetRange.max + '°';
  $('range-meter').setAttribute('aria-label', ui.gaugeLabel);
  $('gauge-track').dataset.direction = $('gauge-body').dataset.direction = id === 'jumping-jack' ? 'up' : 'down';
  $('gauge-start-desc').textContent = ui.startPose;
  $('gauge-target-desc').textContent = ui.targetPose;
  const referenceImg = document.querySelector('#reference-window img');
  referenceImg.src = clip.reference || ex.referenceImg;
  referenceImg.alt = ex.name + ' 기준 동작 (' + ex.view + ')';
  $('reference-view').textContent = ex.view + '에서 보기';
  // 첫 화면부터 실제 입력 비율에 맞춰 두어 시작할 때 배치가 바뀌지 않게 한다.
  app.dataset.cameraLayout = phone || (input !== 'webcam' && ex.orientation === 'portrait') ? 'portrait' : 'landscape';
  video.setAttribute('aria-label', demo ? clip.label : label);
  video.classList.toggle('mirror', input === 'webcam');
  video.hidden = phone;
  $('rotated').hidden = !phone;
  $('rotate-phone').hidden = $('persp-toggle').hidden = !phone;
  $('persp-toggle').setAttribute('aria-checked', String(PhoneLink.perspectiveOn));
  paintMuscles(ex.primaryMuscles, ex.secondaryMuscles);
  initSpecular();
  const moreMenu = initMenu($('more'), $('more-menu'));

  const orbit = delta => model?.rotateBy(delta);
  $('orbit-left').onclick = () => orbit(-0.38);
  $('orbit-right').onclick = () => orbit(0.38);
  $('reset-view').onclick = () => model?.resetView();
  import('./coach-3d-light.js').then(mod => {
    if (disposed) return;
    studio = mod;
    model = mod.createCoach3D($('model'), {
      onReady() {
        $('model-status').hidden = true;
        $('reset-view').hidden = false;
        $('orbit-left').disabled = $('orbit-right').disabled = false;
      },
      onError: unavailable
    });
    model.setExercise(id);
    model.setPaused(state !== 'running');
    lastBadge = null;
    if (prevFrame) draw(prevFrame);
  }).catch(unavailable);
  function unavailable() {
    $('model-status').textContent = '3D 동작을 불러오지 못했어요';
    $('model-status').hidden = false;
    $('orbit-left').disabled = $('orbit-right').disabled = true;
  }

  function paintMuscles(primary, secondary) {
    $('muscles').replaceChildren(...[...primary, ...secondary].map((name, i) => {
      const pill = document.createElement('span'), dot = document.createElement('span');
      pill.className = i < primary.length ? 'muscle-pill' : 'muscle-pill is-secondary';
      dot.className = 'muscle-pill-dot';
      dot.setAttribute('aria-hidden', 'true');
      pill.append(dot, name);
      return pill;
    }));
  }

  // 세로 영상은 3분할, 가로 영상은 2분할. 영상과 AR은 같은 맞춤(fit)을 써야 관절이 어긋나지 않는다.
  function setMedia(width, height, { mirror = false, cover = false, side = media?.side } = {}) {
    if (!width || !height) return;
    media = { width, height, side };
    const portrait = height > width;
    app.dataset.cameraLayout = portrait ? 'portrait' : 'landscape';
    fit = cover && !portrait ? 'cover' : 'contain';
    video.dataset.fit = $('rotated').dataset.fit = fit;
    video.dataset.mirror = String(mirror);
    model?.resize();
    drawAR();
    requestAnimationFrame(() => {
      if (disposed) return;
      model?.resize();
      drawAR();
    });
  }

  function speak(text, force = false) {
    if (!voiceOn || !text || document.hidden || !('speechSynthesis' in window)) return;
    const now = performance.now();
    if (!force && (text === lastSpoken || now - lastSpeechAt < SPEECH_GAP_MS)) return;
    lastSpoken = text;
    lastSpeechAt = now;
    speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    const voices = speechSynthesis.getVoices();
    const tag = v => v.lang.toLowerCase().replace('_', '-');
    const voice = voices.find(v => tag(v) === 'ko-kr') || voices.find(v => tag(v).startsWith('ko'));
    utterance.lang = 'ko-KR';
    if (voice) utterance.voice = voice;
    speechSynthesis.speak(utterance);
  }
  function stopSpeech() {
    if ('speechSynthesis' in window) speechSynthesis.cancel();
  }
  function warn(text) {
    $('warning').hidden = !text;
    if (text) setText($('warning').lastElementChild, text);
  }

  function resetSet() {
    reps = []; samples = []; feedback = badSince = origin = prevFrame = null;
    sessionId = crypto.randomUUID?.() || Date.now() + '-' + crypto.getRandomValues(new Uint32Array(2)).join('-');
    analyzer.resetSet();
    tilt.reset();
    demoIndex = 0;
    countdown = 0;
    cueState = createCueState();
    posture = 'new';
    lastSpoken = '';
    $('mode').textContent = setNo + '세트 · ' + label;
    $('count').textContent = '0';
    const dots = $('dots');
    dots.replaceChildren();
    const n = Math.min(goal, 30);
    dots.style.setProperty('--columns', Math.min(n, 10));
    for (let i = 0; i < n; i++) {
      const dot = document.createElement('span');
      dot.className = i ? 'rep-dot' : 'rep-dot is-current';
      dots.append(dot);
    }
    draw({ frame:null, progress:0, tone:'guide' });
  }

  // A single state owns every notice. The centre panel never covers the body during a set:
  // countdown, pause and framing warnings each have their own light overlay.
  function transition(next, notice = '', hint = '') {
    state = document.body.dataset.state = next;
    const paused = next === 'paused', active = ['countdown','running','paused'].includes(next);
    const pause = $('pause'), text = paused ? '이어서 하기' : '일시정지';
    $('pause-icon').toggleAttribute('hidden', paused);
    $('play-icon').toggleAttribute('hidden', !paused);
    setText($('pause-label'), text);
    pause.setAttribute('aria-label', text);
    pause.disabled = !active;
    $('finish').disabled = !active && !(next === 'error' && reps.length);
    $('recalibrate').disabled = !active;

    $('panel').hidden = !['loading','ready','waiting','error'].includes(next);
    if (!$('panel').hidden) {
      setText($('notice'), notice);
      setText($('hint'), hint);
    }
    $('start').hidden = !['ready','error'].includes(next);
    setText($('start'), next === 'error' ? '다시 시도' : upload && !file ? '영상 선택' : '세트 시작');
    $('fallback').hidden = demo || !['error','waiting'].includes(next);
    $('welcome-file').hidden = demo || (upload && !file) || !['ready','error'].includes(next);

    $('countdown').hidden = next !== 'countdown';
    setText($('countdown'), next === 'countdown' ? notice : '');
    $('paused-message').hidden = !paused;
    if (paused) {
      setText($('paused-message').firstElementChild, notice || '잠시 쉬어가세요');
      setText($('paused-message').lastElementChild, hint || '준비되면 이어서 해요');
    }
    $('feedback-bar-slot').hidden = !['ready','countdown','running','paused'].includes(next);
    if (next !== 'running') {
      warn('');
      app.dataset.feedback = 'guide';
      lastBadge = '';
      model?.setState('guide');
    }
    model?.setPaused(next !== 'running');
  }

  function drawAR(scene = prevFrame) {
    if (!scene) return;
    const { frame, meta, tone, fault, angle } = scene;
    const { primaryAngle } = ar.render({ frame, meta, state:tone, exercise:id, faultId:fault?.id, fit });
    const shown = primaryAngle ?? angle;
    setText($('angle-pill'), degrees(shown));
    // 상체 실수일 때 AR은 몸통 기울기를 그린다. HUD는 목표 범위와 같은 관절 각도를 유지한다.
    setText($('angle'), degrees(fault?.id === 'torso' && Number.isFinite(angle) ? angle : shown));
  }

  function draw(scene) {
    prevFrame = scene;
    const { frame, meta, tone, fault, progress, message, phase } = scene;
    drawAR(scene);
    model?.setProgress(demo ? clamp(progress / demoModelPeak, 0, 1) : progress);
    // 화면에서 굽히는 쪽과 같은 쪽 다리를 3D 모델도 굽힌다. 웹캠 화면은 좌우가 뒤집혀 있다.
    if (id === 'side-lunge' && frame) {
      const right = (frame.m?.bent || (meta.side === 'right' ? 'R' : 'L')) === 'R';
      const screenRight = right !== (input === 'webcam');
      model?.setSide(screenRight ? 'R' : 'L');
    }
    if (app.dataset.feedback !== tone) app.dataset.feedback = tone;

    const good = tone === 'good', pct = Math.round(progress * 100);
    const phaseText = fault?.label ?? (good ? '목표 도달' : message ? '자세 확인' : PHASES[phase] ?? PHASES.STANDING);
    $('gauge-track').style.setProperty('--gauge-progress', progress.toFixed(3));
    setText($('gauge-pct'), pct + '%');
    setText($('phase-pill'), phaseText);
    setAttr($('range-meter'), 'aria-valuenow', String(pct));
    setAttr($('range-meter'), 'aria-valuetext', phaseText + ', ' + pct + '%');
    setText($('rep-status-chip'), fault?.label ?? (good ? '목표 도달' : '자세 추적'));
    setText($('coach3d-mode-label'), COACH_MODES[tone]);
    feedbackBar.update({
      state:tone,
      kicker:fault?.label ?? (good ? '목표 동작에 도달했어요' : message ? '자세 확인' : '자세 가이드'),
      cue:message || fault?.cue || (good ? '좋아요. 같은 리듬을 유지하세요.' : goalCue)
    });

    const badge = tone + '|' + (fault?.id ?? '');
    if (studio && badge !== lastBadge) {
      lastBadge = badge;
      model?.setState(tone, fault?.id);
      const { primary, secondary } = studio.getExerciseMuscleBadges(id, tone, fault?.id);
      paintMuscles(primary.map(m => m.label), secondary.map(m => m.label));
    }
  }
  new ResizeObserver(() => drawAR()).observe($('ar'));

  function angleOf(m) {
    if (id === 'good-morning') return m.hipAngle;
    if (id === 'jumping-jack') return m.armMin ?? m.arms;
    return m.bentAngle ?? m.knee ?? m.kneeAngle;
  }
  function record(startSec, endSec, points, side, faultIds, held = false, reason = '') {
    const angles = points.map(p => p.angle);
    const fault = !held && faults.byId[faultIds[0]];
    const status = held ? 'held' : fault ? 'fault' : 'good';
    reps.push({
      index:reps.length + 1, startSec, endSec, targetAngle:ex.targetRange.ideal,
      minAngle:angles.length ? Math.min(...angles) : null, peakAngle:angles.length ? Math.max(...angles) : null,
      status, side:id === 'side-lunge' ? side ?? null : null, faultLabel:fault?.label || null,
      faultIds:held ? [] : faultIds, reason, samples:points
    });
    const count = $('count');
    count.textContent = reps.length;
    count.classList.remove('is-pop');
    void count.offsetWidth;
    count.classList.add('is-pop');
    const dots = $('dots').children;
    const range = Math.floor(reps.length * dots.length / goal);
    if (range) dots[range - 1].className = 'rep-dot ' + status;
    dots[range]?.classList.add('is-current');
  }

  function demoFault(rep) {
    if (!rep?.demo) return null;
    return faults.byId[rep.faultId ?? (id === 'squat' ? 'depth' : '')];
  }
  function demoProgress({ m }) {
    return motionProgress(id, { knee:m.bentAngle ?? m.kneeAngle, hipAngle:m.hipAngle,
      arms:m.armMin, feet:m.feetRatio, depthRatio:id === 'squat'
        ? (m.hipY - rest.hipY) / Math.max(1, m.kneeY - rest.hipY) : undefined }, rest);
  }
  // 실수 회차는 절반쯤 내려갔을 때부터 실수를 보여 주고, 일어선 뒤 곧 가이드로 돌아간다.
  function demoFaultAt(r, time) {
    return r?.demo && time >= r.startT + (r.bottomT - r.startT) * .45 && time <= r.endT + .55 ? demoFault(r) : null;
  }
  function demoFrame() {
    if (state !== 'running') return;
    const time = video.currentTime;
    const index = frameIndexAt(data, time);
    const frame = data.frames[index], m = frame.m;
    // Sample the full source range even if the browser skips a frame.
    while (demoIndex < data.reps.length && time >= data.reps[demoIndex].endT - 0.001) {
      const r = data.reps[demoIndex++], fault = demoFault(r);
      const points = [];
      for (let i = r.startFrame; i <= r.endFrame; i++) {
        const angle = angleOf(data.frames[i].m);
        if (Number.isFinite(angle)) points.push({ t:round((i - r.startFrame) / data.meta.fps), angle });
      }
      record(r.startT, r.endT, points, data.frames[r.bottomFrame].m.bent, fault ? [fault.id] : []);
      if (reps.length >= goal) return finish();
      // This loop passes each rep's endT exactly once, so the cue is spoken once per rep.
      if (fault) speak(fault.cue, true);
    }
    if (demoIndex === data.reps.length || video.ended) {
      demoIndex = 0;
      video.currentTime = 0;
      play();
    } else {
      if (prevFrame?.frame !== frame) {
        const r = data.reps.findLast(r => time >= r.startT);
        const fault = demoFaultAt(r, time);
        const progress = demoProgress(frame);
        const good = r && !r.demo && (progress >= 1 || (time >= r.endT && time < r.endT + .9));
        draw({ frame, meta:data.meta, angle:angleOf(m), progress, fault,
          phase:r && phaseAt(r, time)?.toUpperCase(), tone:fault ? 'fault' : good ? 'good' : 'guide' });
      }
      // 영상은 초당 25–30장이라, 3D는 앞뒤 프레임 사이 값을 매 화면 갱신마다 받아 끊기지 않게 한다.
      // frameIndexAt은 반올림이므로 현재 시각보다 앞선 프레임에서 시작한다.
      const at = frame.t > time ? Math.max(0, index - 1) : index;
      const f0 = data.frames[at], f1 = data.frames[Math.min(at + 1, data.frames.length - 1)];
      const frac = clamp((time - f0.t) / Math.max(.001, f1.t - f0.t), 0, 1);
      const from = demoProgress(f0);
      const interp = from + (demoProgress(f1) - from) * frac;
      model?.setProgress(clamp(interp / demoModelPeak, 0, 1));
    }
    animation = requestAnimationFrame(demoFrame);
  }

  function liveFrame(frame, ts) {
    if (state !== 'running') return;
    const { width, height } = tracker.cameraInfo();
    if (media?.width !== width || media?.height !== height) setMedia(width, height, { mirror:input === 'webcam' });
    // Keep enough samples for the engine's standing calibration on slow GPUs.
    if (upload) {
      const speed = clamp(50 / Math.max(1, tracker.stats.inferMs), .25, 1);
      if (Math.abs(speed - video.playbackRate) > .1) video.playbackRate = speed;
    }
    origin ??= upload ? 0 : ts;
    let measured = frame;
    const o = link?.orient;
    if (frame && o && PhoneLink.perspectiveOn && o.sensor !== false) {
      const a = tilt.update(ts, o.pitch, o.roll);
      measured = rectifyFrame(frame, { pitchDeg:a.pitch, rollDeg:a.roll, f:focalPx(width,height,link.lensKind()), width, height });
    }
    const framing = evaluateFraming(measured, SETUP_CONFIG, !!analyzer.getView());
    if (framing.ok) badSince = null;
    else badSince ??= ts;
    const seen = framing.ok || (analyzer.getView() && ts - badSince <= SETUP_CONFIG.lostGraceMs);
    const a = analyzer.update(seen ? measured : null, ts);
    const m = a.liveMetrics || {}, side = m.side || a.calibration?.side;
    const meta = { width, height, side:side === 'R' ? 'right' : 'left' };
    const shown = displayFrame(frame, width, height, side, input === 'webcam');
    if (!seen || a.phase === 'CALIBRATING') {
      if (!seen) analyzer.abortRep();
      samples = []; feedback = null;
      if (posture === 'ok') posture = 'lost';
      const text = framing.message || a.reason || '잠깐 똑바로 서 주세요.';
      // 세트 도중 몸이 화면을 벗어나면 큰 경고를 띄우고, 하단 바는 다음 행동을 알려 준다.
      const lost = posture === 'lost' && !framing.ok;
      warn(lost ? text : '');
      speak(text);
      draw({ frame:shown, meta, tone:'guide', progress:0,
        message:lost ? '전신이 다시 보이면 횟수를 이어서 셀게요.' : text });
      return;
    }
    if (posture !== 'ok') {
      posture = 'ok';
      warn('');
      speak('준비 완료. ' + ui.start + ' 시작하세요', true);
    }
    const angle = angleOf(m);
    if (Number.isFinite(angle)) samples.push({ ts, angle:round(angle) });
    const rep = a.completedRep;
    if (rep) {
      const points = samples.filter(s => s.ts >= rep.tStart && s.ts <= rep.tEnd)
        .map(s => ({ t:round((s.ts - rep.tStart) / 1000), angle:s.angle }));
      record(round((rep.tStart-origin)/1000), round((rep.tEnd-origin)/1000), points, rep.side,
        rep.faults || [], rep.held, rep.reason);
      feedback = { until:ts + 1600, fault:!rep.held && faults.byId[rep.faults?.[0]], held:rep.held, message:screenCue(rep).text };
      if (reps.length >= goal) return finish();
      const spoken = selectCue(rep, cueState);
      if (spoken) speak(spoken.text, true);
    }
    if (rep || a.discarded || a.phase === 'STANDING') samples = samples.slice(-3);
    if (ts > feedback?.until) feedback = null;
    const progress = motionProgress(id, m, a.calibration);
    const good = !feedback?.held && !a.held && (feedback || progress >= 1);
    draw({ frame:shown, meta, angle, progress, phase:a.phase, fault:feedback?.fault || null, message:feedback?.message,
      tone:feedback?.fault ? 'fault' : good ? 'good' : 'guide' });
  }

  function snapshot() {
    const heldReps = reps.filter(r => r.status === 'held').length;
    const faultReps = reps.filter(r => r.status === 'fault').length;
    const totals = faults.order.map(key => ({
      id:key, label:faults.byId[key].label, count:reps.filter(r => r.faultIds.includes(key)).length
    })).filter(f => f.count).sort((a,b) => b.count - a.count);
    const top = faults.byId[totals[0]?.id];
    const cue = top?.cue || (heldReps || !reps.length ? ex.setupCues[0] : ex.setupCues[1]);
    const summary = !demo && summarize(analyzer.getReps(), analyzer.config);
    return {
      sessionId, exercise:id, exerciseName:ex.name, mode, input, view:ex.view, endedAt:new Date().toISOString(),
      totalReps:reps.length, goodReps:reps.length - faultReps - heldReps, faultReps, heldReps,
      avgScore:Number.isFinite(summary?.avgScore) ? Math.round(summary.avgScore) : undefined,
      faults:totals, reps, repSides:id === 'side-lunge' ? reps.map(r => r.side) : undefined,
      nextTask:{ exercise:id, title:top?.label || ex.metricLabel, cue }
    };
  }

  function halt() {
    clearTimeout(timer);
    cancelAnimationFrame(animation);
    video.pause();
  }
  function release() {
    tracker?.stop();
    tracker?.landmarker?.close();
    tracker = null;
  }
  async function finish() {
    if (!['running','paused','countdown','error'].includes(state)) return;
    token++;
    halt();
    stopSpeech();
    transition('complete');
    const session = snapshot();
    release();
    $('result-title').textContent = ex.name + ' · ' + session.totalReps + '회 완료';
    $('result').textContent = [
      '잘한 회차 ' + session.goodReps + '회', '실수 ' + session.faultReps + '회', '판정 보류 ' + session.heldReps + '회',
      ...session.faults.map(f => f.label + ' ' + f.count + '회')
    ].join(' · ');
    $('report-link').hidden = false;
    $('report-link').removeAttribute('href');
    $('report-link').textContent = '기록 저장 중';
    $('again').disabled = true;
    complete.showModal();
    try {
      await storeReady;
      const saved = await saveWorkoutSession(session);
      $('report-link').href = reportUrl(saved.sessionId);
      $('report-link').textContent = '세트 리포트 보기';
      $('report-link').focus();
    } catch {
      $('report-link').hidden = true;
      $('result').textContent += ' · 기록 저장에 실패했어요.';
      $('again').disabled = false;
      $('again').focus();
    } finally { $('again').disabled = false; }
  }

  function fail(message) {
    if (state === 'complete' || disposed) return;
    token++;
    halt();
    stopSpeech();
    release();
    if (dialog.open) dialog.close();
    transition('error', '입력을 확인해 주세요', message);
  }
  function play() {
    video.play().catch(() => {
      if (state === 'running' && video.paused) {
        halt();
        transition('paused', '재생이 멈췄어요', '이어서 하기를 눌러 주세요.');
      }
    });
  }
  function resume() {
    if (countdown) {
      transition('countdown', String(countdown));
      speak(String(countdown), true);
      timer = setTimeout(() => { countdown--; resume(); }, 1000);
      return;
    }
    transition('running');
    play();
    if (demo) animation = requestAnimationFrame(demoFrame);
    else tracker.start();
  }
  function begin() {
    countdown = 3;
    resume();
    $('pause').focus({ preventScroll:true });
  }
  function pause() {
    if (!['running','countdown'].includes(state)) return;
    halt();
    stopSpeech();
    if (!demo && !upload) { analyzer.abortRep(); samples = []; feedback = badSince = null; }
    transition('paused');
  }
  function calibrate() {
    samples = []; feedback = badSince = null;
    posture = 'new';
    analyzer.recalibrate();
    tilt.reset();
    if (demo) {
      video.currentTime = data.reps[demoIndex]?.startT ?? 0;
      prevFrame = null;
    }
    ar.clear();
    begin();
  }
  function confirmAction(destination) {
    const paused = state === 'paused';
    pause();
    transition('dialog');
    $('confirm-title').textContent = destination ? '세트를 나갈까요?' : '자세를 다시 보정할까요?';
    $('question').textContent = destination ? '지금 나가면 진행 중인 세트는 저장되지 않아요.'
      : demo ? '완료한 횟수를 유지하고 현재 회차부터 다시 재생해요.'
        : '완료한 횟수를 유지해요. ' + stance;
    $('accept').textContent = destination ? '나가기' : '다시 보정';
    $('cancel').textContent = destination ? '계속하기' : '취소';
    $('accept').className = destination ? 'btn-ghost' : 'btn-primary';
    $('cancel').className = destination ? 'btn-primary' : 'btn-secondary';
    function settle(accept) {
      if (state !== 'dialog') return;
      if (accept && destination) {
        transition('paused');
        location.assign(destination);
      } else if (accept) calibrate();
      else if (paused) transition('paused');
      else resume();
    }
    async function dismiss(accept) {
      if (state !== 'dialog' || dialog.hasAttribute('data-closing')) return;
      await closeTopLayer(dialog);
      settle(accept);
    }
    $('cancel').onclick = () => dismiss(false);
    $('accept').onclick = () => dismiss(true);
    dialog.oncancel = e => { e.preventDefault(); dismiss(false); };
    // Esc를 연달아 누르면 브라우저가 cancel 없이 닫을 수 있어 close도 같은 길로 보낸다.
    dialog.onclose = () => settle(false);
    dialog.showModal();
  }

  function ready() {
    transition('ready', ex.name + ' ' + goal + '회', demo ? goalCue : stance);
    if (auto && (!upload || file)) start();
  }
  async function prepareDemo() {
    const response = await fetch(clip.json);
    if (!response.ok) throw new Error();
    data = await response.json();
    if (!data.reps?.length || !data.meta?.fps || data.frames?.length !== data.meta.frames ||
        data.meta.video !== clip.mp4.split('/').pop()) throw new Error();
    setMedia(data.meta.width, data.meta.height, { cover:true, side:data.meta.side });
    const m = data.frames[data.meta.standFrame ?? 0].m;
    rest = { knee:m.bentAngle ?? m.kneeAngle, hipAngle:m.hipAngle, hipY:m.hipY, arms:m.armMin, feet:m.feetRatio };
    const normalPeaks = data.reps.filter(r => !r.demo).map(r => {
      let peak = 0;
      for (let i = r.startFrame; i <= r.endFrame; i++) peak = Math.max(peak, demoProgress(data.frames[i]));
      return peak;
    }).filter(p => p > 0);
    demoModelPeak = normalPeaks.length ? clamp(Math.min(...normalPeaks), 0.75, 1) : 1;
    // 세로 시연은 가로로 잘린 참고 사진 대신 영상의 첫 프레임을 보여 준다.
    if (ex.orientation !== 'portrait') video.poster = ex.referenceImg;
    video.onerror = () => fail('시연 영상을 열 수 없어요. 연결을 확인해 주세요.');
    video.onloadeddata = () => {
      setMedia(video.videoWidth || data.meta.width, video.videoHeight || data.meta.height, { cover:true, side:data.meta.side });
      if (state === 'loading') ready();
    };
    video.src = clip.mp4;
  }
  function connectPhone() {
    const wait = () => {
      if (disposed || state === 'complete') return;
      transition('waiting','휴대폰 연결을 기다리고 있어요','휴대폰에서 방 번호 ' + link.room.toUpperCase() + '을 입력해 주세요.');
    };
    link = new PhoneLink({
      onRoom:wait,
      onStream() {
        if (['waiting','error'].includes(state)) ready();
      },
      onEnd() { fail('휴대폰 연결이 끊겼어요. 같은 번호로 다시 연결해 주세요.'); },
      onStatus(s) { if (s === 'error') fail('휴대폰과 네트워크 연결을 확인해 주세요.'); }
    });
    wait();
    link.start();
    phoneTimer = setInterval(() => link.send({ type:'state', page:'run', step:state, reps:reps.length }), 2000);
  }
  async function start() {
    if (demo) {
      if (state === 'error') return location.reload();
      video.currentTime = 0;
      return begin();
    }
    if (upload && !file) return $('file').click();
    if (phone && !link?.stream) {
      if (link?.status === 'error') return location.reload();
      transition('waiting','휴대폰 연결을 기다리고 있어요','연결 번호 ' + link.room);
      return;
    }
    const run = ++token;
    transition('loading','입력을 준비하고 있어요');
    const current = tracker = new PoseTracker({
      onFrame:liveFrame,
      onStatus(message) {
        if (state === 'loading') $('hint').textContent = message;
        if (message.startsWith('프레임 처리 오류')) fail('자세를 읽지 못했어요. 입력을 다시 연결해 주세요.');
      }
    });
    try {
      if (upload) {
        await current.useFile(video, file);
        video.playbackRate = .25;
        video.onerror = () => { file = null; fail('영상을 읽을 수 없어요. 다른 파일을 선택해 주세요.'); };
      } else if (phone) {
        await current.useStream(video, link.stream, {
          display:$('rotated'), getRotation:() => link.rotation(),
          onRotate:() => { analyzer.recalibrate(); samples = []; tilt.reset(); }
        });
      } else {
        if (!navigator.mediaDevices?.getUserMedia) return fail('카메라를 사용할 수 없어요. HTTPS 또는 localhost에서 열어 주세요.');
        await current.useWebcam(video);
        current.stream.getVideoTracks()[0]?.addEventListener('ended', () => {
          if (run === token) fail('카메라 연결이 끊겼어요. 연결을 확인해 주세요.');
        }, { once:true });
      }
      if (token !== run) return current.stop();
      await current.init();
      if (token !== run) { current.landmarker?.close(); return; }
      const info = current.cameraInfo();
      if (info) setMedia(info.width, info.height, { mirror:input === 'webcam' });
      begin();
    } catch (e) {
      if (run !== token) return;
      if (upload) file = null;
      fail(['NotAllowedError','SecurityError','NotFoundError','NotReadableError','OverconstrainedError'].includes(e.name)
        ? describeMediaError(e) : '영상 또는 자세 분석 모델을 열지 못했어요. 입력과 네트워크를 확인해 주세요.');
    }
  }

  $('file').onchange = async event => {
    const picked = event.target.files[0];
    event.target.value = '';
    if (!picked) return;
    if (upload) {
      file = picked;
      return start();
    }
    // 카메라·휴대폰 화면에서 고른 영상은 업로드 분석 화면으로 넘긴다.
    transition('loading','영상을 준비하고 있어요');
    if (!await savePendingVideo(picked)) return fail('영상 파일을 넘기지 못했어요. 세트 준비에서 다시 선택해 주세요.');
    const url = new URL(coachUrl(id, 'upload', { input:'file', reps:goal, autostart:true }), location.href);
    if (params.get('task')) url.searchParams.set('task', params.get('task'));
    location.assign(url);
  };
  $('welcome-file').onclick = () => $('file').click();
  $('start').onclick = start;
  $('pause').onclick = () => state === 'paused' ? resume() : pause();
  $('finish').onclick = finish;
  $('recalibrate').onclick = () => confirmAction();
  $('rotate-phone').onclick = () => link?.rotateManual();
  $('persp-toggle').onclick = () => {
    PhoneLink.perspectiveOn = !PhoneLink.perspectiveOn;
    $('persp-toggle').setAttribute('aria-checked', String(PhoneLink.perspectiveOn));
    tilt.reset();
  };
  $('voice-toggle').onclick = () => {
    voiceOn = !voiceOn;
    $('voice-toggle').setAttribute('aria-checked', String(voiceOn));
    if (!voiceOn) stopSpeech();
  };
  $('reference-toggle').onclick = $('menu-reference').onclick = () => {
    const open = $('reference-window').hidden;
    $('reference-window').hidden = !open;
    $('reference-toggle').setAttribute('aria-checked', String(open));
    $('menu-reference').textContent = open ? '기준 동작 숨기기' : '기준 동작 보기';
  };
  $('again').onclick = async () => {
    if (state !== 'complete' || complete.hasAttribute('data-closing')) return;
    await closeTopLayer(complete);
    if (state !== 'complete') return;
    setNo++;
    resetSet();
    start();
  };
  complete.oncancel = e => e.preventDefault();
  if (upload) video.onended = () => { if (state === 'running') finish(); };
  document.addEventListener('click', e => {
    const a = e.target.closest('#baro-header-host a, #setup, #panel-setup');
    if (!a || !['running','countdown','paused'].includes(state)) return;
    e.preventDefault();
    confirmAction(a.href);
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    pause();
    stopSpeech();
  });
  window.addEventListener('pagehide', () => {
    disposed = true;
    token++;
    halt();
    stopSpeech();
    release();
    moreMenu.destroy();
    feedbackBar.destroy();
    clearInterval(phoneTimer);
    link?.destroy();
    model?.dispose();
  });
  window.addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
  window.__coachDebug = {
    get state() { return state; }, get reps() { return reps; }, get scene() { return prevFrame; },
    get media() { return media && { ...media, fit }; }, get voiceOn() { return voiceOn; },
    get model3d() { return model?.getDebugState?.() ?? null; }
  };
  resetSet();
  if (demo) prepareDemo().catch(() => fail('시연 좌표를 읽지 못했어요. 다시 불러와 주세요.'));
  else if (phone) connectPhone();
  else if (upload) loadPendingVideo().then(async pending => {
    file = pending?.blob;
    if (file) await clearPendingVideo();
    ready();
  });
  else ready();
}

function round(n) { return Math.round(n * 1000) / 1000; }

// 유리 카드 위를 따라다니는 반사광. 동작 줄이기·터치 환경에서는 켜지 않는다.
function initSpecular() {
  if (!matchMedia('(prefers-reduced-motion: no-preference) and (hover: hover)').matches) return;
  for (const card of document.querySelectorAll('[data-specular]')) {
    card.addEventListener('pointermove', event => {
      const box = card.getBoundingClientRect();
      card.style.setProperty('--mx', Math.round(event.clientX - box.left) + 'px');
      card.style.setProperty('--my', Math.round(event.clientY - box.top) + 'px');
    }, { passive:true });
  }
}

// The invoker opens the popover and focusgroup moves between items natively.
// Script adds only what they leave out, plus fallbacks for browsers without them.
function initMenu(trigger, menu) {
  const group = menu.querySelector('[focusgroup]');
  const nativeArrows = 'focusGroup' in HTMLElement.prototype;
  const invokers = 'commandForElement' in HTMLButtonElement.prototype;
  const items = () => [...group.querySelectorAll('button, a')].filter(item => !item.hidden && !item.disabled);
  const isOpen = () => { try { return menu.matches(':popover-open'); } catch { return menu.classList.contains(':popover-open'); } };
  const close = () => { if (isOpen()) menu.hidePopover?.(); };
  let enterOnOpen = false, openAtPress = false, lastKey = '', closeTimer;

  if (!Object.hasOwn(HTMLElement.prototype, 'popover')) {
    import('https://unpkg.com/@oddbird/popover-polyfill@latest/dist/popover.min.js').catch(() => {});
  }
  if (!nativeArrows) {
    group.setAttribute('role', 'menu');
    for (const item of group.querySelectorAll('button:not([role]), a:not([role])')) item.setAttribute('role', 'menuitem');
  }
  if (!invokers) {
    // togglePopover() sets no implicit anchor, so name one.
    trigger.style.setProperty('anchor-name', '--coach-more');
    menu.style.setProperty('position-anchor', '--coach-more');
    trigger.addEventListener('pointerdown', () => { openAtPress = isOpen(); });
  }
  trigger.addEventListener('click', event => {
    enterOnOpen = event.detail === 0; // a keyboard click enters the menu, a pointer click does not
    if (invokers) return;
    // Light dismiss already closes a menu that was open when the pointer went down.
    if (openAtPress) close();
    else menu.togglePopover();
    openAtPress = false;
  });
  trigger.addEventListener('keydown', event => {
    if (event.key !== 'ArrowDown') return;
    event.preventDefault();
    if (isOpen()) items()[0]?.focus({ preventScroll:true });
    else trigger.click();
  });

  // Same placement as the CSS: below the trigger, flipped above when it does not fit.
  function place() {
    const gap = 6, edge = 8, t = trigger.getBoundingClientRect();
    const w = menu.offsetWidth, h = menu.offsetHeight;
    const below = t.bottom + gap, above = t.top - gap - h;
    const top = below + h <= innerHeight - edge || above < edge ? below : above;
    menu.style.left = Math.max(edge, Math.min(t.left, innerWidth - w - edge)) + 'px';
    menu.style.top = Math.max(edge, Math.min(top, innerHeight - h - edge)) + 'px';
  }
  menu.addEventListener('beforetoggle', event => {
    if (event.newState === 'open' && !CSS.supports('position-area', 'block-end')) place();
  });
  menu.addEventListener('toggle', event => {
    const open = event.newState === 'open';
    trigger.setAttribute('aria-expanded', String(open));
    clearTimeout(closeTimer);
    if (!open) {
      if (menu.contains(document.activeElement)) trigger.focus({ preventScroll:true });
      return;
    }
    if (!CSS.supports('position-area', 'block-end')) place();
    (enterOnOpen && items()[0] || trigger).focus({ preventScroll:true });
    enterOnOpen = false;
  });

  group.addEventListener('keydown', event => {
    lastKey = event.key;
    if (event.key === 'Tab') return close(); // focus returns to the trigger, then Tab moves on from there
    if (event.key === ' ' && event.target.closest('a')) {
      event.preventDefault();
      return event.target.closest('a').click();
    }
    const list = items(), at = list.indexOf(document.activeElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? list.length - 1
      : nativeArrows || at < 0 ? null
        : event.key === 'ArrowDown' ? (at + 1) % list.length
          : event.key === 'ArrowUp' ? (at + list.length - 1) % list.length : null;
    if (next === null || !list.length) return;
    event.preventDefault();
    list[next].focus({ preventScroll:true });
  });
  group.addEventListener('pointerdown', () => { lastKey = ''; });
  group.addEventListener('pointermove', event => {
    const item = event.pointerType === 'mouse' && event.target.closest('button, a');
    if (item && !item.disabled && item !== document.activeElement) item.focus({ preventScroll:true });
  });
  // Capture: the menu closes before a command opens a dialog or leaves the page.
  group.addEventListener('click', event => {
    const item = event.target.closest('button, a');
    if (!item) return;
    if (!item.hasAttribute('aria-checked')) return close();
    clearTimeout(closeTimer);
    if (lastKey !== ' ') closeTimer = setTimeout(close, 300); // leave the new check mark visible for a moment
  }, true);
  const onFocusIn = event => {
    if (isOpen() && !menu.contains(event.target) && event.target !== trigger) close();
  };
  document.addEventListener('focusin', onFocusIn);
  window.addEventListener('resize', close);
  return { close, destroy() { clearTimeout(closeTimer); document.removeEventListener('focusin', onFocusIn); window.removeEventListener('resize', close); } };
}

// Dialog exits need `overlay` and discrete `display` transitions. Elsewhere, run the exit first and close after it.
let displayTransition;
function canTransitionDisplay() {
  if (displayTransition !== undefined) return displayTransition;
  if (!CSS.supports('transition-behavior', 'allow-discrete')) return displayTransition = false;
  const probe = document.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  document.body.append(probe);
  getComputedStyle(probe).display;
  probe.style.display = 'none';
  displayTransition = getComputedStyle(probe).display === 'block';
  probe.remove();
  return displayTransition;
}
function supportsTopLayerExit() {
  return CSS.supports('overlay', 'auto') && canTransitionDisplay();
}
async function closeTopLayer(element) {
  if (!supportsTopLayerExit()) {
    element.setAttribute('data-closing', '');
    const animations = element.getAnimations({ subtree:true });
    if (animations.length) await Promise.race([
      Promise.allSettled(animations.map(a => a.finished)),
      new Promise(resolve => setTimeout(resolve, 1000))
    ]);
    element.removeAttribute('data-closing');
  }
  if (element.open) element.close();
}
