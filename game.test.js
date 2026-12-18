import test from 'node:test';
import assert from 'node:assert/strict';
import {createProjection} from './public/projection-math.js';
import {calibrate, PRACTICE, swingDetector} from './public/motion-swing.js';
import { initial, defaults, validConfig, sample, advance, swing, start, pause } from './game.ts';

const next = s => advance(s, s.start+s.duration);
const strike = (s,power=.7,aim=0) => swing(s,s.start+.87*s.duration,power,aim);

test('TV exit, floor bounce and reverse handoff keep one continuous trajectory', () => {
  const s = next(start(initial({...defaults,offset:.12}),0));
  const edge = sample(s,s.start+.5*s.duration);
  assert.equal(edge.z,1);
  assert.ok(Math.abs(edge.x-.23)<1e-8);
  const bounce = sample(s,s.start+.655*s.duration);
  assert.ok(bounce.z > 1 && bounce.h < .001 && bounce.bounce > .99 && !bounce.canHit);
  const out = strike(s);
  const before = sample(s,out.start), after = sample(out,out.start);
  assert.ok(before.canHit && !after.canHit);
  assert.deepEqual([after.x,after.z,after.h],[before.x,before.z,before.h]);
  assert.ok(sample(out,out.start+.6*out.duration).z < 1);
  assert.equal(next(out).phase,'in');
});

test('early, late and repeated swings cannot award hits; miss, recover, win and restart', () => {
  const s = next(start(initial(),0));
  assert.equal(swing(s,s.start+100,1,1),s);
  assert.equal(swing(s,s.start+s.duration,1,1),s);
  let point = next(s);
  assert.equal(point.cpu,1);
  for (let i=1;i<=7;i++) {
    const out = strike(next(next(point)),1,1);
    assert.equal(swing(out,out.start+1,1,1),out);
    point = next(out);
    assert.equal(point.you,i);
    assert.equal(point.cpu,1);
  }
  assert.equal(point.phase,'over');
  assert.equal(point.winner,'you');
  const fresh = start(point,60000);
  assert.equal(fresh.you+fresh.cpu+fresh.rally,0);
  assert.equal(fresh.phase,'serve');
});

test('neutral returns draw the opponent out; fast and slow swings play differently', () => {
  const incoming = next(start(initial(),0));
  assert.ok(strike(incoming,1).duration < strike(incoming,.25).duration);
  const second = next(strike(incoming));
  assert.equal(second.phase,'in');
  const result = next(strike(second,1));
  assert.equal(result.you,1);
  assert.equal(result.best,2);
});

test('pause freezes both surfaces without accepting hits, resume preserves hit window', () => {
  const s = next(start(initial(),0));
  const at = s.start + .85*s.duration;
  const frozen = pause(s,at);
  assert.equal(advance(frozen,at+50000),frozen);
  assert.equal(sample(frozen,at+50000).z,sample(s,at).z);
  assert.equal(swing(frozen,at,1,1),frozen);
  const resumed = start(frozen,at+50000);
  assert.equal(swing(resumed,at+50000,1,1).phase,'out');
});

test('the TV edge stays mapped to the selected pair of corners after each quarter-turn', () => {
  const corners = [[.17,.06],[.77,.16],[.99,.91],[.08,.87]];
  for (const turn of [0,1,2,3]) {
    const projection = createProjection(corners,turn*90,1600,900);
    for (const u of [0,1]) {
      const [x,y] = projection.point(u,0,[]);
      const [cx,cy] = corners[(turn+u)%4];
      assert.ok(Math.hypot(x-1600*cx,y-900*cy) < 1e-6);
    }
  }
});

test('three practice strokes normalize strength and suppress follow-through and idle jitter', () => {
  const shots = [];
  const detector = swingDetector(s => shots.push(s));
  detector.use(PRACTICE);
  let t = 0;
  function feed(samples, direction) {
    for (const spin of samples) {
      detector.feed({t:t+=16,dt:16,spin,push:0,yaw:direction*spin*.7,vertical:true});
    }
  }
  const rest = Array(30).fill(.15);
  const stroke = [2,6,9,13,16,15,12,8,4,0];
  for (let i=0;i<3;i++) {
    feed(stroke,1);
    feed(stroke,-1);
    feed(rest,1);
  }
  assert.equal(shots.length,3);
  detector.use(calibrate(shots));
  feed(stroke,-1);
  feed(rest,1);
  feed(stroke,1);
  assert.equal(shots.length,5);
  assert.ok(shots[3].power > .7 && shots[3].power < 1);
  assert.ok(shots[3].aim > .5 && shots[4].aim < -.5);
});

test('invalid projection cannot invert the court or save nonfinite coordinates', () => {
  assert.ok(validConfig({...defaults,rotation:270,tvDelay:-300,floorDelay:300}));
  for (const patch of [{rotation:45},{size:null},{corners:[[0,0],[1,1],[0,1],[1,0]]},
    {corners:[[0,0],[1,0],[1,1],[NaN,1]]},{corners:[[0,0],[1,0],[1,1],[1,1]]}]) {
    assert.equal(validConfig({...defaults,...patch}),false);
  }
});
