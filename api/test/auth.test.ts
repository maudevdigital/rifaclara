import { describe, expect, it } from "vitest";
import { esquemaEnlace } from "../src/auth";
import { origenDe, paginaDeLlegada } from "@rifaclara/shared";

describe("esquemaEnlace", () => {
  it("acepta el correo sin origen", () => {
    const d = esquemaEnlace.parse({ email: " Ana@Correo.CL " });
    expect(d.email).toBe("ana@correo.cl");
    expect(d.origen).toBeUndefined();
  });

  it("guarda origen y llegada válidos, recortados", () => {
    const d = esquemaEnlace.parse({ email: "a@b.cl", origen: "google.com", llegada: "/r/" + "x".repeat(120) });
    expect(d.origen).toBe("google.com");
    expect(d.llegada).toHaveLength(80);
  });

  it("descarta origen con caracteres raros u otros tipos sin rechazar el ingreso", () => {
    const d = esquemaEnlace.parse({ email: "a@b.cl", origen: "<script>", llegada: 42 });
    expect(d.origen).toBeNull();
    expect(d.llegada).toBeNull();
  });
});

describe("llegada", () => {
  it("guarda la rifa o la guía entera y del resto solo la sección", () => {
    expect(paginaDeLlegada("/r/rifa-de-mili-pa8f/registro")).toBe("/r/rifa-de-mili-pa8f");
    expect(paginaDeLlegada("/guias/como-sortear-una-rifa")).toBe("/guias/como-sortear-una-rifa");
    expect(paginaDeLlegada("/boleto/RC-B4Q9Y-QSB6Z")).toBe("/boleto");
    expect(paginaDeLlegada("/ruleta.html")).toBe("/ruleta");
    expect(paginaDeLlegada("/")).toBe("/");
  });

  it("nombra el origen por el sitio anterior o utm_source", () => {
    const host = "rifaclara.maudev.cl";
    expect(origenDe("https://www.google.com/", "", host)).toBe("google.com");
    expect(origenDe("https://m.facebook.com/", "", host)).toBe("facebook.com");
    expect(origenDe("android-app://com.google.android.gm/", "", host)).toBe("com.google.android.gm");
    expect(origenDe("https://rifaclara.maudev.cl/guias", "", host)).toBe("interno");
    expect(origenDe("", "?utm_source=instagram", host)).toBe("utm:instagram");
    expect(origenDe("", "", host)).toBe("directo");
  });
});
