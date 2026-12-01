import type { Disruption } from "./types";

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…" };

export function decodeEntities(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n: string) => ENTITIES[n.toLowerCase()] ?? m);
}

export function stripTags(html: string): string {
  return decodeEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|li|h\d)>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t ]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
}

/** Vytáhne čísla linek z textu („linky 1, 4 a N89“, „linka č. 12“, „šaliny 9/10“). */
export function extractLines(text: string): string[] {
  const found = new Set<string>();
  const re = /(?<![\p{L}\d])(?:link(?:a|y|ách|ám|ou|u|ek|ami)?|šalin[ay]?|tramvaj(?:e|ové)?|trolejbus(?:y|ové)?|autobus(?:y|ové)?|spoj(?:e|ů)?)\s*(?:č\.\s*)?((?:N?\d{1,2}[a-z]?(?:\s*(?:,|a|–|-|\/|i)\s*)?)+)/giu;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    for (const n of m[1].match(/N?\d{1,2}/gi) ?? []) {
      const line = n.toUpperCase();
      const num = Number(line.replace("N", ""));
      if (line.startsWith("N") ? num >= 89 && num <= 99 : num >= 1 && num <= 99) found.add(line);
    }
  }
  return [...found].sort(new Intl.Collator("cs", { numeric: true }).compare);
}

/** Datum ve formátu „1. 12. 2026“ nebo „1.12.2026“ → Date (pražská půlnoc není potřeba – den stačí). */
function parseCzDates(text: string): Date[] {
  const out: Date[] = [];
  const re = /(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const d = new Date(Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]), 23, 59));
    if (!Number.isNaN(d.getTime())) out.push(d);
  }
  return out;
}

/** Odhadne, zda mimořádnost už skončila (všechna zmíněná data jsou v minulosti a je tam „do …“). */
export function isExpired(text: string, now: Date): boolean {
  const toMatch = /\bdo\s+(\d{1,2}\.\s*\d{1,2}\.\s*\d{4})/i.exec(text);
  if (!toMatch) return false;
  const [end] = parseCzDates(toMatch[1]);
  return !!end && end.getTime() < now.getTime();
}

function hashId(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return `d${(h >>> 0).toString(36)}`;
}

function tag(xml: string, name: string): string {
  const m = new RegExp(`<${name}[^>]*>([\\s\\S]*?)<\\/${name}>`, "i").exec(xml);
  return m ? decodeEntities(m[1]).trim() : "";
}

function makeItem(title: string, body: string, url: string | null, pub: string | null): Disruption | null {
  const cleanTitle = stripTags(title).replace(/\s+/g, " ").trim();
  const description = stripTags(body).slice(0, 1200);
  if (!cleanTitle) return null;
  const text = `${cleanTitle}\n${description}`;
  const toMatch = /\bdo\s+(\d{1,2}\.\s*\d{1,2}\.\s*\d{4}(?:\s+\d{1,2}:\d{2})?)/i.exec(text);
  const fromMatch = /\bod\s+(\d{1,2}\.\s*\d{1,2}\.\s*\d{4}(?:\s+\d{1,2}:\d{2})?)/i.exec(text);
  return {
    id: hashId(cleanTitle + (url ?? "")),
    title: cleanTitle,
    description,
    lines: extractLines(text),
    url,
    validFrom: fromMatch?.[1] ?? pub,
    validTo: toMatch?.[1] ?? null,
  };
}

/** Parser RSS/Atom i HTML stránky mimořádností DPMB. */
export function parseDisruptions(body: string, baseUrl: string, now = new Date()): Disruption[] {
  const items: Disruption[] = [];
  const abs = (href: string | null) => {
    if (!href) return null;
    try {
      return new URL(decodeEntities(href), baseUrl).toString();
    } catch {
      return null;
    }
  };

  if (/<rss[\s>]|<feed[\s>]|<rdf:RDF/i.test(body)) {
    const blocks = body.match(/<item[\s>][\s\S]*?<\/item>|<entry[\s>][\s\S]*?<\/entry>/gi) ?? [];
    for (const b of blocks) {
      const link = tag(b, "link") || (/<link[^>]+href="([^"]+)"/i.exec(b)?.[1] ?? "");
      const item = makeItem(tag(b, "title"), tag(b, "description") || tag(b, "summary") || tag(b, "content"), abs(link), tag(b, "pubDate") || tag(b, "updated") || null);
      if (item) items.push(item);
    }
  } else {
    const blocks =
      body.match(/<article[\s>][\s\S]*?<\/article>/gi) ??
      body.match(/<(?:div|li)[^>]+class="[^"]*(?:mimorad|vyluk|disruption|news-item|item)[^"]*"[^>]*>[\s\S]*?<\/(?:div|li)>/gi) ??
      [];
    for (const b of blocks) {
      const heading = /<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>/i.exec(b)?.[1] ?? /<a[^>]*>([\s\S]*?)<\/a>/i.exec(b)?.[1] ?? "";
      const href = /<a[^>]+href="([^"]+)"/i.exec(b)?.[1] ?? null;
      const item = makeItem(heading, b.replace(/<h[1-4][^>]*>[\s\S]*?<\/h[1-4]>/i, ""), abs(href), null);
      if (item) items.push(item);
    }
  }

  const seen = new Set<string>();
  return items.filter((it) => {
    if (seen.has(it.id)) return false;
    seen.add(it.id);
    return !isExpired(`${it.title}\n${it.description}`, now);
  });
}
