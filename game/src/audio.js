// audio.js — every sound is synthesised with WebAudio: the radial engine hum,
// ring chime, crate thud, stall warning and the evening wind. No audio files,
// nothing loaded. Audio starts on the first key press or click, as browsers ask.

let ctx = null;
let engineOsc = null, engineGain = null, windGain = null;
let muted = false;

export function initAudioOnFirstGesture() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  engineOsc = ctx.createOscillator();
  engineOsc.type = 'sawtooth';
  const engineFilter = ctx.createBiquadFilter();
  engineFilter.type = 'lowpass';
  engineFilter.frequency.value = 420;
  engineGain = ctx.createGain();
  engineGain.gain.value = 0;
  engineOsc.connect(engineFilter).connect(engineGain).connect(ctx.destination);
  engineOsc.start();

  // Wind: filtered noise whose gain follows airspeed.
  const noise = ctx.createBufferSource();
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  noise.buffer = buffer;
  noise.loop = true;
  const windFilter = ctx.createBiquadFilter();
  windFilter.type = 'bandpass';
  windFilter.frequency.value = 700;
  windGain = ctx.createGain();
  windGain.gain.value = 0;
  noise.connect(windFilter).connect(windGain).connect(ctx.destination);
  noise.start();
}

export function updateEngineSound(throttle, speed, flying) {
  if (!ctx || muted) return;
  const t = ctx.currentTime;
  engineOsc.frequency.setTargetAtTime(52 + throttle * 88, t, 0.08);
  engineGain.gain.setTargetAtTime(flying ? 0.028 + throttle * 0.05 : 0, t, 0.1);
  windGain.gain.setTargetAtTime(flying ? Math.min(0.06, speed / 1600) : 0, t, 0.15);
}

function tone(freq, dur, type, gain, slideTo) {
  if (!ctx || muted) return;
  const osc = ctx.createOscillator(), g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, ctx.currentTime);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, ctx.currentTime + dur);
  g.gain.setValueAtTime(gain, ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
  osc.connect(g).connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + dur + 0.02);
}

export function playRingChime() { tone(880, 0.35, 'sine', 0.12); setTimeout(() => tone(1318, 0.4, 'sine', 0.1), 90); }
export function playCrateHit() { tone(523, 0.3, 'triangle', 0.14); setTimeout(() => tone(784, 0.35, 'triangle', 0.12), 110); }
export function playCrateMiss() { tone(196, 0.35, 'triangle', 0.1, 147); }
export function playThud() { tone(72, 0.3, 'sine', 0.22, 40); }
export function playStallWarning() { tone(1046, 0.14, 'square', 0.035); }
export function playWinFanfare() { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, 0.45, 'triangle', 0.12), i * 130)); }
export function playLoseTone() { tone(330, 0.7, 'triangle', 0.12, 165); }
export function toggleMute() {
  muted = !muted;
  if (ctx && muted) { engineGain.gain.value = 0; windGain.gain.value = 0; }
  return muted;
}
export function isMuted() { return muted; }
