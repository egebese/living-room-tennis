// Device motion for the racket: permission, platform conventions, and one reusable
// feature sample per event (no allocation at sensor rate).

const DEG = Math.PI / 180;
const hasEvent = typeof DeviceMotionEvent !== 'undefined';
const mustAsk = hasEvent && typeof DeviceMotionEvent.requestPermission === 'function';
// WebKit on iOS reports gravity pointing at the floor and rotationRate in x,y,z order.
// The spec (and Android) report the reaction force pointing up and z,x,y order.
const webkit = mustAsk || /iP(hone|ad|od)/.test(navigator.userAgent);

export function motionSupport() {
  if (!hasEvent) return 'unsupported';
  if (!window.isSecureContext) return 'insecure';
  return 'available';
}

const usable = e => Number.isFinite(e.accelerationIncludingGravity?.x) ||
  Number.isFinite(e.acceleration?.x) || Number.isFinite(e.rotationRate?.alpha);

function probe() {
  return new Promise(resolve => {
    const done = result => {
      removeEventListener('devicemotion', check);
      clearTimeout(timer);
      resolve(result);
    };
    const check = e => { if (usable(e)) done('granted'); };
    const timer = setTimeout(done, 1500, 'silent');
    addEventListener('devicemotion', check);
  });
}

// Resolves 'granted' | 'denied' | 'silent' | 'unsupported' | 'insecure'.
// Call it first thing in a tap handler: WebKit only shows its prompt during the gesture.
export function requestMotion() {
  const support = motionSupport();
  if (support !== 'available') return Promise.resolve(support);
  let asked = Promise.resolve('granted');
  if (mustAsk) {
    try { asked = DeviceMotionEvent.requestPermission().catch(() => 'denied'); }
    catch { asked = Promise.resolve('denied'); }
  }
  return asked.then(answer => answer === 'granted' ? probe() : 'denied');
}

// Calls onSample with the same object every time:
//   t, dt   ms
//   spin    rad/s, total turn rate
//   push    m/s², acceleration without gravity
//   yaw     rad/s about the room's vertical, positive when the phone sweeps to the left
//   vertical  whether yaw is trustworthy for this sample
// Returns a function that stops the stream.
export function watchMotion(onSample) {
  const sample = {t: 0, dt: 16.7, spin: 0, push: 0, yaw: 0, vertical: false};
  let gx = 0, gy = 0, gz = 0, tracked = false;          // slow gravity follower (fallback only)
  let px = 0, py = 0, pz = 0, hadUp = false;            // previous up vector
  let fitSpec = 0, fitWebkit = 0, energy = 0;
  let axes = webkit ? 1 : 0, hand = 1;                  // 0: x=beta y=gamma z=alpha, 1: x=alpha y=beta z=gamma

  function handle(e) {
    const a = e.acceleration, g = e.accelerationIncludingGravity, r = e.rotationRate;
    const linear = !!a && a.x != null, total = !!g && g.x != null, gyro = !!r && r.alpha != null;
    if (!linear && !total && !gyro) return;
    let dt = e.interval;
    if (!(dt > 0)) dt = 16.7;
    else if (dt < 1) dt *= 1000;                        // older WebKit reported seconds

    let ax = 0, ay = 0, az = 0, ux = 0, uy = 0, uz = 0, level = false;
    if (total) {
      if (linear) {
        ax = a.x; ay = a.y; az = a.z;
        ux = g.x - ax; uy = g.y - ay; uz = g.z - az;
      } else {
        const k = tracked ? Math.min(1, dt / 350) : 1;
        gx += (g.x - gx) * k; gy += (g.y - gy) * k; gz += (g.z - gz) * k;
        tracked = true;
        ax = g.x - gx; ay = g.y - gy; az = g.z - gz;
        ux = gx; uy = gy; uz = gz;
      }
      const length = Math.hypot(ux, uy, uz);
      if (length > 4) {
        const scale = (webkit ? -1 : 1) / length;
        ux *= scale; uy *= scale; uz *= scale;
        level = true;
      }
    } else if (linear) {
      ax = a.x; ay = a.y; az = a.z;
    }

    let spin = 0, yaw = 0;
    if (gyro) {
      const al = r.alpha * DEG, be = r.beta * DEG, ga = r.gamma * DEG;
      spin = Math.hypot(al, be, ga);
      if (level) {
        if (hadUp && spin > .6) {
          // The room's vertical is fixed, so seen from the phone it must turn by -w x up.
          // Whichever axis order predicts that turn is the one this browser uses.
          const dx = ux - px, dy = uy - py, dz = uz - pz, s = dt / 1000;
          fitSpec -= (dx * (ga * pz - al * py) + dy * (al * px - be * pz) + dz * (be * py - ga * px)) * s;
          fitWebkit -= (dx * (be * pz - ga * py) + dy * (ga * px - al * pz) + dz * (al * py - be * px)) * s;
          energy += dx * dx + dy * dy + dz * dz;
          if (energy > .04) {
            const spec = fitSpec / energy, wk = fitWebkit / energy;
            const specWins = Math.abs(spec) > Math.abs(wk), best = specWins ? spec : wk;
            if (Math.abs(best) > .5 && Math.abs(Math.abs(spec) - Math.abs(wk)) > .25) {
              axes = specWins ? 0 : 1;
              hand = best < 0 ? -1 : 1;
            }
            if (energy > 4) { fitSpec /= 2; fitWebkit /= 2; energy /= 2; }
          }
        }
        px = ux; py = uy; pz = uz; hadUp = true;
        yaw = hand * (axes ? al * ux + be * uy + ga * uz : be * ux + ga * uy + al * uz);
      }
    }

    sample.t = performance.now();
    sample.dt = dt;
    sample.spin = spin;
    sample.push = Math.hypot(ax, ay, az);
    sample.yaw = yaw;
    sample.vertical = gyro && level;
    onSample(sample);
  }

  addEventListener('devicemotion', handle);
  return () => removeEventListener('devicemotion', handle);
}
