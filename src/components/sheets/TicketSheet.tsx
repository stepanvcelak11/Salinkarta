"use client";

import { MessageSquare, ShieldCheck, Smartphone } from "lucide-react";
import { useEffect, useState } from "react";
import { BRNOID_WEB, brnoIdIntentUrl, detectPlatform, SMS_NUMBER, SMS_TICKETS, smsUrl, type Platform } from "@/lib/links";
import { BottomSheet } from "../BottomSheet";

const ANDROID_PACKAGE = process.env.NEXT_PUBLIC_BRNOID_ANDROID_PACKAGE || "cz.brno.brnoid";

/** Jízdenka / Revizor: deep link na Šalinkartu (Brno iD) a SMS jízdenky. */
export function TicketSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [platform, setPlatform] = useState<Platform>("other");
  useEffect(() => setPlatform(detectPlatform(navigator.userAgent)), []);

  const openBrnoId = () => {
    if (platform === "android") {
      window.location.href = brnoIdIntentUrl(ANDROID_PACKAGE);
      return;
    }
    // iOS / desktop: univerzální odkaz – otevře aplikaci, pokud ji systém zná, jinak web
    window.open(BRNOID_WEB, "_blank", "noopener,noreferrer");
  };

  return (
    <BottomSheet open={open} onClose={onClose} title="Jízdenka" subtitle="Revizor v dohledu? Máš to jedním klepnutím.">
      <div className="space-y-4">
        <button type="button" onClick={openBrnoId} className="btn-primary min-h-16 w-full text-lg">
          <Smartphone className="h-6 w-6" /> Otevřít Šalinkartu (Brno iD)
        </button>
        <p className="flex items-start gap-1.5 px-1 text-xs text-muted">
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {platform === "android"
            ? "Otevře nainstalovanou aplikaci Brno iD, jinak web brnoid.cz."
            : "Otevře Brno iD (brnoid.cz) – pokud máš aplikaci, systém ji nabídne."}
        </p>

        <section className="card p-4">
          <h3 className="flex items-center gap-2 font-bold">
            <MessageSquare className="h-5 w-5 text-accent" /> SMS jízdenka (třeba pro doprovod)
          </h3>
          <p className="mt-1 text-sm text-muted">
            Pošli SMS na {SMS_NUMBER}. Jízdenka platí až po doručení potvrzující SMS – pošli ji ještě před nástupem.
          </p>
          <div className="mt-3 grid gap-2">
            {SMS_TICKETS.map((t) => (
              <a key={t.code} href={smsUrl(SMS_NUMBER, t.code, platform)} className="btn-soft min-h-14 justify-between px-4">
                <span className="text-left">
                  <span className="block font-bold">{t.validity}</span>
                  <span className="block text-xs font-normal text-muted">
                    {t.label} · text {t.code}
                  </span>
                </span>
                <span className="text-xl font-black tabular-nums">{t.priceCzk} Kč</span>
              </a>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted">Ceny podle ceníku IDS JMK, mohou se změnit – aktuální cenu vždy uvádí potvrzující SMS.</p>
        </section>
      </div>
    </BottomSheet>
  );
}
