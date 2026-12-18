// Reads replies aloud with the Web Speech API, in the most dramatic voice available.

let enabled = false;

const PREFERRED = [
  'Google UK English Male',
  'Daniel',
  'Arthur',
  'Microsoft Ryan',
  'Microsoft Guy',
  'Fred',
  'Google UK English Female',
  'Samantha',
];

function pickVoice() {
  const voices = speechSynthesis.getVoices();
  for (const name of PREFERRED) {
    const v = voices.find((x) => x.name.includes(name));
    if (v) return v;
  }
  return voices.find((v) => v.lang && v.lang.startsWith('en')) || voices[0] || null;
}

// Voices load asynchronously in Chrome.
if ('speechSynthesis' in window) speechSynthesis.onvoiceschanged = () => pickVoice();

export function setVoiceEnabled(on) {
  enabled = on;
  if (!on && 'speechSynthesis' in window) speechSynthesis.cancel();
}

export function isVoiceEnabled() {
  return enabled;
}

export function speak(text, spice = 1) {
  if (!enabled || !text || !('speechSynthesis' in window)) return Promise.resolve();
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/\[\[.*?\]\]/g, ''));
  const v = pickVoice();
  if (v) u.voice = v;
  u.rate = [1.0, 1.05, 1.08][spice];
  u.pitch = [1.15, 0.95, 0.75][spice];
  return new Promise((resolve) => {
    u.onend = resolve;
    u.onerror = resolve;
    speechSynthesis.speak(u);
  });
}

export function stopSpeaking() {
  if ('speechSynthesis' in window) speechSynthesis.cancel();
}
