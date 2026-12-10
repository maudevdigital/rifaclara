import { Hono } from "hono";
import { rondaDrand } from "@rifaclara/shared";
import { auth, conSesion, limpiarAuth, type Entorno } from "./auth";
import { borrarAntiguos, sorteos } from "./sorteos";
import { listaEspera } from "./lista-espera";
import { rifas } from "./rifas";
import { reservas, vencerReservas } from "./reservas";
import { procesarCierres } from "./cierre";
import { pagos } from "./pagos";
import { imagenes } from "./imagenes";
import { organizadores } from "./organizadores";
import { denuncias } from "./denuncias";
import { procesarSellos } from "./registro";
import { plus } from "./plus";
import { admin, enviarCorreosDelDia } from "./correos-organizador";
import { altas } from "./altas";
import { bajas } from "./envios";

// Sin ruta pública: todo llega desde rifaclara-web por el service binding API,
// que reenvía rifaclara.maudev.cl/api/* tal cual (cookies incluidas).
const app = new Hono<Entorno>().basePath("/api");

app.use("*", conSesion);

app.get("/salud", (c) =>
  c.json({
    ok: true,
    servicio: "rifaclara-api",
    rondaDrandActual: rondaDrand(Math.floor(Date.now() / 1000)),
  }),
);

app.get("/yo", (c) => {
  const usuario = c.get("usuario");
  if (!usuario) return c.json({ error: "No has ingresado" }, 401);
  return c.json({ usuario, admin: !!c.env.ADMIN_CORREO && usuario.email === c.env.ADMIN_CORREO });
});

app.route("/auth", auth);
app.route("/rifas", rifas);
app.route("/reservas", reservas);
app.route("/pagos", pagos);
app.route("/imagenes", imagenes);
app.route("/organizadores", organizadores);
app.route("/denuncias", denuncias);
app.route("/sorteos", sorteos);
app.route("/plus", plus);
app.route("/admin", admin);
app.route("/admin", altas);
app.route("/correos", bajas);
app.route("/lista-espera", listaEspera);

app.notFound((c) => c.json({ error: "No existe esa ruta de la API" }, 404));
app.onError((e, c) => {
  console.error(e);
  return c.json({ error: "Error interno. Intenta de nuevo en unos segundos." }, 500);
});

export default {
  fetch: app.fetch,
  async scheduled(evento, env, ctx) {
    // Cerrar y sortear primero; después sellar los registros que ya quedaron firmes.
    ctx.waitUntil(vencerReservas(env.DB).then(() => procesarCierres(env.DB)).then(() => procesarSellos(env)));
    const hora = new Date(evento.scheduledTime);
    // Recordatorios y activación, una vez al día a media mañana en Chile, con la
    // regla de envíos de envios.ts (descanso, bajas y pausa).
    if (hora.getUTCHours() === 14 && hora.getUTCMinutes() < 10) ctx.waitUntil(enviarCorreosDelDia(env));
    if (hora.getUTCHours() === 7 && hora.getUTCMinutes() < 10) {
      ctx.waitUntil(Promise.all([borrarAntiguos(env.DB), limpiarAuth(env.DB)]));
    }
  },
} satisfies ExportedHandler<CloudflareBindings>;
