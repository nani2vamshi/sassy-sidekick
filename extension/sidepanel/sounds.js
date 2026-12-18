// Tiny sound effects generated with the Web Audio API. No audio files.

let ctx = null;
let muted = false;

export function setMuted(m) {
  muted = m;
}

function ac() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function noiseBuffer(c, seconds) {
  const buf = c.createBuffer(1, c.sampleRate * seconds, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

function tone(freq, start, dur, { type = 'sine', gain = 0.2, endFreq } = {}) {
  const c = ac();
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, c.currentTime + start);
  if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, c.currentTime + start + dur);
  g.gain.setValueAtTime(gain, c.currentTime + start);
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + start + dur);
  o.connect(g).connect(c.destination);
  o.start(c.currentTime + start);
  o.stop(c.currentTime + start + dur + 0.05);
}

function noise(start, dur, { gain = 0.2, filter = 'highpass', freq = 5000, q = 1 } = {}) {
  const c = ac();
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c, dur + 0.1);
  const f = c.createBiquadFilter();
  f.type = filter;
  f.frequency.value = freq;
  f.Q.value = q;
  const g = c.createGain();
  g.gain.setValueAtTime(gain, c.currentTime + start);
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + start + dur);
  src.connect(f).connect(g).connect(c.destination);
  src.start(c.currentTime + start);
  src.stop(c.currentTime + start + dur + 0.1);
}

function snare(start) {
  noise(start, 0.18, { gain: 0.35, filter: 'bandpass', freq: 1800, q: 0.7 });
  tone(190, start, 0.12, { type: 'triangle', gain: 0.25, endFreq: 120 });
}

export const sfx = {
  rimshot() {
    if (muted) return;
    snare(0);
    snare(0.16);
    noise(0.34, 1.1, { gain: 0.22, filter: 'highpass', freq: 7000 }); // cymbal
    tone(110, 0.34, 0.25, { type: 'sine', gain: 0.35, endFreq: 50 }); // kick
  },
  pop() {
    if (muted) return;
    tone(620, 0, 0.08, { type: 'sine', gain: 0.12, endFreq: 980 });
  },
  whoosh() {
    if (muted) return;
    noise(0, 0.45, { gain: 0.18, filter: 'bandpass', freq: 900, q: 0.6 });
  },
  ding() {
    if (muted) return;
    tone(1320, 0, 0.6, { gain: 0.12 });
    tone(1980, 0.02, 0.5, { gain: 0.06 });
  },
  gavel() {
    if (muted) return;
    [0, 0.22, 0.44].forEach((t) => {
      tone(140, t, 0.12, { type: 'square', gain: 0.12, endFreq: 70 });
      noise(t, 0.08, { gain: 0.25, filter: 'lowpass', freq: 1200 });
    });
  },
  fanfare() {
    if (muted) return;
    [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.12, 0.35, { type: 'triangle', gain: 0.12 }));
  },
  boo() {
    if (muted) return;
    tone(220, 0, 0.6, { type: 'sawtooth', gain: 0.06, endFreq: 110 });
  },
};
