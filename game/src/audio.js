// Synthesised sound only — no audio files, nothing fetched. Granite clicks,
// brush hiss while sweeping, a soft house chime, and a low aurora pad that
// can be muted. Everything is created lazily on the first user gesture.
let ctx = null;
let master = null;
let brushGain = null;
let muted = false;

export function ensureAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.5;
  master.connect(ctx.destination);
  startPad();
  startBrushLoop();
}

export function setMuted(m) {
  muted = m;
  if (master) master.gain.linearRampToValueAtTime(m ? 0 : 0.5, ctx.currentTime + 0.15);
}
export function isMuted() { return muted; }

function noiseBuffer(seconds) {
  const buf = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

function startBrushLoop() {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(2);
  src.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass'; filter.frequency.value = 2400; filter.Q.value = 0.7;
  brushGain = ctx.createGain();
  brushGain.gain.value = 0;
  src.connect(filter).connect(brushGain).connect(master);
  src.start();
}

/** Sweeping hiss, 0..1. Call every frame while a stone slides. */
export function setBrush(level) {
  if (!ctx || !brushGain) return;
  brushGain.gain.setTargetAtTime(Math.min(0.22, level * 0.22), ctx.currentTime, 0.05);
}

function startPad() {
  // Two detuned triangles through a slow filter: a cold-night hum.
  const gain = ctx.createGain();
  gain.gain.value = 0.028;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass'; filter.frequency.value = 620;
  for (const freq of [110, 164.8, 220.5]) {
    const osc = ctx.createOscillator();
    osc.type = 'triangle'; osc.frequency.value = freq;
    osc.connect(filter); osc.start();
  }
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 0.07;
  const lfoGain = ctx.createGain();
  lfoGain.gain.value = 190;
  lfo.connect(lfoGain).connect(filter.frequency);
  lfo.start();
  filter.connect(gain).connect(master);
}

/** Granite collision. impact is closing speed in m/s. */
export function click(impact) {
  if (!ctx) return;
  const t = ctx.currentTime;
  const strength = Math.min(1, impact / 1.6);
  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(1900 + Math.random() * 500, t);
  osc.frequency.exponentialRampToValueAtTime(720, t + 0.07);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.32 * strength + 0.03, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
  osc.connect(gain).connect(master);
  osc.start(t); osc.stop(t + 0.12);
  const noise = ctx.createBufferSource();
  noise.buffer = noiseBuffer(0.05);
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass'; hp.frequency.value = 3200;
  const ng = ctx.createGain();
  ng.gain.setValueAtTime(0.16 * strength, t);
  ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
  noise.connect(hp).connect(ng).connect(master);
  noise.start(t);
}

export function release() {
  if (!ctx) return;
  const t = ctx.currentTime;
  const noise = ctx.createBufferSource();
  noise.buffer = noiseBuffer(0.4);
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(900, t);
  filter.frequency.exponentialRampToValueAtTime(240, t + 0.35);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.14, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);
  noise.connect(filter).connect(gain).connect(master);
  noise.start(t);
}

export function chime(good) {
  if (!ctx) return;
  const notes = good ? [659.3, 880, 1318.5] : [392, 311.1];
  notes.forEach((freq, i) => {
    const t = ctx.currentTime + i * 0.11;
    const osc = ctx.createOscillator();
    osc.type = 'sine'; osc.frequency.value = freq;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.14, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
    osc.connect(gain).connect(master);
    osc.start(t); osc.stop(t + 0.6);
  });
}

export function uiTick() {
  if (!ctx) return;
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  osc.type = 'square'; osc.frequency.value = 1180;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.035, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
  osc.connect(gain).connect(master);
  osc.start(t); osc.stop(t + 0.05);
}
