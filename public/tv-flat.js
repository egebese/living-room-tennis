// 2D canvas fallback for screens without WebGL. Same stage, same perspective, flatter paint.
import {
  HALF_D, HALF_LEN, NET_H, NET_POST_H, NET_HALF, BALL_R, WALL, BACK, WALL_H,
  STAND_RUN, STAND_RISE, SIGN_X, SIGN_Y, SIGN_H, COLORS, CROWD,
  netTop, courtLines, makeCamera, seeded
} from './tv-view.js';
import { fillFal } from './fal.js';
import { FIG, TRAIL_LIFE, trailPoint } from './tv-stage.js';

const BACK_Z = -HALF_LEN - BACK;
const CLIP_Z = HALF_LEN + 1.2; // ground is cut just past the bottom edge, safely in front of the camera
const SIDE_Z = 4; // side walls and stands leave the frame before this depth
const TAU = Math.PI * 2;
const SHADOW_BONES = ['hpL', 'knL', 'knL', 'ftL', 'hpR', 'knR', 'knR', 'ftR', 'hip', 'neck', 'neck', 'head', 'shL', 'elL', 'elL', 'haL', 'shR', 'elR', 'elR', 'haR'];
const LIMBS = [
  ['hpL', 'knL', 0.15, COLORS.skin], ['hpR', 'knR', 0.15, COLORS.skin],
  ['hpL', 'mdL', 0.18, COLORS.navy], ['hpR', 'mdR', 0.18, COLORS.navy],
  ['knL', 'ftL', 0.11, COLORS.skin], ['knR', 'ftR', 0.11, COLORS.skin],
  ['hip', 'neck', 0.36, COLORS.line], ['neck', 'head', 0.09, COLORS.skin],
  ['shL', 'elL', 0.11, COLORS.line], ['shR', 'elR', 0.11, COLORS.line],
  ['elL', 'haL', 0.09, COLORS.skin], ['elR', 'haR', 0.09, COLORS.skin]
];

function makeGlow() {
  const c = document.createElement('canvas');
  c.width = c.height = 96;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(48, 48, 0, 48, 48, 48);
  grad.addColorStop(0, 'rgba(217,255,67,0.6)');
  grad.addColorStop(0.4, 'rgba(217,255,67,0.22)');
  grad.addColorStop(1, 'rgba(217,255,67,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 96, 96);
  return c;
}

export function createFlat(canvas) {
  const g = canvas.getContext('2d', { alpha: false });
  const backdrop = document.createElement('canvas');
  const glow = makeGlow();
  const a = { u: 0, v: 0, s: 0 };
  const b = { u: 0, v: 0, s: 0 };
  const mid = { mdL: [0, 0, 0], mdR: [0, 0, 0] };
  const sparks = [];
  const flashes = [];
  for (let i = 0; i < 8; i++) flashes.push({ i: 0, k: 0 });
  let W = 0;
  let H = 0;
  let cam = null;
  let due = 0;

  function P(X, Y, Z, out) {
    cam.project(X, Y, Z, out);
    out.u *= W;
    out.v *= H;
    out.s *= H;
    return out;
  }

  function poly(c, fill, points) {
    c.beginPath();
    for (let i = 0; i < points.length; i++) {
      P(points[i][0], points[i][1], points[i][2], a);
      if (i) c.lineTo(a.u, a.v);
      else c.moveTo(a.u, a.v);
    }
    c.closePath();
    c.fillStyle = fill;
    c.fill();
  }

  function paint() {
    const c = backdrop.getContext('2d');
    const rnd = seeded(11);
    const out = WALL + STAND_RUN;
    const top = WALL_H + STAND_RISE;
    const deep = BACK_Z - STAND_RUN;
    sparks.length = 0;

    c.fillStyle = COLORS.ink;
    c.fillRect(0, 0, W, H);
    poly(c, COLORS.apron, [[-40, 0, BACK_Z], [40, 0, BACK_Z], [40, 0, CLIP_Z], [-40, 0, CLIP_Z]]);

    // Stands
    poly(c, COLORS.seat, [[-out, top, deep], [out, top, deep], [WALL, WALL_H, BACK_Z], [-WALL, WALL_H, BACK_Z]]);
    poly(c, COLORS.seat, [[-WALL, WALL_H, BACK_Z], [-out, top, deep], [-out, top, SIDE_Z], [-WALL, WALL_H, SIDE_Z]]);
    poly(c, COLORS.seat, [[WALL, WALL_H, BACK_Z], [out, top, deep], [out, top, SIDE_Z], [WALL, WALL_H, SIDE_Z]]);
    const person = function (X, Y, Z) {
      if (rnd() < 0.1) return;
      P(X, Y, Z, a);
      if (a.u < -20 || a.u > W + 20 || a.v < -20 || a.v > H + 20) return;
      const w = a.s * 0.46;
      const h = a.s * 0.44;
      c.fillStyle = CROWD.body[rnd() * CROWD.body.length | 0];
      c.fillRect(a.u - w / 2, a.v - h * 0.2, w, h);
      c.fillStyle = CROWD.head[rnd() * CROWD.head.length | 0];
      c.beginPath();
      c.arc(a.u, a.v - h * 0.45, w * 0.26, 0, TAU);
      c.fill();
      if (sparks.length < 1200 && rnd() < 0.14) sparks.push(a.u, a.v - h * 0.45);
    };
    for (let r = 23; r >= 0; r--) {
      const v = (r + 0.5) / 24;
      const reach = WALL + v * STAND_RUN;
      const y = WALL_H + v * STAND_RISE + 0.3;
      const z = BACK_Z - v * STAND_RUN;
      for (let x = -reach + 0.3; x < reach; x += 0.62) person(x, y, z);
      for (let d = z + 0.3; d < SIDE_Z; d += 0.62) {
        person(-reach, y, d);
        person(reach, y, d);
      }
    }
    P(0, WALL_H, BACK_Z, a);
    const haze = c.createLinearGradient(0, 0, 0, a.v);
    haze.addColorStop(0, 'rgba(7,11,31,0.6)');
    haze.addColorStop(1, 'rgba(7,11,31,0.12)');
    c.fillStyle = haze;
    c.fillRect(0, 0, W, a.v);

    // Walls and signage
    P(0, 0, BACK_Z, b);
    const pad = c.createLinearGradient(0, a.v, 0, b.v);
    pad.addColorStop(0, '#0d1640');
    pad.addColorStop(1, '#080d26');
    poly(c, pad, [[-WALL, WALL_H, BACK_Z], [WALL, WALL_H, BACK_Z], [WALL, 0, BACK_Z], [-WALL, 0, BACK_Z]]);
    poly(c, COLORS.wall, [[-WALL, WALL_H, BACK_Z], [-WALL, WALL_H, SIDE_Z], [-WALL, 0, SIDE_Z], [-WALL, 0, BACK_Z]]);
    poly(c, COLORS.wall, [[WALL, WALL_H, BACK_Z], [WALL, WALL_H, SIDE_Z], [WALL, 0, SIDE_Z], [WALL, 0, BACK_Z]]);
    c.strokeStyle = 'rgba(246,241,228,0.34)';
    c.lineWidth = Math.max(1, H / 540);
    c.beginPath();
    P(-WALL, WALL_H, SIDE_Z, a);
    c.moveTo(a.u, a.v);
    P(-WALL, WALL_H, BACK_Z, a);
    c.lineTo(a.u, a.v);
    P(WALL, WALL_H, BACK_Z, a);
    c.lineTo(a.u, a.v);
    P(WALL, WALL_H, SIDE_Z, a);
    c.lineTo(a.u, a.v);
    c.stroke();
    c.fillStyle = COLORS.line;
    for (let s = -1; s <= 1; s += 2) {
      P(s * SIGN_X, SIGN_Y - SIGN_H / 2, BACK_Z, a);
      P(s * SIGN_X, SIGN_Y + SIGN_H / 2, BACK_Z, b);
      fillFal(c, (a.u + b.u) / 2, (a.v + b.v) / 2, a.v - b.v);
    }

    // Court
    poly(c, COLORS.court, [[-HALF_D, 0, -HALF_LEN], [HALF_D, 0, -HALF_LEN], [HALF_D, 0, CLIP_Z], [-HALF_D, 0, CLIP_Z]]);
    courtLines(CLIP_Z).forEach(function (l) {
      poly(c, COLORS.line, [[l[0], 0, l[1]], [l[2], 0, l[1]], [l[2], 0, l[3]], [l[0], 0, l[3]]]);
    });
    poly(c, 'rgba(2,4,15,0.22)', [[-NET_HALF, 0, -0.35], [NET_HALF, 0, -0.35], [NET_HALF, 0, 0.35], [-NET_HALF, 0, 0.35]]);
  }

  function crowd(stage) {
    const fade = Math.exp(-stage.dt * 16);
    const count = sparks.length / 2;
    due = Math.min(4, due + stage.dt * (1.5 + stage.crowd * stage.crowd * 36));
    const r = Math.max(1.5, H / 360);
    g.fillStyle = '#fffaf0';
    for (let i = 0; i < flashes.length; i++) {
      const f = flashes[i];
      f.k *= fade;
      if (f.k < 0.05 && due >= 1 && count) {
        due -= 1;
        f.i = (Math.random() * count | 0) * 2;
        f.k = 1;
      }
      if (f.k >= 0.05) {
        g.globalAlpha = f.k;
        g.fillRect(sparks[f.i] - r, sparks[f.i + 1] - r, r * 2, r * 2);
      }
    }
    g.globalAlpha = 1;
  }

  function opponent(opp) {
    const J = opp.joints;
    const jp = function (j, out) {
      return P(opp.x + j[0] * FIG, j[1] * FIG, opp.z + j[2] * FIG, out);
    };
    const sp = function (j, lx, out) {
      const y = j[1] * FIG;
      return P(opp.x + j[0] * FIG + y * lx, 0, opp.z + j[2] * FIG + y * 0.8, out);
    };
    for (let n = 0; n < 3; n++) {
      mid.mdL[n] = J.hpL[n] + (J.knL[n] - J.hpL[n]) * 0.55;
      mid.mdR[n] = J.hpR[n] + (J.knR[n] - J.hpR[n]) * 0.55;
    }
    P(opp.x, 0, opp.z, a);
    const unit = a.s * FIG;

    // Two tower shadows thrown toward the camera
    g.strokeStyle = 'rgba(2,4,15,0.3)';
    g.lineWidth = Math.max(2, unit * 0.15);
    for (let lx = -0.67; lx < 1; lx += 1.34) {
      g.beginPath();
      for (let i = 0; i < SHADOW_BONES.length; i += 2) {
        sp(J[SHADOW_BONES[i]], lx, a);
        sp(J[SHADOW_BONES[i + 1]], lx, b);
        g.moveTo(a.u, a.v);
        g.lineTo(b.u, b.v);
      }
      sp(opp.grip, lx, a);
      sp(J.rk2, lx, b);
      g.moveTo(a.u, a.v);
      g.lineTo(b.u, b.v);
      g.stroke();
    }

    for (let i = 0; i < LIMBS.length; i++) {
      const l = LIMBS[i];
      jp(J[l[0]], a);
      jp(J[l[1]] || mid[l[1]], b);
      g.strokeStyle = l[3];
      g.lineWidth = Math.max(1.5, unit * l[2]);
      g.beginPath();
      g.moveTo(a.u, a.v);
      g.lineTo(b.u, b.v);
      g.stroke();
    }
    g.fillStyle = COLORS.line;
    for (let i = 0; i < 2; i++) {
      jp(i ? J.ftR : J.ftL, a);
      g.beginPath();
      g.ellipse(a.u, a.v, unit * 0.09, unit * 0.06, 0, 0, TAU);
      g.fill();
    }
    jp(J.head, a);
    g.fillStyle = COLORS.skin;
    g.beginPath();
    g.arc(a.u, a.v, unit * 0.12, 0, TAU);
    g.fill();
    g.fillStyle = COLORS.navy;
    g.beginPath();
    g.arc(a.u, a.v - unit * 0.02, unit * 0.125, Math.PI, TAU);
    g.fill();

    // Racket
    jp(opp.grip, a);
    jp(J.rk1, b);
    g.strokeStyle = COLORS.navy;
    g.lineWidth = Math.max(1.5, unit * 0.05);
    g.beginPath();
    g.moveTo(a.u, a.v);
    g.lineTo(b.u, b.v);
    g.stroke();
    jp(J.rk2, a);
    g.beginPath();
    g.ellipse(a.u, a.v, unit * 0.2, unit * 0.15, Math.atan2(a.v - b.v, a.u - b.u), 0, TAU);
    g.fillStyle = 'rgba(246,241,228,0.22)';
    g.fill();
    g.strokeStyle = COLORS.line;
    g.lineWidth = Math.max(1.5, unit * 0.035);
    g.stroke();
  }

  function net() {
    const n = 12;
    g.beginPath();
    for (let i = 0; i <= n; i++) {
      const x = -NET_HALF + 2 * NET_HALF * i / n;
      P(x, netTop(x), 0, a);
      if (i) g.lineTo(a.u, a.v);
      else g.moveTo(a.u, a.v);
    }
    P(NET_HALF, 0, 0, a);
    g.lineTo(a.u, a.v);
    P(-NET_HALF, 0, 0, a);
    g.lineTo(a.u, a.v);
    g.closePath();
    g.fillStyle = 'rgba(5,8,26,0.42)';
    g.fill();

    g.beginPath();
    for (let x = -NET_HALF + 0.4; x < NET_HALF - 0.2; x += 0.4) {
      P(x, 0, 0, a);
      g.moveTo(a.u, a.v);
      P(x, netTop(x), 0, a);
      g.lineTo(a.u, a.v);
    }
    for (let y = 0.3; y < 0.8; y += 0.3) {
      P(-NET_HALF, y, 0, a);
      g.moveTo(a.u, a.v);
      P(NET_HALF, y, 0, a);
      g.lineTo(a.u, a.v);
    }
    g.strokeStyle = 'rgba(4,6,20,0.5)';
    g.lineWidth = Math.max(1, H / 900);
    g.stroke();

    g.beginPath();
    for (let i = 0; i <= n; i++) {
      const x = -NET_HALF + 2 * NET_HALF * i / n;
      P(x, netTop(x) - 0.035, 0, a);
      if (i) g.lineTo(a.u, a.v);
      else g.moveTo(a.u, a.v);
    }
    g.strokeStyle = COLORS.line;
    g.lineWidth = Math.max(2, a.s * 0.07);
    g.stroke();
    P(0, 0, 0, a);
    P(0, NET_H, 0, b);
    g.lineWidth = Math.max(1.5, a.s * 0.06);
    g.beginPath();
    g.moveTo(a.u, a.v);
    g.lineTo(b.u, b.v);
    g.stroke();

    g.strokeStyle = '#0a0f28';
    g.lineWidth = Math.max(2, a.s * 0.11);
    g.lineCap = 'butt';
    g.beginPath();
    for (let s = -1; s <= 1; s += 2) {
      P(s * NET_HALF, 0, 0, a);
      g.moveTo(a.u, a.v);
      P(s * NET_HALF, NET_POST_H, 0, a);
      g.lineTo(a.u, a.v);
    }
    g.stroke();
    g.lineCap = 'round';
  }

  function ball(stage) {
    const m = stage.mark;
    if (m.k > 0.01) {
      P(m.x, 0, m.z, a);
      const r = a.s * BALL_R * (2 + (1 - m.k) * 5);
      g.globalAlpha = m.k * 0.8;
      g.strokeStyle = COLORS.line;
      g.lineWidth = Math.max(1.5, r * 0.2);
      g.beginPath();
      g.ellipse(a.u, a.v, r, r * 0.4, 0, 0, TAU);
      g.stroke();
      g.globalAlpha = 1;
    }

    g.strokeStyle = COLORS.lime;
    let prev = false;
    for (let i = 0; i < stage.trailLen; i++) {
      const p = trailPoint(stage, i);
      const k = 1 - (stage.time - p.t) / TRAIL_LIFE;
      if (k <= 0) break;
      P(p.x, p.y, p.z, a);
      if (prev) {
        g.globalAlpha = k * k * 0.5;
        g.lineWidth = Math.max(1.5, a.s * BALL_R * 1.7 * (0.35 + 0.65 * k));
        g.beginPath();
        g.moveTo(b.u, b.v);
        g.lineTo(a.u, a.v);
        g.stroke();
      }
      b.u = a.u;
      b.v = a.v;
      prev = true;
    }
    g.globalAlpha = 1;

    const s = stage.ball;
    if (!s.on) return;
    P(s.x, 0, s.z, a);
    const sr = a.s * BALL_R * (1.9 + s.y * 0.5);
    g.fillStyle = 'rgba(2,4,15,' + (s.shadow * 0.5 / (1 + s.y * 0.45)).toFixed(3) + ')';
    g.beginPath();
    g.ellipse(a.u, a.v, sr, sr * 0.4, 0, 0, TAU);
    g.fill();

    P(s.x, s.y, s.z, a);
    const r = Math.max(2.5, a.s * BALL_R);
    g.globalCompositeOperation = 'lighter';
    g.drawImage(glow, a.u - r * 3.5, a.v - r * 3.5, r * 7, r * 7);
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = '#a9cc2a';
    g.beginPath();
    g.arc(a.u, a.v, r, 0, TAU);
    g.fill();
    g.fillStyle = COLORS.lime;
    g.beginPath();
    g.arc(a.u, a.v - r * 0.1, r * 0.9, 0, TAU);
    g.fill();
  }

  return {
    kind: 'flat',
    resize(width, height, ratio) {
      if (!width || !height) return;
      const scale = Math.min(ratio, 1.5);
      W = backdrop.width = canvas.width = Math.round(width * scale);
      H = backdrop.height = canvas.height = Math.round(height * scale);
      cam = makeCamera(W / H);
      paint();
    },
    render(stage) {
      if (!cam) return;
      g.drawImage(backdrop, 0, 0);
      g.lineCap = 'round';
      crowd(stage);
      opponent(stage.opp);
      const far = stage.ball.z < 0;
      if (far) ball(stage);
      net();
      if (!far) ball(stage);
    },
    dispose() {
      backdrop.width = backdrop.height = 0;
    }
  };
}
