/**
 * Ozdobná značka na mapě: MapLibre z ní dělá tlačítko „Map marker“ (role=button, tabindex),
 * čtečka obrazovky ji pak hlásí a mapa má „vnořený interaktivní prvek“. Naše značky jen ukazují.
 */
export function quietMarker<T extends { getElement(): HTMLElement }>(m: T): T {
  const el = m.getElement();
  el.removeAttribute("role");
  el.removeAttribute("tabindex");
  el.removeAttribute("aria-label");
  el.setAttribute("aria-hidden", "true");
  return m;
}
