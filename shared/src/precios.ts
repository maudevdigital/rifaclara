/**
 * Precio de una rifa según su cantidad de números. Pago único, en CLP y sin
 * comisión. Es la única fuente: la usan la API (para cobrar) y la web (para
 * mostrar). Referencia de mercado en docs/competencia.md.
 */
export const TRAMOS = [
  { id: "gratis", hasta: 100, precio: 0 },
  { id: "hasta-500", hasta: 500, precio: 4990 },
  { id: "hasta-2000", hasta: 2000, precio: 11990 },
] as const;

export type Tramo = (typeof TRAMOS)[number];

/**
 * Plus: pago único por rifa, aparte del tramo. Suma la rifa a las destacadas de
 * la portada, la imagen para estados, la lista de compradores y el certificado.
 */
export const PLUS = { id: "plus", precio: 2990 } as const;

/**
 * Una rifa gratis (hasta 100 números, sin Plus) recibe hasta VENTAS_GRATIS
 * números tomados (reservados o pagados). Desde AVISO_VENTAS el panel avisa.
 * Así paga la rifa que funciona, en el momento en que funciona. Las rifas
 * creadas antes de este límite quedaron sin él (columna sin_limite).
 */
export const VENTAS_GRATIS = 30;
export const AVISO_VENTAS = 25;

/** Si una rifa está sujeta al límite de ventas gratis. */
export function tieneLimite(r: { plan: string; plusEn: number | null; sinLimite: number | boolean }): boolean {
  return r.plan === "gratis" && !r.plusEn && !r.sinLimite;
}

export const MAX_NUMEROS_RIFA = TRAMOS[TRAMOS.length - 1]!.hasta;

/** Tramo que corresponde a una rifa de `cantidad` números, o null si supera el máximo. */
export function tramoPara(cantidad: number): Tramo | null {
  return TRAMOS.find((t) => cantidad <= t.hasta) ?? null;
}
