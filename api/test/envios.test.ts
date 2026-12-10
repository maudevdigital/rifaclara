import { describe, expect, it } from "vitest";
import { acotarDescanso, conBaja, DESCANSO } from "../src/envios";
import { correoActivacion } from "../src/correos-organizador";

describe("regla de envíos", () => {
  it("el descanso nunca baja de una semana ni pasa del máximo", () => {
    expect(acotarDescanso(1)).toBe(DESCANSO.minimo);
    expect(acotarDescanso(7)).toBe(7);
    expect(acotarDescanso(14.4)).toBe(14);
    expect(acotarDescanso(999)).toBe(DESCANSO.maximo);
    expect(acotarDescanso(Number.NaN)).toBe(DESCANSO.minimo);
  });

  it("cada correo lleva el enlace de baja en texto y HTML", () => {
    const enlace = "https://rifaclara.maudev.cl/correos/baja/abc";
    const c = conBaja(correoActivacion("https://rifaclara.maudev.cl"), enlace);
    expect(c.texto.endsWith(enlace)).toBe(true);
    expect(c.html).toContain(`href="${enlace}"`);
    expect(c.asunto).toBe(correoActivacion("https://rifaclara.maudev.cl").asunto);
  });
});
