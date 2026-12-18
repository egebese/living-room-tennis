export const defaults = {
  corners: [[.06, .08], [.94, .08], [.94, .92], [.06, .92]],
  rotation: 0, size: 1, tvDelay: 0, floorDelay: 0, offset: 0, grid: false, speed: 1
};
type Config = typeof defaults;
type Phase = 'idle' | 'serve' | 'in' | 'out' | 'point' | 'over';
type Match = {
  config: Config; phase: Phase | 'paused'; suspended: Phase; frozen: number;
  start: number; duration: number; rally: number; best: number; you: number; cpu: number;
  winner: 'you' | 'cpu' | null; from: number; to: number; depth: number; height: number;
  opponent: number; reach: number; offset: number;
};
const clamp = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));
const lerp = (a: number, b: number, p: number) => a + (b - a) * p;

export function initial(config = defaults): Match {
  return {config, phase: 'idle', suspended: 'idle', frozen: 0, start: 0, duration: 0,
    rally: 0, best: 0, you: 0, cpu: 0, winner: null, from: 0, to: 0, depth: 0,
    height: 0, opponent: 0, reach: 0, offset: 0};
}

// A projection may be rotated, never folded over itself or collapsed to a line.
export function validConfig(c: Config) {
  const p = c.corners;
  return Array.isArray(p) && p.length === 4 && p.every(v => Array.isArray(v) && v.length === 2 &&
    v.every(x => Number.isFinite(x) && x >= 0 && x <= 1)) && p.every(([x, y], i) => {
      const [u, v] = p[(i+1)%4], [w, z] = p[(i+2)%4];
      return (u-x)*(z-y) - (v-y)*(w-x) > .001;
    }) && typeof c.grid === 'boolean' && [0,90,180,270].includes(c.rotation) &&
    [c.size,c.speed,c.offset,c.tvDelay,c.floorDelay].every(Number.isFinite) &&
    c.size >= .5 && c.size <= 2 && c.speed >= .65 && c.speed <= 1.35 &&
    Math.abs(c.offset) <= .3 && Math.abs(c.tvDelay) <= 300 && Math.abs(c.floorDelay) <= 300;
}

// All clients sample the same trajectory, not separately simulated frame deltas.
export function sample(s: Match, now: number) {
  const paused = s.phase === 'paused';
  const phase = paused ? s.suspended : s.phase;
  const t = Math.max(0, (paused ? s.frozen : now) - s.start);
  const progress = s.duration ? Math.min(1, t / s.duration) : 0;
  const incoming = phase === 'in';
  const flight = incoming || phase === 'out';
  const z = incoming ? 2 * progress : phase === 'out' ? s.depth * (1-progress) : 0;
  const x = flight ? lerp(s.from, s.to, progress) + s.offset * Math.min(1, z) : s.opponent;
  const impact = incoming ? .655 : .86;
  const rise = progress / impact;
  const rebound = (progress - impact) / (1 - impact);
  const h = !flight ? 0 : progress < impact
    ? (1-rise) * (s.height + (incoming ? 4.3 : 5.4) * rise)
    : rebound * ((incoming ? 3.8 : 1.5) - (incoming ? 3.6 : .5) * rebound);
  const bounce = flight && rebound >= 0 ? Math.max(0, 1 - (progress-impact)*s.duration/260) : 0;
  const canHit = incoming && !paused && progress >= .745 && progress < 1;
  const run = clamp((progress - .11) / .86, 0, 1);
  const opponentX = phase === 'out' ? lerp(s.opponent, s.reach, run * run * (3 - 2*run)) : s.opponent;
  return {...s, x, z, h, opponentX, visible: flight, canHit, bounce, progress, t};
}

function serve(s: Match, now: number): Match {
  return {...s, phase: 'serve', start: now, duration: 1400, rally: 0, winner: null, opponent: 0};
}
export function start(s: Match, now: number): Match {
  if (s.phase === 'paused') return {...s, phase: s.suspended, start: s.start + now - s.frozen};
  if (s.phase === 'idle' || s.phase === 'over') return serve(initial(s.config), now);
  return s;
}
export function pause(s: Match, now: number): Match {
  if (s.phase === 'idle' || s.phase === 'paused' || s.phase === 'over') return s;
  return {...s, phase: 'paused', suspended: s.phase, frozen: now};
}

export function swing(s: Match, now: number, power: number, aim: number): Match {
  if (s.phase !== 'in' || !Number.isFinite(power) || !Number.isFinite(aim)) return s;
  const f = sample(s, now);
  if (!f.canHit) return s;
  const timing = (f.progress - .87) / .13;
  const force = clamp(power,0,1) * (1 - .5*Math.abs(timing));
  // A well-timed neutral grip returns cross-court; aiming can override the default.
  const direction = clamp(aim,-1,1);
  const cross = (f.x - s.offset > 0 ? -1 : 1) * .46 * (1-Math.abs(direction));
  const to = clamp(.94*direction + cross + timing*.34, -.96, .96);
  const duration = (1930 - 750*force) / s.config.speed;
  const range = Math.max(.36, 1.42 - .74*force - s.rally*.105);
  const reach = s.opponent + clamp(to - s.opponent, -range, range);
  return {...s, phase:'out', start:now, duration, from:f.x - s.offset, to, reach,
    depth:f.z, height:f.h, rally:s.rally+1, best:Math.max(s.best, s.rally+1)};
}

// Seed the direction from the score and rally so displays can anticipate a transition
// even if the server announcement lands a frame later.
export function advance(s: Match, now: number): Match {
  const at = s.start + s.duration;
  if (!s.duration || now < at || s.phase === 'paused') return s;
  if (s.phase === 'point') return serve(s, at);
  if (s.phase === 'serve' || (s.phase === 'out' && Math.abs(s.to-s.reach) <= .12)) {
    const from = s.phase === 'serve' ? 0 : s.to;
    const lane = [.22,-.54,.41,-.24,.59,-.34,.08][(s.rally + 2*s.cpu + 3*s.you)%7];
    return {...s, phase:'in', start:at, duration:Math.max(1720,2500 - 95*s.rally)/s.config.speed,
      height:s.phase === 'serve' ? 2.25 : 1, from, to:lane, opponent:from, offset:s.config.offset};
  }
  if (s.phase !== 'out' && s.phase !== 'in') return s;
  const winner = s.phase === 'out' ? 'you' : 'cpu';
  const over = s[winner] === 6;
  return {...s, [winner]:s[winner]+1, winner, phase:over ? 'over' : 'point',
    opponent:winner === 'you' ? s.reach : s.opponent, start:at, duration:over ? 0 : 1550};
}
