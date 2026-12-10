/**
 * Precios de Rifa Clara, en CLP y sin comisión. Es la única fuente: la usan la
 * API (para cobrar) y la web (para mostrar). Referencia de mercado en
 * docs/competencia.md.
 *
 * Un solo cobro: crear y publicar cualquier rifa es gratis, y cada rifa recibe
 * hasta VENTAS_GRATIS números tomados sin pagar nada. Para seguir vendiendo se
 * activa Plus, un pago único por rifa según su tamaño. Así paga la rifa que
 * funciona, en el momento en que funciona.
 */

/** Tamaño máximo de una rifa. */
export const MAX_NUMEROS_RIFA = 2000;

/**
 * Plus por tamaño de la rifa. Suma ventas sin límite, la rifa destacada en la
 * portada, la imagen para estados, la lista de compradores y el certificado.
 */
export const PLUS_TRAMOS = [
  { id: "plus", hasta: 500, precio: 2990 },
  { id: "plus-2000", hasta: MAX_NUMEROS_RIFA, precio: 6990 },
] as const;

export type TramoPlus = (typeof PLUS_TRAMOS)[number];

/** El Plus más barato, para mostrar «desde». */
export const PLUS = PLUS_TRAMOS[0];

/** Plus que corresponde a una rifa de `cantidad` números, o null si supera el máximo. */
export function plusPara(cantidad: number): TramoPlus | null {
  return PLUS_TRAMOS.find((t) => cantidad <= t.hasta) ?? null;
}

/** Si un pago (por su tramo) es de Plus. Los tramos antiguos de publicación no lo son. */
export function esPagoPlus(tramo: string): boolean {
  return PLUS_TRAMOS.some((t) => t.id === tramo);
}

/** Hasta cuántos números cubre un pago de Plus ya hecho. */
export function hastaCubierto(tramo: string): number | null {
  return PLUS_TRAMOS.find((t) => t.id === tramo)?.hasta ?? null;
}

/**
 * Una rifa sin Plus recibe hasta VENTAS_GRATIS números tomados (reservados o
 * pagados). Desde AVISO_VENTAS el panel avisa. Las rifas creadas antes de este
 * límite quedaron sin él (columna sin_limite), y también las que pagaron un
 * tramo de publicación del modelo anterior (plan distinto de "gratis").
 */
export const VENTAS_GRATIS = 30;
export const AVISO_VENTAS = 25;

/** Si una rifa está sujeta al límite de ventas gratis. */
export function tieneLimite(r: { plan: string; plusEn: number | null; sinLimite: number | boolean }): boolean {
  return r.plan === "gratis" && !r.plusEn && !r.sinLimite;
}
