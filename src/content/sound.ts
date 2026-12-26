// An optional two-note chirp when an ad is dodged. Synthesised with the Web Audio API: no audio
// files, no network. Browsers may refuse to start audio before the user has interacted with the
// page; in that case this simply stays silent.

type AudioCtor = new () => AudioContext;

const NOTES: readonly { freq: number; start: number; length: number }[] = [
  { freq: 660, start: 0, length: 0.09 },
  { freq: 880, start: 0.09, length: 0.16 },
];
const VOLUME = 0.05;

export function playDodgeSound(Ctor: AudioCtor | undefined = defaultCtor()): void {
  if (Ctor === undefined) return;
  try {
    const ctx = new Ctor();
    const t0 = ctx.currentTime;
    for (const note of NOTES) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = note.freq;
      gain.gain.setValueAtTime(VOLUME, t0 + note.start);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + note.start + note.length);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0 + note.start);
      osc.stop(t0 + note.start + note.length);
    }
    void ctx.resume?.();
    setTimeout(() => void ctx.close?.(), 600);
  } catch {
    /* audio unavailable or blocked: stay silent */
  }
}

function defaultCtor(): AudioCtor | undefined {
  const w = globalThis as { AudioContext?: AudioCtor; webkitAudioContext?: AudioCtor };
  return w.AudioContext ?? w.webkitAudioContext;
}
