// TV role: mounts the arena, feeds it link frames and keeps the scoreboard and calls in step.
import { connect } from './client.js';
import { createStage } from './tv-stage.js';
import { createFlat } from './tv-flat.js';

const link = connect('tv');
const stage = createStage();
const $ = function (id) { return document.getElementById(id); };
const ui = {
  root: $('tv'), mount: $('stage'), you: $('you'), cpu: $('cpu'), rally: $('rally'), best: $('best'),
  call: $('call'), kicker: $('kicker'), title: $('title'), sub: $('sub'),
  floor: $('peer-floor'), racket: $('peer-racket'), seam: $('seam'), grid: $('grid')
};

// Stand-in frame until the link has synced: last known score, no ball.
const rest = {
  phase: 'idle', rally: 0, best: 0, you: 0, cpu: 0, winner: null, peers: null, config: null,
  x: 0, z: 0, h: 0, opponentX: 0, visible: false, canHit: false, bounce: 0, progress: 0, t: 0
};
const shown = {
  linked: null, phase: null, winner: null, you: -1, cpu: -1, rally: -1, best: -1,
  floor: -1, racket: -1, grid: null, hit: null, seam: 0
};
let view = null;
let aim = 0;
let still = 0;

function resting() {
  const s = link.state;
  rest.phase = s ? s.phase : 'idle';
  rest.rally = s ? s.rally : 0;
  rest.best = s ? s.best : 0;
  rest.you = s ? s.you : 0;
  rest.cpu = s ? s.cpu : 0;
  rest.winner = s ? s.winner : null;
  rest.peers = s ? s.peers : null;
  rest.config = s ? s.config : null;
  return rest;
}

function restart(el, name) {
  el.classList.remove(name);
  void el.offsetWidth;
  el.classList.add(name);
}

function score(el, value) {
  el.textContent = value;
  restart(el, 'is-bump');
}

function announce(tone, kicker, title, sub) {
  ui.kicker.textContent = kicker;
  ui.title.textContent = title;
  ui.sub.textContent = sub;
  ui.call.dataset.tone = tone;
  ui.call.dataset.show = tone ? '1' : '0';
}

function hud(f) {
  if (f.canHit !== shown.hit) {
    shown.hit = f.canHit;
    ui.root.dataset.hit = f.canHit ? '1' : '0';
  }
  if (stage.seam.seq !== shown.seam) {
    shown.seam = stage.seam.seq;
    ui.seam.style.left = 50 + 42 * stage.seam.x + '%';
    restart(ui.seam, 'is-live');
  }

  const linked = link.connected && !!link.state;
  const floor = f.peers ? f.peers.floor : 0;
  const racket = f.peers ? f.peers.racket : 0;
  const grid = !!(f.config && f.config.grid);
  if (linked === shown.linked && f.phase === shown.phase && f.winner === shown.winner && f.you === shown.you &&
    f.cpu === shown.cpu && f.rally === shown.rally && f.best === shown.best && floor === shown.floor &&
    racket === shown.racket && grid === shown.grid) return;

  if (f.you !== shown.you) score(ui.you, f.you);
  if (f.cpu !== shown.cpu) score(ui.cpu, f.cpu);
  if (f.rally !== shown.rally) score(ui.rally, f.rally);
  if (f.best !== shown.best) ui.best.textContent = f.best;
  ui.floor.dataset.on = floor ? '1' : '0';
  ui.racket.dataset.on = racket ? '1' : '0';
  ui.grid.hidden = !grid;
  ui.root.dataset.phase = linked ? f.phase : 'off';

  const tally = f.you + ' – ' + f.cpu;
  if (!linked) announce('lockup', 'LIVING ROOM TENNIS', 'CONNECTING', 'Waiting for the server');
  else if (f.phase === 'idle') announce('lockup', 'NIGHT MATCH · FIRST TO 7', 'LIVING ROOM TENNIS', 'Press OK to start');
  else if (f.phase === 'serve') announce('tag', 'SERVE', '', '');
  else if (f.phase === 'point') announce(f.winner === 'you' ? 'you' : 'cpu', 'POINT', f.winner === 'you' ? 'YOU' : 'RIVAL', tally);
  else if (f.phase === 'paused') announce('lockup', tally, 'PAUSED', 'Press OK to resume');
  else if (f.phase === 'over') announce(f.winner === 'you' ? 'you' : 'cpu', 'MATCH OVER · ' + tally, f.winner === 'you' ? 'YOU WIN' : 'RIVAL WINS', 'Press OK for a new match');
  else announce('', '', '', '');

  shown.linked = linked;
  shown.phase = f.phase;
  shown.winner = f.winner;
  shown.you = f.you;
  shown.cpu = f.cpu;
  shown.rally = f.rally;
  shown.best = f.best;
  shown.floor = floor;
  shown.racket = racket;
  shown.grid = grid;
}

function tick(now) {
  requestAnimationFrame(tick);
  const f = link.frame() || resting();
  stage.update(f, now);
  if (view) view.render(stage);
  hud(f);
}

function fit() {
  if (view) view.resize(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1);
}

function mount(make) {
  const canvas = document.createElement('canvas');
  canvas.className = 'tv-canvas';
  const next = make(canvas);
  if (view) {
    view.dispose();
    ui.mount.removeChild(view.canvas);
  }
  next.canvas = canvas;
  view = next;
  ui.mount.appendChild(canvas);
  ui.root.dataset.view = view.kind;
  fit();
}

async function boot() {
  if (!/[?&]flat\b/.test(location.search)) {
    try {
      const arena = await import('./tv-arena.js');
      mount(function (canvas) {
        return arena.createArena(canvas, function () { mount(createFlat); });
      });
    } catch (error) {
      console.warn('Living Room Tennis: WebGL arena unavailable, using the 2D view.', error);
    }
  }
  if (!view) mount(createFlat);
}

function fullscreen(toggle) {
  const d = document;
  const el = d.documentElement;
  if (d.fullscreenElement || d.webkitFullscreenElement) {
    if (toggle) (d.exitFullscreen || d.webkitExitFullscreen).call(d);
    return;
  }
  const request = el.requestFullscreen || el.webkitRequestFullscreen;
  if (!request) return;
  try {
    const done = request.call(el);
    if (done && done.catch) done.catch(function () {});
  } catch (error) { /* fullscreen refused by the device */ }
}

function start() {
  link.audio();
  fullscreen(false);
  const s = link.state;
  if (link.connected && s && (s.phase === 'idle' || s.phase === 'over' || s.phase === 'paused')) link.send({ type: 'start' });
}

function pause() {
  const s = link.state;
  if (!link.connected || !s) return;
  if (s.phase === 'paused') link.send({ type: 'start' });
  else if (s.phase === 'serve' || s.phase === 'in' || s.phase === 'out' || s.phase === 'point') link.send({ type: 'pause' });
}

function hit() {
  link.audio();
  if (link.connected) link.send({ type: 'swing', power: 0.8, aim: aim || (Math.random() * 2 - 1) * 0.6 });
}

function stir() {
  ui.root.classList.remove('is-still');
  clearTimeout(still);
  still = setTimeout(function () { ui.root.classList.add('is-still'); }, 2500);
}

window.addEventListener('keydown', function (e) {
  const key = e.key;
  if (key === 'ArrowLeft') aim = -0.8;
  else if (key === 'ArrowRight') aim = 0.8;
  if (e.repeat) return;
  if (key === 'Enter' || e.keyCode === 13) {
    e.preventDefault();
    start();
  } else if (key === ' ' || key === 'Spacebar' || e.code === 'Space') {
    e.preventDefault();
    hit();
  } else if (key === 'p' || key === 'P' || key === 'Pause' || key === 'MediaPlayPause') {
    pause();
  } else if (key === 'f' || key === 'F') {
    fullscreen(true);
  }
});
window.addEventListener('keyup', function (e) {
  if ((e.key === 'ArrowLeft' && aim < 0) || (e.key === 'ArrowRight' && aim > 0)) aim = 0;
});
window.addEventListener('click', start);
window.addEventListener('mousemove', stir);
window.addEventListener('resize', fit);

[-1, -0.5, 0, 0.5, 1].forEach(function (x) {
  const mark = document.createElement('i');
  mark.style.left = 50 + 42 * x + '%';
  mark.dataset.x = x > 0 ? '+' + x : String(x);
  ui.grid.appendChild(mark);
});

stir();
boot();
requestAnimationFrame(tick);
