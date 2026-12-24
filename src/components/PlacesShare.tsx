"use client";

import { Camera, Check, ClipboardPaste, Copy, Droplets, MapPin, Share2, Toilet } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { decodePlaces, extractCode, shareUrl } from "@/lib/share";
import type { Amenity } from "@/lib/types";

/** QR kód + odkaz pro sdílení vlastních míst. */
export function ShareView({ places }: { places: Amenity[] }) {
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const url = typeof window === "undefined" ? "" : shareUrl(window.location.origin, places);

  useEffect(() => {
    let alive = true;
    import("qrcode")
      .then((m) => m.default.toDataURL(url, { margin: 1, width: 640, errorCorrectionLevel: "L", color: { dark: "#14171F", light: "#FFFFFF" } }))
      .then((d) => alive && setQr(d))
      .catch(() => alive && setQr(null));
    return () => {
      alive = false;
    };
  }, [url]);

  const share = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: "Moje místa v BrnoGo", text: `${places.length} užitečných míst v Brně (WC, pítka…)`, url });
        return;
      } catch {
        /* zrušeno */
      }
    }
    await copy();
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* bez přístupu ke schránce */
    }
  };

  return (
    <div className="card space-y-3 p-4 text-center">
      <p className="text-sm font-bold">Ukaž kamarádovi tenhle QR kód</p>
      <div className="mx-auto w-full max-w-[260px] rounded-2xl bg-white p-3">{qr ? <img src={qr} alt="QR kód se sdílenými místy" className="w-full" /> : <div className="aspect-square animate-pulse rounded-xl bg-zinc-200" />}</div>
      <p className="text-xs text-muted">Naskenuje ho v BrnoGo → WC & pítka → Moje → Načíst QR. Sdílí se {places.length} {places.length === 1 ? "místo" : places.length < 5 ? "místa" : "míst"}.</p>
      <div className="flex gap-2">
        <button type="button" className="btn-primary flex-1" onClick={share}>
          <Share2 className="h-4 w-4" /> Poslat odkaz
        </button>
        <button type="button" className="btn-soft min-h-11 px-4" onClick={copy} aria-label="Kopírovat odkaz">
          {copied ? <Check className="h-4 w-4 text-ok" /> : <Copy className="h-4 w-4" />}
        </button>
      </div>
    </div>
  );
}

/** Čtečka QR kódu přes fotoaparát (jsQR) + možnost vložit odkaz ze schránky. */
export function ScanView({ onPlaces, accept, title = "Namiř na QR kód kamaráda" }: { onPlaces?: (places: Amenity[]) => void; /** vlastní zpracování přečteného textu (true = hotovo) */ accept?: (raw: string) => boolean; title?: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");

  const handle = (raw: string): boolean => {
    if (accept) return accept(raw);
    const code = extractCode(raw);
    const places = code ? decodePlaces(code) : null;
    if (places && places.length) {
      onPlaces?.(places);
      return true;
    }
    return false;
  };

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer: number | null = null;
    let stopped = false;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("no-camera");
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
        if (stopped || !videoRef.current) return;
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        const { default: jsQR } = await import("jsqr");
        const tick = () => {
          const v = videoRef.current;
          if (stopped || !v || !ctx) return;
          if (v.videoWidth) {
            const scale = Math.min(1, 640 / v.videoWidth);
            canvas.width = v.videoWidth * scale;
            canvas.height = v.videoHeight * scale;
            ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
            const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const hit = jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" });
            if (hit?.data && handle(hit.data)) return;
          }
          timer = window.setTimeout(tick, 200);
        };
        tick();
      } catch {
        setError("Fotoaparát není dostupný – povol ho v nastavení, nebo vlož odkaz níže.");
      }
    })();
    return () => {
      stopped = true;
      if (timer) window.clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const paste = async () => {
    try {
      const t = await navigator.clipboard.readText();
      setText(t);
      if (!handle(t)) setError("Ve schránce není platný odkaz.");
    } catch {
      setError("Ke schránce nemám přístup – vlož odkaz ručně.");
    }
  };

  return (
    <div className="card space-y-3 p-4">
      <p className="flex items-center gap-2 text-sm font-bold">
        <Camera className="h-4 w-4 text-accent" /> {title}
      </p>
      <div className="relative overflow-hidden rounded-2xl bg-black">
        <video ref={videoRef} className="aspect-square w-full object-cover" playsInline muted />
        <div className="pointer-events-none absolute inset-8 rounded-2xl border-2 border-white/70" aria-hidden />
      </div>
      {error && <p className="text-xs text-muted">{error}</p>}
      <div className="flex gap-2">
        <input className="input text-sm" placeholder="…nebo vlož odkaz" value={text} onChange={(e) => setText(e.target.value)} onBlur={() => text && !handle(text) && setError("Odkaz není platný.")} />
        <button type="button" className="btn-soft min-h-11 px-3" onClick={paste} aria-label="Vložit ze schránky">
          <ClipboardPaste className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

const KIND_ICON = { toilet: Toilet, fountain: Droplets, other: MapPin } as const;

/** Potvrzení importu sdílených míst. */
export function ImportView({ places, existing, onConfirm, onCancel }: { places: Amenity[]; existing: Amenity[]; onConfirm: (p: Amenity[]) => void; onCancel: () => void }) {
  const isDup = (p: Amenity) => existing.some((e) => e.name === p.name && Math.abs(e.lat - p.lat) < 1e-4 && Math.abs(e.lon - p.lon) < 1e-4);
  const fresh = places.filter((p) => !isDup(p));
  return (
    <div className="card space-y-3 p-4">
      <p className="text-base font-extrabold">Kamarád ti posílá {places.length} {places.length === 1 ? "místo" : places.length < 5 ? "místa" : "míst"} 🎁</p>
      <ul className="space-y-1.5">
        {places.map((p) => {
          const Icon = KIND_ICON[p.kind];
          return (
            <li key={p.id} className="flex items-center gap-2 text-sm">
              <Icon className="h-4 w-4 shrink-0 text-muted" />
              <span className="min-w-0 flex-1 truncate font-semibold">{p.name}</span>
              {isDup(p) && <span className="text-[11px] text-muted">už máš</span>}
            </li>
          );
        })}
      </ul>
      <div className="flex gap-2">
        <button type="button" className="btn-soft min-h-11 flex-1" onClick={onCancel}>
          Nechci
        </button>
        <button type="button" className="btn-primary flex-1" onClick={() => onConfirm(fresh)} disabled={fresh.length === 0}>
          Přidat {fresh.length > 0 ? fresh.length : ""}
        </button>
      </div>
    </div>
  );
}
