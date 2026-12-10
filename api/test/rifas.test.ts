import { describe, expect, it } from "vitest";
import { baseDeSlug, esquemaEdicion, esquemaNuevaRifa, numerosDeRifa, revisarEdicion } from "../src/rifas-esquema";
import { aleatorio } from "../src/auth";
import { tieneLimite } from "@rifaclara/shared";
import { correoActivacion, correoNovedades, correoRecordatorio } from "../src/correos-organizador";

const enUnaSemana = Math.floor(Date.now() / 1000) + 7 * 86400;
const valida = {
  titulo: "Rifa Bomberos 3ª Compañía",
  premios: ["TV 55\"", "Canasta familiar"],
  precio: 2000,
  desde: 1,
  hasta: 100,
  mediosPago: "Transferencia a Cuenta RUT 12.345.678-9",
  whatsapp: "+56 9 1234 5678",
  cierreEn: enUnaSemana,
  declaracion: true,
};
const error = (d: unknown) => esquemaNuevaRifa.safeParse(d).error?.issues[0]?.message;

describe("nueva rifa", () => {
  it("acepta una rifa válida y limpia el WhatsApp", () => {
    const r = esquemaNuevaRifa.parse(valida);
    expect(r.whatsapp).toBe("56912345678");
    expect(r.horasReserva).toBe(24);
    expect(r.maxPorPersona).toBe(10);
  });

  it("acepta de 10 a 2.000 números (más de 100 se pagan aparte)", () => {
    expect(esquemaNuevaRifa.safeParse({ ...valida, hasta: 150 }).success).toBe(true);
    expect(esquemaNuevaRifa.safeParse({ ...valida, hasta: 2000 }).success).toBe(true);
    expect(error({ ...valida, hasta: 2001 })).toMatch(/hasta 2.000/);
    expect(error({ ...valida, desde: 1, hasta: 5 })).toMatch(/al menos 10/);
    expect(error({ ...valida, desde: 50, hasta: 10 })).toMatch(/mayor que/);
    expect(esquemaNuevaRifa.safeParse({ ...valida, desde: 0, hasta: 99 }).success).toBe(true);
  });

  it("valida fechas, premios, precio y declaración", () => {
    expect(error({ ...valida, cierreEn: Math.floor(Date.now() / 1000) + 60 })).toMatch(/una hora/);
    expect(error({ ...valida, cierreEn: enUnaSemana + 400 * 86400 })).toMatch(/6 meses/);
    expect(error({ ...valida, premios: [] })).toMatch(/al menos un premio/);
    expect(error({ ...valida, precio: 50 })).toMatch(/mínimo/);
    expect(error({ ...valida, declaracion: false })).toMatch(/declaración/);
    expect(error({ ...valida, whatsapp: "123" })).toMatch(/WhatsApp/);
    expect(esquemaNuevaRifa.safeParse({ ...valida, whatsapp: "" }).success).toBe(true);
  });
});

describe("editar rifa", () => {
  const { declaracion: _, ...base } = valida;
  const actual = esquemaEdicion.parse(base);
  const revisar = (cambio: Partial<typeof actual>, conVentas: boolean) => revisarEdicion(actual, { ...actual, ...cambio }, conVentas);

  it("sin ventas deja cambiar todo y anota el antes y el después", () => {
    const r = revisar({ titulo: "Rifa Bomberos 3ª Compañía (corregida)", hasta: 150, precio: 3000 }, false);
    expect(r).toMatchObject({ cambios: ["titulo", "precio", "hasta"] });
    expect("registro" in r && r.registro.precio).toEqual({ antes: 2000, ahora: 3000 });
  });

  it("con ventas deja fijo lo que se compró", () => {
    expect(revisar({ precio: 3000 }, true)).toMatchObject({ error: expect.stringMatching(/el precio/) });
    expect(revisar({ premios: ["Otra cosa"] }, true)).toMatchObject({ error: expect.stringMatching(/los premios/) });
    expect(revisar({ hasta: 90 }, true)).toMatchObject({ error: expect.stringMatching(/los números/) });
    expect(revisar({ titulo: "Nombre corregido de la rifa", descripcion: "Más detalle" }, true)).toMatchObject({ cambios: ["titulo", "descripcion"] });
  });

  it("con ventas el sorteo solo se posterga", () => {
    expect(revisar({ cierreEn: actual.cierreEn - 86400 }, true)).toMatchObject({ error: expect.stringMatching(/postergar/) });
    expect(revisar({ cierreEn: actual.cierreEn + 86400 }, true)).toMatchObject({ cambios: ["cierreEn"] });
    expect(revisar({ cierreEn: actual.cierreEn - 86400 }, false)).toMatchObject({ cambios: ["cierreEn"] });
  });

  it("revisa la fecha solo si cambió", () => {
    const vieja = { ...actual, cierreEn: Math.floor(Date.now() / 1000) + 600 };
    expect(revisarEdicion(vieja, { ...vieja, titulo: "Otro nombre de rifa" }, true)).toMatchObject({ cambios: ["titulo"] });
    expect(revisar({ cierreEn: Math.floor(Date.now() / 1000) + 60 }, false)).toMatchObject({ error: expect.stringMatching(/una hora/) });
  });

  it("no anota en el registro público los datos de pago ni el WhatsApp", () => {
    const r = revisar({ mediosPago: "Cuenta RUT 98.765.432-1", whatsapp: "56987654321" }, true);
    expect("registro" in r && r.registro).toEqual({ mediosPago: "cambió", whatsapp: "cambió" });
  });
});

describe("límite de ventas gratis", () => {
  it("aplica solo a rifas gratis nuevas sin Plus", () => {
    expect(tieneLimite({ plan: "gratis", plusEn: null, sinLimite: 0 })).toBe(true);
    expect(tieneLimite({ plan: "gratis", plusEn: 1_700_000_000, sinLimite: 0 })).toBe(false);
    expect(tieneLimite({ plan: "gratis", plusEn: null, sinLimite: 1 })).toBe(false);
    expect(tieneLimite({ plan: "hasta-500", plusEn: null, sinLimite: 0 })).toBe(false);
  });
});

describe("utilidades", () => {
  it("arma slugs legibles", () => {
    expect(baseDeSlug("Rifa Bomberos 3ª Compañía")).toBe("rifa-bomberos-3a-compania");
    expect(baseDeSlug("¡¡¡!!!")).toBe("rifa");
  });

  it("numera con el mismo ancho", () => {
    expect(numerosDeRifa(1, 100).slice(0, 2)).toEqual(["001", "002"]);
    expect(numerosDeRifa(0, 99).at(-1)).toBe("99");
  });

  it("genera tokens distintos de 43 caracteres", () => {
    const a = aleatorio(), b = aleatorio();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
  });
});

describe("correos a organizadores", () => {
  const base = {
    id: "r1", slug: "rifa-bomberos", titulo: "Rifa <Bomberos>", estado: "abierta", desde: 1, hasta: 100,
    cierreEn: 1_800_000_000, zonaHoraria: "America/Santiago", plan: "gratis", plusEn: null, sinLimite: 0, pagados: 0, pendientes: 0,
  };
  const sitio = "https://rifaclara.maudev.cl";
  it("elige el recordatorio según cómo va la rifa", () => {
    expect(correoRecordatorio(base, sitio).asunto).toContain("todavía no tiene reservas");
    expect(correoRecordatorio({ ...base, pagados: 3, pendientes: 2 }, sitio).asunto).toBe("Tienes 2 números reservados por confirmar en «Rifa <Bomberos>»");
    expect(correoRecordatorio({ ...base, pagados: 5 }, sitio).asunto).toContain("Así va tu rifa");
  });
  it("escapa el título en el HTML y avisa el cupo solo si hay límite", () => {
    const c = correoRecordatorio({ ...base, pagados: 5 }, sitio);
    expect(c.html).toContain("Rifa &lt;Bomberos&gt;");
    expect(c.html).not.toContain("<Bomberos>");
    expect(c.texto).toContain("llevas 5");
    expect(c.texto).toContain("activa Plus ($2.990");
    expect(correoRecordatorio({ ...base, hasta: 1000, pagados: 5 }, sitio).texto).toContain("activa Plus ($6.990");
    expect(correoRecordatorio({ ...base, pagados: 5, sinLimite: 1 }, sitio).texto).not.toContain("números gratis");
  });
  it("las novedades dicen que las rifas actuales siguen sin límite", () => {
    expect(correoNovedades(sitio).texto).toContain("Tus rifas actuales no cambian");
  });
  it("la activación lleva a crear la rifa y dice cuánto es gratis", () => {
    const c = correoActivacion(sitio);
    expect(c.html).toContain(`${sitio}/panel/nueva`);
    expect(c.texto).toContain(`${sitio}/panel/nueva`);
    expect(c.texto).toContain("los primeros 30 números reservados no cuestan nada");
    expect(c.texto).toContain("Es el único correo");
  });
});
