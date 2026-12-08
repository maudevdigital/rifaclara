import { z } from "zod";
import { MAX_NUMEROS_RIFA } from "@rifaclara/shared";

export const MIN_NUMEROS = 10;

const telefono = z
  .string()
  .transform((t) => t.replace(/[\s()+-]/g, ""))
  .refine((t) => t === "" || /^\d{8,15}$/.test(t), "El WhatsApp debe tener entre 8 y 15 dígitos, con código de país");

const camposRifa = z.object({
  titulo: z.string().trim().min(5, "El nombre de la rifa es muy corto").max(90, "El nombre puede tener hasta 90 caracteres"),
  descripcion: z.string().trim().max(600, "La descripción puede tener hasta 600 caracteres").default(""),
  premios: z
    .array(z.string().trim().min(2, "Describe cada premio").max(90))
    .min(1, "Agrega al menos un premio")
    .max(5, "Se pueden sortear hasta 5 premios"),
  precio: z.number().int().min(100, "El precio mínimo por número es $100").max(1_000_000, "El precio máximo por número es $1.000.000"),
  desde: z.number().int().min(0).max(99999),
  hasta: z.number().int().min(1).max(99999),
  mediosPago: z.string().trim().min(10, "Explica cómo te pagan, por ejemplo tus datos de transferencia").max(400),
  whatsapp: telefono.default(""),
  cierreEn: z.number().int(),
  horasReserva: z.number().int().min(1).max(72).default(24),
  maxPorPersona: z.number().int().min(1).max(50).default(10),
});

type CamposRifa = z.infer<typeof camposRifa>;

function validarRifa(d: CamposRifa, ctx: z.RefinementCtx) {
  const problema = (message: string) => ctx.addIssue({ code: "custom", message });
  const total = d.hasta - d.desde + 1;
  if (d.hasta <= d.desde) problema("“Hasta” tiene que ser mayor que “desde”");
  else if (total < MIN_NUMEROS) problema(`La rifa debe tener al menos ${MIN_NUMEROS} números`);
  else if (total > MAX_NUMEROS_RIFA) problema(`Las rifas pueden tener hasta ${MAX_NUMEROS_RIFA.toLocaleString("es-CL")} números`);
  else if (d.premios.length >= total) problema("Tiene que haber más números que premios");
}

/** Problema con la fecha de cierre, o null. Al editar solo se revisa si la fecha cambió. */
export function problemaCierre(cierreEn: number): string | null {
  const ahora = Date.now() / 1000;
  if (cierreEn < ahora + 3600) return "El cierre tiene que ser al menos en una hora más";
  if (cierreEn > ahora + 180 * 86400) return "El cierre puede ser como máximo en 6 meses";
  return null;
}

export const esquemaNuevaRifa = camposRifa
  .extend({ declaracion: z.literal(true, { message: "Tienes que aceptar la declaración del organizador" }) })
  .superRefine((d, ctx) => {
    validarRifa(d, ctx);
    const cierre = problemaCierre(d.cierreEn);
    if (cierre) ctx.addIssue({ code: "custom", message: cierre });
  });

export type NuevaRifa = z.infer<typeof esquemaNuevaRifa>;

/** Al editar se mandan todos los campos, igual que al crear, pero sin la declaración. */
export const esquemaEdicion = camposRifa.superRefine(validarRifa);

export type EdicionRifa = z.infer<typeof esquemaEdicion>;

/** Campos que cambian lo que se compró: con números reservados o pagados quedan fijos. */
const FIJOS_CON_VENTAS = ["premios", "precio", "desde", "hasta"] as const;

/** Campos que se anotan con su valor en el registro público (los datos de pago y el WhatsApp, solo por nombre). */
const PUBLICOS = ["titulo", "descripcion", "premios", "precio", "desde", "hasta", "cierreEn", "horasReserva", "maxPorPersona"] as const;

const NOMBRES: Record<keyof EdicionRifa, string> = {
  titulo: "el nombre", descripcion: "la descripción", premios: "los premios", precio: "el precio",
  desde: "los números", hasta: "los números", mediosPago: "los datos de pago", whatsapp: "el WhatsApp",
  cierreEn: "la fecha del sorteo", horasReserva: "el plazo de las reservas", maxPorPersona: "el máximo por persona",
};

/**
 * Compara la rifa guardada con la edición y aplica las reglas: con ventas no se
 * cambia lo que se compró y el sorteo solo se puede postergar. Devuelve el
 * error para el organizador o lo que cambió (para el registro).
 */
export function revisarEdicion(
  actual: EdicionRifa,
  nueva: EdicionRifa,
  conVentas: boolean,
): { error: string } | { cambios: (keyof EdicionRifa)[]; registro: Record<string, unknown> } {
  const igual = (k: keyof EdicionRifa) => JSON.stringify(actual[k]) === JSON.stringify(nueva[k]);
  const cambios = (Object.keys(NOMBRES) as (keyof EdicionRifa)[]).filter((k) => !igual(k));
  if (conVentas) {
    const fijo = FIJOS_CON_VENTAS.find((k) => cambios.includes(k));
    if (fijo) return { error: `Ya hay números reservados o pagados: no se puede cambiar ${NOMBRES[fijo]}. Si necesitas aclarar algo, usa la descripción.` };
    if (nueva.cierreEn < actual.cierreEn) return { error: "Ya hay números reservados o pagados: la fecha del sorteo solo se puede postergar, no adelantar." };
  }
  if (cambios.includes("cierreEn")) {
    const cierre = problemaCierre(nueva.cierreEn);
    if (cierre) return { error: cierre };
  }
  const registro: Record<string, unknown> = {};
  for (const k of cambios) registro[k] = (PUBLICOS as readonly string[]).includes(k) ? { antes: actual[k], ahora: nueva[k] } : "cambió";
  return { cambios, registro };
}

/** "Rifa Bomberos 3ª Compañía" → "rifa-bomberos-3a-compania" (el sufijo se agrega aparte). */
export function baseDeSlug(titulo: string): string {
  return titulo
    .toLowerCase()
    .replace(/ª/g, "a").replace(/º/g, "o")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 50)
    .replace(/-$/, "") || "rifa";
}

/** Números de la rifa como texto con el mismo ancho: 1..100 → "001".."100". */
export function numerosDeRifa(desde: number, hasta: number): string[] {
  const ancho = String(hasta).length;
  return Array.from({ length: hasta - desde + 1 }, (_, i) => String(desde + i).padStart(ancho, "0"));
}
