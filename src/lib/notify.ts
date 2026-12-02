/**
 * Upozornění během cesty: systémová notifikace (když ji uživatel povolí), vibrace a krátký
 * zvuk. Funguje, dokud aplikace běží (i na pozadí, dokud ji systém neuspí) – bez serveru.
 */
export type NotifyPermission = "granted" | "denied" | "default" | "unsupported";

export function notifyPermission(): NotifyPermission {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  return Notification.permission as NotifyPermission;
}

export async function askNotify(): Promise<NotifyPermission> {
  if (notifyPermission() === "unsupported") return "unsupported";
  try {
    return (await Notification.requestPermission()) as NotifyPermission;
  } catch {
    return notifyPermission();
  }
}

let audio: AudioContext | null = null;
/** Krátké „ding-dong“ (jako hlášení v šalině). */
export function chime() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    audio ??= new Ctx();
    const t0 = audio.currentTime;
    [880, 660].forEach((f, i) => {
      const o = audio!.createOscillator();
      const g = audio!.createGain();
      o.type = "sine";
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0 + i * 0.32);
      g.gain.exponentialRampToValueAtTime(0.35, t0 + i * 0.32 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.32 + 0.6);
      o.connect(g).connect(audio!.destination);
      o.start(t0 + i * 0.32);
      o.stop(t0 + i * 0.32 + 0.65);
    });
  } catch {
    /* bez zvuku */
  }
}

/** Odemkne zvuk na iPhonu – volat z kliknutí (např. „Jedu tímto“). */
export function unlockAudio() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    audio ??= new Ctx();
    void audio.resume();
  } catch {
    /* nic */
  }
}

export async function notify(title: string, body: string, tag: string, opts: { sound?: boolean; strong?: boolean } = {}) {
  const pattern = opts.strong ? [400, 150, 400, 150, 700] : [250, 100, 250];
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* nic */
  }
  if (opts.sound !== false) chime();
  if (notifyPermission() !== "granted") return;
  const options: NotificationOptions & { vibrate?: number[]; renotify?: boolean } = { body, tag, icon: "/icons/icon-192.png", badge: "/icons/icon-192.png", vibrate: pattern, renotify: true, data: { url: "/?action=trip" } };
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) await reg.showNotification(title, options);
    else new Notification(title, options);
  } catch {
    /* některé prohlížeče notifikaci z okna nepovolí */
  }
}
