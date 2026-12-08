import { describe, expect, it } from "vitest";
import { compradoresCsv, type FilaComprador } from "../src/plus";

const fila = (cambio: Partial<FilaComprador>): FilaComprador => ({
  codigo: "abcde23456", nombre: "Camila", telefono: "56912345678", numeros: '["007","047"]',
  estado: "pagada", creado_en: 1_797_000_000, pagada_en: 1_797_003_600, ...cambio,
});

describe("lista de compradores", () => {
  it("arma un CSV para Excel en español", () => {
    const csv = compradoresCsv([fila({})], 2000, "America/Santiago");
    expect(csv.startsWith("﻿Boleto;Nombre;WhatsApp;Números;")).toBe(true);
    const [, linea] = csv.split("\r\n");
    expect(linea).toMatch(/^RC-ABCDE-23456;Camila;56912345678;007 047;2;4000;Pagado;/);
  });

  it("neutraliza fórmulas y escapa separadores", () => {
    const csv = compradoresCsv([fila({ nombre: '=HYPERLINK("x")' }), fila({ nombre: "Pérez; Ana", estado: "pendiente", pagada_en: null })], 1000, "America/Santiago");
    const [, a, b] = csv.split("\r\n");
    expect(a).toContain(`"'=HYPERLINK(""x"")"`);
    expect(b).toMatch(/;"Pérez; Ana";.*;Por confirmar;[^;]+;$/);
  });
});
