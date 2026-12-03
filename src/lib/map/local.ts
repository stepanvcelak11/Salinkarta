/**
 * Místní souřadnice 3D vrstev: Mercator kolem pevného bodu v Brně, jednotky ≈ metry
 * (x na východ, y na sever). Sdílí je 3D vozy MHD i „živé město“.
 */
const C = 40075016.686;
export const ANCHOR = { lat: 49.195, lon: 16.608 };
export const mercX = (lon: number) => (lon + 180) / 360;
export const mercY = (lat: number) => {
  const r = (lat * Math.PI) / 180;
  return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2;
};
export const OX = mercX(ANCHOR.lon), OY = mercY(ANCHOR.lat);
/** metr v jednotkách Mercatoru u kotvy */
export const U = 1 / (C * Math.cos((ANCHOR.lat * Math.PI) / 180));
export const toLocal = (lat: number, lon: number): [number, number] => [(mercX(lon) - OX) / U, (OY - mercY(lat)) / U];
export const fromLocal = (x: number, y: number): [lon: number, lat: number] => {
  const my = OY - y * U;
  return [(x * U + OX) * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - 2 * my))) * 180) / Math.PI];
};
/** hrany dlaždice z/x/y v místních souřadnicích */
export function tileRect(z: number, x: number, y: number): { x0: number; x1: number; y0: number; y1: number } {
  const n = 2 ** z;
  const lx = (mx: number) => (mx - OX) / U;
  const ly = (my: number) => (OY - my) / U;
  return { x0: lx(x / n), x1: lx((x + 1) / n), y0: ly((y + 1) / n), y1: ly(y / n) };
}
