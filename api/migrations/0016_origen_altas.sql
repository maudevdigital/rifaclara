-- Por dónde llegó cada cuenta: el sitio anterior a la primera visita (google.com,
-- facebook.com, com.google.android.gm, utm:..., directo) y la primera página que
-- vio (/r/<slug>, /guias/<slug>, /...). Se guarda al pedir el enlace de ingreso,
-- porque el correo suele abrirse en otro navegador, y pasa a la cuenta al crearla.
-- Las cuentas de antes quedan sin dato (NULL).
ALTER TABLE enlaces_ingreso ADD COLUMN origen TEXT;
ALTER TABLE enlaces_ingreso ADD COLUMN llegada TEXT;
ALTER TABLE usuarios ADD COLUMN origen TEXT;
ALTER TABLE usuarios ADD COLUMN llegada TEXT;
