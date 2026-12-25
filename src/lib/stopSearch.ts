/**
 * Hledání zastávek psaním: bez diakritiky, po slovech („mor nam“ → Moravské náměstí)
 * a s tolerancí překlepů („Kralovo Ploe“, „hlvani nadrazi“).
 */
export const normName = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Damerau–Levenshtein (prohození sousedních písmen = 1 chyba), s horní mezí. */
function dist(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    let rowMin = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const c = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      rowMin = Math.min(rowMin, d[i][j]);
    }
    if (rowMin > max) return max + 1;
  }
  return d[a.length][b.length];
}

/** Slovo dotazu sedí na slovo názvu s překlepem? (porovná se se stejně dlouhým začátkem slova) */
function fuzzyWord(q: string, w: string): boolean {
  if (q.length < 3) return false;
  const max = q.length >= 6 ? 2 : 1;
  // dotaz může být začátek slova („nadrazi“ ~ „nadr“), ale i delší s chybou
  for (const len of [q.length - 1, q.length, q.length + 1]) {
    if (len < 2 || len > w.length) continue;
    if (dist(q, w.slice(0, len), max) <= max) return true;
  }
  return false;
}

/** brněnské přezdívky zastávek (normalizované) → začátek oficiálního názvu */
const ALIAS: Record<string, string> = {
  hlavak: "hlavni nadrazi",
  hlavas: "hlavni nadrazi",
  moravak: "moravske namesti",
  mendlak: "mendlovo namesti",
  malinak: "malinovskeho namesti",
  svobodak: "namesti svobody",
  zvonarka: "uan zvonarka",
  semilaso: "semilasso",
  krpole: "kralovo pole",
  kp: "kralovo pole",
  bohunice: "nemocnice bohunice",
  kampus: "univerzitni kampus",
};

/** Přezdívka („hlavák“, „Moravák“, „Mendlák“) → oficiální název, jinak dotaz beze změny. */
export const expandAlias = (q: string) => ALIAS[q] ?? q;

/**
 * Skóre shody názvu s dotazem (už normalizovaným přes normName); 0 = neodpovídá.
 * 5 začátek názvu · 4 všechna slova dotazu jako začátky slov · 2 kdekoliv · 1 s překlepem
 */
export function stopScore(name: string, q: string): number {
  if (!q) return 0;
  // přezdívka výsledky jen přidá (zastávky „Hlavní“ a „Zvonařka“ existují i samostatně)
  const a = expandAlias(q);
  return a === q ? rawScore(name, q) : Math.max(rawScore(name, q), rawScore(name, a));
}

function rawScore(name: string, q: string): number {
  const n = normName(name);
  if (n.startsWith(q)) return 5;
  const words = n.split(" ");
  const qs = q.split(" ").filter(Boolean);
  if (qs.every((x) => words.some((w) => w.startsWith(x)))) return 4;
  if (n.includes(q)) return 2;
  if (qs.every((x) => words.some((w) => w.startsWith(x) || fuzzyWord(x, w)))) return 1;
  return 0;
}
