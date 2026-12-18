import { createProjection, courtU, courtV } from './projection-math.js';

const LIME = '217,255,67', PAPER = '246,241,228', COURT = '61,103,255', INK = '#050916';
const FONT = '"Avenir Next Condensed","Helvetica Neue","Arial Narrow",system-ui,sans-serif';
const TAU = Math.PI * 2;
// The server scores contact cleanest at 87% of the incoming flight, which is z 1.74.
const STRIKE_Z = 1.74;
export const STRIKE_V = STRIKE_Z - 1;
const TRAIL_MS = 230, TRAIL_CAP = 64;
const clamp = (x, min, max) => Math.min(max, Math.max(min, x));
// Seam contract with the TV at z = 1: its ball is .24 m on an 8.23 m court that spans 84% of the
// width, and its sidelines are 9 cm wide with their outer edge on x ±1. The floor starts the ball at
// that size and lets it swell toward the player, the way the TV's perspective was already growing it.
const SEAM_RADIUS = .5 * .24 / 8.23 * .84, SIDELINE = .09 / 8.23 * .84;
const swell = v => {
  const t = clamp(v, 0, 1);
  return 1 + 1.1 * t * t * (3 - 2 * t);
};

// Calibration rally: enters at the TV edge, bounces, is struck on the line and flies back.
const LANES = [-.56, .3, 0, .6, -.28];
const TEST_CYCLE = 2900, TEST_IN = 1000, TEST_OUT = 720;
const test = { x: 0, z: 0, h: 0, visible: false, canHit: false, bounce: 0 };
function testFrame(ms) {
  const n = Math.floor(ms / TEST_CYCLE), t = ms - n * TEST_CYCLE;
  const to = LANES[n % 5], from = LANES[(n + 4) % 5] * .4;
  const contact = from + (to - from) * .87;
  test.visible = t < TEST_IN + TEST_OUT;
  test.canHit = false;
  test.bounce = 0;
  if (t < TEST_IN) {
    const p = .4 + .47 * t / TEST_IN, rise = p / .655, rebound = (p - .655) / .345;
    test.z = 2 * p;
    test.x = from + (to - from) * p;
    test.h = rebound < 0 ? (1 - rise) * (1 + 4.3 * rise) : rebound * (3.8 - 3.6 * rebound);
    test.bounce = rebound < 0 ? 0 : Math.max(0, 1 - (p - .655) * (TEST_IN / .47) / 260);
    test.canHit = p >= .745;
  } else if (test.visible) {
    const q = .56 * (t - TEST_IN) / TEST_OUT, rise = q / .86;
    test.z = STRIKE_Z * (1 - q);
    test.x = contact * (1 - 1.6 * q);
    test.h = (1 - rise) * (.97 + 5.4 * rise);
  }
  return test;
}

// One painter for the floor display and the admin preview, so the desk shows what the floor shows.
export function createFloorScene() {
  const trail = new Float64Array(TRAIL_CAP * 4); // u, v, radius, time
  const tf = new Float64Array(6), pa = [0, 0], pb = [0, 0];
  let head = 0, count = 0;
  let proj = null, projCorners = null, projRotation = 0, projWidth = 0, projHeight = 0;
  let tracking = false, lastX = 0, lastZ = 0, lastT = 0;
  let dir = 0, slope = 0, targetU = .5, targetT = 0;
  let prevBounce = 0, bounceU = 0, bounceV = 0, bounceT = -1e9;
  let hitU = 0, hitV = 0, hitT = -1e9;
  let capPhase = '', capYou = -1, capCpu = -1, capT = 0, capTitle = '', capSub = '', capLime = false, capAlpha = 1, capScale = 1;
  let ctx = null;

  const local = (u, v) => {
    proj.frame(u, v, tf);
    ctx.setTransform(tf[0], tf[1], tf[2], tf[3], tf[4], tf[5]);
  };
  const seg = (u0, v0, u1, v1) => {
    proj.point(u0, v0, pa);
    proj.point(u1, v1, pb);
    ctx.moveTo(pa[0], pa[1]);
    ctx.lineTo(pb[0], pb[1]);
  };
  const stroke = (style, width) => {
    ctx.strokeStyle = style;
    ctx.lineWidth = Math.max(1, width);
    ctx.stroke();
  };
  const ring = (radius, style, width, alpha) => {
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, TAU);
    stroke(style, width);
  };
  const label = (str, u, v, dy, size, style, alpha) => {
    local(u, v);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = style;
    ctx.font = `700 ${size}px ${FONT}`;
    ctx.fillText(str, 0, dy);
  };
  const quadPath = () => {
    const q = proj.quad;
    ctx.beginPath();
    ctx.moveTo(q[0], q[1]);
    ctx.lineTo(q[2], q[3]);
    ctx.lineTo(q[4], q[5]);
    ctx.lineTo(q[6], q[7]);
    ctx.closePath();
  };

  function track(f, radius, now, offset) {
    if (!f || !f.visible) {
      tracking = false;
      count = dir = prevBounce = 0;
      return;
    }
    if (tracking && now - lastT < 250) {
      const dz = f.z - lastZ;
      if (dz > 1e-6 || dz < -1e-6) {
        const d = dz > 0 ? 1 : -1;
        slope = (f.x - lastX) / dz;
        if (d !== dir) {
          if (d < 0 && dir > 0 && lastZ > 1) {
            hitU = courtU(lastX);
            hitV = courtV(lastZ);
            hitT = now;
          }
          if (d > 0) targetT = now;
          count = 0;
          dir = d;
        }
      }
    } else {
      count = dir = 0;
    }
    if (f.bounce > prevBounce + .3 && f.z > 1) {
      bounceU = courtU(f.x);
      bounceV = courtV(f.z);
      bounceT = now;
    }
    prevBounce = f.bounce;
    // x is linear in z; before the TV edge the exit offset is still blending in.
    if (dir > 0) targetU = courtU(f.x + slope * (STRIKE_Z - f.z) - (f.z < 1 ? offset * (STRIKE_Z - 1) : 0));
    const o = head * 4;
    trail[o] = courtU(f.x);
    trail[o + 1] = courtV(f.z);
    trail[o + 2] = radius;
    trail[o + 3] = now;
    head = (head + 1) % TRAIL_CAP;
    if (count < TRAIL_CAP) count++;
    lastX = f.x;
    lastZ = f.z;
    lastT = now;
    tracking = true;
  }

  // Reads the delayed frame rather than the live state, so words land with the image they describe.
  function caption(f, now) {
    if (f.phase !== capPhase || f.you !== capYou || f.cpu !== capCpu) {
      capPhase = f.phase;
      capYou = f.you;
      capCpu = f.cpu;
      capT = now;
      const won = f.winner === 'you', score = `${f.you} – ${f.cpu}`;
      capLime = false;
      capAlpha = .92;
      capScale = 1;
      capSub = '';
      switch (f.phase) {
        // The full name is half again as long as the other titles, so it is set smaller to span the same width.
        case 'idle': capTitle = 'LIVING ROOM TENNIS'; capSub = 'READY'; capAlpha = .5; capScale = .7; break;
        case 'serve': capTitle = 'GET READY'; capSub = score; break;
        case 'point': capTitle = won ? 'POINT!' : 'MISSED'; capSub = score; capLime = won; break;
        case 'over': capTitle = won ? 'YOU WIN' : 'YOU LOSE'; capSub = score; capLime = won; break;
        case 'paused': capTitle = 'PAUSED'; capAlpha = .5; break;
        default: capTitle = '';
      }
    }
    if (!capTitle) return;
    const size = capScale * .1 * Math.min(proj.unit, proj.across * .9);
    const alpha = capAlpha * clamp((now - capT) / 160, 0, 1);
    label(capTitle, .5, .4, 0, size, capLime ? `rgb(${LIME})` : `rgb(${PAPER})`, alpha);
    if (capSub) label(capSub, .5, .4, size * .82, size * .5, `rgb(${PAPER})`, alpha * .72);
    if (f.phase === 'serve') {
      const w = size * 1.5 * (1 - f.progress);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = `rgb(${LIME})`;
      ctx.fillRect(-w, size * 1.3, w * 2, Math.max(2, size * .06));
    }
  }

  function grid() {
    const k = proj.unit / 1000;
    const paper = `rgb(${PAPER})`, lime = `rgb(${LIME})`, court = `rgb(${COURT})`;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;

    ctx.beginPath();
    for (let i = 1; i < 8; i += 2) {
      seg(i / 8, 0, i / 8, 1);
      seg(0, i / 8, 1, i / 8);
    }
    stroke(`rgba(${PAPER},.28)`, 1.5 * k);
    ctx.beginPath();
    seg(.25, 0, .25, 1);
    seg(.75, 0, .75, 1);
    for (let i = 1; i < 4; i++) seg(0, i / 4, 1, i / 4);
    stroke(`rgba(${PAPER},.62)`, 2.5 * k);
    ctx.beginPath();
    seg(.5, 0, .5, 1);
    ctx.setLineDash([14 * k, 10 * k]);
    stroke(paper, 3 * k);
    ctx.setLineDash([]);

    // Court sidelines (x ±1) and the strike line the target ring sits on.
    ctx.beginPath();
    for (const edge of [courtU(-1), courtU(1) - SIDELINE]) {
      proj.point(edge, 0, pa);
      ctx.moveTo(pa[0], pa[1]);
      proj.point(edge + SIDELINE, 0, pa);
      ctx.lineTo(pa[0], pa[1]);
      proj.point(edge + SIDELINE, 1, pa);
      ctx.lineTo(pa[0], pa[1]);
      proj.point(edge, 1, pa);
      ctx.lineTo(pa[0], pa[1]);
      ctx.closePath();
    }
    ctx.fillStyle = paper;
    ctx.fill();
    ctx.beginPath();
    seg(0, STRIKE_V, 1, STRIKE_V);
    stroke(lime, 4 * k);

    // The TV edge is a solid band so the far side reads from any angle.
    proj.point(0, 0, pa);
    ctx.beginPath();
    ctx.moveTo(pa[0], pa[1]);
    proj.point(1, 0, pa);
    ctx.lineTo(pa[0], pa[1]);
    proj.point(1, .035, pa);
    ctx.lineTo(pa[0], pa[1]);
    proj.point(0, .035, pa);
    ctx.lineTo(pa[0], pa[1]);
    ctx.fillStyle = court;
    ctx.fill();
    quadPath();
    stroke(paper, 10 * k);

    const u = proj.unit;
    label('TV', .5, .115, 0, .075 * u, paper, 1);
    for (const side of [-1, 1]) {
      const x = side * .13 * u, s = .028 * u;
      ctx.beginPath();
      ctx.moveTo(x, -s);
      ctx.lineTo(x + s, s * .7);
      ctx.lineTo(x - s, s * .7);
      ctx.fill();
    }
    label('PLAYER', .5, .93, 0, .05 * u, paper, .92);
    label('LEFT', courtU(-1) + .075, .955, 0, .03 * u, paper, 1);
    label('RIGHT', courtU(1) - .075, .955, 0, .03 * u, paper, 1);
    label('STRIKE LINE', .25, STRIKE_V, -.03 * u, .03 * u, lime, 1);
    for (let i = 1; i < 4; i++) label(String(i * 25), .04, i / 4, -.024 * u, .028 * u, paper, .85);

    // Arrow from the player toward the TV.
    local(.5, .42);
    const half = .15 * proj.depth, headW = .05 * u, headL = .075 * u, shaft = .012 * u;
    ctx.globalAlpha = .92;
    ctx.fillStyle = paper;
    ctx.beginPath();
    ctx.moveTo(0, -half);
    ctx.lineTo(headW, headL - half);
    ctx.lineTo(shaft, headL - half);
    ctx.lineTo(shaft, half);
    ctx.lineTo(-shaft, half);
    ctx.lineTo(-shaft, headL - half);
    ctx.lineTo(-headW, headL - half);
    ctx.fill();

    // Numbered corners follow the quad, not the rotation, so they match the desk's handles.
    const turned = projRotation % 180 !== 0;
    const insetU = .07 * u / (turned ? proj.depth : proj.across);
    const insetV = .07 * u / (turned ? proj.across : proj.depth);
    for (let i = 0; i < 4; i++) {
      const right = i === 1 || i === 2, low = i > 1;
      proj.fromQuad(right ? 1 - insetU : insetU, low ? 1 - insetV : insetV, pa);
      local(pa[0], pa[1]);
      ctx.globalAlpha = 1;
      ctx.fillStyle = lime;
      ctx.beginPath();
      ctx.arc(0, 0, .036 * u, 0, TAU);
      ctx.fill();
      label(String(i + 1), pa[0], pa[1], .003 * u, .052 * u, INK, 1);
    }
  }

  function target(f, r, now) {
    const lime = `rgb(${LIME})`;
    const R = r * 2.15, width = r * .11;
    const appear = clamp((now - targetT) / 180, 0, 1);
    const approach = clamp(f.z / STRIKE_Z, 0, 1);
    const late = clamp((f.z - STRIKE_Z) / (2 - STRIKE_Z), 0, 1);
    local(targetU, STRIKE_V);
    if (f.canHit) {
      const live = 1 - .55 * late;
      ctx.globalAlpha = (.14 + .08 * Math.sin(now / 60)) * live;
      ctx.fillStyle = lime;
      ctx.beginPath();
      ctx.arc(0, 0, R, 0, TAU);
      ctx.fill();
      ring(R, lime, width * 2, live);
      // Flip the cue toward the TV when the player edge leaves no room for it.
      const room = STRIKE_V + (R + r * 2.2) / proj.depth < .98;
      ctx.fillStyle = lime;
      ctx.font = `700 ${r * 1.5}px ${FONT}`;
      ctx.fillText('SWING', 0, (room ? 1 : -1) * (R + r * 1.25));
    } else {
      ring(R, `rgb(${PAPER})`, width, .55 * appear);
    }
    if (approach < 1) ring(R * (1 + 2.3 * (1 - approach)), lime, width * .8, (.16 + .64 * approach) * appear);
    ctx.globalAlpha = f.canHit ? 1 : .55 * appear;
    ctx.fillStyle = f.canHit ? lime : `rgb(${PAPER})`;
    for (let i = 0; i < 4; i++) {
      ctx.rotate(TAU / 4);
      ctx.fillRect(R + width * 1.6, -width / 2, r * .42, width);
    }
  }

  function impacts(seam, now) {
    const b = (now - bounceT) / 420;
    if (b < 1) {
      const e = 1 - (1 - b) ** 3, r = seam * swell(bounceV);
      local(bounceU, bounceV);
      ring(r * (1 + 2.5 * e), `rgb(${PAPER})`, 1 + r * .16 * (1 - b), .9 * (1 - b));
      ring(r * (1 + 1.3 * e), `rgb(${LIME})`, 1 + r * .1 * (1 - b), .6 * (1 - b));
    }
    const h = (now - hitT) / 380;
    if (h < 1) {
      const e = 1 - (1 - h) ** 3, r = seam * swell(hitV);
      local(hitU, hitV);
      ctx.globalCompositeOperation = 'lighter';
      ring(r * (1.5 + 3.3 * e), `rgb(${LIME})`, 1 + r * .34 * (1 - h), 1 - h);
      ctx.fillStyle = `rgb(${PAPER})`;
      for (let i = 0; i < 10; i++) {
        ctx.rotate(TAU / 10);
        ctx.fillRect(r * (2 + 2.6 * e), -r * .05, r * (.5 + .9 * e), r * .1);
      }
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  function tail(now) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = `rgb(${LIME})`;
    let i = (head + TRAIL_CAP - 1) % TRAIL_CAP;
    for (let n = 1; n < count; n++) {
      const j = (i + TRAIL_CAP - 1) % TRAIL_CAP, o = i * 4, p = j * 4;
      const ageNew = now - trail[o + 3], ageOld = now - trail[p + 3];
      if (ageNew >= TRAIL_MS) break;
      proj.point(trail[o], trail[o + 1], pa);
      proj.point(trail[p], trail[p + 1], pb);
      const steps = clamp(Math.ceil(Math.hypot(pa[0] - pb[0], pa[1] - pb[1]) / (trail[o + 2] * .3)), 1, 8);
      for (let s = 0; s < steps; s++) {
        const q = (s + .5) / steps, life = 1 - (ageNew + (ageOld - ageNew) * q) / TRAIL_MS;
        if (life <= 0) break;
        local(trail[o] + (trail[p] - trail[o]) * q, trail[o + 1] + (trail[p + 1] - trail[o + 1]) * q);
        ctx.globalAlpha = .16 * life * life;
        ctx.beginPath();
        ctx.arc(0, 0, (trail[o + 2] + (trail[p + 2] - trail[o + 2]) * q) * (.34 + .6 * life), 0, TAU);
        ctx.fill();
      }
      i = j;
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  function ball(u, v, r, lift) {
    local(u, v);
    const halo = r * (2.5 + 1.3 * lift);
    let fill = ctx.createRadialGradient(0, 0, r * .5, 0, 0, halo);
    fill.addColorStop(0, `rgba(${LIME},${.62 - .2 * lift})`);
    fill.addColorStop(.45, `rgba(${LIME},.16)`);
    fill.addColorStop(1, `rgba(${LIME},0)`);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(0, 0, halo, 0, TAU);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    fill = ctx.createRadialGradient(-r * .28, -r * .32, r * .05, 0, 0, r);
    fill.addColorStop(0, '#fdffd2');
    fill.addColorStop(.42, '#e9ff5c');
    fill.addColorStop(1, '#c3ea18');
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.fill();
    // Felt seam, rolled by distance travelled.
    ctx.save();
    ctx.clip();
    ctx.rotate((u * proj.across + v * proj.depth) / (r * 2.4));
    ctx.beginPath();
    ctx.arc(-r * 1.42, 0, r * 1.02, -1, 1);
    ctx.moveTo(r * 1.42 + r * 1.02 * Math.cos(Math.PI - 1), r * 1.02 * Math.sin(Math.PI - 1));
    ctx.arc(r * 1.42, 0, r * 1.02, Math.PI - 1, Math.PI + 1);
    stroke('rgba(255,255,246,.8)', r * .09);
    ctx.restore();
  }

  return {
    // Paints one frame in device pixels and returns the projection in use, or null while there is
    // nothing to calibrate against (no state yet).
    draw(context, width, height, state, config, frame, now) {
      ctx = context;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, width, height);
      if (!state || !config) {
        track(null, 0, now, 0);
        return null;
      }
      if (config.corners !== projCorners || config.rotation !== projRotation || width !== projWidth || height !== projHeight) {
        projCorners = config.corners;
        projRotation = config.rotation;
        projWidth = width;
        projHeight = height;
        proj = createProjection(projCorners, projRotation, width, height);
      }
      // The server parks the match while the grid is up, so the rehearsal ball owns the floor.
      const f = config.grid ? testFrame(Date.now()) : frame;
      const flying = !!f && f.visible;
      const seam = SEAM_RADIUS * proj.across * config.size;
      const v = flying ? courtV(f.z) : 0;
      // The TV lands the ball on the ground at its edge, so height only shows once it is on the floor.
      const lift = flying ? clamp(f.h / 2.2, 0, 1) * clamp(v / .15, 0, 1) : 0;
      const r = seam * swell(v) * (1 + .28 * lift);
      track(f, r, now, config.grid ? 0 : config.offset);

      ctx.save();
      quadPath();
      ctx.clip();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (config.grid) grid();
      else caption(frame, now);
      if (flying && dir > 0) target(f, seam * swell(STRIKE_V), now);
      impacts(seam, now);
      if (flying) {
        tail(now);
        if (v > -.2 && v < 1.2) ball(courtU(f.x), v, r, lift);
      }
      ctx.restore();
      return proj;
    }
  };
}
