/** Stabilní ID zastávky z názvu (shodné pro GTFS i záložní data). */
export function slugify(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Odstraní z názvu zastávky prefix obce „Brno,“ používaný v IDS JMK. */
export function cleanStopName(name: string): string {
  return name.replace(/^Brno,\s*/i, "").trim();
}
