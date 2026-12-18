// One swing per stroke from motion samples, scaled to the player's own practice swings.

const SPIN_REF = 5;      // rad/s: a firm wrist flick
const PUSH_REF = 12;     // m/s²
const STORE = 'salon-tenisi:raket:1';   // original key, kept so saved calibrations carry over
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// threshold and full are swing energy in reference units: below threshold nothing counts,
// at full the shot has power 1. gain turns sideways sweep into aim. side is where the
// player's natural stroke sends the ball: -1 left, 1 right, 0 straight.
export const PRACTICE = {threshold: 1.4, full: 4.2, gain: 1.1, side: 0};
export const STANDARD = {threshold: 1.5, full: 3.8, gain: 1.1, side: 0};

export function calibrate(swings) {
  const median = key => swings.map(s => s[key]).sort((a, b) => a - b)[swings.length >> 1];
  const natural = median('peak'), flat = median('flat');
  // Half the gentlest practice swing: a backswing stays under it, a real stroke clears it.
  const threshold = clamp(Math.min(...swings.map(s => s.peak)) * .5, 1, 3);
  const sideways = Math.abs(flat) >= .2;
  return {
    threshold,
    full: Math.max(natural * 1.15, threshold + 1),
    // The natural stroke lands about two thirds of the way to its corner.
    gain: sideways ? clamp(.7 / Math.abs(flat), .8, 2.2) : 1.1,
    side: !sideways ? 0 : flat > 0 ? -1 : 1
  };
}

export function loadProfile() {
  try {
    const p = JSON.parse(localStorage.getItem(STORE));
    if (p && [p.threshold, p.full, p.gain, p.side].every(Number.isFinite) &&
        p.threshold >= 1 && p.full > p.threshold && p.gain > 0) return p;
  } catch {}
  return null;
}

export function saveProfile(profile) {
  try { localStorage.setItem(STORE, JSON.stringify(profile)); } catch {}
}

// onSwing({power 0.3..1, aim -1..1, peak, flat, at}) fires once near the fastest point of a
// stroke. flat is the share of the turn that swept sideways (+ left, - right), before gain.
export function swingDetector(onSwing) {
  const IDLE = 0, RISING = 1, FOLLOWING = 2;
  const lead = new Float32Array(16);     // turn, sweep pairs from just before the threshold
  let profile = STANDARD, state = IDLE, cursor = 0;
  let previous = 0, peak = 0, began = 0, emitted = 0, calm = 0, turn = 0, sweep = 0;

  const detector = {
    level: 0,
    use(next) { profile = next; },
    feed(s) {
      const raw = Math.hypot(s.spin / SPIN_REF, s.push / PUSH_REF);
      const level = (raw + previous) / 2;
      previous = raw;
      detector.level = level;
      const dTurn = s.spin * s.dt, dSweep = s.vertical ? s.yaw * s.dt : 0;

      if (state === IDLE) {
        if (level >= profile.threshold) {
          state = RISING; began = s.t; peak = level; turn = dTurn; sweep = dSweep;
          for (let i = 0; i < lead.length; i += 2) { turn += lead[i]; sweep += lead[i + 1]; }
        } else {
          lead[cursor] = dTurn; lead[cursor + 1] = dSweep;
          cursor = (cursor + 2) % lead.length;
        }
        return;
      }

      if (state === RISING) {
        turn += dTurn; sweep += dSweep;
        const age = s.t - began;
        if (level > peak) peak = level;
        if (level > peak * .82 && age < 150) return;
        // Past the crest: this is contact. Everything until the arm settles is follow-through.
        state = FOLLOWING; emitted = s.t; calm = 0;
        if (age < 60 && level < peak * .35) return;      // a knock, not a stroke
        const flat = turn >= 120 ? clamp(sweep / turn, -1, 1) : 0;
        const steer = -flat * profile.gain, size = Math.abs(steer);
        onSwing({
          power: clamp(.3 + .7 * (peak - profile.threshold) / (profile.full - profile.threshold), .3, 1),
          aim: size > .1 ? Math.sign(steer) * Math.min(1, (size - .1) / .9) : 0,
          peak, flat, at: s.t
        });
        return;
      }

      calm = level < profile.threshold * .45 ? calm + s.dt : 0;
      if (calm >= 110 && s.t - emitted >= 320) { state = IDLE; lead.fill(0); }
    }
  };
  return detector;
}
