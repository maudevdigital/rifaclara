import { Hono } from "hono";
import type { Entorno } from "./auth";
import { requiereUsuario } from "./auth";
import { mostrarCodigo } from "./reservas";

const ahora = () => Math.floor(Date.now() / 1000);

export interface FilaComprador {
  codigo: string; nombre: string; telefono: string; numeros: string; estado: string; creado_en: number; pagada_en: number | null;
}

const ESTADOS: Record<string, string> = { pendiente: "Por confirmar", pagada: "Pagado", vencida: "Vencida", liberada: "Liberada" };

/**
 * Una celda para Excel. Los nombres los escribe quien reserva: si empiezan con
 * = + - @ Excel los ejecuta como fórmula, así que se anteponen con un apóstrofo.
 */
function celda(v: string | number): string {
  let t = String(v);
  if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return /[;"\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}

/**
 * Lista de compradores en CSV para Excel en español: separador ";", BOM para
 * que reconozca las tildes y saltos de línea de Windows.
 */
export function compradoresCsv(filas: FilaComprador[], precio: number, zona: string): string {
  // "08-12-2026 11:57": día, mes y año completo, en 24 horas.
  const formato = new Intl.DateTimeFormat("es-CL", { timeZone: zona, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const fecha = (s: number | null) => (s ? formato.format(s * 1000).replace(",", "") : "");
  const lineas = [["Boleto", "Nombre", "WhatsApp", "Números", "Cantidad", "Total", "Estado", "Reservado", "Pagado"]];
  for (const f of filas) {
    const numeros = JSON.parse(f.numeros) as string[];
    // El teléfono va sin "+": son solo dígitos y con "+" Excel lo tomaría como fórmula.
    lineas.push([mostrarCodigo(f.codigo), f.nombre, f.telefono, numeros.join(" "), String(numeros.length),
      String(numeros.length * precio), ESTADOS[f.estado] ?? f.estado, fecha(f.creado_en), fecha(f.pagada_en)]);
  }
  return `﻿${lineas.map((l) => l.map(celda).join(";")).join("\r\n")}\r\n`;
}

export const plus = new Hono<Entorno>();

/** Rifas abiertas con Plus, para la portada. Al azar, para repartir la vitrina. */
plus.get("/destacadas", async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT r.slug, r.titulo, r.premios, r.precio, r.desde, r.hasta, r.foto, r.cierre_en AS cierreEn,
       (SELECT COUNT(*) FROM numeros n JOIN reservas s ON s.codigo = n.reserva_codigo
        WHERE n.rifa_id = r.id AND s.estado IN ('pendiente', 'pagada')) AS tomados
     FROM rifas r
     JOIN usuarios u ON u.id = r.usuario_id
     WHERE r.plus_en IS NOT NULL AND r.estado = 'abierta' AND r.visibilidad = 'publica' AND r.cierre_en > ?
       AND u.prueba = 0
     ORDER BY random() LIMIT 6`,
  ).bind(ahora()).all<{ premios: string; foto: string | null }>();
  const rifas = results.map(({ premios, foto, ...r }) => ({
    ...r, premio: (JSON.parse(premios) as string[])[0] ?? "", foto: foto ? `/fotos/${foto}` : null,
  }));
  return c.json({ rifas }, 200, { "cache-control": "public, max-age=300" });
});

/** Lista de compradores en Excel: solo para el organizador y con Plus. */
plus.get("/:id/compradores.csv", requiereUsuario, async (c) => {
  const r = await c.env.DB.prepare("SELECT id, slug, precio, zona_horaria, plus_en FROM rifas WHERE id = ? AND usuario_id = ?")
    .bind(c.req.param("id"), c.get("usuario")!.id).first<{ id: string; slug: string; precio: number; zona_horaria: string; plus_en: number | null }>();
  if (!r) return c.json({ error: "No existe esa rifa en tu cuenta." }, 404);
  if (!r.plus_en) return c.json({ error: "La lista de compradores es parte de Plus." }, 402);
  const { results } = await c.env.DB.prepare(
    `SELECT codigo, nombre, telefono, numeros, estado, creado_en, pagada_en FROM reservas
     WHERE rifa_id = ? ORDER BY creado_en`,
  ).bind(r.id).all<FilaComprador>();
  return c.body(compradoresCsv(results, r.precio, r.zona_horaria), 200, {
    "content-type": "text/csv; charset=utf-8",
    "content-disposition": `attachment; filename="compradores-${r.slug}.csv"`,
    "cache-control": "no-store",
  });
});
