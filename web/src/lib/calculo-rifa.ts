import { PLUS, tramoPara, VENTAS_GRATIS } from "@rifaclara/shared";

/**
 * Cálculos de las herramientas interactivas de las guías. Puros: los usa el
 * servidor para que el primer resultado quede en el HTML (y lo lea Google) y el
 * navegador para recalcular al mover los controles.
 */

export interface EntradaCalculo {
  numeros: number;
  precio: number;
  /** Lo que cuestan los premios que hay que comprar (0 si son donados). */
  costoPremios: number;
  /** Porcentaje de números que se espera vender, de 0 a 100. */
  vendidoPct: number;
}

export interface ResultadoCalculo {
  vendidos: number;
  siVendesTodo: number;
  recaudado: number;
  costoRifaClara: number;
  /** Lo que queda después de los premios y de Rifa Clara. */
  queda: number;
  /** Números que hay que vender para cubrir premios y Rifa Clara; null si ni vendiendo todo alcanza. */
  equilibrio: number | null;
  explicacionCosto: string;
}

const clp = new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 0 });
/** -22990 → "−$22.990" (es-CL lo escribiría "$-22.990"). */
export const pesos = (n: number) => (n < 0 ? `−${clp.format(-n)}` : clp.format(n));

/** Lo que cuesta en Rifa Clara una rifa de `numeros` de la que se toman `vendidos`. */
export function costoEnRifaClara(numeros: number, vendidos: number): { costo: number; explicacion: string } {
  const tramo = tramoPara(numeros);
  if (!tramo) return { costo: 0, explicacion: "Las rifas en Rifa Clara llegan hasta 2.000 números." };
  if (tramo.precio > 0) return { costo: tramo.precio, explicacion: `Pago único por una rifa de hasta ${tramo.hasta.toLocaleString("es-CL")} números, con ventas sin límite.` };
  if (vendidos > VENTAS_GRATIS) return { costo: PLUS.precio, explicacion: `Gratis hasta ${VENTAS_GRATIS} números reservados; para vender más se activa Plus, un solo pago.` };
  return { costo: 0, explicacion: `Gratis: tu rifa recibe hasta ${VENTAS_GRATIS} números reservados sin pagar nada.` };
}

export function calcularRifa({ numeros, precio, costoPremios, vendidoPct }: EntradaCalculo): ResultadoCalculo {
  const n = Math.max(1, Math.round(numeros));
  const p = Math.max(0, Math.round(precio));
  const vendidos = Math.round((n * Math.min(100, Math.max(0, vendidoPct))) / 100);
  const { costo, explicacion } = costoEnRifaClara(n, vendidos);
  const recaudado = vendidos * p;
  // El equilibrio se calcula con el costo que tendría la rifa vendiendo justo esa cantidad.
  let equilibrio: number | null = null;
  if (p > 0) {
    for (let v = 0; v <= n; v++) {
      if (v * p >= costoPremios + costoEnRifaClara(n, v).costo) { equilibrio = v; break; }
    }
  }
  return { vendidos, siVendesTodo: n * p, recaudado, costoRifaClara: costo, queda: recaudado - costoPremios - costo, equilibrio, explicacionCosto: explicacion };
}

/** Probabilidad de ganar un premio con `comprados` números de `total`, con `premios` premios distintos. */
export function probabilidad(total: number, comprados: number, premios = 1): number {
  const t = Math.max(1, Math.round(total));
  const c = Math.min(t, Math.max(0, Math.round(comprados)));
  const k = Math.min(t, Math.max(1, Math.round(premios)));
  // 1 - P(ninguno de mis números sale en k extracciones sin reposición).
  let ninguno = 1;
  for (let i = 0; i < k; i++) ninguno *= (t - c - i) / (t - i);
  return Math.max(0, Math.min(1, 1 - ninguno));
}

/** 0.0333 → "3,3 %", con hasta un decimal. */
export const porcentaje = (x: number) =>
  `${(x * 100).toLocaleString("es-CL", { maximumFractionDigits: x * 100 < 10 ? 1 : 0 })} %`;
