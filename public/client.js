import {advance, sample} from './game.js';

// Synthesized racket strings, felt transient, and hollow court bounce. No remote assets.
function impact(ctx, hit, gain) {
  const t = ctx.currentTime;
  const body = ctx.createOscillator(), env = ctx.createGain();
  body.frequency.setValueAtTime(hit ? 390 : 230,t);
  body.frequency.exponentialRampToValueAtTime(hit ? 178 : 92,t+.07);
  env.gain.setValueAtTime(.32*gain,t);
  env.gain.exponentialRampToValueAtTime(.0001,t+.19);
  body.connect(env).connect(ctx.destination);
  body.start(t); body.stop(t+.2);
  const buffer = ctx.createBuffer(1,Math.floor(ctx.sampleRate*.075),ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i=0;i<data.length;i++) data[i] = (Math.random()*2-1)*Math.exp(-7*i/data.length)*gain;
  const noise = ctx.createBufferSource(), filter = ctx.createBiquadFilter();
  filter.type = 'lowpass'; filter.frequency.value = hit ? 4700 : 1400;
  noise.buffer = buffer;
  noise.connect(filter).connect(ctx.destination); noise.start(t);
}

export function connect(role) {
  let socket, offset, previous, audio, lastSound, reconnect, interval;
  const listeners = new Set();
  const timings = [];
  const clock = () => performance.now() + offset;
  const link = {
    connected:false, latency:0, state:null,
    subscribe(fn) {
      listeners.add(fn);
      if (link.state) fn(link.state);
      return () => listeners.delete(fn);
    },
    send(msg) {
      if (socket.readyState !== WebSocket.OPEN) return;
      if (msg.type === 'swing') msg = {...msg,at:clock()};
      socket.send(JSON.stringify(msg));
    },
    audio() {
      const Context = window.AudioContext || window.webkitAudioContext;
      if (!Context) return;
      if (!audio) {
        audio = new Context();
        requestAnimationFrame(soundtrack);
      }
      return audio.resume();
    },
    frame() {
      if (!link.state) return null;
      const current = link.state;
      const delay = role === 'tv' ? current.config.tvDelay : role === 'floor' ? current.config.floorDelay : 0;
      const now = clock()-delay;
      const source = previous && now < current.start && current.phase !== 'paused' ? previous : current;
      return sample(advance(source,now),now);
    }
  };
  function soundtrack() {
    const f = link.frame();
    if (f && f.visible && f.phase !== 'paused') {
      const key = `${f.phase}:${f.start}`;
      const strike = f.t < 160;
      const event = strike ? key : f.bounce > .45 ? `${key}:bounce` : null;
      if (event && lastSound !== event) {
        lastSound = event;
        if (role !== 'racket' || (strike && f.phase === 'out')) {
          impact(audio,strike,f.z > 1 ? 1 : .55);
        }
      }
    }
    requestAnimationFrame(soundtrack);
  }
  function ping() { link.send({type:'ping',at:performance.now()}); }
  function open() {
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    socket = new WebSocket(`${protocol}//${location.host}/ws/${role}`);
    socket.onopen = () => {
      timings.length = 0;
      ping();
      interval = setInterval(ping,2500);
    };
    socket.onmessage = event => {
      const msg = JSON.parse(event.data), now = performance.now();
      if (msg.type === 'pong') {
        const rtt = now - msg.at;
        timings.push({rtt,offset:msg.now - now + rtt/2});
        if (timings.length > 8) timings.shift();
        const best = timings.reduce((a,b) => a.rtt < b.rtt ? a : b);
        offset = best.offset;
        link.latency = Math.round(rtt);
        if (timings.length < 3) ping();
        return;
      }
      if (!link.connected) offset = msg.now-now;
      link.connected = true;
      if (link.state && link.state.phase !== msg.state.phase) previous = link.state;
      link.state = msg.state;
      for (const fn of listeners) fn(link.state);
    };
    socket.onclose = () => {
      clearInterval(interval);
      link.connected = false;
      previous = null;
      link.state = null;
      reconnect = setTimeout(open,900);
      for (const fn of listeners) fn(null);
    };
  }
  document.addEventListener('visibilitychange',() => {
    if (document.hidden) return;
    timings.length = 0;
    if (socket.readyState === WebSocket.CLOSED) { clearTimeout(reconnect); open(); }
    else ping();
  });
  open();
  return link;
}
