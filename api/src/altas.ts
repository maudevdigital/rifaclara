/**
 * Altas: quién se registró, por dónde llegó y si alguna vez creó o vendió una
 * rifa. Solo para quien administra (GET /api/admin/altas). Las cuentas de prueba
 * no cuentan.
 */
import { Hono } from "hono";
import { requiereUsuario, type Entorno } from "./auth";
import { esAdmin } from "./denuncias";

export const altas = new Hono<Entorno>();

altas.get("/altas", requiereUsuario, async (c) => {
  if (!esAdmin(c)) return c.json({ error: "No tienes acceso a esto." }, 403);
  const db = c.env.DB;
  const [lista, porOrigen] = await db.batch([
    db.prepare(
      `SELECT u.email, u.creado_en AS creadoEn, u.origen, u.llegada,
              (SELECT COUNT(*) FROM rifas r WHERE r.usuario_id = u.id) AS rifas,
              (SELECT COALESCE(SUM(json_array_length(x.numeros)), 0) FROM reservas x JOIN rifas r ON r.id = x.rifa_id
                 WHERE r.usuario_id = u.id AND x.estado = 'pagada') AS vendidos
       FROM usuarios u WHERE u.prueba = 0 ORDER BY u.creado_en DESC LIMIT 100`,
    ),
    db.prepare(
      `SELECT COALESCE(u.origen, 'sin dato') AS origen, COUNT(*) AS altas,
              SUM(EXISTS (SELECT 1 FROM rifas r WHERE r.usuario_id = u.id)) AS conRifa
       FROM usuarios u WHERE u.prueba = 0 GROUP BY 1 ORDER BY altas DESC`,
    ),
  ]);
  return c.json({ altas: lista!.results, porOrigen: porOrigen!.results });
});
