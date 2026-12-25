"use client";

import { X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useId } from "react";
import { createPortal } from "react-dom";

interface Props {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  /** maximální výška panelu */
  tall?: boolean;
}

const ANIM_MS = 320;
/** pružný dojezd jako v iOS */
const EASE = "cubic-bezier(.32,.72,0,1)";

/** Bottom-sheet panel s animací, zavřením tažením dolů, klávesou Esc a klepnutím do pozadí. */
export function BottomSheet({ open, onClose, title, subtitle, children, footer, tall }: Props) {
  const titleId = useId();
  const [mounted, setMounted] = useState(open);
  const [visible, setVisible] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const lastFocus = useRef<Element | null>(null);

  useEffect(() => {
    if (open) {
      lastFocus.current = document.activeElement;
      setMounted(true);
      const id = requestAnimationFrame(() => requestAnimationFrame(() => setVisible(true)));
      return () => cancelAnimationFrame(id);
    }
    setVisible(false);
    const t = window.setTimeout(() => setMounted(false), ANIM_MS);
    return () => window.clearTimeout(t);
  }, [open]);

  // onClose bývá nová funkce při každém překreslení – držíme ji v refu, aby se efekt níže
  // nespouštěl znovu (jinak by panel opakovaně kradl fokus z políček a zavíral klávesnici)
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onCloseRef.current();
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // fokus na panel jen jednou po otevření a jen pokud uživatel mezitím nepíše do políčka uvnitř
    const t = window.setTimeout(() => {
      const panel = panelRef.current;
      if (panel && !panel.contains(document.activeElement)) panel.focus({ preventScroll: true });
    }, 60);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      window.clearTimeout(t);
      const prev = lastFocus.current;
      // vrátit fokus jen na tlačítka apod., ne do textových polí (otevřelo by to klávesnici)
      if (prev instanceof HTMLElement && !(prev instanceof HTMLInputElement) && !(prev instanceof HTMLTextAreaElement)) prev.focus({ preventScroll: true });
    };
  }, [open]);

  // tažení řešíme přímo na prvku (bez překreslování Reactu) – plynulé i s těžkým obsahem
  const backRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y0: number; t: number; y: number; v: number } | null>(null);
  const setPos = (y: number, anim: boolean) => {
    const panel = panelRef.current;
    if (!panel) return;
    panel.style.transition = anim ? `transform ${ANIM_MS + 60}ms ${EASE}` : "none";
    panel.style.transform = `translateY(${y}px)`;
    const back = backRef.current;
    if (back) {
      back.style.transition = anim ? `opacity ${ANIM_MS}ms ${EASE}` : "none";
      back.style.opacity = String(Math.max(0.15, 1 - y / Math.max(1, panel.offsetHeight)));
    }
  };
  const onPointerDown = useCallback((e: React.PointerEvent) => {
    drag.current = { y0: e.clientY, t: performance.now(), y: 0, v: 0 };
    (e.target as Element).setPointerCapture?.(e.pointerId);
  }, []);
  const onPointerMove = useCallback((e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const raw = e.clientY - d.y0;
    // nahoru jen s odporem (gumička), dolů 1:1
    const y = raw < 0 ? -Math.sqrt(-raw) * 2.2 : raw;
    const now = performance.now();
    const dt = Math.max(1, now - d.t);
    d.v = 0.7 * d.v + 0.3 * ((y - d.y) / dt);
    d.y = y;
    d.t = now;
    setPos(y, false);
  }, []);
  const onPointerUp = useCallback(() => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    // zavřít: dost daleko, nebo rychlé švihnutí dolů
    if (d.y > 110 || (d.v > 0.6 && d.y > 20)) {
      const panel = panelRef.current;
      if (panel) {
        panel.style.transition = `transform ${ANIM_MS}ms cubic-bezier(.3,.6,.4,1)`;
        panel.style.transform = "translateY(100%)";
      }
      onCloseRef.current();
    } else setPos(0, true);
  }, []);

  if (!mounted) return null;

  // do <body>: panel s kartami nad mapou je posunutý (transform) a „fixed“ uvnitř něj by se
  // posunul s ním – spodek panelu (např. Ukončit cestu) pak byl mimo obrazovku
  return createPortal(
    <div className="fixed inset-0 z-50" role="presentation">
      <div
        ref={backRef}
        className={`absolute inset-0 bg-black/50 backdrop-blur-[2px] transition-opacity duration-300 ${visible ? "opacity-100" : "opacity-0"}`}
        style={visible ? undefined : { opacity: 0 }}
        onClick={onClose}
        aria-hidden
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`absolute inset-x-0 bottom-0 mx-auto flex w-full max-w-xl flex-col rounded-t-3xl bg-bg shadow-sheet outline-none [@media(orientation:landscape)_and_(max-height:600px)]:max-w-3xl ${tall ? "h-[92dvh] [@media(max-height:600px)]:h-[calc(100dvh-0.5rem)]" : "max-h-[88dvh] [@media(max-height:600px)]:max-h-[calc(100dvh-0.5rem)]"}`}
        style={{
          transform: visible ? "translateY(0)" : "translateY(100%)",
          transition: `transform ${visible ? ANIM_MS + 120 : ANIM_MS}ms ${visible ? EASE : "cubic-bezier(.3,.6,.4,1)"}`,
        }}
      >
        <div className="touch-none select-none px-5 pb-2 pt-2" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
          <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-line" aria-hidden />
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <h2 id={titleId} className="text-lg font-extrabold leading-tight tracking-tight">{title}</h2>
              {subtitle && <div className="mt-0.5 text-sm text-muted">{subtitle}</div>}
            </div>
            <button type="button" onClick={onClose} className="btn-soft h-9 min-h-0 w-9 shrink-0 rounded-full px-0" aria-label="Zavřít">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div className={`min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4 ${visible ? "animate-fade-up" : ""}`}>{children}</div>
        {footer && <div className="border-t border-line bg-bg px-4 pt-3 pb-safe">{footer}</div>}
        {!footer && <div className="pb-safe" />}
      </div>
    </div>,
    document.body,
  );
}
