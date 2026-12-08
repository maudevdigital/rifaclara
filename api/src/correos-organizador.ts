/**
 * Correos a organizadores, aparte del enlace de ingreso:
 * - Novedades de diciembre de 2026: una vez por persona, lo envía a mano quien
 *   administra (POST /api/admin/novedades) a quienes ya tenían rifas.
 * - Recordatorio: una vez por rifa, dos días después de crearla, si sigue abierta
 *   o esperando el pago. Lo manda el cron una vez al día.
 */
import { Hono } from "hono";
import { PLUS, tieneLimite, VENTAS_GRATIS } from "@rifaclara/shared";
import { requiereUsuario, type Entorno } from "./auth";
import { enviarCorreo } from "./correo";
import { esAdmin } from "./denuncias";

const ahora = () => Math.floor(Date.now() / 1000);
const DIA = 86400;
/** Días desde que se crea una rifa (o desde las novedades) hasta el recordatorio. */
export const DIAS_RECORDATORIO = 2;

export interface Correo { asunto: string; html: string; texto: string }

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
    .format(new Date(seg * 1000));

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

/**
 * Cron diario: un recordatorio por rifa. Espera DIAS_RECORDATORIO desde que se
 * creó la rifa y desde las novedades, para no mandar dos correos seguidos.
 */
export async function enviarRecordatorios(env: CloudflareBindings) {
  const t = ahora();
  const { results } = await env.DB.prepare(
    `SELECT r.id, r.slug, r.titulo, r.estado, r.desde, r.hasta, r.cierre_en AS cierreEn, r.zona_horaria AS zonaHoraria,
       r.plan, r.plus_en AS plusEn, r.sin_limite AS sinLimite, u.email,
       (SELECT COUNT(*) FROM numeros n JOIN reservas s ON s.codigo = n.reserva_codigo WHERE n.rifa_id = r.id AND s.estado = 'pagada') AS pagados,
       (SELECT COUNT(*) FROM numeros n JOIN reservas s ON s.codigo = n.reserva_codigo WHERE n.rifa_id = r.id AND s.estado = 'pendiente') AS pendientes
     FROM rifas r JOIN usuarios u ON u.id = r.usuario_id
     WHERE r.recordatorio_en IS NULL AND r.creado_en < ?
       AND (r.estado = 'pago_pendiente' OR (r.estado = 'abierta' AND r.cierre_en > ?))
       AND (u.novedades_en IS NULL OR u.novedades_en < ?)
     LIMIT 25`,
  ).bind(t - DIAS_RECORDATORIO * DIA, t, t - DIAS_RECORDATORIO * DIA).all<DatosRecordatorio & { email: string }>();

  for (const r of results) {
    // Se marca antes de enviar: si el envío falla, no se insiste (es un recordatorio, no un aviso crítico).
    const marca = await env.DB.prepare("UPDATE rifas SET recordatorio_en = ? WHERE id = ? AND recordatorio_en IS NULL").bind(t, r.id).run();
    if (marca.meta.changes !== 1) continue;
    await enviarCorreo(env, { para: r.email, ...correoRecordatorio(r, env.SITIO) });
  }
}

/** Quienes deben recibir las novedades: tenían rifas antes del límite y no son cuentas de prueba. */
const DESTINATARIOS = `
  SELECT u.id, u.email, COUNT(r.id) AS rifas FROM usuarios u JOIN rifas r ON r.usuario_id = u.id
  WHERE r.sin_limite = 1 AND r.estado != 'cancelada' AND u.prueba = 0 AND u.novedades_en IS NULL
  GROUP BY u.id ORDER BY u.email`;

export const admin = new Hono<Entorno>();

admin.get("/novedades", requiereUsuario, async (c) => {
  if (!esAdmin(c)) return c.json({ error: "No tienes acceso a esto." }, 403);
  const { results } = await c.env.DB.prepare(DESTINATARIOS).all<{ id: string; email: string; rifas: number }>();
  const enviados = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM usuarios WHERE novedades_en IS NOT NULL").first<{ n: number }>();
  return c.json({ pendientes: results.map(({ email, rifas }) => ({ email, rifas })), enviados: enviados?.n ?? 0, correo: correoNovedades(c.env.SITIO) });
});

admin.post("/novedades", requiereUsuario, async (c) => {
  if (!esAdmin(c)) return c.json({ error: "No tienes acceso a esto." }, 403);
  const { results } = await c.env.DB.prepare(DESTINATARIOS).all<{ id: string; email: string }>();
  const correo = correoNovedades(c.env.SITIO);
  let enviados = 0;
  const fallidos: string[] = [];
  for (const u of results) {
    // Marcar antes de enviar evita el doble envío si se aprieta dos veces; si falla, se desmarca.
    const marca = await c.env.DB.prepare("UPDATE usuarios SET novedades_en = ? WHERE id = ? AND novedades_en IS NULL").bind(ahora(), u.id).run();
    if (marca.meta.changes !== 1) continue;
    if (await enviarCorreo(c.env, { para: u.email, ...correo })) enviados++;
    else {
      fallidos.push(u.email);
      await c.env.DB.prepare("UPDATE usuarios SET novedades_en = NULL WHERE id = ?").bind(u.id).run();
    }
    await new Promise((r) => setTimeout(r, 600)); // Resend admite 2 por segundo.
  }
  return c.json({ enviados, fallidos });
});
