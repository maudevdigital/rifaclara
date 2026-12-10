/**
 * Por dónde llegó alguien al sitio la primera vez. Funciones puras: la web las
 * usa en el navegador (web/src/lib/llegada.ts) y la API las prueba.
 */

/** Primera página, sin datos privados: /r/<slug> y /guias/<slug> enteras; del resto, solo la sección (/boleto, /panel…). */
export function paginaDeLlegada(ruta: string): string {
  const partes = ruta.replace(/\.html$/, "").split("/").filter(Boolean);
  if (partes[0] === "r" || partes[0] === "guias") return "/" + partes.slice(0, 2).join("/");
  return "/" + (partes[0] ?? "");
}

/** google.com, facebook.com, com.google.android.gm, utm:instagram, interno o directo. */
export function origenDe(referente: string, busqueda: string, host: string): string {
  const utm = new URLSearchParams(busqueda).get("utm_source");
  if (utm) return `utm:${utm}`.replace(/[^\w.:\-]/g, "").slice(0, 60);
  if (!referente) return "directo";
  try {
    const h = new URL(referente).hostname.replace(/^(www|m|l|lm|mobile|web)\./, "");
    return h === host ? "interno" : h.slice(0, 60);
  } catch {
    return "directo";
  }
}
