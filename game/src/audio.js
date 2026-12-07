// WebAudio sounds for Floodlight Derby — no audio files.
// One job: kick thump, referee whistle, crowd cheer swell, UI blip.
// Everything is synthesized; the context starts on first user gesture.

let ctx = null;
let master = null;
let crowdGain = null;

export function ensureAudio() {
  if (ctx) {
    if (ctx.state === 'suspended') void ctx.resume();
    return;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = 0.5;
  master.connect(ctx.destination);
  // A looping crowd bed: filtered noise, quiet until a goal swells it.
  const len = ctx.sampleRate * 2;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = 480;
  filter.Q.value = 0.6;
  crowdGain = ctx.createGain();
  crowdGain.gain.value = 0.012;
  src.connect(filter);
  filter.connect(crowdGain);
  crowdGain.connect(master);
  src.start();
}

function thump(freq, dur, vol) {
  if (!ctx) return;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(freq, ctx.currentTime);
  o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * 0.4), ctx.currentTime + dur);
  g.gain.setValueAtTime(vol, ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
  o.connect(g);
  g.connect(master);
  o.start();
  o.stop(ctx.currentTime + dur + 0.02);
}

export function playKick() {
  ensureAudio();
  thump(150, 0.12, 0.5);
}

export function playPass() {
  ensureAudio();
  thump(220, 0.08, 0.25);
}

function whistleBlast(dur, when = 0) {
  if (!ctx) return;
  const t0 = ctx.currentTime + when;
  const o = ctx.createOscillator();
  o.type = 'square';
  o.frequency.setValueAtTime(2350, t0);
  o.frequency.setValueAtTime(2150, t0 + dur * 0.5);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(0.16, t0 + 0.02);
  g.gain.setValueAtTime(0.16, t0 + dur - 0.03);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g);
  g.connect(master);
  o.start(t0);
  o.stop(t0 + dur + 0.02);
}

export function playWhistle(kind) {
  ensureAudio();
  if (kind === 'fulltime') {
    whistleBlast(0.35, 0);
    whistleBlast(0.35, 0.45);
    whistleBlast(0.9, 0.9);
  } else {
    whistleBlast(0.4, 0);
  }
}

export function playCheer() {
  ensureAudio();
  if (!crowdGain) return;
  const t = ctx.currentTime;
  crowdGain.gain.cancelScheduledValues(t);
  crowdGain.gain.setValueAtTime(crowdGain.gain.value, t);
  crowdGain.gain.linearRampToValueAtTime(0.22, t + 0.25);
  crowdGain.gain.exponentialRampToValueAtTime(0.03, t + 3.2);
}

export function playBlip() {
  ensureAudio();
  thump(660, 0.06, 0.12);
}
