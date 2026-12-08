-- Recordatorio por rifa (una vez, dos días después de crearla) y novedades por
-- persona (una vez). Ver api/src/correos-organizador.ts.
ALTER TABLE rifas ADD COLUMN recordatorio_en INTEGER;
ALTER TABLE usuarios ADD COLUMN novedades_en INTEGER;
