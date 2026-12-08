-- Cuentas de prueba del equipo: sus rifas no aparecen entre las destacadas de la
-- portada. Se marcan a mano en producción (UPDATE usuarios SET prueba = 1 ...),
-- para no dejar correos en el repositorio.
ALTER TABLE usuarios ADD COLUMN prueba INTEGER NOT NULL DEFAULT 0;
