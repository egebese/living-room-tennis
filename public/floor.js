import { connect } from './client.js';
import { createFloorScene } from './projection-render.js';

const canvas = document.getElementById('floor');
const status = document.getElementById('status');
const prompt = document.getElementById('fullscreen');
const ctx = canvas.getContext('2d', { alpha: false });
const link = connect('floor');
const scene = createFloorScene();

link.subscribe(state => { status.hidden = !!state; });

// Fullscreen: Safari on macOS still ships the prefixed API; iPhone has none, so the prompt stays hidden.
const root = document.documentElement;
const enter = root.requestFullscreen || root.webkitRequestFullscreen;
const current = () => document.fullscreenElement || document.webkitFullscreenElement;
const syncPrompt = () => { prompt.hidden = !enter || !!current(); };
let lock = null;

async function keepAwake() {
  if (!navigator.wakeLock || lock || document.hidden) return;
  try {
    lock = await navigator.wakeLock.request('screen');
    lock.addEventListener('release', () => { lock = null; });
  } catch {
    // The browser may refuse on low battery; the display then follows the system sleep timer.
  }
}
function goFullscreen() {
  keepAwake();
  if (enter && !current()) Promise.resolve(enter.call(root, { navigationUI: 'hide' })).catch(() => {});
}

// click, not pointerdown: a touch only grants fullscreen permission once the finger lifts.
document.addEventListener('click', goFullscreen);
document.addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.repeat) {
    event.preventDefault();
    goFullscreen();
  }
});
document.addEventListener('fullscreenchange', syncPrompt);
document.addEventListener('webkitfullscreenchange', syncPrompt);
document.addEventListener('visibilitychange', keepAwake);
syncPrompt();

// A resting pointer must not sit lit on the floor.
let idle = 0;
function wake() {
  document.body.classList.remove('is-idle');
  clearTimeout(idle);
  idle = setTimeout(() => document.body.classList.add('is-idle'), 2200);
}
document.addEventListener('pointermove', wake);
wake();

function paint(now) {
  const ratio = Math.min(devicePixelRatio || 1, 2);
  const width = Math.round(canvas.clientWidth * ratio), height = Math.round(canvas.clientHeight * ratio);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const state = link.state;
  scene.draw(ctx, width, height, state, state && state.config, link.frame(), now);
  requestAnimationFrame(paint);
}
requestAnimationFrame(paint);
