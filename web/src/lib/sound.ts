/** Petits bips (minuteur de récup, tempo) et vibration, sans fichier audio. */

let context: AudioContext | null = null;

/** À appeler sur un geste de l'utilisateur : les navigateurs n'autorisent le son qu'après un appui. */
export function unlockAudio(): void {
  try {
    context ??= new AudioContext();
    if (context.state === 'suspended') void context.resume();
  } catch {
    /* pas de son sur cet appareil : l'app reste utilisable */
  }
}

export function beep(frequency = 880, durationMs = 140, volume = 0.25): void {
  if (!context || context.state !== 'running') return;
  const now = context.currentTime;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.frequency.value = frequency;
  gain.gain.setValueAtTime(volume, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + durationMs / 1000);
  oscillator.connect(gain).connect(context.destination);
  oscillator.start(now);
  oscillator.stop(now + durationMs / 1000);
}

export function vibrate(pattern: number | number[]): void {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* non pris en charge (iPhone) */
  }
}

/** Empêche l'écran de s'éteindre pendant la séance, quand le téléphone le permet. */
export function keepScreenOn(): () => void {
  let lock: WakeLockSentinel | null = null;
  let released = false;
  const request = async () => {
    try {
      if (!released && document.visibilityState === 'visible') lock = await navigator.wakeLock?.request('screen');
    } catch {
      /* refusé (batterie faible…) : sans gravité */
    }
  };
  void request();
  document.addEventListener('visibilitychange', request);
  return () => {
    released = true;
    document.removeEventListener('visibilitychange', request);
    void lock?.release().catch(() => undefined);
  };
}
