import { createServer } from 'node:http';
import { createServer as createTLS } from 'node:https';
import { networkInterfaces } from 'node:os';
import { BlockList } from 'node:net';
import { existsSync, readFileSync, writeFileSync, renameSync, readdirSync } from 'node:fs';
import { WebSocketServer } from 'ws';
import QRCode from 'qrcode';
import { advance, defaults, initial, pause, start, swing, validConfig } from './dist/game.js';
import { certificates } from './tls.js';

const addresses = Object.values(networkInterfaces()).flat().filter(i => i.family === 'IPv4' && !i.internal);
const nic = addresses.find(i => process.env.LAN_IP ? i.address === process.env.LAN_IP : /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(i.address));
if (!nic) throw new Error('No matching LAN address. Connect to your home network or set LAN_IP to your local IPv4 address.');
const ip = nic.address;
const lan = new BlockList();
lan.addSubnet(ip, Number(nic.cidr.split('/')[1]));
lan.addAddress('127.0.0.1');
const tls = certificates(ip);
const http = `http://${ip}:8080`;
const info = {tv:`${http}/tv`,floor:`${http}/floor`,admin:`${http}/admin`,racket:`https://${ip}:8443/racket`,
  cert:`${http}/LivingRoomTennis.cer`, certName:tls.certName, fingerprint:tls.fingerprint};
const types = {js:'text/javascript', css:'text/css', html:'text/html', svg:'image/svg+xml', woff2:'font/woff2'};
const files = new Map();
for (const name of readdirSync('public')) {
  const type = types[name.split('.').pop()];
  if (type) files.set('/'+name.replace(/\.html$/,''), [type,readFileSync(`public/${name}`)]);
}
files.set('/three.js',[types.js,readFileSync('node_modules/three/build/three.module.js')]);
files.set('/game.js',[types.js,readFileSync('dist/game.js')]);
files.set('/info',['application/json', JSON.stringify(info)]);
files.set('/LivingRoomTennis.cer',['application/x-x509-ca-cert',tls.der]);
for (const role of ['racket','cert']) {
  files.set(`/qr/${role}`,[types.svg,await QRCode.toString(info[role],{type:'svg',margin:3})]);
}
function permitted(req) {
  const port = req.socket.encrypted ? 8443 : 8080;
  return lan.check(req.socket.remoteAddress) && [ip,'localhost','127.0.0.1'].some(host => req.headers.host === `${host}:${port}`);
}
function serve(req,res) {
  if (!permitted(req)) return res.writeHead(403).end();
  const path = req.url.split('?')[0];
  if (path === '/') return res.writeHead(302,{Location:'/admin'}).end();
  if (path === '/favicon.ico') return res.writeHead(204).end();
  const file = files.get(path);
  if (!file || req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(404).end();
  res.writeHead(200,{'Content-Type':file[0], 'Cache-Control':'no-store', 'X-Frame-Options':'DENY',
    'X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'}).end(file[1]);
}

const savePath = 'Saved/court.json';
const config = existsSync(savePath) ? JSON.parse(readFileSync(savePath,'utf8')) : defaults;
if (!validConfig(config)) throw new Error(`Invalid court settings in ${savePath}. Move the file aside to restore defaults.`);
let match = initial(config);
let timer, pendingSave;
const peers = {tv:0,floor:0,racket:0,admin:0};
const room = new WebSocketServer({noServer:true,maxPayload:4096});
function broadcast() {
  const packet = JSON.stringify({type:'state',now:performance.now(),state:{...match,peers}});
  for (const ws of room.clients) if (ws.readyState === 1) ws.send(packet);
}
function update(next) {
  if (next === match) return;
  match = next;
  clearTimeout(timer);
  if (match.duration && match.phase !== 'paused') {
    const deadline = match.start + match.duration;
    timer = setTimeout(() => update(advance(match,deadline)), Math.ceil(deadline-performance.now()));
  }
  broadcast();
}
function save() {
  writeFileSync(savePath+'.new',JSON.stringify(match.config));
  renameSync(savePath+'.new',savePath);
  pendingSave = null;
}
function changeConfig(patch) {
  if (!patch || typeof patch !== 'object' || Object.keys(patch).some(k => !Object.hasOwn(defaults,k))) return;
  const config = {...match.config,...patch};
  if (!validConfig(config)) return;
  if (config.grid) match = pause(match,performance.now());
  update({...match, config});
  clearTimeout(pendingSave);
  pendingSave = setTimeout(save,180);
}
room.on('connection',(ws, role) => {
  peers[role]++;
  broadcast();
  ws.alive = true;
  ws.on('pong',() => ws.alive = true);
  ws.on('error',() => ws.terminate());
  ws.on('close',() => {
    peers[role]--;
    if (!room.clients.size) update(pause(match,performance.now()));
    broadcast();
  });
  ws.on('message', raw => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (!msg || typeof msg !== 'object') return;
    const now = performance.now();
    if (msg.type === 'ping') return ws.send(JSON.stringify({type:'pong',at:msg.at,now}));
    if (role === 'floor') return;
    if (msg.type === 'config' && role === 'admin') return changeConfig(msg.patch);
    if (msg.type === 'start') {
      if (match.config.grid) changeConfig({grid:false});
      update(start(match,now));
    }
    if (msg.type === 'pause') update(pause(match,now));
    if (msg.type === 'reset') update(initial(match.config));
    if (msg.type === 'swing') {
      const at = Number.isFinite(msg.at) ? Math.min(now, Math.max(now-125,msg.at)) : now;
      update(swing(match,at,msg.power,msg.aim));
    }
  });
});
setInterval(() => {
  for (const ws of room.clients) {
    if (!ws.alive) ws.terminate();
    else { ws.alive = false; ws.ping(); }
  }
},10000).unref();
for (const [server, port] of [[createServer(serve),8080], [createTLS({key:tls.key,cert:tls.cert},serve),8443]]) {
  server.on('upgrade',(req,socket,head) => {
    const role = req.url.match(/^\/ws\/(admin|tv|floor|racket)$/)?.[1];
    const origin = `${req.socket.encrypted ? 'https' : 'http'}://${req.headers.host}`;
    if (!role || !permitted(req) || req.headers.origin !== origin) return socket.destroy();
    room.handleUpgrade(req,socket,head, ws => room.emit('connection',ws,role));
  });
  server.listen(port,'0.0.0.0', () => {
    if (port === 8080) {
      console.log(`Living Room Tennis · Control panel: ${info.admin}
TV: ${info.tv}
Projector: ${info.floor}
Phone (touch or setup): ${http}/racket`);
    } else {
      console.log(`Motion controller: ${info.racket}
Local certificate: ${info.certName}
Verify SHA-256 before trusting: ${info.fingerprint}`);
    }
  });
}
for (const signal of ['SIGINT','SIGTERM']) process.on(signal,() => {
  if (pendingSave) save();
  process.exit(0);
});
