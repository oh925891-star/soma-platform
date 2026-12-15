import { getExercise, setupUrl, reportUrl } from './exercises.js';
import { initStore, getWorkoutSession, getWorkoutSessions, formatRelativeDateLabel } from './store.js';
import { renderShell, setFooterAttribution } from './shell.js';

const $ = id => document.getElementById(id);
const qs = selector => document.querySelector(selector);
const params = new URLSearchParams(location.search);
const isSeed = s => s.isSeed || s.sessionId.startsWith('seed-');
const sideName = side => ({ L:'왼쪽', R:'오른쪽' })[side] || '미확인';
const angle = n => Number.isFinite(n) ? Math.round(n) + '°' : '—';
const reasons = { good:'잘한 회차', fault:'실수', held:'판정 보류' };

await initStore();
const sessions = getWorkoutSessions();
const session = getWorkoutSession(params.get('sessionId'))
  ?? sessions.find(s => s.exercise === params.get('exercise'))
  ?? sessions[0];
const ex = getExercise(session?.exercise);
renderShell({ activeNav:'workout', pageTitle:(ex ? ex.name + ' ' : '') + '운동 리포트 · SOMA.', attribution:ex?.attribution });
const latest = sessions.find(s => !isSeed(s));
if (latest && latest !== session) {
  $('latest').hidden = false;
  $('latest').href = reportUrl(latest.sessionId);
}
for (const id of ['squat','side-lunge','good-morning','jumping-jack']) {
  const seed = sessions.find(s => isSeed(s) && s.exercise === id);
  if (!seed) continue;
  const a = document.createElement('a');
  a.href = reportUrl(seed.sessionId);
  a.textContent = getExercise(id).name;
  if (isSeed(session) && session.exercise === id) a.setAttribute('aria-current','page');
  $('examples').append(a);
}
if (!$('examples').querySelector('a')) $('examples').hidden = true;
if (!ex) $('empty').hidden = false;
else render();

function render() {
  setFooterAttribution(ex.attribution);
  qs('.overview').hidden = false;
  $('origin').textContent = isSeed(session) ? '예시 리포트' : session === latest ? '내 최신 세트' : '내 운동 리포트';
  $('exercise').textContent = ex.name;
  const reps = Array.isArray(session.reps) ? session.reps : [];
  const date = new Date(session.endedAt);
  const time = Number.isFinite(date.getTime()) ? date.toLocaleTimeString('ko-KR', {
    hour:'2-digit', minute:'2-digit', hourCycle:'h23'
  }) : '';
  const demo = session.mode === 'demo';
  const mode = demo ? '시연 영상' : session.mode === 'upload' || session.input === 'file'
    ? '업로드 영상' : session.input === 'phone' ? '휴대폰 카메라' : '내 카메라';
  $('meta').textContent = [formatRelativeDateLabel(session.endedAt),time,mode,session.view || ex.view].filter(Boolean).join(' · ');
  const count = status => reps.filter(r => r.status === status).length;
  $('total').textContent = (session.totalReps ?? reps.length) + '회';
  for (const key of ['good','fault','held']) {
    const n = session[key + 'Reps'] ?? count(key);
    $(key).textContent = n + '회';
    if (n) $(key).classList.add(key);
  }
  const rows = reps.map((r,i) => ({
    ...r, side:r.side ?? session.repSides?.[i], targetAngle:r.targetAngle ?? ex.targetRange.ideal,
    samples:(r.samples || []).filter(s => Number.isFinite(s.t) && Number.isFinite(s.angle))
  }));
  if (ex.id === 'side-lunge') {
    $('sides-row').hidden = false;
    $('sides').textContent = (rows.length ? rows.map(r => r.side) : session.repSides || [])
      .map((side,i) => (i+1) + '회 ' + sideName(side)).join(' · ') || '기록 없음';
  }
  const faults = [...(session.faults || [])].sort((a,b) => b.count - a.count);
  $('faults').textContent = faults.slice(0,3).map(f => f.label + ' ' + f.count + '회').join(' · ') || '없음';
  const task = session.nextTask;
  const cue = task?.exercise && task.exercise !== ex.id ? '' : task?.cue || '';
  $('task').textContent = cue || ex.setupCues[1];
  $('prepare').href = setupUrl(session.exercise, cue);

  const video = $('replay');
  const chart = $('chart'), strip = $('strip');
  const joint = ex.id === 'jumping-jack' ? '팔 올림' : ex.id === 'good-morning' ? '고관절' : '무릎';
  let selected = 0, segment, raf, cursor, xStart, xSpan, sourceReps;
  function noVideo(title) {
    video.pause();
    video.hidden = true;
    if (title) $('media-title').textContent = title;
    $('reference').src = ex.referenceImg;
    $('reference').alt = ex.name + ' 기준 자세';
    qs('.no-media').hidden = false;
  }
  if (demo && rows.length) {
    video.hidden = false;
    video.poster = ex.referenceImg;
    video.setAttribute('aria-label',ex.name + ' 시연 영상');
    video.onerror = () => noVideo('시연 영상을 불러올 수 없어요');
    video.onloadedmetadata = async () => {
      // Legacy example timings can extend beyond the two-rep lunge clip.
      // Resolve only those examples against the same exercise and leg.
      if (isSeed(session) && rows.some(r => r.endSec > video.duration + .05)) {
        try {
          const data = await fetch(ex.clipJson).then(r => r.json());
          if (data.meta.video !== ex.clipMp4.split('/').pop()) throw new Error();
          sourceReps = data.reps.map(r => ({
            startSec:r.startT, endSec:r.endT, side:data.frames[r.bottomFrame].m.bent
          }));
          $('meta').textContent += ' · 방향별 예시 재생';
        } catch { return noVideo('시연 구간을 확인할 수 없어요'); }
      }
      replay();
    };
    video.onplay = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(sync); };
    video.onpause = () => { cancelAnimationFrame(raf); moveCursor(); };
    video.onseeked = moveCursor;
    video.onended = () => { if (segment && !video.hidden) replay(); };
    video.src = ex.clipMp4;
  } else noVideo(demo ? '완료한 회차가 없어요' : '');

  qs('.timeline').hidden = false;
  $('metric').textContent = '회차별 ' + joint + ' 각도';
  if (!rows.length) {
    $('detail').textContent = '저장된 회차별 측정값이 없어요.';
    qs('.plot').hidden = true;
    return;
  }
  $('series').style.minWidth = (56 + rows.length * 64) + 'px';
  rows.forEach((r,i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = r.status;
    button.textContent = (i+1) + '회';
    button.setAttribute('aria-label', button.textContent + ', ' + (r.faultLabel || reasons[r.status] || '기록 없음'));
    button.onclick = () => choose(i, true);
    strip.append(button);
  });
  strip.onkeydown = e => {
    const next = { ArrowLeft:selected-1, ArrowRight:selected+1, Home:0, End:rows.length-1 }[e.key];
    if (!Number.isInteger(next)) return;
    e.preventDefault();
    choose(Math.min(rows.length-1,Math.max(0,next)), true);
  };
  chart.onclick = e => {
    const i = e.target.dataset.rep;
    if (i != null) choose(Number(i), true);
  };
  new ResizeObserver(plot).observe(chart);
  choose(0, false);

  function choose(i, interact) {
    selected = i;
    const r = rows[i];
    const part = ex.id === 'side-lunge' ? sideName(r.side) : '';
    const reason = r.status === 'held' ? '판정 보류' + (r.reason ? ' · ' + r.reason : '')
      : r.faultLabel || reasons[r.status] || '판정 없음';
    $('target').textContent = '목표 ' + angle(r.targetAngle);
    $('detail').textContent = [(i+1) + '회',part,'최소 ' + angle(r.minAngle),'최대 ' + angle(r.peakAngle),reason].filter(Boolean).join(' · ');
    $('detail').className = 'tabular ' + r.status;
    Array.from(strip.children).forEach((button,k) => {
      button.setAttribute('aria-pressed',String(k === i));
      button.tabIndex = k === i ? 0 : -1;
    });
    if (interact) {
      const button = strip.children[i];
      button.focus({ preventScroll:true });
      const panel = qs('.plot');
      const bounds = button.getBoundingClientRect(), viewport = panel.getBoundingClientRect();
      if (bounds.left < viewport.left || bounds.right > viewport.right) {
        panel.scrollLeft += bounds.left - viewport.left - (viewport.width - bounds.width)/2;
      }
      if (demo && video.readyState >= 1 && !video.hidden) replay();
    }
    plot();
  }

  function replay() {
    const r = rows[selected];
    segment = sourceReps ? sourceReps.find(s => s.side === r.side) : r;
    if (!segment || !(segment.startSec >= 0 && segment.startSec < video.duration && segment.endSec > segment.startSec)) {
      segment = null;
      video.pause();
      return;
    }
    video.currentTime = segment.startSec;
    video.play().catch(() => { /* Native controls allow manual play when autoplay is restricted. */ });
    moveCursor();
  }
  function sync() {
    if (video.paused || !segment) return;
    if (!video.seeking && (video.currentTime >= segment.endSec || video.currentTime < segment.startSec - .04)) {
      video.currentTime = segment.startSec;
    }
    moveCursor();
    raf = requestAnimationFrame(sync);
  }
  function moveCursor() {
    if (!cursor || !segment || video.hidden) return;
    const p = (video.currentTime - segment.startSec) / (segment.endSec - segment.startSec);
    const x = xStart + xSpan * Math.min(1, Math.max(0,p));
    cursor.setAttribute('x1',x);
    cursor.setAttribute('x2',x);
  }

  // Piecewise cubic interpolation through the measured samples. The slope
  // at each reversal is zero to avoid inventing extrema between readings.
  function trace(points) {
    const slope = (a,b) => (b[1]-a[1]) / (b[0]-a[0] || 1);
    const tangents = points.map((point,i) => {
      if (!i || i === points.length-1) return 0;
      const a = slope(points[i-1],point), b = slope(point,points[i+1]);
      return a*b > 0 ? 2*a*b/(a+b) : 0;
    });
    let path = 'M' + points[0].join(',');
    for (let i=1; i<points.length; i++) {
      const [x,y] = points[i-1], [u,v] = points[i], d = (u-x)/3;
      path += ' C' + [x+d,y+d*tangents[i-1],u-d,v-d*tangents[i],u,v].map(n => n.toFixed(2)).join(' ');
    }
    return path;
  }

  function plot() {
    const w = chart.clientWidth, left = 48, right = w-8, top = 14, bottom = 118;
    if (right <= left) return;
    cursor = null;
    chart.replaceChildren();
    const width = (right-left) / rows.length;
    const y = a => bottom - Math.min(180,Math.max(0,a)) / 180 * (bottom-top);
    const target = rows[selected].targetAngle;
    const append = (tag,attrs) => {
      const el = document.createElementNS('http://www.w3.org/2000/svg',tag);
      for (const [name,value] of Object.entries(attrs)) el.setAttribute(name,value);
      chart.append(el);
      return el;
    };
    for (const a of [0,60,120,180]) {
      append('line',{ class:'grid', x1:left, x2:right, y1:y(a), y2:y(a) });
      append('text',{ x:left-10, y:y(a)+4, 'text-anchor':'end' }).textContent = angle(a);
    }
    append('line',{ class:'target', x1:left, x2:right, y1:y(target), y2:y(target) });
    rows.forEach((r,i) => {
      const start = left + i*width, x0 = start + 8, span = width-16;
      const duration = Math.max(.001,r.endSec-r.startSec || r.samples.at(-1)?.t || 0);
      const points = r.samples.map(s => [x0 + span*Math.min(1,Math.max(0,s.t/duration)), y(s.angle)]);
      const active = i === selected;
      if (points.length) {
        const d = trace(points);
        if (active) append('path',{ d:d+' V'+bottom+' H'+points[0][0]+' Z', fill:'#2E6BF0', opacity:'.12' });
        append('path',{ d, class:active ? 'trace selected' : 'trace' });
        const peak = points.reduce((a,b) => (ex.id === 'jumping-jack' ? b[1]<a[1] : b[1]>a[1]) ? b : a);
        if (r.status === 'fault' || active || points.length === 1) {
          append('circle',{ cx:peak[0], cy:peak[1], r:4.5, fill:r.status === 'fault' ? '#E5484D' : '#1B52C9' });
        }
        if (active) {
          xStart = x0; xSpan = span;
          cursor = append('line',{ class:'cursor', x1:peak[0], x2:peak[0], y1:top, y2:bottom });
        }
      } else {
        append('text',{ x:start+width/2, y:68, 'text-anchor':'middle' }).textContent = '미측정';
      }
      append('rect',{ class:'hit', x:start, y:0, width, height:132, 'data-rep':i });
    });
    moveCursor();
  }
}
