import { Hono } from "hono";
import type { Entorno } from "./auth";
import { requiereUsuario } from "./auth";
import { eventoRifa } from "./eventos";
import { generarId } from "./lista";
import { baseDeSlug, esquemaEdicion, esquemaNuevaRifa, revisarEdicion, type EdicionRifa } from "./rifas-esquema";
import { cupoGratis, mostrarCodigo, vencerReservas } from "./reservas";
import { avanzarRifa } from "./cierre";
import { resolverSorteo } from "./sorteos";
import { resumenOrganizador } from "./organizadores";
import { claveRegistro, claveSello, construirRegistro, eventosDe } from "./registro";
import { hastaCubierto, sha256 } from "@rifaclara/shared";

interface FilaRifa {
  id: string;
  slug: string;
  usuario_id: string;
  titulo: string;
  descripcion: string | null;
  premios: string;
  precio: number;
  desde: number;
  hasta: number;
  medios_pago: string;
  whatsapp: string | null;
  cierre_en: number;
  horas_reserva: number;
  max_por_persona: number;
  estado: string;
  visibilidad: string;
  moneda: string;
  zona_horaria: string;
  sorteo_id: string | null;
  foto: string | null;
  og: string | null;
  creado_en: number;
  actualizado_en: number;
  plus_en: number | null;
  plan: string;
  sin_limite: number;
}

/** Ruta pública de una imagen guardada en R2 (la sirve la web en /fotos/*). */
const urlFoto = (clave: string | null) => (clave ? `/fotos/${clave}` : null);

const ahora = () => Math.floor(Date.now() / 1000);

/** Hasta cuántos números cubre el Plus pagado de la rifa, o null si no tiene. */
async function plusCubreHasta(db: D1Database, rifaId: string): Promise<number | null> {
  const { results } = await db.prepare("SELECT tramo FROM pagos WHERE rifa_id = ? AND estado = 'pagado'").bind(rifaId).all<{ tramo: string }>();
  const hastas = results.map((p) => hastaCubierto(p.tramo)).filter((n): n is number => n !== null);
  return hastas.length ? Math.max(...hastas) : null;
}

export const rifas = new Hono<Entorno>();

rifas.post("/", requiereUsuario, async (c) => {
  const datos = esquemaNuevaRifa.safeParse(await c.req.json().catch(() => null));
  if (!datos.success) return c.json({ error: datos.error.issues[0]?.message ?? "Datos inválidos" }, 400);
  const d = datos.data;
  const usuario = c.get("usuario")!;
  const id = crypto.randomUUID();
  const slug = `${baseDeSlug(d.titulo)}-${generarId(4)}`;
  const t = ahora();
  // Toda rifa se publica al tiro y gratis; Plus se paga después, si pasa de VENTAS_GRATIS.
  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO rifas (id, slug, usuario_id, titulo, descripcion, premios, precio, desde, hasta, medios_pago,
         whatsapp, cierre_en, horas_reserva, max_por_persona, estado, creado_en, actualizado_en)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(id, slug, usuario.id, d.titulo, d.descripcion || null, JSON.stringify(d.premios), d.precio, d.desde, d.hasta,
      d.mediosPago, d.whatsapp || null, d.cierreEn, d.horasReserva, d.maxPorPersona, "abierta", t, t),
    await eventoRifa(c.env.DB, id, "creada", { titulo: d.titulo, premios: d.premios, precio: d.precio, desde: d.desde, hasta: d.hasta, cierreEn: d.cierreEn }),
  ]);
  return c.json({ id, slug }, 201);
});

/** Los campos editables de una rifa, tal como se guardan. */
const edicionDe = (r: FilaRifa): EdicionRifa => ({
  titulo: r.titulo, descripcion: r.descripcion ?? "", premios: JSON.parse(r.premios) as string[], precio: r.precio,
  desde: r.desde, hasta: r.hasta, mediosPago: r.medios_pago, whatsapp: r.whatsapp ?? "", cierreEn: r.cierre_en,
  horasReserva: r.horas_reserva, maxPorPersona: r.max_por_persona,
});

/** Hay números tomados (reservados o pagados): lo que se compró ya no se puede cambiar. */
const tieneVentas = async (db: D1Database, rifaId: string) =>
  !!(await db.prepare("SELECT 1 FROM reservas WHERE rifa_id = ? AND estado IN ('pendiente', 'pagada') LIMIT 1").bind(rifaId).first());

const EDITABLE = ["abierta"];

/** La rifa del organizador para el formulario de edición. */
rifas.get("/:id/edicion", requiereUsuario, async (c) => {
  const r = await c.env.DB.prepare("SELECT * FROM rifas WHERE id = ? AND usuario_id = ?")
    .bind(c.req.param("id"), c.get("usuario")!.id).first<FilaRifa>();
  if (!r) return c.json({ error: "No existe esa rifa en tu cuenta." }, 404);
  await vencerReservas(c.env.DB, r.id);
  return c.json({
    id: r.id, slug: r.slug, estado: r.estado, editable: EDITABLE.includes(r.estado), foto: urlFoto(r.foto),
    zonaHoraria: r.zona_horaria, conVentas: await tieneVentas(c.env.DB, r.id),
    plusHasta: r.plus_en ? await plusCubreHasta(c.env.DB, r.id) : null, rifa: edicionDe(r),
  });
});

/**
 * Guarda la edición. Con ventas, lo que se compró queda fijo (ver revisarEdicion).
 * Con Plus, la rifa no puede crecer más allá del tamaño que cubre lo pagado.
 */
rifas.put("/:id", requiereUsuario, async (c) => {
  const datos = esquemaEdicion.safeParse(await c.req.json().catch(() => null));
  if (!datos.success) return c.json({ error: datos.error.issues[0]?.message ?? "Datos inválidos" }, 400);
  const r = await c.env.DB.prepare("SELECT * FROM rifas WHERE id = ? AND usuario_id = ?")
    .bind(c.req.param("id"), c.get("usuario")!.id).first<FilaRifa>();
  if (!r) return c.json({ error: "No existe esa rifa en tu cuenta." }, 404);
  if (!EDITABLE.includes(r.estado) || (r.estado === "abierta" && r.cierre_en <= ahora())) {
    return c.json({ error: "Esta rifa ya cerró: no se puede editar." }, 409);
  }
  await vencerReservas(c.env.DB, r.id);
  const revision = revisarEdicion(edicionDe(r), datos.data, await tieneVentas(c.env.DB, r.id));
  if ("error" in revision) return c.json({ error: revision.error }, 409);
  if (revision.cambios.length === 0) return c.json({ id: r.id, slug: r.slug, cambios: [] });

  const d = datos.data;
  const cubre = r.plus_en ? await plusCubreHasta(c.env.DB, r.id) : null;
  if (cubre !== null && d.hasta - d.desde + 1 > cubre) {
    return c.json({ error: `El Plus que pagaste cubre una rifa de hasta ${cubre.toLocaleString("es-CL")} números.` }, 409);
  }
  const t = ahora();
  // Si la edición solo vale sin ventas, se vuelve a exigir en el mismo UPDATE: así una
  // reserva que entra entre la revisión y el guardado no queda con condiciones cambiadas.
  const soloSinVentas = revision.cambios.some((k) => ["premios", "precio", "desde", "hasta"].includes(k)) || d.cierreEn < r.cierre_en;
  const sinVentas = soloSinVentas ? " AND NOT EXISTS (SELECT 1 FROM reservas WHERE rifa_id = rifas.id AND estado IN ('pendiente', 'pagada'))" : "";
  const actualizada = await c.env.DB.prepare(
    `UPDATE rifas SET titulo = ?, descripcion = ?, premios = ?, precio = ?, desde = ?, hasta = ?, medios_pago = ?,
       whatsapp = ?, cierre_en = ?, horas_reserva = ?, max_por_persona = ?, actualizado_en = ?
     WHERE id = ? AND estado = ? AND actualizado_en = ?${sinVentas} RETURNING id`,
  ).bind(d.titulo, d.descripcion || null, JSON.stringify(d.premios), d.precio, d.desde, d.hasta, d.mediosPago,
    d.whatsapp || null, d.cierreEn, d.horasReserva, d.maxPorPersona, t, r.id, r.estado, r.actualizado_en).first();
  if (!actualizada) return c.json({ error: "La rifa cambió mientras la editabas. Recarga la página e intenta de nuevo." }, 409);
  await (await eventoRifa(c.env.DB, r.id, "editada", revision.registro)).run();
  return c.json({ id: r.id, slug: r.slug, cambios: revision.cambios });
});

/** Cancelar una rifa sin números reservados ni pagados (por ejemplo, una creada dos veces). */
rifas.post("/:id/cancelar", requiereUsuario, async (c) => {
  const r = await c.env.DB.prepare("SELECT id, estado FROM rifas WHERE id = ? AND usuario_id = ?")
    .bind(c.req.param("id"), c.get("usuario")!.id).first<{ id: string; estado: string }>();
  if (!r) return c.json({ error: "No existe esa rifa en tu cuenta." }, 404);
  if (!EDITABLE.includes(r.estado)) return c.json({ error: "Esta rifa ya cerró: no se puede cancelar." }, 409);
  await vencerReservas(c.env.DB, r.id);
  if (await tieneVentas(c.env.DB, r.id)) {
    return c.json({ error: "Hay números reservados o pagados: libéralos o espera a que venzan antes de cancelar." }, 409);
  }
  const cancelada = await c.env.DB.prepare("UPDATE rifas SET estado = 'cancelada', actualizado_en = ? WHERE id = ? AND estado = ? RETURNING id")
    .bind(ahora(), r.id, r.estado).first();
  if (!cancelada) return c.json({ error: "La rifa cambió recién. Recarga la página." }, 409);
  await (await eventoRifa(c.env.DB, r.id, "cancelada", {})).run();
  return c.json({ ok: true });
});

/** Rifas del organizador, con cuántos números hay pagados y reservados. */
rifas.get("/", requiereUsuario, async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT r.id, r.slug, r.titulo, r.estado, r.cierre_en AS cierreEn, r.desde, r.hasta, r.precio, r.foto, r.sin_limite AS sinLimite,
       COALESCE(SUM(CASE WHEN s.estado = 'pagada' THEN 1 ELSE 0 END), 0) AS pagados,
       COALESCE(SUM(CASE WHEN s.estado = 'pendiente' THEN 1 ELSE 0 END), 0) AS reservados
     FROM rifas r
     LEFT JOIN numeros n ON n.rifa_id = r.id
     LEFT JOIN reservas s ON s.codigo = n.reserva_codigo
     WHERE r.usuario_id = ? AND r.estado != 'cancelada'
     GROUP BY r.id
     ORDER BY r.creado_en DESC`,
  ).bind(c.get("usuario")!.id).all<{ foto: string | null }>();
  return c.json({ rifas: results.map((x) => ({ ...x, foto: urlFoto(x.foto) })) });
});

/** Una rifa del organizador con todas sus reservas, para el panel. */
rifas.get("/:id/reservas", requiereUsuario, async (c) => {
  const r = await c.env.DB.prepare("SELECT * FROM rifas WHERE id = ? AND usuario_id = ?")
    .bind(c.req.param("id"), c.get("usuario")!.id).first<FilaRifa>();
  if (!r) return c.json({ error: "No existe esa rifa en tu cuenta." }, 404);
  await vencerReservas(c.env.DB, r.id);
  await avanzarRifa(c.env.DB, r.id);
  const actual = (await c.env.DB.prepare("SELECT estado, sorteo_id FROM rifas WHERE id = ?").bind(r.id).first<{ estado: string; sorteo_id: string | null }>())!;
  r.estado = actual.estado;
  r.sorteo_id = actual.sorteo_id;
  const s = r.sorteo_id ? await resolverSorteo(c.env.DB, r.sorteo_id) : null;
  // El organizador ve a quién le tocó cada premio para poder contactarlo.
  const ganadores = [];
  for (const g of s?.ganadores ?? []) {
    const p = await c.env.DB.prepare(
      "SELECT s.nombre, s.telefono, s.codigo FROM numeros n JOIN reservas s ON s.codigo = n.reserva_codigo WHERE n.rifa_id = ? AND n.numero = ?",
    ).bind(r.id, g.nombre).first<{ nombre: string; telefono: string; codigo: string }>();
    ganadores.push({ premio: g.premio, numero: g.nombre, nombre: p?.nombre ?? null, telefono: p?.telefono ?? null, codigo: p ? mostrarCodigo(p.codigo) : null });
  }
  const { results } = await c.env.DB.prepare(
    `SELECT codigo, nombre, telefono, numeros, estado, origen, vence_en AS venceEn, creado_en AS creadoEn, pagada_en AS pagadaEn
     FROM reservas WHERE rifa_id = ? ORDER BY (estado = 'pendiente') DESC, creado_en DESC LIMIT 500`,
  ).bind(r.id).all<{ codigo: string; numeros: string } & Record<string, unknown>>();
  return c.json({
    rifa: {
      id: r.id, slug: r.slug, titulo: r.titulo, estado: r.estado, precio: r.precio, desde: r.desde, hasta: r.hasta,
      cierreEn: r.cierre_en, zonaHoraria: r.zona_horaria, sorteoId: r.sorteo_id, premios: JSON.parse(r.premios) as string[],
      mediosPago: r.medios_pago, whatsapp: r.whatsapp,
      foto: urlFoto(r.foto), og: urlFoto(r.og),
      conVentas: results.some((x) => x.estado === "pendiente" || x.estado === "pagada"),
      plus: !!r.plus_en, organizador: (await resumenOrganizador(c.env.DB, r.usuario_id))?.nombre ?? null,
      cupoGratis: await cupoGratis(c.env.DB, r),
    },
    sorteo: s && { id: s.id, estado: s.estado, ronda: s.ronda, momento: s.momento, numerosEnSorteo: s.lista.length, huella: s.huella },
    ganadores,
    reservas: results.map((x) => ({ ...x, codigo: mostrarCodigo(x.codigo), numeros: JSON.parse(x.numeros) as string[] })),
  });
});

/**
 * Rifas que Google puede indexar: públicas y visibles (abiertas, cerradas o
 * sorteadas en los últimos 60 días). Alimenta /sitemap-rifas.xml.
 */
rifas.get("/indexables", async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT slug, actualizado_en AS actualizadoEn FROM rifas
     WHERE visibilidad = 'publica' AND estado IN ('abierta', 'cerrada', 'sorteada')
       AND (estado = 'abierta' OR actualizado_en > ?)
     ORDER BY actualizado_en DESC LIMIT 5000`,
  ).bind(ahora() - 60 * 86400).all<{ slug: string; actualizadoEn: number }>();
  return c.json({ rifas: results }, 200, { "cache-control": "public, max-age=3600" });
});

/**
 * Estado liviano de la grilla para actualizarla en vivo: solo qué números están
 * tomados. Responde 304 si nada cambió desde la última consulta (ETag).
 */
rifas.get("/publica/:slug/estado", async (c) => {
  const r = await c.env.DB.prepare("SELECT id, estado, cierre_en FROM rifas WHERE slug = ? AND estado NOT IN ('cancelada', 'pago_pendiente')")
    .bind(c.req.param("slug")).first<{ id: string; estado: string; cierre_en: number }>();
  if (!r) return c.json({ error: "No existe esa rifa" }, 404);
  await vencerReservas(c.env.DB, r.id);
  const { results } = await c.env.DB.prepare(
    `SELECT n.numero AS n, CASE s.estado WHEN 'pagada' THEN 'p' ELSE 'r' END AS e
     FROM numeros n JOIN reservas s ON s.codigo = n.reserva_codigo
     WHERE n.rifa_id = ? AND s.estado IN ('pendiente', 'pagada') ORDER BY n.numero`,
  ).bind(r.id).all<{ n: string; e: "p" | "r" }>();
  // Pasada la hora de cierre la página se recarga para mostrar el sorteo.
  const estado = r.estado === "abierta" && ahora() >= r.cierre_en ? "cerrando" : r.estado;
  const cuerpo = JSON.stringify({ estado, tomados: results });
  const etag = `"${(await sha256(cuerpo)).slice(0, 16)}"`;
  const cabeceras = { etag, "cache-control": "no-cache" };
  // Al comprimir, Cloudflare puede volver débil el ETag (W/"..."): da lo mismo para comparar.
  if (c.req.header("if-none-match")?.replace(/^W\//, "") === etag) return c.body(null, 304, cabeceras);
  return c.body(cuerpo, 200, { ...cabeceras, "content-type": "application/json" });
});

/** Registro público: todo lo que pasó en la rifa, con el estado del sello. */
rifas.get("/publica/:slug/registro", async (c) => {
  const r = await c.env.DB.prepare(
    `SELECT id, slug, titulo, estado, sello_estado AS selloEstado, sello_en AS selloEn,
       sello_huella AS selloHuella, sello_calendarios AS selloCalendarios
     FROM rifas WHERE slug = ? AND estado != 'cancelada'`,
  ).bind(c.req.param("slug")).first<{
    id: string; slug: string; titulo: string; estado: string;
    selloEstado: string | null; selloEn: number | null; selloHuella: string | null; selloCalendarios: string | null;
  }>();
  if (!r) return c.json({ error: "No existe esa rifa" }, 404);
  return c.json({
    rifa: { slug: r.slug, titulo: r.titulo, estado: r.estado },
    eventos: await eventosDe(c.env.DB, r.id),
    sello: {
      estado: r.selloEstado ?? (r.estado === "sorteada" || r.estado === "cerrada" ? "pendiente" : "en_curso"),
      en: r.selloEn,
      huella: r.selloHuella,
      calendarios: r.selloCalendarios ? (JSON.parse(r.selloCalendarios) as string[]) : [],
    },
  });
});

/** El archivo del registro: sellado si ya terminó, o al día si sigue abierta. */
rifas.get("/publica/:slug/registro.json", async (c) => {
  const r = await c.env.DB.prepare("SELECT id, slug, sello_estado AS sello FROM rifas WHERE slug = ? AND estado != 'cancelada'")
    .bind(c.req.param("slug")).first<{ id: string; slug: string; sello: string | null }>();
  if (!r) return c.json({ error: "No existe esa rifa" }, 404);
  const guardado = r.sello === "sellado" ? await c.env.FOTOS.get(claveRegistro(r.id)) : null;
  const cuerpo = guardado ? await guardado.text() : await construirRegistro(c.env.DB, r.id, c.env.SITIO);
  if (!cuerpo) return c.json({ error: "No existe esa rifa" }, 404);
  return c.body(cuerpo, 200, {
    "content-type": "application/json; charset=utf-8",
    "content-disposition": `attachment; filename="registro-${r.slug}.json"`,
    "cache-control": guardado ? "public, max-age=3600" : "no-store",
  });
});

/** El comprobante OpenTimestamps del registro, para verificar con la herramienta oficial. */
rifas.get("/publica/:slug/registro.ots", async (c) => {
  const r = await c.env.DB.prepare("SELECT id, slug FROM rifas WHERE slug = ? AND estado != 'cancelada'")
    .bind(c.req.param("slug")).first<{ id: string; slug: string }>();
  if (!r) return c.json({ error: "No existe esa rifa" }, 404);
  const archivo = await c.env.FOTOS.get(claveSello(r.id));
  if (!archivo) return c.json({ error: "Esta rifa todavía no tiene sello." }, 404);
  return c.body(archivo.body, 200, {
    "content-type": "application/octet-stream",
    "content-disposition": `attachment; filename="registro-${r.slug}.json.ots"`,
    "cache-control": "public, max-age=31536000, immutable",
  });
});

/** Vista pública: sin datos del organizador ni de los participantes. */
rifas.get("/publica/:slug", async (c) => {
  const buscar = () => c.env.DB.prepare("SELECT * FROM rifas WHERE slug = ? AND estado NOT IN ('cancelada', 'pago_pendiente')")
    .bind(c.req.param("slug")).first<FilaRifa>();
  const previa = await buscar();
  if (!previa) return c.json({ error: "No existe esa rifa" }, 404);
  // Quien mira la rifa justo después de la hora de cierre dispara el cierre y el sorteo.
  await vencerReservas(c.env.DB, previa.id);
  await avanzarRifa(c.env.DB, previa.id);
  const r = (await buscar())!;
  const s = r.sorteo_id ? await resolverSorteo(c.env.DB, r.sorteo_id) : null;
  const { results: tomados } = await c.env.DB.prepare(
    `SELECT n.numero AS n, CASE s.estado WHEN 'pagada' THEN 'p' ELSE 'r' END AS e
     FROM numeros n JOIN reservas s ON s.codigo = n.reserva_codigo
     WHERE n.rifa_id = ? AND s.estado IN ('pendiente', 'pagada')`,
  ).bind(r.id).all<{ n: string; e: "p" | "r" }>();
  return c.json({
    slug: r.slug,
    titulo: r.titulo,
    descripcion: r.descripcion,
    premios: JSON.parse(r.premios) as string[],
    precio: r.precio,
    moneda: r.moneda,
    desde: r.desde,
    hasta: r.hasta,
    cierreEn: r.cierre_en,
    zonaHoraria: r.zona_horaria,
    estado: r.estado,
    horasReserva: r.horas_reserva,
    maxPorPersona: r.max_por_persona,
    sorteoId: r.sorteo_id,
    foto: urlFoto(r.foto),
    og: urlFoto(r.og),
    // Sin cupo gratis: la rifa no recibe reservas nuevas hasta que activen Plus.
    pausada: (await cupoGratis(c.env.DB, r)) === 0,
    organizador: await resumenOrganizador(c.env.DB, r.usuario_id),
    tomados,
    resultado: s && {
      sorteoId: s.id,
      estado: s.estado,
      ronda: s.ronda,
      momento: s.momento,
      huella: s.huella,
      numerosEnSorteo: s.lista.length,
      premios: s.premios,
      ganadores: s.ganadores.map((g) => ({ premio: g.premio, numero: g.nombre })),
    },
  });
});
