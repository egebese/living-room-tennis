// Court metrics, palette and the one perspective shared by the WebGL arena and the 2D fallback.
// World space is metres: +x screen right, +y up, +z toward the viewer, origin at the net centre.

export const HALF_W = 4.115; // x = ±1, singles sideline
export const HALF_D = 5.485; // doubles sideline
export const HALF_LEN = 10; // z = 0 (far baseline) and z = 1 (TV bottom edge)
export const SERVICE = 5.385; // service line distance from the net
export const NET_H = 0.914;
export const NET_POST_H = 1.07;
export const NET_HALF = 6.4;
export const BALL_R = 0.12;
export const WALL = 11.5; // side walls at |x|
export const BACK = 6.5; // back wall distance behind the far baseline
export const WALL_H = 2.8;
export const STAND_RUN = 18;
export const STAND_RISE = 12;
export const NEAR_END = HALF_LEN + 9;
export const SIGN_X = 7.6; // fal signs on the back wall at ±x, clear of the opponent's run
export const SIGN_Y = 1.36; // sign centre height
export const SIGN_H = 1.8;

export const COLORS = {
  ink: '#070b1f',
  navy: '#0b1233',
  wall: '#0a1030',
  seat: '#060a1e',
  court: '#1b47e8',
  apron: '#0d2580',
  line: '#f6f1e4',
  lime: '#d9ff43',
  shade: '#02040f',
  skin: '#c68a63'
};
export const CROWD = {
  body: ['#243069', '#33418a', '#4a568f', '#7f86a6', '#b9b4a8', '#1a2152', '#5c4e63', '#93a1c9', '#2b376f'],
  head: ['#a47c66', '#7d5a48', '#bf987d', '#57402f']
};

const PITCH = 22 * Math.PI / 180;
const HALF_FOV = 25 * Math.PI / 180;
const EDGE = 0.42; // x = ±1 leaves the TV at .5 ± .42 of its width
const SETTLE = 0.72; // from this depth the ball height eases to the floor seam

export function courtX(x) {
  return x * HALF_W;
}

export function courtZ(z) {
  return (z - 0.5) * 2 * HALF_LEN;
}

// Ball-centre height on screen: true height in play, eased to 0 at z = 1 so the ball
// meets the bottom edge exactly where the floor projection picks it up.
export function ballY(h, z) {
  const y = h > BALL_R ? h : BALL_R;
  if (z <= SETTLE) return y;
  if (z >= 1) return 0;
  const k = (z - SETTLE) / (1 - SETTLE);
  return y * (1 - k * k * (3 - 2 * k));
}

export function netTop(x) {
  const k = x / NET_HALF;
  return NET_H + (NET_POST_H - NET_H) * k * k;
}

// Court markings as ground rectangles [x0, z0, x1, z1]; `near` is how far past z = 1 they run.
export function courtLines(near) {
  const far = -HALF_LEN;
  const w = 0.09;
  return [
    [-HALF_W, far, -HALF_W + w, near],
    [HALF_W - w, far, HALF_W, near],
    [-HALF_D, far, -HALF_D + w, near],
    [HALF_D - w, far, HALF_D, near],
    [-HALF_D, far, HALF_D, far + 0.14],
    [-HALF_W, -SERVICE - w / 2, HALF_W, -SERVICE + w / 2],
    [-HALF_W, SERVICE - w / 2, HALF_W, SERVICE + w / 2],
    [-w / 2, -SERVICE, w / 2, SERVICE],
    [-w / 2, far, w / 2, far + 0.32]
  ];
}

// Camera solved per aspect ratio so the ground line z = 1 is the bottom edge of the
// viewport and x = ±1 lands on .5 ± .42 of its width.
export function makeCamera(aspect) {
  const t = Math.tan(HALF_FOV);
  const sin = Math.sin(PITCH);
  const cos = Math.cos(PITCH);
  const edge = Math.tan(PITCH + HALF_FOV);
  const depth = HALF_W / (2 * EDGE * aspect * t);
  const y = depth / (sin + cos / edge);
  const z = HALF_LEN + y / edge;
  return {
    aspect,
    fov: HALF_FOV * 360 / Math.PI,
    pitch: PITCH,
    y,
    z,
    // out.u / out.v: viewport fractions from the top-left; out.s: viewport heights per metre.
    project(X, Y, Z, out) {
      const dz = z - Z;
      const dy = Y - y;
      const d = dz * cos - dy * sin;
      const k = 1 / ((d > 0.05 ? d : 0.05) * t);
      out.u = 0.5 + 0.5 * X * k / aspect;
      out.v = 0.5 - 0.5 * (dy * cos + dz * sin) * k;
      out.s = 0.5 * k;
      return out;
    }
  };
}

export function seeded(a) {
  return function () {
    a = a + 0x6d2b79f5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
