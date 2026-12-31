/** Small sounds made by the browser itself, so nothing is downloaded. */
let ctx: AudioContext | null = null, out: GainNode | null = null;
function ready(): { now: number; to: GainNode; at: AudioContext } | null {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    if (!out) { out = ctx.createGain(); out.gain.value = 0.35; out.connect(ctx.destination); }
    return { now: ctx.currentTime, to: out, at: ctx };
  } catch { return null; }
}
/** Phones only allow sound after a press, so this is called when the flag is pressed. */
export const wakeSound = () => { ready(); };

function beep(from: number, to: number, start: number, long: number, type: OscillatorType = 'sine', loud = 1) {
  const on = ready(); if (!on) return;
  const wave = on.at.createOscillator(), level = on.at.createGain(), at = on.now + start;
  wave.type = type; wave.frequency.setValueAtTime(from, at); wave.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + long);
  level.gain.setValueAtTime(loud, at); level.gain.exponentialRampToValueAtTime(0.001, at + long);
  wave.connect(level).connect(on.to); wave.start(at); wave.stop(at + long + 0.02);
}
function hiss(start: number, long: number, loud = 0.7) {
  const on = ready(); if (!on) return;
  const size = Math.ceil(on.at.sampleRate * long), sound = on.at.createBuffer(1, size, on.at.sampleRate), data = sound.getChannelData(0);
  for (let i = 0; i < size; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / size) ** 2;
  const from = on.at.createBufferSource(), level = on.at.createGain();
  from.buffer = sound; level.gain.value = loud; from.connect(level).connect(on.to); from.start(on.now + start);
}
const PLAY: Record<string, [number, () => void]> = {
  pop: [0.15, () => beep(420, 900, 0, 0.1)],
  jump: [0.3, () => beep(260, 780, 0, 0.26, 'square', 0.4)],
  win: [0.7, () => [523, 659, 784, 1047].forEach((f, i) => beep(f, f, i * 0.12, 0.28, 'triangle'))],
  lose: [0.7, () => [392, 330, 262].forEach((f, i) => beep(f, f * 0.94, i * 0.2, 0.3, 'sawtooth', 0.4))],
  laser: [0.3, () => beep(1500, 160, 0, 0.26, 'sawtooth', 0.35)],
  bell: [1, () => { beep(1046, 1046, 0, 0.9); beep(2093, 2093, 0, 0.5, 'sine', 0.4); }],
  clap: [0.25, () => { hiss(0, 0.06); hiss(0.03, 0.18); }],
  whistle: [0.5, () => beep(1700, 2300, 0, 0.45, 'sine', 0.6)],
  drum: [0.35, () => { beep(170, 50, 0, 0.3, 'sine', 1.4); hiss(0, 0.05, 0.4); }],
  coin: [0.35, () => { beep(988, 988, 0, 0.09, 'square', 0.35); beep(1319, 1319, 0.09, 0.25, 'square', 0.35); }],
};
/** Plays it and says how many seconds it lasts. */
export function playSound(name: string): number { const found = PLAY[name] ?? PLAY.pop; found[1](); return found[0]; }
/** 60 is middle C. */
export function playNote(note: number, seconds: number) { const f = 440 * 2 ** ((Math.max(0, Math.min(127, note)) - 69) / 12); beep(f, f, 0, Math.max(0.05, Math.min(8, seconds)), 'triangle'); }
export function hush() { out?.disconnect(); out = null; }
