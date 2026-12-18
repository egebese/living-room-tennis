import { connect } from './client.js';
import { defaults, validConfig } from './game.js';
import { courtU } from './projection-math.js';
import { createFloorScene, STRIKE_V } from './projection-render.js';

const $ = id => document.getElementById(id);
const link = connect('admin');
const scene = createFloorScene();
const POP = 'cubic-bezier(.23,1,.32,1)';

const fixed2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fixed3 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const signed2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'exceptZero' });
const signed0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0, signDisplay: 'exceptZero' });
const FORMATS = {
  times: v => `×${fixed2.format(v)}`,
  signed: v => signed2.format(v),
  ms: v => `${signed0.format(v)} ms`
};

// ── Config ────────────────────────────────────────────────────────────────────────────────────
// Local edits lead the server echo, so a drag never snaps back to a value still in flight.
const pending = new Map();
let merged = null, mergedBase = null, patch = null, settleTimer = 0;

function config() {
  const base = link.state && link.state.config;
  if (!base) return null;
  if (!pending.size) return base;
  if (mergedBase !== base) {
    mergedBase = base;
    merged = { ...base, ...Object.fromEntries(pending) };
  }
  return merged;
}
// Applies one setting if the server would accept the resulting config; returns whether it did.
function change(key, value) {
  const current = config();
  if (!current || !validConfig({ ...current, [key]: value })) return false;
  pending.set(key, value);
  mergedBase = null;
  if (!patch) {
    patch = {};
    requestAnimationFrame(flush);
  }
  patch[key] = value;
  clearTimeout(settleTimer);
  settleTimer = setTimeout(settle, 600);
  syncConfig();
  return true;
}
function flush() {
  link.send({ type: 'config', patch });
  patch = null;
}
function settle() {
  pending.clear();
  syncConfig();
}

// ── Calibration controls ──────────────────────────────────────────────────────────────────────
const tunes = [...document.querySelectorAll('.tune')].map(row => {
  const key = row.dataset.key, input = row.querySelector('input');
  const min = Number(input.min), range = Number(input.max) - min;
  const tune = {
    key, row, input, min, range,
    output: row.querySelector('output'),
    format: FORMATS[row.dataset.format],
    rest: (defaults[key] - min) / range
  };
  input.addEventListener('input', () => change(key, input.valueAsNumber));
  const reset = row.querySelector('.tune__reset');
  reset.setAttribute('aria-label', `${row.querySelector('label').textContent}: reset to default`);
  reset.addEventListener('click', () => change(key, defaults[key]));
  return tune;
});
const rotations = [...$('rotation').children];
const gridSwitch = $('grid');
const handles = [...document.querySelectorAll('.handle')];
const screen = $('screen');
const readout = $('readout');

function syncConfig() {
  const c = config();
  if (!c) return;
  for (const t of tunes) {
    const v = c[t.key], at = (v - t.min) / t.range;
    if (t.input.valueAsNumber !== v) t.input.value = v;
    t.input.style.setProperty('--lo', Math.min(at, t.rest));
    t.input.style.setProperty('--hi', Math.max(at, t.rest));
    t.output.textContent = t.format(v);
    t.row.toggleAttribute('data-changed', v !== defaults[t.key]);
  }
  for (const button of rotations) button.setAttribute('aria-pressed', Number(button.dataset.rotation) === c.rotation);
  gridSwitch.setAttribute('aria-checked', c.grid);
  let text = '';
  handles.forEach((handle, i) => {
    const [x, y] = c.corners[i];
    handle.style.left = `${x * 100}%`;
    handle.style.top = `${y * 100}%`;
    text += `${i + 1}  ${fixed3.format(x)} · ${fixed3.format(y)}${i < 3 ? '     ' : ''}`;
  });
  readout.textContent = text;
}

for (const button of rotations) {
  button.addEventListener('click', () => change('rotation', Number(button.dataset.rotation)));
}
const turn = () => { const c = config(); if (c) change('rotation', (c.rotation + 90) % 360); };
const toggleGrid = () => { const c = config(); if (c) change('grid', !c.grid); };
gridSwitch.addEventListener('click', toggleGrid);
$('reset-corners').addEventListener('click', () => change('corners', defaults.corners));

// Corners: drag or nudge. A move the server would reject slides along whichever axis still fits.
const clamp01 = v => Math.round(Math.min(1, Math.max(0, v)) * 1e4) / 1e4;
function moveCorner(i, x, y) {
  const c = config();
  if (!c) return;
  const [px, py] = c.corners[i];
  x = clamp01(x);
  y = clamp01(y);
  if (x === px && y === py) return;
  const place = (nx, ny) => change('corners', c.corners.map((p, j) => j === i ? [nx, ny] : p));
  const moved = place(x, y) || (x !== px && place(x, py)) || (y !== py && place(px, y));
  handles[i].toggleAttribute('data-blocked', !moved);
}
handles.forEach((handle, i) => {
  let grab = null;
  handle.addEventListener('pointerdown', event => {
    const c = config();
    if (event.button !== 0 || !c) return;
    const rect = screen.getBoundingClientRect();
    grab = {
      rect,
      dx: c.corners[i][0] - (event.clientX - rect.left) / rect.width,
      dy: c.corners[i][1] - (event.clientY - rect.top) / rect.height
    };
    handle.setPointerCapture(event.pointerId);
    handle.toggleAttribute('data-dragging', true);
  });
  handle.addEventListener('pointermove', event => {
    if (!grab) return;
    const { rect, dx, dy } = grab;
    moveCorner(i, (event.clientX - rect.left) / rect.width + dx, (event.clientY - rect.top) / rect.height + dy);
  });
  const release = () => {
    grab = null;
    handle.removeAttribute('data-dragging');
    handle.removeAttribute('data-blocked');
  };
  handle.addEventListener('pointerup', release);
  handle.addEventListener('pointercancel', release);
  handle.addEventListener('blur', release);
  handle.addEventListener('keydown', event => {
    const step = event.shiftKey ? .01 : .001;
    const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
    const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
    const c = config();
    if (!c || !dx && !dy) return;
    event.preventDefault();
    moveCorner(i, c.corners[i][0] + dx, c.corners[i][1] + dy);
  });
});

// ── Match ─────────────────────────────────────────────────────────────────────────────────────
const sides = ['you', 'cpu'].map(who => ({
  who, shown: 0, box: $(`side-${who}`), num: $(`score-${who}`), pips: [...$(`pips-${who}`).children]
}));
const phaseChip = $('phase'), startButton = $('start'), resetButton = $('reset');
const rally = $('rally'), best = $('best');
const swingButton = $('swing'), aimLabel = $('aim');
const devices = [...document.querySelectorAll('.device')].map(row => ({
  role: row.dataset.role, row, state: row.querySelector('.device__state'), url: row.querySelector('.url')
}));
const live = document.querySelectorAll('[data-live]');
const linkPill = $('link'), linkText = $('link-text');

const START_LABELS = { idle: 'Start', paused: 'Resume', over: 'New match' };
function phaseText(state) {
  const you = state.winner === 'you';
  switch (state.phase) {
    case 'idle': return 'Waiting';
    case 'serve': return 'Serve incoming';
    case 'in': return 'Ball coming to you';
    case 'out': return 'Ball with rival';
    case 'point': return you ? 'Your point' : 'Rival’s point';
    case 'paused': return 'Paused';
    default: return you ? 'Match over · You won' : 'Match over · Rival won';
  }
}

let everOnline = false;
function render(state) {
  const online = !!state;
  everOnline ||= online;
  document.body.toggleAttribute('data-offline', !online);
  linkPill.toggleAttribute('data-on', online);
  for (const section of live) section.inert = !online;
  if (!online) {
    pending.clear();
    disarm();
    phaseChip.dataset.phase = 'offline';
    phaseChip.textContent = 'Offline';
    for (const d of devices) {
      d.row.removeAttribute('data-on');
      d.state.textContent = 'Not connected';
    }
    return;
  }
  if (!info) loadInfo();
  for (const side of sides) {
    const score = state[side.who];
    if (score > side.shown) side.num.animate([{ scale: 1.16 }, { scale: 1 }], { duration: 280, easing: POP });
    side.shown = score;
    side.num.textContent = score;
    side.pips.forEach((pip, i) => pip.classList.toggle('is-on', i < score));
    side.box.toggleAttribute('data-winner', state.phase === 'over' && state.winner === side.who);
  }
  rally.textContent = state.rally;
  best.textContent = state.best;
  phaseChip.dataset.phase = state.phase;
  phaseChip.textContent = phaseText(state);
  startButton.textContent = START_LABELS[state.phase] || 'Pause';
  for (const d of devices) {
    const n = state.peers[d.role];
    d.row.toggleAttribute('data-on', n > 0);
    d.state.textContent = n > 1 ? `${n} connected` : n ? 'Connected' : 'Not connected';
  }
  syncConfig();
}

function toggleMatch() {
  const state = link.state;
  if (state) link.send({ type: state.phase in START_LABELS ? 'start' : 'pause' });
}
startButton.addEventListener('click', toggleMatch);

// Reset wipes a live score, so it asks once while there is something to lose.
let armed = 0;
function disarm() {
  clearTimeout(armed);
  armed = 0;
  resetButton.textContent = 'Reset';
  resetButton.removeAttribute('data-armed');
}
resetButton.addEventListener('click', () => {
  const state = link.state;
  if (!state) return;
  if (armed || state.phase === 'idle') {
    disarm();
    link.send({ type: 'reset' });
    return;
  }
  resetButton.textContent = 'Reset now?';
  resetButton.toggleAttribute('data-armed', true);
  armed = setTimeout(disarm, 2400);
});

// Swing: Space anywhere on the desk. Held arrows steer; a neutral swing returns cross-court.
const held = new Set();
const aim = () => ((held.has('ArrowRight') ? 1 : 0) - (held.has('ArrowLeft') ? 1 : 0)) * .8;
function syncAim() {
  const a = aim();
  aimLabel.textContent = a < 0 ? 'Left' : a > 0 ? 'Right' : 'Cross-court';
  swingButton.dataset.aim = Math.sign(a);
}
function swing() {
  link.send({ type: 'swing', power: .85, aim: aim() });
  swingButton.animate([{ scale: .97 }, { scale: 1 }], { duration: 180, easing: POP });
}
swingButton.addEventListener('pointerdown', event => { if (event.button === 0) swing(); });
// Pointer presses already swung on the way down; this catches Enter on the focused button.
swingButton.addEventListener('click', event => { if (!event.detail) swing(); });

window.addEventListener('keydown', event => {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  switch (event.key) {
    case ' ':
      // Space is the racket: take it away from whichever control holds focus.
      event.preventDefault();
      if (document.activeElement !== document.body) document.activeElement.blur();
      if (!event.repeat) swing();
      break;
    case 'ArrowLeft':
    case 'ArrowRight':
      if (event.target.closest('.handle, input')) return;
      event.preventDefault();
      held.add(event.key);
      syncAim();
      break;
    case 'p': case 'P': if (!event.repeat) toggleMatch(); break;
    case 'g': case 'G': if (!event.repeat) toggleGrid(); break;
    case 'r': case 'R': if (!event.repeat) turn(); break;
  }
});
window.addEventListener('keyup', event => { if (held.delete(event.key)) syncAim(); });
window.addEventListener('blur', () => {
  held.clear();
  syncAim();
});

// ── Device links and the iPhone guide ─────────────────────────────────────────────────────────
let info = null, loading = false;
async function loadInfo() {
  if (loading) return;
  loading = true;
  try {
    const response = await fetch('./info', { cache: 'no-store' });
    if (!response.ok) throw new Error(`info ${response.status}`);
    info = await response.json();
  } catch {
    $('info-note').textContent = 'Couldn’t load the device addresses. Trying again when the server reconnects.';
    return;
  } finally {
    loading = false;
  }
  $('info-note').textContent = 'Open the TV and floor addresses on their own screens, then go full screen.';
  const show = (anchor, url) => {
    anchor.href = url;
    anchor.textContent = url;
  };
  for (const d of devices) show(d.url, info[d.role]);
  show($('cert-url'), info.cert);
  show($('racket-url'), info.racket);
  // The server reports the installed certificate's own name, which iOS shows verbatim.
  $('cert-name').textContent = info.certName;
  $('fingerprint').textContent = info.fingerprint;
  for (const button of document.querySelectorAll('[data-copy]')) button.disabled = false;
}

async function copy(text) {
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
  // The desk is often opened over plain http on the LAN address, where the async clipboard is off.
  const area = document.createElement('textarea');
  area.value = text;
  area.style.cssText = 'position:fixed;opacity:0';
  document.body.append(area);
  area.select();
  document.execCommand('copy');
  area.remove();
}
for (const button of document.querySelectorAll('[data-copy]')) {
  let timer = 0;
  button.addEventListener('click', async () => {
    await copy(info[button.dataset.copy]);
    button.textContent = 'Copied';
    button.toggleAttribute('data-done', true);
    clearTimeout(timer);
    timer = setTimeout(() => {
      button.textContent = 'Copy';
      button.removeAttribute('data-done');
    }, 1400);
  });
}

// ── Live preview ──────────────────────────────────────────────────────────────────────────────
const preview = $('preview');
const ctx = preview.getContext('2d', { alpha: false });
const a = [0, 0], b = [0, 0];
let hot = false, shownLink = '';

// Editor chrome over the floor image: the calibrated quad, its TV edge and the court's key lines.
function overlay(proj, grid, ratio) {
  const q = proj.quad;
  const quad = () => {
    ctx.beginPath();
    ctx.moveTo(q[0], q[1]);
    ctx.lineTo(q[2], q[3]);
    ctx.lineTo(q[4], q[5]);
    ctx.lineTo(q[6], q[7]);
    ctx.closePath();
  };
  const line = (u0, v0, u1, v1) => {
    proj.point(u0, v0, a);
    proj.point(u1, v1, b);
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
  };
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'lighter';
  quad();
  ctx.fillStyle = 'rgba(28,63,220,.2)';
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
  ctx.lineWidth = ratio;
  if (!grid) {
    ctx.beginPath();
    line(courtU(-1), 0, courtU(-1), 1);
    line(courtU(1), 0, courtU(1), 1);
    line(0, STRIKE_V, 1, STRIKE_V);
    ctx.strokeStyle = 'rgba(246,241,228,.2)';
    ctx.stroke();
  }
  quad();
  ctx.strokeStyle = 'rgba(246,241,228,.5)';
  ctx.stroke();
  ctx.beginPath();
  line(0, 0, 1, 0);
  ctx.strokeStyle = '#4b74ff';
  ctx.lineWidth = 3 * ratio;
  ctx.stroke();
  if (!grid) {
    ctx.font = `600 ${11 * ratio}px -apple-system, BlinkMacSystemFont, "Helvetica Neue", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(246,241,228,.72)';
    proj.point(.5, .08, a);
    ctx.fillText('TV', a[0], a[1]);
    proj.point(.5, .92, a);
    ctx.fillText('PLAYER', a[0], a[1]);
  }
}

function tick(now) {
  const ratio = Math.min(devicePixelRatio || 1, 2);
  const width = Math.round(preview.clientWidth * ratio), height = Math.round(preview.clientHeight * ratio);
  if (preview.width !== width || preview.height !== height) {
    preview.width = width;
    preview.height = height;
  }
  const c = config(), frame = link.frame();
  const proj = scene.draw(ctx, width, height, link.state, c, frame, now);
  if (proj) overlay(proj, c.grid, ratio);

  const canHit = !!frame && frame.canHit;
  if (canHit !== hot) swingButton.toggleAttribute('data-hot', hot = canHit);
  const text = link.connected ? `Connected · ${link.latency} ms`
    : everOnline ? 'Connection lost, retrying…' : 'Connecting to server…';
  if (text !== shownLink) linkText.textContent = shownLink = text;
  requestAnimationFrame(tick);
}

syncAim();
render(link.state);
link.subscribe(render);
loadInfo();
requestAnimationFrame(tick);
