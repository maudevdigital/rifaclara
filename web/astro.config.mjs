// @ts-check
import { defineConfig } from "astro/config";
import cloudflare from "@astrojs/cloudflare";
import tailwindcss from "@tailwindcss/vite";
import sitemap from "@astrojs/sitemap";
import mdx from "@astrojs/mdx";
import { readFileSync, readdirSync } from "node:fs";

// Fecha de cada guía para el lastmod del sitemap: actualizado, o publicado si no hay.
const DIR_GUIAS = new URL("./src/content/guias/", import.meta.url);
const fechasGuias = Object.fromEntries(
  readdirSync(DIR_GUIAS).filter((f) => /\.mdx?$/.test(f)).map((f) => {
    const cabecera = readFileSync(new URL(f, DIR_GUIAS), "utf8").split("---")[1] ?? "";
    const fecha = cabecera.match(/^actualizado:\s*(\S+)/m)?.[1] ?? cabecera.match(/^publicado:\s*(\S+)/m)?.[1];
    return [`/guias/${f.replace(/\.mdx?$/, "")}`, fecha];
  }),
);

export default defineConfig({
  site: "https://rifaclara.maudev.cl",
  // URLs sin barra final (/ruleta), iguales a las canónicas.
  trailingSlash: "never",
  build: { format: "file" },
  // Las páginas estáticas no usan bindings: prerenderizar con Node evita
  // depender de un workerd local, que en Windows a veces no levanta.
  adapter: cloudflare({ prerenderEnvironment: "node" }),
  // Flow devuelve al organizador con un formulario POST desde flow.cl, que la
  // protección de Astro bloquearía. La API ya valida el origen en las
  // peticiones con sesión, y los pagos se confirman consultando a Flow.
  security: { checkOrigin: false },
  vite: { plugins: [tailwindcss()] },
  // Fuera del sitemap: el ingreso y el panel (noindex). Las rifas públicas van en
  // /sitemap-rifas.xml, que se genera en cada visita y se agrega al índice.
  integrations: [
    mdx(),
    sitemap({
      filter: (pagina) => !/\/(ingresar|panel)(\/|$)/.test(new URL(pagina).pathname),
      customSitemaps: ["https://rifaclara.maudev.cl/sitemap-rifas.xml"],
      serialize(item) {
        const fecha = fechasGuias[new URL(item.url).pathname];
        return fecha ? { ...item, lastmod: new Date(fecha).toISOString() } : item;
      },
    }),
  ],

});