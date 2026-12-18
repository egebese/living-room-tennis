// Court floor → display pixels, shared by the floor display and the admin preview.
// The floor strip is the unit square: u runs across the court, v from the TV edge (0) to the player (1).
export const courtU = x => .5 + .42 * x;
export const courtV = z => z - 1;

// Affine rows taking court (u,v) into the calibrated quad's own unit square, turned clockwise.
const TURN = {
  0: [1, 0, 0, 0, 1, 0],
  90: [0, -1, 1, 1, 0, 0],
  180: [-1, 0, 1, 0, -1, 1],
  270: [0, 1, 0, -1, 0, 1]
};

const span = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// corners: normalized TL TR BR BL of the display. They must form a convex quad wound like the screen.
export function createProjection(corners, rotation, width, height) {
  const x0 = corners[0][0] * width, y0 = corners[0][1] * height;
  const x1 = corners[1][0] * width, y1 = corners[1][1] * height;
  const x2 = corners[2][0] * width, y2 = corners[2][1] * height;
  const x3 = corners[3][0] * width, y3 = corners[3][1] * height;

  // Unit square → quad homography (Heckbert), then pre-multiplied by the quarter turn.
  const dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3;
  const den = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / den, h = (dx1 * sy - sx * dy1) / den;
  const a = x1 - x0 + g * x1, b = x3 - x0 + h * x3;
  const d = y1 - y0 + g * y1, e = y3 - y0 + h * y3;
  const [r0, r1, r2, r3, r4, r5] = TURN[rotation];
  const m0 = a * r0 + b * r3, m1 = a * r1 + b * r4, m2 = a * r2 + b * r5 + x0;
  const m3 = d * r0 + e * r3, m4 = d * r1 + e * r4, m5 = d * r2 + e * r5 + y0;
  const m6 = g * r0 + h * r3, m7 = g * r1 + h * r4, m8 = g * r2 + h * r5 + 1;

  const point = (u, v, out) => {
    const w = m6 * u + m7 * v + m8;
    out[0] = (m0 * u + m1 * v + m2) / w;
    out[1] = (m3 * u + m4 * v + m5) / w;
    return out;
  };

  // The quad's mean edge lengths stand in for the floor's real proportions, so a circle drawn in
  // these units lands round on the floor and is exactly round on an unkeystoned display.
  const c00 = point(0, 0, [0, 0]), c10 = point(1, 0, [0, 0]);
  const c11 = point(1, 1, [0, 0]), c01 = point(0, 1, [0, 0]);
  const across = (span(c00, c10) + span(c01, c11)) / 2;
  const depth = (span(c00, c01) + span(c10, c11)) / 2;
  const back = TURN[(360 - rotation) % 360];

  return {
    point, across, depth,
    unit: Math.sqrt(across * depth),
    quad: [x0, y0, x1, y1, x2, y2, x3, y3],
    // Local floor frame at (u,v) as canvas setTransform arguments, one unit = one floor pixel.
    frame(u, v, out) {
      const w = m6 * u + m7 * v + m8;
      const x = (m0 * u + m1 * v + m2) / w, y = (m3 * u + m4 * v + m5) / w;
      out[0] = (m0 - m6 * x) / w / across;
      out[1] = (m3 - m6 * y) / w / across;
      out[2] = (m1 - m7 * x) / w / depth;
      out[3] = (m4 - m7 * y) / w / depth;
      out[4] = x;
      out[5] = y;
      return out;
    },
    // Quad-square coordinates (corner i sits at (0,0) (1,0) (1,1) (0,1)) back to court (u,v).
    fromQuad(u, v, out) {
      out[0] = back[0] * u + back[1] * v + back[2];
      out[1] = back[3] * u + back[4] * v + back[5];
      return out;
    }
  };
}
