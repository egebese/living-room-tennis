// Turns link frames into everything the TV draws: ball, trail, bounce mark, the
// opponent's skeleton and crowd energy. Both renderers read this and nothing else.
import { HALF_W, HALF_LEN, BALL_R, courtX, courtZ, ballY } from './tv-view.js';

export const FIG = 1.2; // opponent drawn slightly larger than life to read at baseline distance
export const TRAIL = 16;
export const TRAIL_LIFE = 0.2;

const OPP_Z = -HALF_LEN - 0.8;
const Z_MIN = -0.3;
const JUMP = 0.4; // larger z steps are a new ball, not motion
const THIGH = 0.45;
const SHIN = 0.45;
const UPPER = 0.3;
const FORE = 0.29;
const DRIVE_TIME = 0.55;
const SERVE_TIME = 0.7;
const JOINTS = ['hip', 'neck', 'head', 'shL', 'shR', 'elL', 'elR', 'haL', 'haR', 'hpL', 'hpR', 'knL', 'knR', 'ftL', 'ftR', 'rk1', 'rk2', 'rkd'];

// Keyframes: time, racket hand x y z, racket direction x y z. x is mirrored to the ball side.
const DRIVE = [
  [0, 0.06, 1.02, 0.3, 0.2, 0.95, 0.25],
  [0.3, 0.5, 1.2, -0.2, 0.65, 0.7, -0.3],
  [0.42, 0.6, 0.98, 0.34, 0.95, 0.12, 0.3],
  [0.64, 0.02, 1.4, 0.36, -0.75, 0.6, 0.25],
  [1, 0.06, 1.02, 0.3, 0.2, 0.95, 0.25]
];
// Contact at SERVE_HIT puts the racket head at the 2.25 m the served ball starts from.
const SERVE = [
  [0, 0.06, 1.02, 0.3, 0.2, 0.95, 0.25],
  [0.3, 0.3, 1.3, -0.2, -0.1, -0.6, -0.8],
  [0.45, 0.15, 1.4, 0.14, 0.05, 1, 0.1],
  [0.72, -0.25, 0.85, 0.35, -0.5, -0.8, 0.3],
  [1, 0.06, 1.02, 0.3, 0.2, 0.95, 0.25]
];
const SERVE_HIT = 0.45;
const SERVE_COIL = 0.3;
const READY = DRIVE[0];

function sample(keys, t, out) {
  let i = 1;
  while (i < keys.length - 1 && keys[i][0] < t) i++;
  const a = keys[i - 1];
  const b = keys[i];
  let k = (t - a[0]) / (b[0] - a[0]);
  k = k < 0 ? 0 : k > 1 ? 1 : k;
  for (let n = 0; n < 6; n++) out[n] = a[n + 1] + (b[n + 1] - a[n + 1]) * k;
  return out;
}

function set(v, x, y, z) {
  v[0] = x;
  v[1] = y;
  v[2] = z;
}

function ease(dt, rate) {
  return 1 - Math.exp(-dt * rate);
}

// Two-bone IK: writes the middle joint, pulls `b` back inside reach. (hx, hy, hz) is the bend side.
function ik(out, a, b, la, lb, hx, hy, hz) {
  let dx = b[0] - a[0];
  let dy = b[1] - a[1];
  let dz = b[2] - a[2];
  let d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
  const reach = (la + lb) * 0.999;
  if (d > reach) {
    const k = reach / d;
    dx *= k;
    dy *= k;
    dz *= k;
    d = reach;
    set(b, a[0] + dx, a[1] + dy, a[2] + dz);
  }
  const ux = dx / d;
  const uy = dy / d;
  const uz = dz / d;
  const along = (la * la - lb * lb + d * d) / (2 * d);
  const off = Math.sqrt(Math.max(0, la * la - along * along));
  const dot = hx * ux + hy * uy + hz * uz;
  const px = hx - dot * ux;
  const py = hy - dot * uy;
  const pz = hz - dot * uz;
  const pl = Math.sqrt(px * px + py * py + pz * pz) || 1e-6;
  set(out, a[0] + ux * along + px / pl * off, a[1] + uy * along + py / pl * off, a[2] + uz * along + pz / pl * off);
}

// i = 0 is the newest trail sample.
export function trailPoint(stage, i) {
  return stage.trail[(stage.trailHead - 1 - i + TRAIL * 2) % TRAIL];
}

export function createStage() {
  const joints = {};
  JOINTS.forEach(function (name) { joints[name] = [0, 0, 0]; });
  const trail = [];
  for (let i = 0; i < TRAIL; i++) trail.push({ x: 0, y: 0, z: 0, t: 0 });
  const pose = [0, 0, 0, 0, 0, 0];

  let seen = false;
  let px = 0;
  let pz = 0;
  let vz = 0;
  let lastBounce = 0;
  let markLive = false;
  let primed = false;
  let vx = 0;
  let stride = 0;
  let side = 1;
  let sideF = 1;
  let swingT = -1;
  let swingKeys = DRIVE;
  let sinceSwing = 9;
  let lastPhase = '';
  let cheer = 0;

  const stage = {
    time: 0,
    dt: 1 / 60,
    phase: 'idle',
    canHit: false,
    crowd: 0.25,
    ball: { on: false, x: 0, y: 0, z: 0, shadow: 0 },
    trail,
    trailHead: 0,
    trailLen: 0,
    mark: { k: 0, x: 0, z: 0 },
    opp: { x: 0, z: OPP_Z, joints, grip: joints.haR },
    seam: { seq: 0, x: 0, out: true },
    update
  };

  function push(x, y, z) {
    const p = trail[stage.trailHead];
    p.x = x;
    p.y = y;
    p.z = z;
    p.t = stage.time;
    stage.trailHead = (stage.trailHead + 1) % TRAIL;
    if (stage.trailLen < TRAIL) stage.trailLen++;
  }

  function seam(x, out) {
    stage.seam.seq++;
    stage.seam.x = x;
    stage.seam.out = out;
  }

  function swing(keys, at) {
    swingKeys = keys;
    swingT = at;
    sinceSwing = 0;
  }

  function foot(out, sgn, phase, run, dir) {
    set(out, sgn * 0.21 + dir * 0.3 * run * Math.sin(phase), 0.07 + 0.2 * run * Math.max(0, Math.cos(phase)), 0.04);
  }

  function update(f, now) {
    const time = now / 1000;
    const dt = Math.min(0.1, Math.max(1 / 240, time - stage.time));
    stage.time = time;
    stage.dt = dt;
    stage.phase = f.phase;
    stage.canHit = !!f.canHit;

    // Ball
    const ball = stage.ball;
    const vis = !!f.visible && typeof f.z === 'number';
    let draw = false;
    let pvz = vz;
    if (vis) {
      const x = f.x;
      const z = f.z;
      let bx = x;
      let bz = z;
      draw = z <= 1 && z >= Z_MIN;
      if (seen && Math.abs(z - pz) < JUMP) {
        vz = (z - pz) / dt;
        if (pz < 1 && z > 1) {
          // Leaving for the floor: one last frame pinned on the edge so travel never gaps.
          bx = px + (x - px) * (1 - pz) / (z - pz);
          bz = 1;
          draw = true;
          seam(bx, true);
        } else if (pz > 1 && z <= 1) {
          const ex = px + (x - px) * (pz - 1) / (pz - z);
          seam(ex, false);
          push(courtX(ex), 0, HALF_LEN);
        }
      } else {
        stage.trailLen = 0;
        vz = 0;
        pvz = 0;
      }
      if (draw) {
        ball.x = courtX(bx);
        ball.z = courtZ(bz);
        ball.y = ballY(f.h || 0, bz);
        ball.shadow = Math.min(1, ball.y / BALL_R);
        push(ball.x, ball.y, ball.z);
      }
      px = x;
      pz = z;
    } else {
      vz = 0;
    }
    seen = vis;
    ball.on = draw;

    // Bounce mark on the TV half of the court
    const bounce = f.bounce || 0;
    if (bounce > lastBounce + 0.25) {
      markLive = draw && pz < 1;
      if (markLive) {
        stage.mark.x = ball.x;
        stage.mark.z = ball.z;
      }
    }
    stage.mark.k = markLive ? bounce : 0;
    lastBounce = bounce;

    // Opponent travel
    const o = stage.opp;
    const tx = (f.opponentX || 0) * HALF_W;
    if (!primed) {
      o.x = tx;
      primed = true;
    }
    const ox = o.x;
    o.x += (tx - o.x) * ease(dt, 16);
    vx += ((o.x - ox) / dt - vx) * ease(dt, 10);
    stride += Math.abs(vx) * dt * 3.6;
    const run = Math.min(1, Math.abs(vx) / 1.6);
    const dir = vx >= 0 ? 1 : -1;

    // Swings: the serve wind-up follows the phase clock and strikes as it ends; rally
    // strokes are timed from the ball so contact lands as it reaches the baseline.
    sinceSwing += dt;
    if (f.phase === 'serve') {
      const p = Math.max(0, Math.min(1, f.progress || 0));
      const coil = Math.min(1, p / 0.82);
      swing(SERVE, p < 0.82 ? SERVE_COIL * coil * coil * (3 - 2 * coil) : SERVE_COIL + (SERVE_HIT - SERVE_COIL) * (p - 0.82) / 0.18);
    } else if (swingT >= 0) {
      swingT += dt / (swingKeys === SERVE ? SERVE_TIME : DRIVE_TIME);
      if (swingT >= 1) swingT = -1;
    } else if (draw && sinceSwing > 0.4) {
      if (vz < -0.02 && f.z < 0.5 && f.z - 0.03 < -vz * 0.42 * DRIVE_TIME) {
        side = ball.x >= o.x ? 1 : -1;
        swing(DRIVE, 0);
      } else if (vz > 0.08 && pvz <= 0.02 && f.z < 0.3) {
        side = ball.x >= o.x ? 1 : -1;
        swing(DRIVE, 0.36);
      }
    } else if (f.phase === 'idle' && sinceSwing > 3.6) {
      side = -side;
      swing(DRIVE, 0);
    }
    sideF += (side - sideF) * ease(dt, 12);

    // Skeleton, local metres, feet on the ground at the origin
    const J = joints;
    const sw = swingT >= 0 ? Math.sin(Math.PI * Math.min(1, swingT * 1.5)) : 0;
    const bob = run < 0.15 ? Math.sin(time * 7.5) * 0.016 : Math.sin(stride * 2) * 0.024 * run;
    const hipY = 0.8 + 0.04 * run - 0.04 * sw + bob;
    const lean = Math.max(-0.16, Math.min(0.16, vx * 0.05)) + sideF * 0.08 * sw;
    const lift = hipY - 0.8;
    set(J.hip, lean * 0.3, hipY, 0);
    set(J.neck, lean, hipY + 0.54, 0.06);
    set(J.head, lean * 1.2, hipY + 0.75, 0.09);
    set(J.shL, lean - 0.2, hipY + 0.5, 0.06);
    set(J.shR, lean + 0.2, hipY + 0.5, 0.06);
    set(J.hpL, lean * 0.3 - 0.12, hipY, 0);
    set(J.hpR, lean * 0.3 + 0.12, hipY, 0);
    foot(J.ftL, -1, stride, run, dir);
    foot(J.ftR, 1, stride + Math.PI, run, dir);
    ik(J.knL, J.hpL, J.ftL, THIGH, SHIN, dir * 0.25 * run, 0.1, 1);
    ik(J.knR, J.hpR, J.ftR, THIGH, SHIN, dir * 0.25 * run, 0.1, 1);

    if (swingT >= 0) sample(swingKeys, swingT, pose);
    else for (let n = 0; n < 6; n++) pose[n] = READY[n + 1];

    const rs = sideF >= 0 ? 1 : -1;
    const rSh = rs > 0 ? J.shR : J.shL;
    const rEl = rs > 0 ? J.elR : J.elL;
    const rHa = rs > 0 ? J.haR : J.haL;
    const oSh = rs > 0 ? J.shL : J.shR;
    const oEl = rs > 0 ? J.elL : J.elR;
    const oHa = rs > 0 ? J.haL : J.haR;
    o.grip = rHa;

    set(rHa, lean + pose[0] * sideF, pose[1] + lift, pose[2]);
    ik(rEl, rSh, rHa, UPPER, FORE, rs * 0.4, -1, -0.35);
    const rx = pose[3] * sideF;
    const rl = Math.sqrt(rx * rx + pose[4] * pose[4] + pose[5] * pose[5]) || 1;
    set(J.rkd, rx / rl, pose[4] / rl, pose[5] / rl);
    set(J.rk1, rHa[0] + J.rkd[0] * 0.3, rHa[1] + J.rkd[1] * 0.3, rHa[2] + J.rkd[2] * 0.3);
    set(J.rk2, rHa[0] + J.rkd[0] * 0.5, rHa[1] + J.rkd[1] * 0.5, rHa[2] + J.rkd[2] * 0.5);

    // Free hand: on the racket throat when ready, out for balance in a swing, up for a toss
    const toss = swingKeys === SERVE && swingT >= 0 && swingT < SERVE_HIT ? Math.min(1, swingT / 0.12, (SERVE_HIT - swingT) / 0.12) : 0;
    let hx = rHa[0] + J.rkd[0] * 0.14;
    let hy = rHa[1] + J.rkd[1] * 0.14;
    let hz = rHa[2] + J.rkd[2] * 0.14;
    hx += (lean - rs * 0.36 - hx) * sw;
    hy += (1.1 + lift - hy) * sw;
    hz += (0.14 - hz) * sw;
    hx += (lean - rs * 0.2 - hx) * toss;
    hy += (1.95 + lift - hy) * toss;
    hz += (0.2 - hz) * toss;
    set(oHa, hx, hy, hz);
    ik(oEl, oSh, oHa, UPPER, FORE, -rs * 0.4, -1, -0.35);

    // Crowd
    if (f.phase !== lastPhase) {
      if (f.phase === 'point' || f.phase === 'over') cheer = f.winner === 'you' ? 1 : 0.6;
      lastPhase = f.phase;
    }
    if (f.phase === 'over' && cheer < 0.8) cheer = 0.8;
    cheer *= Math.exp(-dt * 0.7);
    const mood = Math.min(1, 0.22 + Math.min(f.rally || 0, 14) * 0.028 + cheer * 0.7);
    stage.crowd += (mood - stage.crowd) * ease(dt, 4);
  }

  return stage;
}
