// phone-link.js — 노트북 쪽 휴대폰 연결. 약속은 phone-protocol.js(원본)를 따른다.
// 노트북이 방 번호로 PeerJS 에 등록하고, 휴대폰이 데이터 연결과 영상 통화를 걸어 오면 받는다.
//   const link = new PhoneLink({ onStream(stream), onMessage(msg), onStatus(status, info), onEnd() });
//   link.start();            // PeerJS 를 불러와 등록한다(되돌아오는 것은 없다. 상태는 onStatus 로 온다)
//   link.room                // 방 번호 6자리(글자로 보여 줄 것)
//   link.rotation()          // 받은 영상을 반시계로 몇 도 돌려야 하나(0|90|180|270)
//   link.rotateManual()      // 센서가 틀릴 때 90° 더. localStorage 에 기억
//   link.resetOffset()       // 수동 돌리기 값을 0 으로(연결을 다시 할 때)
//   link.unavailable         // 방 번호 등록이 연달아 막힌 횟수(다른 창이 같은 번호를 씀). UNAVAILABLE_LIMIT 에 닿으면 autoRenew 일 때 새 방 번호로 바꾼다
//   link.renewRoom(reason)   // 새 방 번호로 바꿔 다시 등록한다. onRoom(room, reason) 이 불린다(QR·번호를 다시 그릴 것)
//   restartLink(link, { newRoom })  // 확실한 "연결 다시 하기": 폰에 reset 을 보내고 이 연결을 닫은 뒤 같은 옵션으로 새 PhoneLink 를 만들어 start() 한다(Promise<PhoneLink>)
//   link.send(msg)           // 휴대폰으로 JSON 메시지
//   link.renderQr(svgEl)     // phoneUrl(room) QR 을 svg 에 그린다(Promise<boolean>)
//   link.destroy()
// status: 'starting' | 'waiting'(등록됨, 휴대폰 기다림) | 'linking'(휴대폰이 걸었고 영상 기다림) | 'connected' | 'lost'(연결됐다가 끊김) | 'error'
import {
  ROOM_KEY, RETRY_MS, PEERJS_URL, QR_URL, PEER_OPTIONS,
  makeRoomId, normalizeRoomId, hostPeerId, phoneUrl, getPeerCtor, rotationNeeded, ROOM_LEN, UNAVAILABLE_LIMIT,
} from './phone-protocol.js';

const OFFSET_KEY = 'kfc.phoneRotOffset';
const PERSP_KEY = 'kfc.phonePerspective';
const SILENCE_MS = 8000; // orient 는 초당 5번 온다. 이만큼 아무 소식이 없으면 끊긴 것으로 본다

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* 저장 못 해도 동작은 한다 */ } },
  remove(k) { try { localStorage.removeItem(k); } catch { /* 지우지 못해도 동작은 한다 */ } },
};

const scripts = new Map();
function loadScript(url) {
  if (!scripts.has(url)) {
    scripts.set(url, new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = url; s.async = true;
      s.onload = () => resolve();
      s.onerror = () => { scripts.delete(url); reject(new Error('스크립트를 불러오지 못했어요: ' + url)); };
      document.head.appendChild(s);
    }));
  }
  return scripts.get(url);
}

export class PhoneLink {
  constructor({ onStream = () => {}, onMessage = () => {}, onStatus = () => {}, onEnd = () => {}, onRoom = () => {}, autoRenew = true, room } = {}) {
    this._opts = { onStream, onMessage, onStatus, onEnd, onRoom, autoRenew }; // restartLink 가 같은 옵션으로 새로 만든다
    this.onStream = onStream; this.onMessage = onMessage; this.onStatus = onStatus; this.onEnd = onEnd; this.onRoom = onRoom; this.autoRenew = autoRenew;
    this.unavailable = 0;
    const saved = normalizeRoomId(store.get(ROOM_KEY));
    this.room = normalizeRoomId(room) || (saved.length === ROOM_LEN ? saved : makeRoomId());
    store.set(ROOM_KEY, this.room);
    this.url = phoneUrl(this.room);
    this.offset = Number(store.get(OFFSET_KEY)) || 0;
    this.orient = null;   // 마지막 orient 메시지
    this.hello = null;    // 마지막 hello 메시지(렌즈·트랙 크기)
    this.stream = null;
    this.status = 'starting';
    this.peer = null; this.conn = null; this.call = null;
    this._everConnected = false; this._lastMsgAt = 0; this._destroyed = false;
    this._timers = new Set();
    this._silence = setInterval(() => this._checkSilence(), 1000);
    this._onHide = () => this.destroy();
    addEventListener('pagehide', this._onHide);
  }

  _after(ms, fn) {
    const t = setTimeout(() => { this._timers.delete(t); if (!this._destroyed) fn(); }, ms);
    this._timers.add(t);
  }

  _set(status, info) {
    if (this._destroyed || (status === this.status && info === undefined)) return;
    const changed = status !== this.status;
    this.status = status;
    if (changed || info !== undefined) this.onStatus(status, info);
  }

  async start() {
    if (this._destroyed) return;
    try {
      if (!getPeerCtor()) await loadScript(PEERJS_URL);
    } catch (e) {
      this._set('error', '인터넷 연결을 확인해 주세요.');
      this._after(RETRY_MS * 2, () => this.start());
      return;
    }
    this._register();
  }

  _register() {
    if (this._destroyed) return;
    const Peer = getPeerCtor();
    if (!Peer) { this._set('error', 'PeerJS 를 불러오지 못했어요.'); return; }
    if (this.peer) { try { this.peer.destroy(); } catch { /* 이미 닫힘 */ } }
    const peer = new Peer(hostPeerId(this.room), PEER_OPTIONS);
    this.peer = peer;
    peer.on('open', () => { if (this.peer === peer) this.unavailable = 0; if (this.peer === peer && this.status !== 'connected' && this.status !== 'lost') this._set('waiting'); });
    peer.on('connection', conn => this._onConnection(conn));
    peer.on('call', call => this._onCall(call));
    peer.on('disconnected', () => { if (this.peer === peer && !peer.destroyed) this._after(RETRY_MS, () => { try { peer.reconnect(); } catch { /* 무시 */ } }); });
    peer.on('error', err => {
      if (this.peer !== peer) return;
      const type = err && err.type;
      if (type === 'unavailable-id') { // 이전 페이지의 등록이 서버에 남아 있거나 다른 창이 같은 번호를 쓴다. 2초마다 다시 시도하고, 연달아 막히면 새 방 번호로 바꾼다
        try { peer.destroy(); } catch { /* 무시 */ }
        this.unavailable++;
        if (this.unavailable >= UNAVAILABLE_LIMIT && this.autoRenew) { this.renewRoom('conflict'); return; }
        this._set('starting', 'blocked');
        this._after(RETRY_MS, () => this._register());
      } else if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(type)) {
        this._after(RETRY_MS, () => this._register());
        if (this.status === 'starting') this._set('starting', '서버에 연결 중…');
      }
      // 'peer-unavailable', 'webrtc' 등은 이쪽 등록과 상관없어 무시한다
    });
  }

  _onConnection(conn) {
    const old = this.conn;
    this.conn = conn; // 가장 새 연결이 이긴다
    if (old && old !== conn) { try { old.close(); } catch { /* 무시 */ } }
    conn.on('open', () => { if (this.conn === conn && !this.stream && this.status !== 'connected') this._set('linking'); });
    conn.on('data', msg => this._onData(msg));
    conn.on('close', () => { if (this.conn === conn) { this.conn = null; this._streamGone(); } });
    conn.on('error', () => { /* close 가 따라온다 */ });
  }

  _onCall(call) {
    const old = this.call;
    this.call = call;
    if (old && old !== call) { try { old.close(); } catch { /* 무시 */ } }
    call.answer(); // 노트북은 영상을 보내지 않는다
    call.on('stream', stream => {
      if (this.call !== call || stream === this.stream) return;
      this.stream = stream; this._everConnected = true; this._lastMsgAt = performance.now();
      stream.getTracks().forEach(t => t.addEventListener('ended', () => { if (this.stream === stream) this._streamGone(); }));
      this._set('connected');
      this.onStream(stream);
    });
    call.on('close', () => { if (this.call === call) { this.call = null; this._streamGone(); } });
    call.on('error', () => { if (this.call === call) { this.call = null; this._streamGone(); } });
    if (!this.stream && this.status !== 'connected') this._set('linking');
  }

  _onData(msg) {
    if (!msg || typeof msg !== 'object') return;
    this._lastMsgAt = performance.now();
    // 소식이 끊겨 '끊김'으로 봤는데 영상은 그대로 살아 있었다면(데이터만 잠깐 막힘) 다시 이어진 것으로 본다.
    if (this._silent && this.call && !this.stream && this._silent.active) { const s = this._silent; this._silent = null; this.stream = s; this._set('connected'); this.onStream(s); }
    if (msg.type === 'orient') this.orient = msg;
    else if (msg.type === 'hello') this.hello = msg;
    try { this.onMessage(msg); } catch (e) { console.error(e); }
  }

  _checkSilence() {
    const now = performance.now(), gap = now - (this._lastTick || now);
    this._lastTick = now;
    if (gap > 3000) { this._lastMsgAt = now; return; } // 이 페이지가 모델을 읽느라 멈춰 있던 동안은 소식이 없었던 것이 아니다
    if (this.stream && now - this._lastMsgAt > SILENCE_MS) { this._silent = this.stream; this._streamGone(); }
  }

  /** 영상이나 데이터 연결이 사라졌다. 영상이 있다가 사라진 경우만 '끊김'으로 알린다. */
  _streamGone() {
    if (this._destroyed) return;
    const had = !!this.stream;
    this.stream = null;
    if (had) { this._set(this._everConnected ? 'lost' : 'waiting'); this.onEnd(); }
    else if (this.status === 'linking' && !this.conn && !this.call) this._set(this._everConnected ? 'lost' : 'waiting');
  }

  /** 받은 영상을 반시계 방향으로 몇 도 돌려야 MediaPipe 에 세워서 넣을 수 있나 */
  rotation() {
    const o = this.orient;
    return rotationNeeded(o ? o.physical || 0 : 0, o ? o.screen || 0 : 0, this.offset);
  }

  /** 렌즈 종류('ultra'|'main'|'unknown'): 원근 보정의 초점거리 추정에 쓴다 */
  lensKind() { return (this.hello && this.hello.lensKind) || 'unknown'; }

  /** 원근 보정(화면 표시만) 켬/끔. 기본 켬. localStorage 에 기억한다 */
  static get perspectiveOn() { return store.get(PERSP_KEY) !== '0'; }
  static set perspectiveOn(on) { store.set(PERSP_KEY, on ? '1' : '0'); }

  /** 수동 돌리기 값을 지운다(연결을 다시 할 때 틀어진 값이 다음 세트까지 남지 않게) */
  resetOffset() { this.offset = 0; store.remove(OFFSET_KEY); }

  /** 새 방 번호로 바꿔 다시 등록한다. 이 번호는 이 브라우저에 기억된다. 폰은 새 QR 을 읽거나 reset{room} 을 받아야 따라온다. */
  renewRoom(reason = 'manual') {
    if (this._destroyed) return;
    this.room = makeRoomId(); store.set(ROOM_KEY, this.room); this.url = phoneUrl(this.room);
    this.unavailable = 0;
    if (this.peer) { try { this.peer.destroy(); } catch { /* 이미 닫힘 */ } this.peer = null; }
    this._set('starting', 'renewed');
    this.onRoom(this.room, reason);
    this._after(300, () => this._register());
  }

  /** localStorage 에 수동 돌리기 값이 이미 있나(저장된 자리의 값을 되살릴지 정할 때 쓴다) */
  hasStoredOffset() { return store.get(OFFSET_KEY) !== null; }
  setOffset(deg) { this.offset = ((Number(deg) || 0) % 360 + 360) % 360; store.set(OFFSET_KEY, String(this.offset)); }

  rotateManual() {
    this.offset = (this.offset + 90) % 360;
    store.set(OFFSET_KEY, String(this.offset));
    return this.rotation();
  }

  send(msg) {
    const c = this.conn;
    if (!c || !c.open) return false;
    try { c.send(msg); return true; } catch { return false; }
  }

  /** svg 요소에 QR 을 그린다. qrcode-generator 를 못 불러오면 false. */
  async renderQr(svg) {
    try {
      if (!window.qrcode) await loadScript(QR_URL);
      const qr = window.qrcode(0, 'M');
      qr.addData(this.url); qr.make();
      const n = qr.getModuleCount(), cells = [];
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) cells.push(`M${x} ${y}h1v1h-1z`);
      svg.setAttribute('viewBox', `0 0 ${n} ${n}`);
      svg.setAttribute('shape-rendering', 'crispEdges');
      svg.innerHTML = `<path d="${cells.join('')}" fill="#172a3a"/>`;
      return true;
    } catch (e) { console.warn('QR 을 그리지 못했어요', e); return false; }
  }

  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;
    clearInterval(this._silence);
    this._timers.forEach(clearTimeout); this._timers.clear();
    removeEventListener('pagehide', this._onHide);
    for (const x of [this.call, this.conn, this.peer]) { try { x && (x.destroy ? x.destroy() : x.close()); } catch { /* 무시 */ } }
    this.call = this.conn = this.peer = this.stream = null;
  }
}

/** 확실한 "폰 연결 다시 하기". 폰에 reset(새 방이면 새 번호도)을 보내고, 이 연결을 닫고, 같은 옵션으로 새 PhoneLink 를 만들어 start() 한다.
 *  수동 돌리기 값도 지운다. 같은 방 번호로 다시 등록할 때는 서버가 옛 등록을 놓을 시간을 잠깐 둔다. 호출한 쪽은 반환값으로 link 를 바꿔 쥐고, 새 방이면 QR·번호를 다시 그린다(onRoom 은 부르지 않는다). */
export async function restartLink(old, { newRoom = false } = {}) {
  const room = newRoom ? makeRoomId() : old.room;
  old.send(newRoom ? { type: 'reset', room } : { type: 'reset' });
  store.remove(OFFSET_KEY);
  await new Promise(r => setTimeout(r, 300)); // reset 이 폰에 닿을 시간
  const opts = old._opts;
  old.destroy();
  if (!newRoom) await new Promise(r => setTimeout(r, 700));
  const next = new PhoneLink({ ...opts, room });
  next.start();
  return next;
}
