"use client";

import { X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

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

const ANIM_MS = 280;

/** Bottom-sheet panel s animací, zavřením tažením dolů, klávesou Esc a klepnutím do pozadí. */
export function BottomSheet({ open, onClose, title, subtitle, children, footer, tall }: Props) {
  const [mounted, setMounted] = useState(open);
  const [visible, setVisible] = useState(false);
  const [drag, setDrag] = useState(0);
  const [dragging, setDragging] = useState(false);
  const startY = useRef<number | null>(null);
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

  const onPointerDown = useCallback((e: React.PointerEvent) => {
    startY.current = e.clientY;
    setDragging(true);
    (e.target as Element).setPointerCapture?.(e.pointerId);
  }, []);
  const onPointerMove = useCallback((e: React.PointerEvent) => {
    if (startY.current === null) return;
    setDrag(Math.max(0, e.clientY - startY.current));
  }, []);
  const onPointerUp = useCallback(() => {
    if (startY.current === null) return;
    startY.current = null;
    setDragging(false);
    if (drag > 110) onCloseRef.current();
    setDrag(0);
  }, [drag]);

  if (!mounted) return null;

  return (
    <div className="fixed inset-0 z-50" role="presentation">
      <div
        className={`absolute inset-0 bg-black/50 backdrop-blur-[2px] transition-opacity duration-300 ${visible ? "opacity-100" : "opacity-0"}`}
        onClick={onClose}
        aria-hidden
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === "string" ? title : undefined}
        tabIndex={-1}
        className={`absolute inset-x-0 bottom-0 mx-auto flex w-full max-w-xl flex-col rounded-t-3xl bg-bg shadow-sheet outline-none [@media(orientation:landscape)_and_(max-height:600px)]:max-w-3xl ${tall ? "h-[92dvh] [@media(max-height:600px)]:h-[calc(100dvh-0.5rem)]" : "max-h-[88dvh] [@media(max-height:600px)]:max-h-[calc(100dvh-0.5rem)]"}`}
        style={{
          transform: visible ? `translateY(${drag}px)` : "translateY(100%)",
          transition: dragging ? "none" : `transform ${ANIM_MS}ms cubic-bezier(.2,.8,.2,1)`,
        }}
      >
        <div className="touch-none select-none px-5 pb-2 pt-2" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
          <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-line" aria-hidden />
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-extrabold leading-tight tracking-tight">{title}</h2>
              {subtitle && <div className="mt-0.5 text-sm text-muted">{subtitle}</div>}
            </div>
            <button type="button" onClick={onClose} className="btn-soft h-9 min-h-0 w-9 shrink-0 rounded-full px-0" aria-label="Zavřít">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4">{children}</div>
        {footer && <div className="border-t border-line bg-bg px-4 pt-3 pb-safe">{footer}</div>}
        {!footer && <div className="pb-safe" />}
      </div>
    </div>
  );
}
