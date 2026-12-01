"use client";

import { ChevronDown, Smartphone } from "lucide-react";
import { useEffect, useState } from "react";
import { detectPlatform, type Platform } from "@/lib/links";

/** Návod: Šalinkarta na kartě v mobilu (Apple Pay / Google Pay) jako samostatný nosič v Brno iD. */
export function CarrierGuide() {
  const [open, setOpen] = useState(false);
  const [platform, setPlatform] = useState<Platform>("other");
  useEffect(() => setPlatform(detectPlatform(navigator.userAgent)), []);

  return (
    <section className="card overflow-hidden">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-3 p-4 text-left" aria-expanded={open}>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-bus/10 text-bus">
          <Smartphone className="h-[18px] w-[18px]" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-bold">Šalinkarta v mobilu (Apple Pay / Google Pay)</span>
          <span className="block text-xs text-muted">Jak přikládat k revizorovi telefon místo karty</span>
        </span>
        <ChevronDown className={`h-4 w-4 text-muted transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="animate-fade-in space-y-3 border-t border-line/70 p-4 text-sm">
          <p>
            <b>Karta v mobilu má jiné číslo než plastová karta.</b> Šalinkarta na plastové kartě proto v telefonu automaticky nefunguje – mobil je potřeba přidat v Brno iD jako
            další <b>nosič</b>.
          </p>

          {platform !== "android" && (
            <div className="rounded-xl bg-card-2 p-3">
              <p className="font-bold">iPhone (Apple Pay)</p>
              <ol className="mt-1.5 list-decimal space-y-1 pl-5 text-[13px]">
                <li>
                  iPhone neumí kartu z Apple Pay načíst do jiné aplikace, proto ji nejjistěji přidáš na <b>Kontaktním centru EOC, Novobranská 18</b> (u Hlavního nádraží) – vezmi
                  iPhone a přihlášení do Brno iD. Otevírací dobu si ověř předem.
                </li>
                <li>Na místě aktivuj Apple Pay jako při placení a přilož telefon ke čtečce.</li>
                <li>
                  Pak na brnoid.cz v sekci <b>„Moje nosiče“</b> zkontroluj, že máš u Šalinkarty plastovou kartu i iPhone.
                </li>
              </ol>
            </div>
          )}

          {platform !== "ios" && (
            <div className="rounded-xl bg-card-2 p-3">
              <p className="font-bold">Android (Google Pay)</p>
              <ol className="mt-1.5 list-decimal space-y-1 pl-5 text-[13px]">
                <li>Na brnoid.cz si stáhni aplikaci pro načtení virtualizované karty (návod „Práce s virtualizovanými kartami“).</li>
                <li>Zapni kartu v Google Pay jako při placení a nech ji aplikací načíst přes NFC.</li>
                <li>
                  Načtený údaj přidej na brnoid.cz v <b>„Moje nosiče“</b> jako nový nosič.
                </li>
              </ol>
            </div>
          )}

          <ul className="list-disc space-y-1 pl-5 text-[13px] text-muted">
            <li>Při kontrole aktivuj kartu v telefonu jako při placení a přilož ho ke čtečce revizora.</li>
            <li>Dokud si nejsi jistý, že je mobil přidaný, přikládej plastovou kartu.</li>
            <li>Když kartu v Apple/Google Pay smažeš a přidáš znovu (nebo změníš telefon), dostane nové číslo – nosič je pak potřeba přidat znovu.</li>
          </ul>
        </div>
      )}
    </section>
  );
}
