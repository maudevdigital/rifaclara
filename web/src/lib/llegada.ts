/**
 * Primera visita al sitio en este navegador: de dónde venía (el sitio anterior o
 * utm_source) y qué página vio primero. Queda en localStorage, sin cookies, y
 * solo se envía si la persona pide un enlace para entrar (ver /ingresar).
 */
import { origenDe, paginaDeLlegada } from "@rifaclara/shared";

const CLAVE = "rc_llegada";

export interface Llegada {
  origen: string;
  llegada: string;
}

export function registrarLlegada(): void {
  try {
    if (localStorage.getItem(CLAVE)) return;
    const datos: Llegada = {
      origen: origenDe(document.referrer, location.search, location.hostname),
      llegada: paginaDeLlegada(location.pathname),
    };
    localStorage.setItem(CLAVE, JSON.stringify(datos));
  } catch {
    // Sin localStorage (modo privado estricto): no se registra.
  }
}

export function leerLlegada(): Partial<Llegada> {
  try {
    return JSON.parse(localStorage.getItem(CLAVE) ?? "{}") as Partial<Llegada>;
  } catch {
    return {};
  }
}
