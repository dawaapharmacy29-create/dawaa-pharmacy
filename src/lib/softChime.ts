// A soft two-note chime. Browsers keep a page silent until someone clicks on it once.
let context: AudioContext | null = null;

/** Call from a click. True when the browser lets the page make sound. */
export async function unlockChime(): Promise<boolean> {
  try {
    context ??= new AudioContext();
    if (context.state !== 'running') await context.resume();
    return context.state === 'running';
  } catch {
    return false;
  }
}

export const chimeReady = () => context?.state === 'running';

export function playChime() {
  if (!context || context.state !== 'running') return;
  const start = context.currentTime;
  [523, 659].forEach((frequency, i) => {
    const at = start + i * 0.35;
    const tone = context!.createOscillator();
    const volume = context!.createGain();
    tone.frequency.value = frequency;
    volume.gain.setValueAtTime(0, at);
    volume.gain.linearRampToValueAtTime(0.12, at + 0.04);
    volume.gain.exponentialRampToValueAtTime(0.001, at + 0.9);
    tone.connect(volume).connect(context!.destination);
    tone.start(at);
    tone.stop(at + 1);
  });
}
