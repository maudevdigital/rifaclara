import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

const guias = defineCollection({
  loader: glob({ pattern: "**/*.{md,mdx}", base: "./src/content/guias" }),
  schema: z.object({
    titulo: z.string(),
    descripcion: z.string().max(160),
    publicado: z.coerce.date(),
    actualizado: z.coerce.date().optional(),
    /** Herramienta que se recomienda al final de la guía. */
    herramienta: z.enum(["ruleta", "sorteo-de-rifa"]).optional(),
    orden: z.number().default(99),
    /** Herramienta interactiva dentro de la guía; se muestra como etiqueta en los listados. */
    interactivo: z.string().optional(),
    /** Preguntas frecuentes al final de la guía; también van como FAQPage en JSON-LD. */
    preguntas: z.array(z.object({ p: z.string(), r: z.string() })).default([]),
    /** Guías que conviene leer después (ids); si no hay, se muestran las demás por orden. */
    relacionadas: z.array(z.string()).default([]),
  }),
});

export const collections = { guias };
