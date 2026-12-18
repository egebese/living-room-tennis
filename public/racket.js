import {connect} from './client.js';
import {motionSupport, requestMotion, watchMotion} from './motion-sensor.js';
import {PRACTICE, STANDARD, calibrate, loadProfile, saveProfile, swingDetector} from './motion-swing.js';

const $ = id => document.getElementById(id);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const body = document.body;
const LIVE = new Set(['serve', 'in', 'out', 'point']);
const HOLD_MS = 600;
const GAUGE_MAX = 5;                 // swing energy at the right end of the calibration gauge
const still = matchMedia('(prefers-reduced-motion: reduce)');

const PROBLEMS = {
  denied: ['Motion access was denied', 'Safari won’t ask again in this session. Close Safari completely, reopen this address and tap “Allow”. Touch controls are ready for now.'],
  silent: ['No data from the sensor', 'This device or browser isn’t sending motion data. You can play with touch controls.'],
  unsupported: ['This browser has no motion sensor', 'You can play with touch controls.'],
  insecure: ['The sensor needs a secure address', 'This page is open over HTTP. Install the certificate and open the secure address, or carry on with touch controls.']
};

const el = {
  conn: $('conn'), connText: $('conn-text'),
  gateCert: $('gate-cert'), gateOpen: $('gate-open'), gateUrl: $('gate-url'), gatePrint: $('gate-print'),
  gateError: $('gate-error'), gateRetry: $('gate-retry'), gateTouch: $('gate-touch'),
  alert: $('intro-alert'), alertTitle: $('intro-alert-title'), alertText: $('intro-alert-text'),
  introActions: $('intro-actions'), introGo: $('intro-go'), introGoLabel: $('intro-go-label'),
  introTouch: $('intro-touch'), introNote: $('intro-note'),
  calCount: $('cal-count'), calTitle: $('cal-title'), calLead: $('cal-lead'), calSlots: $('cal-slots').children,
  calGauge: $('cal-gauge'), calFill: $('cal-fill'), calHint: $('cal-hint'), calRedo: $('cal-redo'),
  calSkip: $('cal-skip'), calSkipLabel: $('cal-skip-label'),
  status: $('status'), head: $('status-head'), hint: $('status-hint'),
  score: $('score'), you: $('score-you'), cpu: $('score-cpu'), rally: $('score-rally'), best: $('score-best'),
  court: $('court'), surface: $('surface'), rival: $('rival'), ball: $('ball'), shadow: $('ball-shadow'),
  trail: $('trail'), meter: $('meter'),
  shot: $('shot'), verdict: $('shot-verdict'), power: $('shot-power'), shotNum: $('shot-num'), aim: $('shot-aim'),
  main: $('main-btn'), mainLabel: $('main-label'), reset: $('reset-btn'),
  modeMotion: $('mode-motion'), modeTouch: $('mode-touch'), calOpen: $('cal-open'), sound: $('sound-btn'),
  foot: $('foot')
};

const LEAD = el.calLead.textContent;

let link = null, info = null, infoFailed = false;
let view = 'boot', mode = 'motion', sensor = 'idle';
let profile = loadProfile(), active = STANDARD, stopMotion = null;   // profile: calibrated only
let wake = 'off', wakeWanted = false, wakeBusy = false, sentinel = null;
let lastPhase = null, stage = 0, hitting = false, strikeFrom = 1;
let ballShown = false, rivalX = -1, courtW = 0, courtH = 0, meterAt = 0, gaugeAt = 0, connAt = 0;
let notice = '', noticeTimer = 0, doubtTimer = 0, calTimer = 0, soft = 0;
let stroke = null;
const practice = [];

const detector = swingDetector(swing => {
  if (view === 'calibrate') capture(swing);
  else if (view === 'play' && mode === 'motion') shoot(swing.power, swing.aim);
});

const text = (node, value) => { if (node.textContent !== value) node.textContent = value; };
const bare = url => url.replace(/^https?:\/\//, '');
const buzz = ms => { if (navigator.vibrate) navigator.vibrate(ms); };

function setView(next) {
  view = next;
  body.dataset.view = next;
  if (next !== 'play') { hitting = false; body.dataset.hit = '0'; }
}

/* ---------- Server info and the HTTP gate ---------- */

async function loadInfo() {
  infoFailed = false;
  try {
    const response = await fetch('/info', {cache: 'no-store'});
    if (!response.ok) throw new Error(String(response.status));
    info = await response.json();
  } catch {
    info = null;
    infoFailed = true;
  }
  renderGate();
  renderStatus();
}

function renderGate() {
  for (const [anchor, url] of [[el.gateCert, info && info.cert], [el.gateOpen, info && info.racket]]) {
    if (url) { anchor.href = url; anchor.removeAttribute('aria-disabled'); }
    else { anchor.removeAttribute('href'); anchor.setAttribute('aria-disabled', 'true'); }
  }
  text(el.gateUrl, info ? bare(info.racket) : infoFailed ? 'Couldn’t load the address.' : 'Loading address…');
  text(el.gatePrint, info ? info.fingerprint.replace(/:/g, ' ') : '…');
  el.gateError.hidden = !infoFailed;
}

/* ---------- Connection ---------- */

function join() {
  if (link) return;
  link = connect('racket');
  link.subscribe(onState);
  render();
  requestAnimationFrame(tick);
}

function onState(state) {
  const phase = state ? state.phase : null;
  if (lastPhase === 'in' && phase === 'out') landed();
  lastPhase = phase;
  render();
}

/* ---------- Gesture perks: sound, wake lock, sensor ---------- */

function setSound(on) {
  text(el.sound, on ? 'Sound on' : 'Unmute');
  el.sound.setAttribute('aria-pressed', String(on));
}

function enableSound() {
  if (!link) return;
  let resumed;
  try { resumed = link.audio(); } catch { return setSound(false); }
  if (!resumed) return setSound(false);
  resumed.then(() => setSound(true), () => setSound(false));
}

function setWake(next) {
  wake = next;
  render();
}

async function holdWake() {
  wakeWanted = true;
  if (!('wakeLock' in navigator)) return setWake('none');
  if (sentinel || wakeBusy) return;
  wakeBusy = true;
  try {
    const lock = await navigator.wakeLock.request('screen');
    lock.addEventListener('release', () => { if (sentinel === lock) { sentinel = null; setWake('off'); } });
    sentinel = lock;
    setWake('on');
  } catch {
    setWake('off');
  }
  wakeBusy = false;
}

function unlock() {
  enableSound();
  holdWake();
}

// The permission prompt must be the first thing the tap does; the rest rides the same gesture.
async function askSensor() {
  const pending = requestMotion();
  unlock();
  sensor = await pending;
  if (sensor === 'granted' && !stopMotion) stopMotion = watchMotion(detector.feed);
  return sensor === 'granted';
}

function showProblem(kind) {
  const [title, detail] = PROBLEMS[kind];
  text(el.alertTitle, title);
  text(el.alertText, detail);
  el.alert.hidden = false;
  el.introNote.hidden = true;
  el.introGo.hidden = kind === 'unsupported';
  el.introGo.className = 'btn btn-ghost';
  el.introTouch.className = 'btn btn-primary';
  el.introActions.dataset.fallback = '1';
  text(el.introGoLabel, 'Try the sensor again');
}

function say(message) {
  notice = message;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { notice = ''; renderStatus(); }, 5000);
  renderStatus();
}

async function wantMotion(recalibrate) {
  if (sensor !== 'granted' && !(await askSensor())) return say(`${PROBLEMS[sensor][0]}. Touch controls are on.`);
  if (recalibrate || !profile) openCalibration();
  else enterPlay('motion');
}

function enterPlay(next) {
  clearTimeout(calTimer);
  mode = next;
  body.dataset.mode = next;
  active = profile || STANDARD;
  detector.use(active);
  setView('play');
  render();
}

/* ---------- Calibration ---------- */

function openCalibration() {
  if (link.state && LIVE.has(link.state.phase)) link.send({type: 'pause'});
  clearTimeout(calTimer);
  practice.length = 0;
  soft = 0;
  detector.use(PRACTICE);
  el.calGauge.style.setProperty('--mark', `${PRACTICE.threshold / GAUGE_MAX * 100}%`);
  setView('calibrate');
  renderCalibration('Sensor ready. Take your first swing.');
}

function coach(p) {
  if (p.side < 0) return 'Your natural swing sends the ball left. Swing the other way to go right.';
  if (p.side > 0) return 'Your natural swing sends the ball right. Swing the other way to go left.';
  return 'Straight swing: the ball returns cross-court. Swing toward a corner to pick it.';
}

function renderCalibration(hint) {
  const count = practice.length, done = count === 3;
  text(el.calCount, `${count} / 3`);
  text(el.calTitle, done ? 'Racket ready' : 'Take three practice swings');
  text(el.calLead, done ? 'Your power and direction are saved. The ball goes the way you swing; swing harder and it flies faster.' : LEAD);
  text(el.calHint, hint);
  for (let i = 0; i < 3; i++) {
    el.calSlots[i].className = i < count ? 'slot on' : i === count ? 'slot next' : 'slot';
  }
  text(el.calSkipLabel, done ? 'Play now' : profile ? 'Keep my setup' : 'Use defaults');
  el.calSkip.className = done ? 'btn btn-primary' : 'btn btn-ghost';
}

function capture(swing) {
  if (practice.length === 3) return;
  practice.push(swing);
  soft = 0;
  buzz(30);
  if (practice.length < 3) {
    return renderCalibration(practice.length === 1 ? 'Swing 1 recorded. Keep going the same way.' : 'Swing 2 recorded. One more to go.');
  }
  profile = calibrate(practice);
  saveProfile(profile);
  renderCalibration(coach(profile));
  calTimer = setTimeout(enterPlay, 3200, 'motion');
}

function drawGauge() {
  const level = detector.level, fill = clamp(level / GAUGE_MAX, 0, 1);
  if (Math.abs(fill - gaugeAt) > .01) {
    gaugeAt = fill;
    el.calFill.style.transform = `scaleX(${fill.toFixed(2)})`;
  }
  if (practice.length === 3) return;
  if (level > soft) soft = level;
  else if (level < .3 && soft) {
    if (soft > .75 && soft < PRACTICE.threshold) text(el.calHint, 'Too gentle. Swing a little faster.');
    soft = 0;
  }
}

/* ---------- Shots ---------- */

function showShot(verdict, tone, power, aim) {
  text(el.verdict, verdict);
  el.shot.dataset.tone = tone;
  if (power === undefined) return;
  el.shot.dataset.has = '1';
  el.power.style.transform = `scaleX(${power.toFixed(2)})`;
  text(el.shotNum, String(Math.round(power * 100)));
  el.aim.style.left = `${(50 + aim * 44).toFixed(1)}%`;
}

function shoot(power, aim) {
  const f = link.frame(), phase = f ? f.phase : null;
  if (phase === 'out') return;                       // settling after a counted hit is not a new shot
  clearTimeout(doubtTimer);
  if (phase !== 'in') {
    const late = phase === 'point' && f.winner === 'cpu' && f.t < 500;
    return showShot(late ? 'Too late' : phase === 'serve' ? 'Wait for the serve' : 'Practice swing', late ? 'warn' : '', power, aim);
  }
  link.send({type: 'swing', power, aim});
  if (!f.canHit) return showShot('Too early', 'warn', power, aim);
  if (f.progress < strikeFrom) strikeFrom = f.progress;
  const timing = 2 * (f.progress - strikeFrom) / (1 - strikeFrom) - 1;
  showShot(timing < -.45 ? 'A bit early' : timing > .45 ? 'A bit late' : 'Right on time', 'good', power, aim);
  const rally = f.rally;
  doubtTimer = setTimeout(() => {
    const s = link.state;
    if (s && s.phase === 'in' && s.rally === rally) showShot('Not counted · connection lag', 'warn');
  }, 500);
}

// The server confirmed the hit: the ball is on its way back.
function landed() {
  clearTimeout(doubtTimer);
  buzz(40);
  if (el.shot.dataset.tone !== 'good') showShot('Hit counted', 'good');
  if (!still.matches && el.surface.animate) {
    el.surface.animate([{filter: 'brightness(1.45)'}, {filter: 'brightness(1)'}], {duration: 260, easing: 'ease-out'});
  }
}

/* ---------- Match rendering ---------- */

function renderConn() {
  const on = link.connected, lag = link.latency;
  text(el.connText, !on ? 'Connecting' : lag > 120 ? `Lag ${lag} ms` : lag > 0 ? `Online · ${lag} ms` : 'Online');
  el.conn.dataset.on = !on ? '0' : lag > 120 ? 'slow' : '1';
}

function setupHint(s) {
  if (!s.peers.tv) return `The TV isn’t connected. Open this in the TV’s browser: ${info ? bare(info.tv) : '/tv'}`;
  if (!s.peers.floor) return 'The floor projection isn’t connected. Follow the ball on the court on this screen.';
  if (s.peers.racket > 1) return 'Another racket is connected too; swings may get mixed up.';
  return '';
}

// [headline, hint, tone, hint is a warning]
function describe() {
  const s = link.state;
  if (!link.connected || !s) return ['Connecting…', 'Your phone and the game computer must be on the same Wi-Fi network.', 'warn', false];
  const setup = setupHint(s);
  switch (s.phase) {
    case 'idle':
      return ['You’re ready', setup || (mode === 'motion' ? 'Start the match. The ball goes the way you swing the racket.' : 'Start the match. Swipe on the court: direction sets aim, speed sets power.'), '', !!setup];
    case 'serve':
      return ['Serve incoming', 'Watch the ball; swing when it enters the strike zone.', '', false];
    case 'in':
      if (stage === 3) return ['Hit now!', '', 'go', false];
      if (stage === 2) return ['Get ready', 'The ball is on the floor, heading for the strike zone.', '', false];
      return ['Ball incoming', 'Wait for it to drop from the TV onto the floor.', '', false];
    case 'out':
      return ['Nice return', s.rally > 1 ? `Rally ${s.rally}. The ball is in the rival’s court.` : 'The ball is in the rival’s court.', '', false];
    case 'point':
      return s.winner === 'you' ? ['Your point', 'The rival couldn’t reach it.', 'win', false] : ['Rival’s point', 'The ball got past you. Get ready for the next serve.', '', false];
    case 'paused':
      if (s.config.grid) return ['Court setup', 'The court grid is on at the game computer. Resuming turns it off.', '', true];
      return ['Paused', setup || 'Resume when you’re ready.', '', !!setup];
    default:
      return s.winner === 'you'
        ? ['You won the match', `${s.you} – ${s.cpu} · best rally ${s.best}`, 'win', false]
        : ['Rival wins', `${s.you} – ${s.cpu} · start a new match for your rematch.`, '', false];
  }
}

function renderStatus() {
  if (!link) return;
  const [head, hint, tone, warn] = describe();
  text(el.head, head);
  text(el.hint, notice || hint);
  el.status.dataset.tone = tone;
  el.hint.dataset.alert = notice || warn ? '1' : '0';
}

function render() {
  if (!link) return;
  const s = link.connected ? link.state : null;
  const phase = s ? s.phase : null, live = LIVE.has(phase), locked = live && mode === 'motion';
  renderConn();
  if (s) {
    text(el.you, String(s.you));
    text(el.cpu, String(s.cpu));
    text(el.rally, String(s.rally));
    text(el.best, String(s.best));
    el.score.dataset.winner = (phase === 'point' || phase === 'over') && s.winner ? s.winner : '';
  }

  let label = 'Connecting…', action = '';
  if (phase === 'idle') { label = 'Start match'; action = 'start'; }
  else if (phase === 'over') { label = 'New match'; action = 'start'; }
  else if (phase === 'paused') { label = 'Resume'; action = 'start'; }
  else if (live) { label = locked ? 'Hold to pause' : 'Pause'; action = 'pause'; }
  text(el.mainLabel, label);
  el.main.dataset.action = action;
  el.main.dataset.hold = locked ? '1' : '0';
  el.main.disabled = !action;
  el.main.classList.toggle('btn-primary', !live);
  el.main.classList.toggle('btn-ghost', live);
  el.reset.hidden = phase !== 'paused';

  el.modeMotion.disabled = el.modeTouch.disabled = el.calOpen.disabled = el.sound.disabled = locked;
  el.modeMotion.setAttribute('aria-pressed', String(mode === 'motion'));
  el.modeTouch.setAttribute('aria-pressed', String(mode === 'touch'));
  text(el.foot, locked ? 'Controls locked · strap on, swing short'
    : wake === 'on' ? 'Screen stays awake · strap on, swing short'
    : 'If the screen dims: Settings > Display & Brightness > Auto-Lock > Never');
  renderStatus();
}

function tick(now) {
  requestAnimationFrame(tick);
  if (view === 'calibrate') return drawGauge();
  if (view !== 'play') return;

  const f = link.frame();
  const hit = !!f && f.canHit;
  if (hit !== hitting) {
    hitting = hit;
    body.dataset.hit = hit ? '1' : '0';
    if (hit) {
      buzz(20);
      if (f.progress < strikeFrom) {
        strikeFrom = f.progress;                     // the band follows the server's real window
        el.surface.style.setProperty('--strike', `${(f.z * 50).toFixed(1)}%`);
      }
    }
  }
  const next = !f || f.phase !== 'in' ? 0 : hit ? 3 : f.z < 1 ? 1 : 2;
  if (next !== stage) { stage = next; renderStatus(); }

  const flying = !!f && f.visible;
  if (flying !== ballShown) {
    ballShown = flying;
    el.surface.dataset.ball = flying ? '1' : '0';
  }
  if (flying) {
    const x = ((.5 + .4 * clamp(f.x, -1.15, 1.15)) * courtW).toFixed(1);
    const y = clamp(f.z / 2, 0, 1) * courtH, lift = clamp(f.h, 0, 6);
    el.shadow.style.transform = `translate3d(${x}px,${y.toFixed(1)}px,0) scale(${(1 - lift * .07).toFixed(2)})`;
    el.ball.style.transform = `translate3d(${x}px,${(y - lift * 6).toFixed(1)}px,0) scale(${(1 + lift * .09).toFixed(2)})`;
  }
  if (f) {
    const rx = (.5 + .4 * clamp(f.opponentX, -1, 1)) * courtW;
    if (Math.abs(rx - rivalX) > .3) {
      rivalX = rx;
      el.rival.style.transform = `translate3d(${rx.toFixed(1)}px,0,0)`;
    }
  }
  if (mode === 'motion') {
    const fill = clamp(detector.level / active.full, 0, 1);
    if (Math.abs(fill - meterAt) > .01) {
      meterAt = fill;
      el.meter.style.transform = `scaleX(${fill.toFixed(2)})`;
    }
  }
  if (now - connAt > 1000) { connAt = now; renderConn(); }
}

/* ---------- Touch pad (explicit manual control) ---------- */

function flick(dx, dy, ms) {
  stroke.fired = true;
  const speed = Math.hypot(dx, dy) / Math.max(ms, 16);            // px per ms
  shoot(clamp(.3 + .7 * (speed - .35) / 1.65, .3, 1), clamp(Math.atan2(dx, Math.abs(dy)) / (Math.PI / 3), -1, 1));
}

el.court.addEventListener('pointerdown', e => {
  if (mode !== 'touch' || stroke || !e.isPrimary) return;
  const box = el.surface.getBoundingClientRect();
  el.court.setPointerCapture(e.pointerId);
  stroke = {id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, ox: e.clientX - box.left, oy: e.clientY - box.top, width: box.width, fired: false};
  el.trail.style.transform = `translate3d(${stroke.ox.toFixed(0)}px,${stroke.oy.toFixed(0)}px,0) scaleX(0)`;
  el.surface.dataset.stroke = '1';
});

el.court.addEventListener('pointermove', e => {
  if (!stroke || e.pointerId !== stroke.id || stroke.fired) return;
  const dx = e.clientX - stroke.x, dy = e.clientY - stroke.y, travel = Math.hypot(dx, dy);
  el.trail.style.transform = `translate3d(${stroke.ox.toFixed(0)}px,${stroke.oy.toFixed(0)}px,0) rotate(${Math.atan2(dy, dx).toFixed(3)}rad) scaleX(${travel.toFixed(0)})`;
  if (travel < 10) stroke.t = e.timeStamp;           // the clock starts when the finger leaves
  else if (travel >= 84) flick(dx, dy, e.timeStamp - stroke.t);
});

function endStroke(e) {
  if (!stroke || e.pointerId !== stroke.id) return;
  if (!stroke.fired && e.type === 'pointerup') {
    const dx = e.clientX - stroke.x, dy = e.clientY - stroke.y;
    if (Math.hypot(dx, dy) >= 20) flick(dx, dy, e.timeStamp - stroke.t);
    else shoot(.75, clamp(stroke.ox / stroke.width * 2 - 1, -1, 1));   // a tap aims where it lands
  }
  stroke = null;
  el.surface.dataset.stroke = '0';
}
el.court.addEventListener('pointerup', endStroke);
el.court.addEventListener('pointercancel', endStroke);

addEventListener('keydown', e => {
  if (view !== 'play' || mode !== 'touch' || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
  const aim = e.key === 'ArrowLeft' ? -.85 : e.key === 'ArrowRight' ? .85 : e.key === 'ArrowUp' ? 0 : null;
  if (aim === null) return;
  e.preventDefault();
  shoot(.85, aim);
});

/* ---------- Buttons ---------- */

// While data-hold is "1" a touch must be held for HOLD_MS; a grip on the screen cannot fire it.
// Keyboard activation stays immediate.
function wire(button, fire) {
  let timer = 0, swallow = false;
  const cancel = () => {
    clearTimeout(timer);
    button.classList.remove('holding');
  };
  button.addEventListener('pointerdown', () => {
    swallow = false;
    if (button.dataset.hold !== '1' || button.disabled) return;
    button.classList.add('holding');
    timer = setTimeout(() => { cancel(); swallow = true; fire(); }, HOLD_MS);
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) button.addEventListener(type, cancel);
  button.addEventListener('click', e => {
    if (swallow) { swallow = false; return; }        // the release that follows a completed hold
    if (button.dataset.hold === '1' && e.detail !== 0) return;
    fire();
  });
}

wire(el.main, () => {
  const action = el.main.dataset.action;
  if (!action) return;
  if (action === 'start') unlock();
  link.send({type: action});
});
wire(el.reset, () => link.send({type: 'reset'}));

el.introGo.addEventListener('click', async () => {
  el.introGo.disabled = true;
  text(el.introGoLabel, 'Waiting for the sensor…');
  const granted = await askSensor();
  el.introGo.disabled = false;
  text(el.introGoLabel, 'I’m ready, activate the racket');
  if (!granted) return showProblem(sensor);
  if (profile) enterPlay('motion');
  else openCalibration();
});
el.introTouch.addEventListener('click', () => { unlock(); enterPlay('touch'); });
el.gateTouch.addEventListener('click', () => {
  join();
  sensor = 'insecure';
  unlock();
  enterPlay('touch');
});
el.gateRetry.addEventListener('click', loadInfo);

el.calRedo.addEventListener('click', openCalibration);
el.calSkip.addEventListener('click', () => enterPlay('motion'));

el.modeTouch.addEventListener('click', () => { if (mode !== 'touch') enterPlay('touch'); });
el.modeMotion.addEventListener('click', () => { if (mode !== 'motion') wantMotion(false); });
el.calOpen.addEventListener('click', () => wantMotion(true));
el.sound.addEventListener('click', enableSound);

/* ---------- Lifecycle ---------- */

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) { if (wakeWanted) holdWake(); return; }
  // A call or a locked screen should not cost the player a point.
  if (link && link.state && LIVE.has(link.state.phase)) link.send({type: 'pause'});
});
document.addEventListener('contextmenu', e => e.preventDefault());

new ResizeObserver(([entry]) => {
  courtW = entry.contentRect.width;
  courtH = entry.contentRect.height;
  rivalX = -1;
}).observe(el.surface);

document.documentElement.style.setProperty('--hold', `${HOLD_MS}ms`);
loadInfo();
if (window.isSecureContext) {
  join();
  const support = motionSupport();
  if (support !== 'available') showProblem(support);
  setView('intro');
} else {
  renderGate();
  setView('gate');
}
