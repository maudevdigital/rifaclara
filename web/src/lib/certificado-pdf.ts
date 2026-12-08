import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { qrComoImagen } from "./plantilla-pdf";

export interface DatosCertificado {
  titulo: string;
  organizador: string | null;
  premios: string[];
  ganadores: { premio: number; numero: string }[];
  precio: string;
  numerosEnSorteo: number;
  ronda: number;
  /** Momento de la ronda de drand, en segundos. */
  momento: number;
  huella: string;
  zona: string;
  /** Enlaces completos al comprobante del sorteo y al registro de la rifa. */
  urlSorteo: string;
  urlRegistro: string;
}

const ACENTO = rgb(0.114, 0.388, 0.349); // #1D6359
const TINTA = rgb(0.075, 0.188, 0.173); // #13302C
const SUAVE = rgb(0.341, 0.392, 0.373); // #57645F
const ORO = rgb(0.914, 0.725, 0.286); // #E9B949

const ordinal = (i: number) => ["1er", "2º", "3er", "4º", "5º"][i] ?? `${i + 1}º`;

/**
 * Certificado del sorteo en tamaño carta, para mostrar a quienes compraron o
 * donaron: ganadores y cómo comprobar que el sorteo fue limpio.
 */
export async function generarCertificado(d: DatosCertificado): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Certificado del sorteo · ${d.titulo}`);
  pdf.setCreator("Rifa Clara · rifaclara.maudev.cl");
  pdf.setLanguage("es-CL");
  const normal = await pdf.embedFont(StandardFonts.Helvetica);
  const negrita = await pdf.embedFont(StandardFonts.HelveticaBold);
  const mono = await pdf.embedFont(StandardFonts.Courier);
  const qr = await qrComoImagen(pdf, d.urlRegistro);
  const p: PDFPage = pdf.addPage([612, 792]);
  const M = 56, ANCHO = 612 - 2 * M;

  // Las fuentes estándar solo traen caracteres latinos: los emojis se quitan.
  const admitidos = new Set(normal.getCharacterSet());
  const limpiar = (t: string) => [...t].filter((c) => admitidos.has(c.codePointAt(0)!)).join("").replace(/ {2,}/g, " ").trim();
  function lineas(texto: string, fuente: PDFFont, tam: number, ancho: number): string[] {
    const out: string[] = [];
    let actual = "";
    for (const palabra of limpiar(texto).split(/\s+/).filter(Boolean)) {
      const prueba = actual ? `${actual} ${palabra}` : palabra;
      if (fuente.widthOfTextAtSize(prueba, tam) <= ancho) actual = prueba;
      else { if (actual) out.push(actual); actual = palabra; }
    }
    if (actual) out.push(actual);
    return out;
  }
  let y = 792 - M;
  const escribir = (texto: string, fuente: PDFFont, tam: number, color = TINTA, salto = tam * 1.35, x = M, ancho = ANCHO) => {
    for (const l of lineas(texto, fuente, tam, ancho)) { p.drawText(l, { x, y, size: tam, font: fuente, color }); y -= salto; }
  };

  p.drawRectangle({ x: 0, y: 792 - 10, width: 612, height: 10, color: ACENTO });
  y -= 6;
  escribir("RIFA CLARA · SORTEO VERIFICABLE", negrita, 9, SUAVE);
  y -= 14;
  escribir("Certificado del sorteo", negrita, 28, ACENTO, 34);
  y -= 4;
  escribir(d.titulo, negrita, 18, TINTA, 23);
  if (d.organizador) escribir(`Organiza: ${d.organizador}`, normal, 11, SUAVE);
  const fecha = new Intl.DateTimeFormat("es-CL", { timeZone: d.zona, dateStyle: "full", timeStyle: "short" }).format(d.momento * 1000);
  // "p. m." ya termina en punto: no se agrega otro.
  const participaron = d.numerosEnSorteo === 1 ? "Participó 1 número pagado" : `Participaron ${d.numerosEnSorteo} números pagados`;
  escribir(`Sorteado el ${fecha}${fecha.endsWith(".") ? "" : "."} ${participaron}, a ${d.precio} cada uno.`, normal, 11, SUAVE);
  y -= 18;

  // Ganadores.
  escribir(d.ganadores.length === 1 ? "Ganador" : "Ganadores", negrita, 14, TINTA, 30);
  for (const g of [...d.ganadores].sort((a, b) => a.premio - b.premio)) {
    const alto = 34;
    p.drawRectangle({ x: M, y: y - alto + 22, width: ANCHO, height: alto, color: rgb(0.98, 0.973, 0.953), borderColor: rgb(0.85, 0.86, 0.83), borderWidth: 1 });
    p.drawText(limpiar(`${ordinal(g.premio)} premio · ${d.premios[g.premio] ?? ""}`).slice(0, 70), { x: M + 12, y: y - 2, size: 11, font: normal, color: TINTA });
    const ancho = negrita.widthOfTextAtSize(g.numero, 16) + 20;
    p.drawRectangle({ x: M + ANCHO - ancho - 10, y: y - 7, width: ancho, height: 24, color: ORO });
    p.drawText(g.numero, { x: M + ANCHO - ancho, y: y - 1, size: 16, font: negrita, color: rgb(0.165, 0.122, 0) });
    y -= alto + 8;
  }
  y -= 14;

  // Cómo se sorteó y cómo comprobarlo.
  const anchoTexto = ANCHO - 140;
  const yQr = y;
  escribir("Cómo se sorteó", negrita, 14, TINTA, 20, M, anchoTexto);
  escribir(
    "Al cerrar la rifa se congeló la lista de números pagados y se publicó su huella digital. El resultado salió de una ronda de drand: un número al azar que publica una red de universidades y empresas, que nadie puede prever ni elegir, ni Rifa Clara ni quien organiza.",
    normal, 10.5, SUAVE, 14.5, M, anchoTexto,
  );
  y -= 6;
  escribir(`Ronda de drand: ${d.ronda}`, normal, 10.5, TINTA, 14.5, M, anchoTexto);
  escribir("Huella de la lista (SHA-256):", normal, 10.5, TINTA, 14.5, M, anchoTexto);
  for (let i = 0; i < d.huella.length; i += 32) { p.drawText(d.huella.slice(i, i + 32), { x: M, y, size: 9.5, font: mono, color: SUAVE }); y -= 13; }
  y -= 8;
  escribir("Cualquiera puede repetir el cálculo y comprobar el resultado en:", normal, 10.5, TINTA, 14.5, M, anchoTexto);
  escribir(d.urlSorteo, normal, 9.5, ACENTO, 13, M, anchoTexto);
  escribir("Todo lo que pasó en la rifa, sellado en la cadena de Bitcoin:", normal, 10.5, TINTA, 14.5, M, anchoTexto);
  escribir(d.urlRegistro, normal, 9.5, ACENTO, 13, M, anchoTexto);
  p.drawImage(qr, { x: M + ANCHO - 120, y: yQr - 120, width: 120, height: 120 });
  p.drawText("Escanea para ver", { x: M + ANCHO - 120, y: yQr - 134, size: 8.5, font: normal, color: SUAVE });
  p.drawText("el registro", { x: M + ANCHO - 120, y: yQr - 145, size: 8.5, font: normal, color: SUAVE });

  const hoy = new Intl.DateTimeFormat("es-CL", { timeZone: d.zona, dateStyle: "long" }).format(Date.now());
  p.drawText(limpiar(`Emitido por Rifa Clara el ${hoy} · rifaclara.maudev.cl`), { x: M, y: 40, size: 8.5, font: normal, color: SUAVE });
  return pdf.save();
}
