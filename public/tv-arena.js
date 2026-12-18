// WebGL arena: night hardcourt, stands, net, opponent rig and ball, drawn from the shared stage.
import * as THREE from '/three.js';
import {
  HALF_D, HALF_LEN, NET_H, NET_POST_H, NET_HALF, BALL_R, WALL, BACK, WALL_H,
  STAND_RUN, STAND_RISE, NEAR_END, SIGN_X, SIGN_Y, SIGN_H, COLORS, CROWD,
  netTop, courtLines, makeCamera, seeded
} from './tv-view.js';
import { fillFal } from './fal.js';
import { FIG, TRAIL, TRAIL_LIFE, trailPoint } from './tv-stage.js';

const UP = new THREE.Vector3(0, 1, 0);
const va = new THREE.Vector3();
const vb = new THREE.Vector3();
const SUB = 4; // trail points interpolated per sample
const BACK_Z = -HALF_LEN - BACK;

function sheet(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function texture(c, repeat) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// Quads as 12 numbers (a, b, c, d corners) plus an optional uv rect [u0, v0, u1, v1].
function quads(list) {
  const pos = [];
  const uv = [];
  const index = [];
  list.forEach(function (q, i) {
    for (let k = 0; k < 12; k++) pos.push(q[k]);
    const u0 = q.length > 12 ? q[12] : 0;
    const v0 = q.length > 12 ? q[13] : 0;
    const u1 = q.length > 12 ? q[14] : 1;
    const v1 = q.length > 12 ? q[15] : 1;
    uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
    const o = i * 4;
    index.push(o, o + 1, o + 2, o, o + 2, o + 3);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}

function rect(x0, z0, x1, z1) {
  return [x0, 0, z0, x1, 0, z0, x1, 0, z1, x0, 0, z1];
}

function basic(options) {
  return new THREE.MeshBasicMaterial(Object.assign({ side: THREE.DoubleSide }, options));
}

// Ground layers never write depth: nothing sits below the court, and the ball may dip
// through it as it reaches the floor seam.
function ground(options) {
  return basic(Object.assign({ depthWrite: false, fog: false }, options));
}

function put(scene, geometry, material, order) {
  const m = new THREE.Mesh(geometry, material);
  if (order) m.renderOrder = order;
  scene.add(m);
  return m;
}

function paintDot(c) {
  const g = c.getContext('2d');
  const r = c.width / 2;
  const grad = g.createRadialGradient(r, r, 0, r, r, r);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, c.width, c.height);
  return c;
}

function paintPool(c) {
  const g = c.getContext('2d');
  const r = c.width / 2;
  const grad = g.createRadialGradient(r, r, 0, r, r, r);
  grad.addColorStop(0, 'rgba(150,185,255,0.10)');
  grad.addColorStop(0.3, 'rgba(150,185,255,0)');
  grad.addColorStop(0.46, 'rgba(4,7,22,0.26)');
  grad.addColorStop(1, 'rgba(4,7,22,0.82)');
  g.fillStyle = grad;
  g.fillRect(0, 0, c.width, c.height);
  return c;
}

function paintNet(c) {
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(5,8,26,0.3)';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = 'rgba(4,6,20,0.9)';
  g.fillRect(0, 0, c.width, 5);
  g.fillRect(0, 0, 5, c.height);
  return c;
}

function paintSign(c) {
  const g = c.getContext('2d');
  const W = c.width;
  const H = c.height;
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#0d1640');
  grad.addColorStop(1, '#080d26');
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);
  g.fillStyle = 'rgba(246,241,228,0.34)';
  g.fillRect(0, 0, W, 5);
  // Metres from the wall's top centre, so the signs sit exactly where the 2D view projects them.
  g.setTransform(W / (2 * WALL), 0, 0, H / WALL_H, W / 2, 0);
  g.fillStyle = COLORS.line;
  fillFal(g, -SIGN_X, WALL_H - SIGN_Y, SIGN_H);
  fillFal(g, SIGN_X, WALL_H - SIGN_Y, SIGN_H);
  return c;
}

function paintPad(c) {
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, c.height);
  grad.addColorStop(0, '#0d1640');
  grad.addColorStop(1, '#080d26');
  g.fillStyle = grad;
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = 'rgba(246,241,228,0.34)';
  g.fillRect(0, 0, c.width, 2);
  return c;
}

function paintCrowd(c) {
  const g = c.getContext('2d');
  const W = c.width;
  const H = c.height;
  const rows = 16;
  const cols = 20;
  const rh = H / rows;
  const cw = W / cols;
  const rnd = seeded(7);
  g.fillStyle = COLORS.seat;
  g.fillRect(0, 0, W, H);
  for (let r = 0; r < rows; r++) {
    const y = r * rh;
    g.fillStyle = '#0c1434';
    g.fillRect(0, y + rh - 3, W, 3);
    for (let n = 0; n < cols; n++) {
      if (n % 10 === 0) {
        g.fillStyle = COLORS.wall;
        g.fillRect(n * cw + 3, y, cw - 6, rh);
        continue;
      }
      if (rnd() < 0.1) continue;
      const cx = (n + 0.5) * cw + (rnd() - 0.5) * 4;
      g.fillStyle = CROWD.body[rnd() * CROWD.body.length | 0];
      g.beginPath();
      g.ellipse(cx, y + rh - 4, cw * 0.38, rh * 0.42, 0, Math.PI, Math.PI * 2);
      g.fill();
      g.fillStyle = CROWD.head[rnd() * CROWD.head.length | 0];
      g.beginPath();
      g.arc(cx, y + rh * 0.34, cw * 0.17, 0, Math.PI * 2);
      g.fill();
    }
  }
  return c;
}

function buildGround(scene, dot) {
  const near = HALF_LEN + 4;
  put(scene, new THREE.PlaneGeometry(140, 140).rotateX(-Math.PI / 2), ground({ color: COLORS.apron }), -10);
  put(scene, quads([rect(-HALF_D, -HALF_LEN, HALF_D, near)]), ground({ color: COLORS.court }), -9);
  put(scene, quads(courtLines(near).map(function (l) { return rect(l[0], l[1], l[2], l[3]); })), ground({ color: COLORS.line }), -8);
  put(scene, quads([rect(-30, -30, 30, 30)]), ground({ map: texture(paintPool(sheet(256, 256))), transparent: true }), -7);
  put(scene, quads([rect(-NET_HALF - 0.4, -0.5, NET_HALF + 0.4, 0.5)]), ground({ map: dot, color: COLORS.shade, transparent: true, opacity: 0.5 }), -6);

  // Catches the opponent's two tower shadows.
  const catcher = new THREE.Mesh(new THREE.PlaneGeometry(30, 16).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.34, depthWrite: false }));
  catcher.position.set(0, 0.01, -HALF_LEN + 2);
  catcher.receiveShadow = true;
  catcher.renderOrder = -5;
  scene.add(catcher);
}

function buildNet(scene) {
  const n = 24;
  const tape = 0.07;
  const mesh = [];
  const band = [];
  for (let i = 0; i < n; i++) {
    const x0 = -NET_HALF + 2 * NET_HALF * i / n;
    const x1 = -NET_HALF + 2 * NET_HALF * (i + 1) / n;
    const t0 = netTop(x0);
    const t1 = netTop(x1);
    mesh.push([x0, 0.04, 0, x1, 0.04, 0, x1, t1 - tape, 0, x0, t0 - tape, 0, x0 * 8, 0, x1 * 8, NET_H * 8]);
    band.push([x0, t0 - tape, 0, x1, t1 - tape, 0, x1, t1, 0, x0, t0, 0]);
  }
  band.push([-0.03, 0, 0.012, 0.03, 0, 0.012, 0.03, NET_H, 0.012, -0.03, NET_H, 0.012]);
  put(scene, quads(mesh), basic({ map: texture(paintNet(sheet(64, 64)), true), transparent: true, depthWrite: false, fog: false }));
  put(scene, quads(band), basic({ color: COLORS.line, fog: false }));
  const post = new THREE.CylinderGeometry(0.055, 0.055, NET_POST_H, 10);
  const metal = basic({ color: '#0a0f28', fog: false });
  put(scene, post, metal).position.set(-NET_HALF, NET_POST_H / 2, 0);
  put(scene, post, metal).position.set(NET_HALF, NET_POST_H / 2, 0);
}

function buildBowl(scene, dot, aniso) {
  const out = WALL + STAND_RUN;
  const top = WALL_H + STAND_RISE;
  const deep = BACK_Z - STAND_RUN;

  const sign = texture(paintSign(sheet(2048, 256)));
  sign.anisotropy = aniso;
  put(scene, quads([[-WALL, 0, BACK_Z, WALL, 0, BACK_Z, WALL, WALL_H, BACK_Z, -WALL, WALL_H, BACK_Z]]), basic({ map: sign }));
  put(scene, quads([
    [-WALL, 0, BACK_Z, -WALL, 0, NEAR_END, -WALL, WALL_H, NEAR_END, -WALL, WALL_H, BACK_Z],
    [WALL, 0, NEAR_END, WALL, 0, BACK_Z, WALL, WALL_H, BACK_Z, WALL, WALL_H, NEAR_END]
  ]), basic({ map: texture(paintPad(sheet(8, 64))) }));

  // Three raked stands; the planes cross along the corner mitres and depth sorts the rest.
  const crowd = texture(paintCrowd(sheet(512, 512)), true);
  crowd.anisotropy = aniso;
  const rows = Math.sqrt(STAND_RUN * STAND_RUN + STAND_RISE * STAND_RISE) / 14.4;
  const across = Math.round(2 * out / 12);
  const along = Math.round((NEAR_END - deep) / 12);
  const seats = basic({ map: crowd });
  put(scene, quads([
    [-out, WALL_H, BACK_Z, out, WALL_H, BACK_Z, out, top, deep, -out, top, deep, 0, 0, across, rows],
    [-WALL, WALL_H, deep, -WALL, WALL_H, NEAR_END, -out, top, NEAR_END, -out, top, deep, 0, 0, along, rows],
    [WALL, WALL_H, NEAR_END, WALL, WALL_H, deep, out, top, deep, out, top, NEAR_END, 0, 0, along, rows]
  ]), seats);

  // Camera flashes scattered over the seats.
  const count = 140;
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const rnd = seeded(5);
  for (let i = 0; i < count; i++) {
    const v = 0.08 + rnd() * 0.85;
    const reach = WALL + v * STAND_RUN;
    const z = BACK_Z - v * STAND_RUN;
    const y = WALL_H + v * STAND_RISE + 0.5;
    if (rnd() < 0.45) {
      pos[i * 3] = (rnd() * 2 - 1) * reach;
      pos[i * 3 + 2] = z;
    } else {
      pos[i * 3] = rnd() < 0.5 ? -reach : reach;
      pos[i * 3 + 2] = z + rnd() * (6 - z);
    }
    pos[i * 3 + 1] = y;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const colors = new THREE.BufferAttribute(col, 3);
  colors.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('color', colors);
  const points = new THREE.Points(geometry, new THREE.PointsMaterial({
    size: 0.9, map: dot, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false
  }));
  points.frustumCulled = false;
  scene.add(points);

  let due = 0;
  return function (dt, mood) {
    seats.color.setScalar(0.55 + 0.45 * mood);
    const fade = Math.exp(-dt * 16);
    for (let i = 0; i < col.length; i++) col[i] *= fade;
    due = Math.min(4, due + dt * (1.5 + mood * mood * 40));
    while (due >= 1) {
      due -= 1;
      const i = (Math.random() * count | 0) * 3;
      col[i] = 1;
      col[i + 1] = 0.97;
      col[i + 2] = 0.9;
    }
    colors.needsUpdate = true;
  };
}

function buildChair(scene) {
  const frame = new THREE.MeshLambertMaterial({ color: '#16214f' });
  const pad = new THREE.MeshLambertMaterial({ color: COLORS.line });
  const chair = new THREE.Group();
  chair.position.set(-NET_HALF - 1, 0, 0);
  const box = function (w, h, d, x, y, z, material) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    m.position.set(x, y, z);
    chair.add(m);
  };
  for (let i = 0; i < 4; i++) box(0.06, 1.76, 0.06, i < 2 ? -0.32 : 0.32, 0.88, i % 2 ? -0.32 : 0.32, frame);
  box(0.06, 0.04, 0.7, 0.32, 0.6, 0, frame);
  box(0.06, 0.04, 0.7, 0.32, 1.15, 0, frame);
  box(0.74, 0.08, 0.74, 0, 1.8, 0, frame);
  box(0.6, 0.05, 0.6, 0, 1.86, 0, pad);
  box(0.06, 0.62, 0.74, -0.34, 2.15, 0, frame);
  scene.add(chair);
}

function buildLights(scene) {
  scene.add(new THREE.HemisphereLight(0xcfdcff, 0x1b47e8, 1.5));
  const tower = function (color, intensity, x, y, z, shadow) {
    const light = new THREE.DirectionalLight(color, intensity);
    light.position.set(x, y, z);
    light.target.position.set(0, shadow ? 0 : 1, shadow ? -HALF_LEN + 1 : -HALF_LEN);
    if (shadow) {
      light.castShadow = true;
      light.shadow.mapSize.set(1024, 1024);
      light.shadow.bias = -0.0006;
      const cam = light.shadow.camera;
      cam.left = -9;
      cam.right = 9;
      cam.top = 7;
      cam.bottom = -7;
      cam.near = 2;
      cam.far = 45;
      cam.updateProjectionMatrix();
    }
    scene.add(light, light.target);
  };
  tower(0xffffff, 1.7, -12, 16, HALF_LEN + 14, false);
  tower(0xdfe8ff, 1.1, 12, 16, HALF_LEN + 14, false);
  tower(0xdfe8ff, 0.9, -10, 15, -HALF_LEN - 11, true);
  tower(0xdfe8ff, 0.9, 10, 15, -HALF_LEN - 11, true);
}

function bone(mesh, a, b, rx, rz) {
  va.fromArray(a);
  vb.fromArray(b);
  mesh.position.copy(va).add(vb).multiplyScalar(0.5);
  vb.sub(va);
  const len = vb.length() || 1e-4;
  mesh.scale.set(rx, len, rz);
  mesh.quaternion.setFromUnitVectors(UP, vb.divideScalar(len));
}

function buildPlayer(scene) {
  const group = new THREE.Group();
  group.scale.setScalar(FIG);
  scene.add(group);
  const cyl = new THREE.CylinderGeometry(1, 1, 1, 10);
  const taper = new THREE.CylinderGeometry(1, 0.8, 1, 12);
  const orb = new THREE.SphereGeometry(1, 14, 10);
  const lambert = function (color) { return new THREE.MeshLambertMaterial({ color }); };
  const skin = lambert(COLORS.skin);
  const kit = lambert(COLORS.line);
  const dark = lambert(COLORS.navy);
  const part = function (geometry, material, sx, sy, sz) {
    const m = new THREE.Mesh(geometry, material);
    m.castShadow = true;
    if (sx) m.scale.set(sx, sy, sz);
    group.add(m);
    return m;
  };
  const mid = { mdL: [0, 0, 0], mdR: [0, 0, 0] };
  const bones = [
    [part(cyl, skin), 'hpL', 'knL', 0.072, 0.072],
    [part(cyl, skin), 'hpR', 'knR', 0.072, 0.072],
    [part(cyl, dark), 'hpL', 'mdL', 0.088, 0.088],
    [part(cyl, dark), 'hpR', 'mdR', 0.088, 0.088],
    [part(cyl, skin), 'knL', 'ftL', 0.054, 0.054],
    [part(cyl, skin), 'knR', 'ftR', 0.054, 0.054],
    [part(taper, kit), 'hip', 'neck', 0.21, 0.125],
    [part(cyl, skin), 'neck', 'head', 0.045, 0.045],
    [part(cyl, kit), 'shL', 'elL', 0.052, 0.052],
    [part(cyl, kit), 'shR', 'elR', 0.052, 0.052],
    [part(cyl, skin), 'elL', 'haL', 0.042, 0.042],
    [part(cyl, skin), 'elR', 'haR', 0.042, 0.042]
  ];
  const hips = part(orb, dark, 0.19, 0.13, 0.13);
  const head = part(orb, skin, 0.115, 0.125, 0.115);
  const cap = part(orb, dark, 0.122, 0.07, 0.122);
  const dots = [
    [part(orb, kit, 0.07, 0.07, 0.07), 'shL', 0, 0], [part(orb, kit, 0.07, 0.07, 0.07), 'shR', 0, 0],
    [part(orb, skin, 0.05, 0.05, 0.05), 'haL', 0, 0], [part(orb, skin, 0.05, 0.05, 0.05), 'haR', 0, 0],
    [part(orb, skin, 0.06, 0.06, 0.06), 'knL', 0, 0], [part(orb, skin, 0.06, 0.06, 0.06), 'knR', 0, 0],
    [part(orb, kit, 0.07, 0.055, 0.12), 'ftL', -0.015, 0.05], [part(orb, kit, 0.07, 0.055, 0.12), 'ftR', -0.015, 0.05]
  ];
  const handle = part(cyl, dark);
  const racket = new THREE.Group();
  racket.scale.set(0.15, 0.2, 0.15);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(1, 0.14, 6, 22), kit);
  rim.castShadow = true;
  racket.add(rim);
  racket.add(new THREE.Mesh(new THREE.CircleGeometry(1, 22), basic({ color: COLORS.line, transparent: true, opacity: 0.26, depthWrite: false })));
  group.add(racket);

  return function (opp) {
    const J = opp.joints;
    group.position.set(opp.x, 0, opp.z);
    for (let n = 0; n < 3; n++) {
      mid.mdL[n] = J.hpL[n] + (J.knL[n] - J.hpL[n]) * 0.55;
      mid.mdR[n] = J.hpR[n] + (J.knR[n] - J.hpR[n]) * 0.55;
    }
    for (let i = 0; i < bones.length; i++) {
      const b = bones[i];
      bone(b[0], J[b[1]], J[b[2]] || mid[b[2]], b[3], b[4]);
    }
    for (let i = 0; i < dots.length; i++) {
      const d = dots[i];
      const j = J[d[1]];
      d[0].position.set(j[0], j[1] + d[2], j[2] + d[3]);
    }
    hips.position.fromArray(J.hip);
    head.position.fromArray(J.head);
    cap.position.set(J.head[0], J.head[1] + 0.07, J.head[2] - 0.01);
    bone(handle, opp.grip, J.rk1, 0.024, 0.024);
    racket.position.fromArray(J.rk2);
    racket.quaternion.setFromUnitVectors(UP, va.fromArray(J.rkd));
  };
}

function buildBall(scene, dot) {
  const lime = new THREE.Color(COLORS.lime);
  const geometry = new THREE.SphereGeometry(BALL_R, 20, 14);
  const normal = geometry.attributes.normal;
  const shade = new Float32Array(normal.count * 3);
  for (let i = 0; i < normal.count; i++) {
    const k = 0.6 + 0.4 * Math.max(0, Math.min(1, 0.55 + 0.6 * normal.getY(i) + 0.2 * normal.getZ(i)));
    shade[i * 3] = lime.r * k;
    shade[i * 3 + 1] = lime.g * k;
    shade[i * 3 + 2] = lime.b * k;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(shade, 3));
  const ball = put(scene, geometry, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }));

  const glow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: dot, color: COLORS.lime, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, fog: false
  }));
  glow.scale.setScalar(BALL_R * 7);
  scene.add(glow);

  const shadow = put(scene, new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2), ground({ map: dot, color: COLORS.shade, transparent: true }), -4);
  shadow.position.y = 0.015;
  const mark = put(scene, new THREE.RingGeometry(0.72, 1, 40).rotateX(-Math.PI / 2), ground({ color: COLORS.line, transparent: true }), -3);
  mark.position.y = 0.02;

  const max = TRAIL * SUB;
  const pos = new Float32Array(max * 3);
  const col = new Float32Array(max * 3);
  const trailGeometry = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(pos, 3);
  const colAttr = new THREE.BufferAttribute(col, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  colAttr.setUsage(THREE.DynamicDrawUsage);
  trailGeometry.setAttribute('position', posAttr);
  trailGeometry.setAttribute('color', colAttr);
  const trail = new THREE.Points(trailGeometry, new THREE.PointsMaterial({
    size: 0.44, map: dot, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false
  }));
  trail.frustumCulled = false;
  scene.add(trail);

  return function (stage) {
    const b = stage.ball;
    ball.visible = glow.visible = shadow.visible = b.on;
    if (b.on) {
      ball.position.set(b.x, b.y, b.z);
      glow.position.copy(ball.position);
      shadow.position.x = b.x;
      shadow.position.z = b.z;
      shadow.scale.setScalar(BALL_R * (1.9 + b.y * 0.5));
      shadow.material.opacity = b.shadow * 0.62 / (1 + b.y * 0.45);
    }

    const m = stage.mark;
    mark.visible = m.k > 0.01;
    if (mark.visible) {
      mark.position.x = m.x;
      mark.position.z = m.z;
      mark.scale.setScalar(BALL_R * (2 + (1 - m.k) * 5));
      mark.material.opacity = m.k * 0.8;
    }

    let n = 0;
    let prev = null;
    let prevA = 0;
    for (let i = 0; i < stage.trailLen; i++) {
      const p = trailPoint(stage, i);
      const a = 1 - (stage.time - p.t) / TRAIL_LIFE;
      if (a <= 0) break;
      if (prev) {
        for (let s = 0; s < SUB; s++) {
          const k = s / SUB;
          const glowK = prevA + (a - prevA) * k;
          const g = glowK * glowK * 0.55;
          pos[n * 3] = prev.x + (p.x - prev.x) * k;
          pos[n * 3 + 1] = prev.y + (p.y - prev.y) * k;
          pos[n * 3 + 2] = prev.z + (p.z - prev.z) * k;
          col[n * 3] = lime.r * g;
          col[n * 3 + 1] = lime.g * g;
          col[n * 3 + 2] = lime.b * g;
          n++;
        }
      }
      prev = p;
      prevA = a;
    }
    trailGeometry.setDrawRange(0, n);
    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
  };
}

// Throws when WebGL is unavailable; the caller falls back to the 2D renderer.
export function createArena(canvas, onLost) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(COLORS.ink);
  scene.fog = new THREE.Fog(COLORS.ink, 30, 100);
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 160);

  const dot = texture(paintDot(sheet(64, 64)));
  buildGround(scene, dot);
  buildNet(scene);
  buildChair(scene);
  buildLights(scene);
  const crowd = buildBowl(scene, dot, renderer.capabilities.getMaxAnisotropy());
  const player = buildPlayer(scene);
  const ball = buildBall(scene, dot);

  function lost(event) {
    event.preventDefault();
    onLost();
  }
  canvas.addEventListener('webglcontextlost', lost);

  return {
    kind: 'webgl',
    resize(width, height, ratio) {
      if (!width || !height) return;
      const view = makeCamera(width / height);
      renderer.setPixelRatio(Math.min(ratio, 2));
      renderer.setSize(width, height, false);
      camera.fov = view.fov;
      camera.aspect = view.aspect;
      camera.position.set(0, view.y, view.z);
      camera.rotation.set(-view.pitch, 0, 0);
      camera.updateProjectionMatrix();
    },
    render(stage) {
      crowd(stage.dt, stage.crowd);
      player(stage.opp);
      ball(stage);
      renderer.render(scene, camera);
    },
    dispose() {
      canvas.removeEventListener('webglcontextlost', lost);
      scene.traverse(function (o) {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          if (o.material.map) o.material.map.dispose();
          o.material.dispose();
        }
      });
      renderer.dispose();
    }
  };
}
