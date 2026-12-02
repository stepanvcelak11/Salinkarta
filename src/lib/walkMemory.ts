/**
 * Zapamatovaná chůze na zastávku (minuty), když není přesná poloha – typicky doma, kde GPS
 * v budově nejde. Uživatel ji nastaví jednou (u cesty) a příště se použije sama.
 */
const KEY = "brnogo.walkTo.v1";

function all(): Record<string, number> {
  try {
    const o = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return o && typeof o === "object" ? o : {};
  } catch {
    return {};
  }
}

export function rememberedWalk(stopId: string | null | undefined): number | null {
  if (!stopId || typeof localStorage === "undefined") return null;
  const v = all()[stopId];
  return typeof v === "number" && v >= 0 && v <= 60 ? v : null;
}

export function rememberWalk(stopId: string, min: number) {
  const o = all();
  o[stopId] = Math.max(0, Math.min(60, Math.round(min)));
  try {
    localStorage.setItem(KEY, JSON.stringify(o));
  } catch {
    /* nic */
  }
}
