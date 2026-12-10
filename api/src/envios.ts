/**
 * Una sola regla para los correos que no son transaccionales (novedades,
 * recordatorios, activación). El enlace de ingreso y los avisos al admin no pasan por aquí.
 *
 * - Como máximo un correo por persona cada `correos_descanso_dias` (mínimo 7).
 * - Nada a quien se dio de baja, y nada mientras los correos estén en pausa.
 * - Cada envío queda en la tabla `correos`; cada correo lleva su enlace de baja.
 *
 * Los ajustes viven en la tabla `ajustes` y se cambian desde /panel/correos.
 */
import { Hono } from "hono";
import type { Entorno } from "./auth";
import { aleatorio } from "./auth";
import { enviarCorreo } from "./correo";

export type TipoCorreo = "novedades" | "recordatorio" | "activacion";
export interface Correo { asunto: string; html: string; texto: string }

const ahora = () => Math.floor(Date.now() / 1000);
export const DIA = 86400;
/** Límites del descanso que se puede elegir en el panel: la política de privacidad promete uno por semana como máximo. */
export const DESCANSO = { minimo: 7, maximo: 60 } as const;

export interface Ajustes { pausados: boolean; descansoDias: number }

export async function leerAjustes(db: D1Database): Promise<Ajustes> {
  const { results } = await db.prepare("SELECT clave, valor FROM ajustes WHERE clave IN ('correos_pausados', 'correos_descanso_dias')").all<{ clave: string; valor: string }>();
  const valor = (k: string) => results.find((r) => r.clave === k)?.valor;
  return { pausados: valor("correos_pausados") === "1", descansoDias: acotarDescanso(Number(valor("correos_descanso_dias"))) };
}

export const acotarDescanso = (n: number) =>
  Number.isFinite(n) ? Math.min(DESCANSO.maximo, Math.max(DESCANSO.minimo, Math.round(n))) : DESCANSO.minimo;

/**
 * Condición SQL sobre el alias `u` (usuarios): no se dio de baja y no recibió
 * ningún correo en el descanso. Se enlaza con el límite de tiempo (ahora - descanso).
 */
export const PUEDE_RECIBIR = `u.correos_baja_en IS NULL
  AND NOT EXISTS (SELECT 1 FROM correos c WHERE c.usuario_id = u.id AND c.ok = 1 AND c.enviado_en > ?)`;

/** Agrega el enlace de baja al pie del correo. */
export function conBaja(correo: Correo, enlace: string): Correo {
  return {
    ...correo,
    texto: `${correo.texto}\n\n—\n¿Prefieres no recibir más correos como este? Date de baja aquí: ${enlace}`,
    html: `${correo.html}<hr style="border:0;border-top:1px solid #DDE3E0;margin:24px 0 12px"><p style="color:#57645F;font-size:12px">¿Prefieres no recibir más correos como este? <a href="${enlace}" style="color:#57645F">Date de baja</a>.</p>`,
  };
}

/**
 * Envía un correo si la regla lo permite. La comprobación y el registro son una
 * sola sentencia, así que dos envíos seguidos a la misma persona no pasan los dos.
 * Devuelve "omitido" si estaba en pausa, de baja o dentro del descanso.
 */
export async function enviarControlado(
  env: CloudflareBindings,
  d: { usuarioId: string; email: string; tipo: TipoCorreo; rifaId?: string | null; correo: Correo },
): Promise<"enviado" | "fallido" | "omitido"> {
  const t = ahora();
  const { descansoDias } = await leerAjustes(env.DB);
  const fila = await env.DB.prepare(
    `INSERT INTO correos (usuario_id, tipo, rifa_id, asunto, enviado_en)
     SELECT u.id, ?, ?, ?, ? FROM usuarios u
     WHERE u.id = ? AND ${PUEDE_RECIBIR}
       AND (SELECT valor FROM ajustes WHERE clave = 'correos_pausados') = '0'
     RETURNING id`,
  ).bind(d.tipo, d.rifaId ?? null, d.correo.asunto, t, d.usuarioId, t - descansoDias * DIA).first<{ id: number }>();
  if (!fila) return "omitido";

  const token = await env.DB.prepare("UPDATE usuarios SET token_baja = COALESCE(token_baja, ?) WHERE id = ? RETURNING token_baja")
    .bind(aleatorio(24), d.usuarioId).first<{ token_baja: string }>();
  const pagina = `${env.SITIO}/correos/baja/${token!.token_baja}`;
  const ok = await enviarCorreo(env, {
    para: d.email,
    ...conBaja(d.correo, pagina),
    // Gmail y Outlook muestran "Anular suscripción" y hacen un POST a esta URL.
    encabezados: {
      "List-Unsubscribe": `<${env.SITIO}/api/correos/baja/${token!.token_baja}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
  });
  if (!ok) await env.DB.prepare("UPDATE correos SET ok = 0 WHERE id = ?").bind(fila.id).run();
  return ok ? "enviado" : "fallido";
}

/** Resend admite 2 correos por segundo. */
export const pausaResend = () => new Promise((r) => setTimeout(r, 600));

/** Baja y alta públicas, con el token del enlace. Sin sesión: el token basta. */
export const bajas = new Hono<Entorno>();

const ocultar = (email: string) => email.replace(/^(.)(.*)(@.*)$/, (_, a: string, b: string, c: string) => `${a}${"•".repeat(Math.min(b.length, 6))}${c}`);

bajas.get("/baja/:token", async (c) => {
  const u = await c.env.DB.prepare("SELECT email, correos_baja_en FROM usuarios WHERE token_baja = ?").bind(c.req.param("token")).first<{ email: string; correos_baja_en: number | null }>();
  if (!u) return c.json({ error: "El enlace no es válido." }, 404);
  return c.json({ email: ocultar(u.email), baja: u.correos_baja_en !== null });
});

// POST sin cuerpo (desde la página) o con List-Unsubscribe=One-Click (desde el cliente de correo).
bajas.post("/baja/:token", async (c) => {
  const r = await c.env.DB.prepare("UPDATE usuarios SET correos_baja_en = COALESCE(correos_baja_en, ?) WHERE token_baja = ?")
    .bind(ahora(), c.req.param("token")).run();
  if (r.meta.changes !== 1) return c.json({ error: "El enlace no es válido." }, 404);
  return c.json({ baja: true });
});

bajas.post("/alta/:token", async (c) => {
  const r = await c.env.DB.prepare("UPDATE usuarios SET correos_baja_en = NULL WHERE token_baja = ?").bind(c.req.param("token")).run();
  if (r.meta.changes !== 1) return c.json({ error: "El enlace no es válido." }, 404);
  return c.json({ baja: false });
});
