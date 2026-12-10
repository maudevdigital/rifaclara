/**
 * Correos a organizadores, aparte del enlace de ingreso:
 * - Novedades de diciembre de 2026: una vez por persona, lo envía a mano quien
 *   administra (POST /api/admin/novedades) a quienes ya tenían rifas.
 * - Recordatorio: una vez por rifa, dos días después de crearla, si sigue abierta
 *   o esperando el pago. Lo manda el cron una vez al día.
 * - Activación: una vez por persona, si entró hace más de un día y no creó
 *   ninguna rifa. Lo manda el mismo cron.
 */
import { Hono } from "hono";
import { PLUS, tieneLimite, VENTAS_GRATIS } from "@rifaclara/shared";
import { z } from "zod";
import { requiereUsuario, type Entorno } from "./auth";
import { esAdmin } from "./denuncias";
import { acotarDescanso, DESCANSO, DIA, enviarControlado, leerAjustes, pausaResend, PUEDE_RECIBIR, type Correo } from "./envios";

const ahora = () => Math.floor(Date.now() / 1000);
/** Días desde que se crea una rifa (o desde las novedades) hasta el recordatorio. */
export const DIAS_RECORDATORIO = 2;

const escapar = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const pesos = (n: number) => `$${n.toLocaleString("es-CL")}`;
const boton = (href: string, texto: string) =>
  `<p><a href="${href}" style="display:inline-block;background:#1D6359;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600">${texto}</a></p>`;
const pie = (motivo: string) =>
  `<p style="color:#57645F;font-size:13px">${motivo} Si necesitas ayuda, responde este correo.</p><p>Maudev · Rifa Clara</p>`;
const pieTexto = (motivo: string) => `${motivo} Si necesitas ayuda, responde este correo.\n\nMaudev · Rifa Clara`;

/** Texto del borrador aprobado en docs/correo-novedades-2026-12.md. */
export function correoNovedades(sitio: string): Correo {
  const panel = `${sitio}/panel`;
  const precio = pesos(PLUS.precio);
  return {
    asunto: "Ya puedes editar tu rifa (y tu rifa actual sigue igual)",
    texto: `Hola:

Te escribo porque tienes una rifa en Rifa Clara y hay novedades que te sirven.

Ahora puedes editar tu rifa. Nombre, descripción, fecha del sorteo, datos de pago y WhatsApp. Si todavía no vendes ningún número, también los premios, el precio y la cantidad de números. Lo que ya se compró queda fijo, y cada cambio queda anotado en el registro público de la rifa, para que tus compradores confíen. Si creaste una rifa por error, ahora puedes cancelarla.

Nuevo: Plus, ${precio} por rifa, un solo pago. Incluye:
- Tu rifa destacada en la portada de Rifa Clara.
- Una imagen para estados de WhatsApp e historias, con la grilla de números al día y un QR a tu rifa.
- La lista de compradores en Excel, para llevar la cuenta y rendir.
- El certificado del sorteo en PDF, con los ganadores y cómo comprobar que fue limpio.

Un cambio para las rifas nuevas. Desde ahora, una rifa nueva es gratis hasta ${VENTAS_GRATIS} números reservados. Para seguir vendiendo, se activa Plus. Tus rifas actuales no cambian: siguen gratis y sin límite, como cuando las creaste.

Todo está en tu panel: ${panel}

Si algo no te funciona o se te ocurre qué falta, responde este correo. Lo leemos y te respondemos.

Maudev · Rifa Clara`,
    html: `<p>Hola:</p>
<p>Te escribo porque tienes una rifa en Rifa Clara y hay novedades que te sirven.</p>
<p><b>Ahora puedes editar tu rifa.</b> Nombre, descripción, fecha del sorteo, datos de pago y WhatsApp. Si todavía no vendes ningún número, también los premios, el precio y la cantidad de números. Lo que ya se compró queda fijo, y cada cambio queda anotado en el registro público de la rifa, para que tus compradores confíen. Si creaste una rifa por error, ahora puedes cancelarla.</p>
<p><b>Nuevo: Plus, ${precio} por rifa, un solo pago.</b> Incluye:</p>
<ul>
<li>Tu rifa destacada en la portada de Rifa Clara.</li>
<li>Una imagen para estados de WhatsApp e historias, con la grilla de números al día y un QR a tu rifa.</li>
<li>La lista de compradores en Excel, para llevar la cuenta y rendir.</li>
<li>El certificado del sorteo en PDF, con los ganadores y cómo comprobar que fue limpio.</li>
</ul>
<p><b>Un cambio para las rifas nuevas.</b> Desde ahora, una rifa nueva es gratis hasta ${VENTAS_GRATIS} números reservados. Para seguir vendiendo, se activa Plus. <b>Tus rifas actuales no cambian: siguen gratis y sin límite, como cuando las creaste.</b></p>
${boton(panel, "Ir a mi panel")}
<p>Si algo no te funciona o se te ocurre qué falta, responde este correo. Lo leemos y te respondemos.</p>
<p>Maudev · Rifa Clara</p>`,
  };
}

export interface DatosRecordatorio {
  id: string; slug: string; titulo: string; estado: string; desde: number; hasta: number;
  cierreEn: number; zonaHoraria: string; plan: string; plusEn: number | null; sinLimite: number;
  pagados: number; pendientes: number;
}

const fechaSorteo = (seg: number, zona: string) =>
  new Intl.DateTimeFormat("es-CL", { timeZone: zona, weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" })
    .format(new Date(seg * 1000))
    // "p. m." ya termina en punto: sin él, la frase no queda con dos.
    .replace(/\.$/, "");

/** Recordatorio según cómo va la rifa: sin pago, sin reservas, con reservas por confirmar o vendiendo. */
export function correoRecordatorio(d: DatosRecordatorio, sitio: string): Correo {
  const titulo = escapar(d.titulo);
  const panel = `${sitio}/panel/rifas/${d.id}`;
  const publica = `${sitio}/r/${d.slug}`;
  const motivo = "Es el único recordatorio que te enviamos de esta rifa.";

  if (d.estado === "pago_pendiente") {
    return {
      asunto: `Tu rifa «${d.titulo}» todavía no está publicada`,
      texto: `Hola:\n\nCreaste la rifa «${d.titulo}» y todavía no está publicada: falta el pago de la publicación, porque tiene más de 100 números.\n\nPuedes pagarla desde tu panel. Si prefieres no pagar, edítala a 100 números o menos y se publica gratis.\n\n${panel}\n\n${pieTexto(motivo)}`,
      html: `<p>Hola:</p><p>Creaste la rifa <b>«${titulo}»</b> y todavía no está publicada: falta el pago de la publicación, porque tiene más de 100 números.</p>
<p>Puedes pagarla desde tu panel. Si prefieres no pagar, edítala a 100 números o menos y se publica gratis.</p>
${boton(panel, "Ir a mi rifa")}${pie(motivo)}`,
    };
  }

  const total = d.hasta - d.desde + 1;
  const tomados = d.pagados + d.pendientes;
  const sorteo = fechaSorteo(d.cierreEn, d.zonaHoraria);
  const compartir = `https://wa.me/?text=${encodeURIComponent(`Estoy haciendo una rifa: ${d.titulo}. Elige tu número aquí: ${publica}`)}`;
  const limitada = tieneLimite({ plan: d.plan, plusEn: d.plusEn, sinLimite: d.sinLimite });
  const cupo = limitada
    ? `Tu rifa recibe hasta ${VENTAS_GRATIS} números gratis; llevas ${tomados}. Para recibir más, activa Plus (${pesos(PLUS.precio)}) desde el panel.`
    : "";

  if (tomados === 0) {
    return {
      asunto: `Tu rifa «${d.titulo}» todavía no tiene reservas`,
      texto: `Hola:\n\nPublicaste «${d.titulo}» y todavía nadie reserva números. Las primeras reservas casi siempre llegan cuando la compartes por WhatsApp: en tu estado, en los grupos del curso o del club, y con tu familia.\n\nCompartir por WhatsApp: ${compartir}\nTu rifa: ${publica}\n\nEl sorteo es el ${sorteo}.\n\n${pieTexto(motivo)}`,
      html: `<p>Hola:</p><p>Publicaste <b>«${titulo}»</b> y todavía nadie reserva números. Las primeras reservas casi siempre llegan cuando la compartes por WhatsApp: en tu estado, en los grupos del curso o del club, y con tu familia.</p>
${boton(compartir, "Compartir por WhatsApp")}<p>Tu rifa: <a href="${publica}">${publica}</a></p><p>El sorteo es el ${sorteo}.</p>${pie(motivo)}`,
    };
  }

  if (d.pendientes > 0) {
    const uno = d.pendientes === 1;
    const n = uno ? "1 número reservado" : `${d.pendientes} números reservados`;
    const marcar = uno ? "que todavía no marcas como pagado. Cuando te paguen, márcalo" : "que todavía no marcas como pagados. Cuando te paguen, márcalos";
    return {
      asunto: `Tienes ${n} por confirmar en «${d.titulo}»`,
      texto: `Hola:\n\nEn «${d.titulo}» tienes ${n} ${marcar} en tu panel: así quedan en el sorteo. Las reservas sin pagar se liberan solas al vencer su plazo.\n\nLlevas ${d.pagados} de ${total} números pagados. El sorteo es el ${sorteo}.${cupo ? `\n\n${cupo}` : ""}\n\n${panel}\n\n${pieTexto(motivo)}`,
      html: `<p>Hola:</p><p>En <b>«${titulo}»</b> tienes ${n} ${marcar} en tu panel: así quedan en el sorteo. Las reservas sin pagar se liberan solas al vencer su plazo.</p>
<p>Llevas ${d.pagados} de ${total} números pagados. El sorteo es el ${sorteo}.</p>${cupo ? `<p>${cupo}</p>` : ""}
${boton(panel, "Confirmar pagos")}${pie(motivo)}`,
    };
  }

  return {
    asunto: `Así va tu rifa «${d.titulo}»`,
    texto: `Hola:\n\nEn «${d.titulo}» llevas ${d.pagados} de ${total} números pagados. El sorteo es el ${sorteo}.\n\nSi la vuelves a compartir, llega a quienes no la vieron la primera vez: ${compartir}${cupo ? `\n\n${cupo}` : ""}\n\nTu panel: ${panel}\n\n${pieTexto(motivo)}`,
    html: `<p>Hola:</p><p>En <b>«${titulo}»</b> llevas ${d.pagados} de ${total} números pagados. El sorteo es el ${sorteo}.</p>
<p>Si la vuelves a compartir, llega a quienes no la vieron la primera vez.</p>${cupo ? `<p>${cupo}</p>` : ""}
${boton(compartir, "Compartir por WhatsApp")}<p><a href="${panel}">Ir a mi panel</a></p>${pie(motivo)}`,
  };
}

/** Para quien entró y no creó ninguna rifa: qué se pide, cuánto cuesta y una pregunta abierta. */
export function correoActivacion(sitio: string): Correo {
  const nueva = `${sitio}/panel/nueva`;
  const guia = `${sitio}/guias/como-hacer-una-rifa`;
  const motivo = "Es el único correo que te enviamos sobre esto.";
  const pide = [
    "El nombre de la rifa y los premios.",
    "Cuántos números y a qué precio.",
    "La fecha del sorteo.",
    "Los datos para que te transfieran: el dinero llega directo a ti.",
  ];
  const gratis = `Crear y publicar la rifa es gratis, y los primeros ${VENTAS_GRATIS} números reservados no cuestan nada.`;
  return {
    asunto: "Tu rifa en Rifa Clara: lo que necesitas para crearla",
    texto: `Hola:

Entraste a Rifa Clara, pero todavía no tienes una rifa. Si quedó a medias, esto es lo que se pide, para que lo tengas a mano:

${pide.map((p) => `- ${p}`).join("\n")}

${gratis} Toma unos dos minutos.

Crear mi rifa: ${nueva}

Si prefieres ver antes cómo funciona, aquí está la guía paso a paso: ${guia}

¿Te frenó algo? Responde este correo y cuéntanos qué fue. Lo leemos y te ayudamos.

${motivo}

Maudev · Rifa Clara`,
    html: `<p>Hola:</p>
<p>Entraste a Rifa Clara, pero todavía no tienes una rifa. Si quedó a medias, esto es lo que se pide, para que lo tengas a mano:</p>
<ul>${pide.map((p) => `<li>${p}</li>`).join("")}</ul>
<p>${gratis} Toma unos dos minutos.</p>
${boton(nueva, "Crear mi rifa")}
<p>Si prefieres ver antes cómo funciona, aquí está la <a href="${guia}">guía paso a paso</a>.</p>
<p>¿Te frenó algo? Responde este correo y cuéntanos qué fue. Lo leemos y te ayudamos.</p>
<p style="color:#57645F;font-size:13px">${motivo}</p><p>Maudev · Rifa Clara</p>`,
  };
}

/** Días desde el ingreso hasta el correo de activación, y hasta cuándo vale la pena mandarlo. */
const DIAS_ACTIVACION = { desde: 1, hasta: 7 };

type Recordatorio = DatosRecordatorio & { usuarioId: string; email: string };
type Activacion = { usuarioId: string; email: string };

/**
 * Lo que saldría en la pasada de hoy, ya filtrado por la regla de envíos
 * (baja y descanso). Lo usan el cron y la vista previa del panel.
 *
 * - Recordatorio: rifas creadas hace DIAS_RECORDATORIO o más, abiertas o esperando
 *   el pago. Si una persona tiene varias, solo la que cierra antes.
 * - Activación: quien entró hace entre 1 y 7 días y no tiene ninguna rifa (ni
 *   cancelada). Las cuentas más antiguas no lo reciben: un mes después ya no ayuda.
 */
export async function planDelDia(db: D1Database, descansoDias: number) {
  const t = ahora();
  const descanso = t - descansoDias * DIA;
  const recordatorios = await db.prepare(
    `SELECT r.id, r.slug, r.titulo, r.estado, r.desde, r.hasta, r.cierre_en AS cierreEn, r.zona_horaria AS zonaHoraria,
       r.plan, r.plus_en AS plusEn, r.sin_limite AS sinLimite, u.id AS usuarioId, u.email,
       (SELECT COUNT(*) FROM numeros n JOIN reservas s ON s.codigo = n.reserva_codigo WHERE n.rifa_id = r.id AND s.estado = 'pagada') AS pagados,
       (SELECT COUNT(*) FROM numeros n JOIN reservas s ON s.codigo = n.reserva_codigo WHERE n.rifa_id = r.id AND s.estado = 'pendiente') AS pendientes
     FROM rifas r JOIN usuarios u ON u.id = r.usuario_id
     WHERE r.recordatorio_en IS NULL AND r.creado_en < ?
       AND (r.estado = 'pago_pendiente' OR (r.estado = 'abierta' AND r.cierre_en > ?))
       AND ${PUEDE_RECIBIR}
     ORDER BY r.cierre_en
     LIMIT 50`,
  ).bind(t - DIAS_RECORDATORIO * DIA, t, descanso).all<Recordatorio>();

  const activaciones = await db.prepare(
    `SELECT u.id AS usuarioId, u.email FROM usuarios u
     WHERE u.activacion_en IS NULL AND u.prueba = 0 AND u.creado_en < ? AND u.creado_en > ?
       AND NOT EXISTS (SELECT 1 FROM rifas r WHERE r.usuario_id = u.id)
       AND ${PUEDE_RECIBIR}
     LIMIT 25`,
  ).bind(t - DIAS_ACTIVACION.desde * DIA, t - DIAS_ACTIVACION.hasta * DIA, descanso).all<Activacion>();

  return { recordatorios: unoPorPersona(recordatorios.results).slice(0, 25), activaciones: activaciones.results };
}

const unoPorPersona = <T extends { usuarioId: string }>(filas: T[]) => {
  const vistos = new Set<string>();
  return filas.filter((f) => !vistos.has(f.usuarioId) && vistos.add(f.usuarioId));
};

/**
 * Cron diario: recordatorios y después activaciones, uno tras otro. Cada rifa o
 * persona se marca antes de enviar; si la regla lo omite se desmarca, para que
 * salga en otra pasada. Si Resend falla no se insiste: no son avisos críticos.
 */
export async function enviarCorreosDelDia(env: CloudflareBindings) {
  const ajustes = await leerAjustes(env.DB);
  if (ajustes.pausados) return;
  const { recordatorios, activaciones } = await planDelDia(env.DB, ajustes.descansoDias);
  const t = ahora();

  for (const r of recordatorios) {
    const marca = await env.DB.prepare("UPDATE rifas SET recordatorio_en = ? WHERE id = ? AND recordatorio_en IS NULL").bind(t, r.id).run();
    if (marca.meta.changes !== 1) continue;
    const res = await enviarControlado(env, { usuarioId: r.usuarioId, email: r.email, tipo: "recordatorio", rifaId: r.id, correo: correoRecordatorio(r, env.SITIO) });
    if (res === "omitido") await env.DB.prepare("UPDATE rifas SET recordatorio_en = NULL WHERE id = ?").bind(r.id).run();
    else await pausaResend();
  }

  const activacion = correoActivacion(env.SITIO);
  for (const u of activaciones) {
    const marca = await env.DB.prepare("UPDATE usuarios SET activacion_en = ? WHERE id = ? AND activacion_en IS NULL").bind(t, u.usuarioId).run();
    if (marca.meta.changes !== 1) continue;
    const res = await enviarControlado(env, { usuarioId: u.usuarioId, email: u.email, tipo: "activacion", correo: activacion });
    if (res === "omitido") await env.DB.prepare("UPDATE usuarios SET activacion_en = NULL WHERE id = ?").bind(u.usuarioId).run();
    else await pausaResend();
  }
}

/** Quienes deben recibir las novedades: tenían rifas antes del límite, no son de prueba y la regla de envíos lo permite. */
const DESTINATARIOS = `
  SELECT u.id, u.email, COUNT(r.id) AS rifas FROM usuarios u JOIN rifas r ON r.usuario_id = u.id
  WHERE r.sin_limite = 1 AND r.estado != 'cancelada' AND u.prueba = 0 AND u.novedades_en IS NULL
    AND ${PUEDE_RECIBIR}
  GROUP BY u.id ORDER BY u.email`;

export const admin = new Hono<Entorno>();

admin.get("/novedades", requiereUsuario, async (c) => {
  if (!esAdmin(c)) return c.json({ error: "No tienes acceso a esto." }, 403);
  const { descansoDias } = await leerAjustes(c.env.DB);
  const { results } = await c.env.DB.prepare(DESTINATARIOS).bind(ahora() - descansoDias * DIA).all<{ id: string; email: string; rifas: number }>();
  const enviados = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM usuarios WHERE novedades_en IS NOT NULL").first<{ n: number }>();
  return c.json({ pendientes: results.map(({ email, rifas }) => ({ email, rifas })), enviados: enviados?.n ?? 0, correo: correoNovedades(c.env.SITIO) });
});

admin.post("/novedades", requiereUsuario, async (c) => {
  if (!esAdmin(c)) return c.json({ error: "No tienes acceso a esto." }, 403);
  const { pausados, descansoDias } = await leerAjustes(c.env.DB);
  if (pausados) return c.json({ error: "Los correos están en pausa. Reanúdalos en /panel/correos." }, 409);
  const { results } = await c.env.DB.prepare(DESTINATARIOS).bind(ahora() - descansoDias * DIA).all<{ id: string; email: string }>();
  const correo = correoNovedades(c.env.SITIO);
  let enviados = 0;
  const fallidos: string[] = [];
  for (const u of results) {
    // Marcar antes de enviar evita el doble envío si se aprieta dos veces; si no sale, se desmarca.
    const marca = await c.env.DB.prepare("UPDATE usuarios SET novedades_en = ? WHERE id = ? AND novedades_en IS NULL").bind(ahora(), u.id).run();
    if (marca.meta.changes !== 1) continue;
    const res = await enviarControlado(c.env, { usuarioId: u.id, email: u.email, tipo: "novedades", correo });
    if (res === "enviado") enviados++;
    else {
      if (res === "fallido") fallidos.push(u.email);
      await c.env.DB.prepare("UPDATE usuarios SET novedades_en = NULL WHERE id = ?").bind(u.id).run();
    }
    await pausaResend();
  }
  return c.json({ enviados, fallidos });
});

/** Próxima pasada del cron de correos: hoy o mañana a las 14:00 UTC (ver index.ts). */
const proximaPasada = (t: number) => {
  const d = new Date(t * 1000);
  const hoy = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 14) / 1000;
  return t < hoy ? hoy : hoy + DIA;
};

/** Panel de correos: ajustes, lo que saldría en la próxima pasada, cuántos salieron y el historial. */
admin.get("/correos", requiereUsuario, async (c) => {
  if (!esAdmin(c)) return c.json({ error: "No tienes acceso a esto." }, 403);
  const t = ahora();
  const ajustes = await leerAjustes(c.env.DB);
  const plan = await planDelDia(c.env.DB, ajustes.descansoDias);
  const proximos = [
    ...plan.recordatorios.map((r) => ({ email: r.email, tipo: "recordatorio", asunto: correoRecordatorio(r, c.env.SITIO).asunto })),
    ...plan.activaciones.map((u) => ({ email: u.email, tipo: "activacion", asunto: correoActivacion(c.env.SITIO).asunto })),
  ];
  const [porTipo, personas, bajas, historial] = await c.env.DB.batch([
    c.env.DB.prepare("SELECT tipo, COUNT(*) AS n, SUM(ok = 0) AS fallidos FROM correos WHERE enviado_en > ? GROUP BY tipo ORDER BY n DESC").bind(t - 30 * DIA),
    c.env.DB.prepare("SELECT COUNT(DISTINCT usuario_id) AS n FROM correos WHERE ok = 1 AND enviado_en > ?").bind(t - ajustes.descansoDias * DIA),
    c.env.DB.prepare("SELECT COUNT(*) AS n FROM usuarios WHERE correos_baja_en IS NOT NULL"),
    c.env.DB.prepare(
      `SELECT c.tipo, c.asunto, c.ok, c.enviado_en AS enviadoEn, u.email FROM correos c JOIN usuarios u ON u.id = c.usuario_id
       ORDER BY c.enviado_en DESC, c.id DESC LIMIT 50`,
    ),
  ]);
  return c.json({
    ajustes, descanso: DESCANSO, proximaPasada: proximaPasada(t), proximos,
    ultimos30: porTipo!.results, enDescanso: (personas!.results[0] as { n: number }).n, bajas: (bajas!.results[0] as { n: number }).n,
    historial: historial!.results,
  });
});

const esquemaAjustes = z.object({ pausados: z.boolean(), descansoDias: z.number().int() });

admin.put("/correos/ajustes", requiereUsuario, async (c) => {
  if (!esAdmin(c)) return c.json({ error: "No tienes acceso a esto." }, 403);
  const d = esquemaAjustes.safeParse(await c.req.json().catch(() => null));
  if (!d.success) return c.json({ error: "Revisa los ajustes." }, 400);
  const descansoDias = acotarDescanso(d.data.descansoDias);
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO ajustes (clave, valor) VALUES ('correos_pausados', ?) ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor").bind(d.data.pausados ? "1" : "0"),
    c.env.DB.prepare("INSERT INTO ajustes (clave, valor) VALUES ('correos_descanso_dias', ?) ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor").bind(String(descansoDias)),
  ]);
  return c.json({ pausados: d.data.pausados, descansoDias });
});
