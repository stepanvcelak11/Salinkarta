"use client";

import { CalendarClock, CreditCard, ExternalLink, MessageSquare, Pencil, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { BRNOID_WEB, brnoIdIntentUrl, daysLeft, detectPlatform, safariUrl, SMS_NUMBER, SMS_TICKETS, smsUrl, type Platform } from "@/lib/links";
import type { SalinkartaPass } from "@/lib/settings";
import { BottomSheet } from "../BottomSheet";
import { CarrierGuide } from "../CarrierGuide";

const ANDROID_PACKAGE = process.env.NEXT_PUBLIC_BRNOID_ANDROID_PACKAGE || "cz.brno.brnoid";

function isStandalone(): boolean {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function PassCard({ pass, now, onEdit }: { pass: SalinkartaPass; now: number; onEdit: () => void }) {
  if (!pass.validTo) {
    return (
      <button type="button" onClick={onEdit} className="card flex w-full items-center gap-3 p-4 text-left active:scale-[.99]">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent">
          <CreditCard className="h-5 w-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-bold">Přidej svou Šalinkartu</span>
          <span className="block text-xs text-muted">Platnost a nosič uvidíš tady hned a i offline – bez přihlašování.</span>
        </span>
        <Pencil className="h-4 w-4 text-muted" />
      </button>
    );
  }
  const left = daysLeft(pass.validTo, now);
  const valid = left >= 0;
  const soon = valid && left <= 7;
  const [y, m, d] = pass.validTo.split("-").map(Number);
  const tone = !valid ? "from-zinc-600 to-zinc-800" : soon ? "from-amber-500 to-orange-600" : "from-tram to-rose-700";
  return (
    <section className={`relative overflow-hidden rounded-3xl bg-gradient-to-br ${tone} p-5 text-white shadow-card`}>
      <div className="absolute -right-8 -top-10 h-36 w-36 rounded-full bg-white/10" aria-hidden />
      <div className="absolute -bottom-12 right-10 h-28 w-28 rounded-full bg-white/10" aria-hidden />
      <div className="relative flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-white/80">Šalinkarta</p>
          <p className="mt-1 text-lg font-extrabold leading-tight">{pass.label || "Předplatní jízdenka"}</p>
        </div>
        <button type="button" onClick={onEdit} className="rounded-full bg-white/15 p-2" aria-label="Upravit Šalinkartu">
          <Pencil className="h-4 w-4" />
        </button>
      </div>
      <p className="relative mt-4 text-3xl font-black">{!valid ? "Propadlá" : left === 0 ? "Platí poslední den" : `Platí ještě ${left} ${left === 1 ? "den" : left < 5 ? "dny" : "dní"}`}</p>
      <p className="relative mt-1 flex items-center gap-1.5 text-sm text-white/90">
        <CalendarClock className="h-4 w-4" /> do {d}. {m}. {y}
      </p>
      {pass.carrier && (
        <p className="relative mt-3 inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-sm font-semibold">
          <CreditCard className="h-4 w-4" /> {pass.carrier}
        </p>
      )}
    </section>
  );
}

/** Jízdenka / Revizor: Moje Šalinkarta (offline), Brno iD v Safari a SMS jízdenky. */
export function TicketSheet({ open, onClose, pass, now, onEditPass }: { open: boolean; onClose: () => void; pass: SalinkartaPass; now: number; onEditPass: () => void }) {
  const [platform, setPlatform] = useState<Platform>("other");
  const [standalone, setStandalone] = useState(false);
  useEffect(() => {
    setPlatform(detectPlatform(navigator.userAgent));
    setStandalone(isStandalone());
  }, []);

  const target = pass.url || BRNOID_WEB;

  const openBrnoId = () => {
    if (platform === "android" && !pass.url) {
      window.location.href = brnoIdIntentUrl(ANDROID_PACKAGE);
      return;
    }
    if (platform === "ios" && standalone) {
      // otevřít v opravdovém Safari, kde zůstává přihlášení
      window.location.href = safariUrl(target);
      return;
    }
    window.open(target, "_blank", "noopener,noreferrer");
  };

  return (
    <BottomSheet open={open} onClose={onClose} title="Jízdenka" subtitle="Revizor v dohledu? Máš to na jedno klepnutí.">
      <div className="space-y-4">
        <PassCard pass={pass} now={now} onEdit={onEditPass} />

        <p className="flex items-start gap-2 rounded-2xl bg-ok/10 p-3 text-sm text-ink">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-ok" />
          <span>
            <b>Při kontrole nic neotevírej</b> – přilož ke čtečce revizora nosič, na kterém Šalinkartu máš (bankovní kartu, mobil s kartou nebo občanku).
          </span>
        </p>

        <CarrierGuide />

        <div>
          <button type="button" onClick={openBrnoId} className="btn-soft min-h-12 w-full">
            <ExternalLink className="h-4 w-4" /> {pass.url ? "Otevřít moji stránku Brno iD" : "Otevřít Brno iD"}
            {platform === "ios" && standalone && <span className="text-xs font-normal text-muted">(v Safari)</span>}
          </button>
          <p className="mt-1.5 px-1 text-xs text-muted">
            {platform === "ios"
              ? "Otevře se v Safari, kde zůstaneš přihlášený. Tip: po přihlášení zkopíruj adresu stránky se Šalinkartou a vlož ji v Nastavení – příště skočíš rovnou tam."
              : "Tip: po přihlášení zkopíruj adresu stránky se Šalinkartou a vlož ji v Nastavení – příště skočíš rovnou tam."}
          </p>
        </div>

        <section className="card p-4">
          <h3 className="flex items-center gap-2 text-sm font-bold">
            <MessageSquare className="h-4 w-4 text-accent" /> SMS jízdenka (třeba pro doprovod)
          </h3>
          <p className="mt-1 text-xs text-muted">Pošli SMS na {SMS_NUMBER}. Platí až po doručení potvrzující SMS – pošli ji ještě před nástupem.</p>
          <div className="mt-3 grid grid-cols-3 gap-2">
            {SMS_TICKETS.map((t) => (
              <a key={t.code} href={smsUrl(SMS_NUMBER, t.code, platform)} className="flex flex-col items-center rounded-2xl bg-card-2 px-2 py-3 text-center transition active:scale-95">
                <span className="text-sm font-bold">{t.validity}</span>
                <span className="mt-0.5 text-lg font-black tabular-nums text-accent">{t.priceCzk} Kč</span>
                <span className="text-[10px] text-muted">{t.code}</span>
              </a>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-muted">Ceny podle ceníku IDS JMK, mohou se změnit – aktuální cenu uvádí potvrzující SMS.</p>
        </section>
      </div>
    </BottomSheet>
  );
}
