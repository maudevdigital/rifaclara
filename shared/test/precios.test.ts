import { describe, expect, it } from "vitest";
import { esPagoPlus, hastaCubierto, MAX_NUMEROS_RIFA, PLUS, PLUS_TRAMOS, plusPara, tieneLimite } from "../src";

describe("precios", () => {
  it("cobra Plus según el tamaño de la rifa", () => {
    expect(plusPara(40)?.precio).toBe(2990);
    expect(plusPara(500)?.id).toBe("plus");
    expect(plusPara(501)?.precio).toBe(6990);
    expect(plusPara(2000)?.id).toBe("plus-2000");
    expect(plusPara(2001)).toBeNull();
    expect(MAX_NUMEROS_RIFA).toBe(2000);
    expect(PLUS.precio).toBe(2990);
  });

  it("los tramos de Plus crecen en tamaño y precio, y el último llega al máximo", () => {
    for (let i = 1; i < PLUS_TRAMOS.length; i++) {
      expect(PLUS_TRAMOS[i]!.hasta).toBeGreaterThan(PLUS_TRAMOS[i - 1]!.hasta);
      expect(PLUS_TRAMOS[i]!.precio).toBeGreaterThan(PLUS_TRAMOS[i - 1]!.precio);
    }
    expect(PLUS_TRAMOS.at(-1)!.hasta).toBe(MAX_NUMEROS_RIFA);
  });

  it("distingue los pagos de Plus de los tramos antiguos de publicación", () => {
    expect(esPagoPlus("plus")).toBe(true);
    expect(esPagoPlus("plus-2000")).toBe(true);
    expect(esPagoPlus("hasta-500")).toBe(false);
    expect(hastaCubierto("plus")).toBe(500);
    expect(hastaCubierto("hasta-500")).toBeNull();
  });

  it("limita solo las rifas gratis sin Plus creadas con el límite", () => {
    expect(tieneLimite({ plan: "gratis", plusEn: null, sinLimite: 0 })).toBe(true);
    expect(tieneLimite({ plan: "gratis", plusEn: 1, sinLimite: 0 })).toBe(false);
    expect(tieneLimite({ plan: "gratis", plusEn: null, sinLimite: 1 })).toBe(false);
    expect(tieneLimite({ plan: "hasta-500", plusEn: null, sinLimite: 0 })).toBe(false);
  });
});
