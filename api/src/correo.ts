/**
 * Envía un correo con Resend desde el dominio verificado maudev.cl. Las
 * respuestas van a contacto@maudev.cl, que sí tiene buzón (Email Routing).
 */
export async function enviarCorreo(
  env: CloudflareBindings,
  { para, asunto, html, texto, encabezados }: { para: string; asunto: string; html: string; texto: string; encabezados?: Record<string, string> },
): Promise<boolean> {
  // En local no hay llave de Resend: el correo se muestra en la consola.
  if (!env.RESEND_API_KEY) {
    console.log(`Correo para ${para}: ${asunto}
${texto}`);
    return true;
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: "Rifa Clara <rifas@maudev.cl>", reply_to: "contacto@maudev.cl", to: [para], subject: asunto, html, text: texto, ...(encabezados && { headers: encabezados }) }),
  });
  if (!res.ok) console.error("Resend respondió", res.status, await res.text());
  return res.ok;
}
