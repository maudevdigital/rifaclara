-- Control de los correos que no son transaccionales (novedades, recordatorios,
-- activación). El enlace de ingreso no pasa por aquí. Ver api/src/envios.ts.

-- Correo de activación: una vez por persona, a quien entró y no creó ninguna rifa.
ALTER TABLE usuarios ADD COLUMN activacion_en INTEGER;
-- Baja: quien la pide no recibe más correos de este tipo. El token va en el
-- enlace "dejar de recibir" de cada correo y se crea con el primer envío.
ALTER TABLE usuarios ADD COLUMN correos_baja_en INTEGER;
ALTER TABLE usuarios ADD COLUMN token_baja TEXT;
CREATE UNIQUE INDEX usuarios_token_baja ON usuarios (token_baja);

-- Cada correo enviado, para respetar el descanso entre correos y que quien
-- administra vea cuántos salen.
CREATE TABLE correos (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id TEXT NOT NULL REFERENCES usuarios (id),
  tipo       TEXT NOT NULL,              -- novedades, recordatorio, activacion
  rifa_id    TEXT REFERENCES rifas (id),
  asunto     TEXT NOT NULL,
  ok         INTEGER NOT NULL DEFAULT 1, -- 0 si Resend lo rechazó
  enviado_en INTEGER NOT NULL
);
CREATE INDEX correos_usuario ON correos (usuario_id, enviado_en);
CREATE INDEX correos_fecha ON correos (enviado_en);

-- Lo que ya se envió antes de esta tabla cuenta para el descanso.
INSERT INTO correos (usuario_id, tipo, asunto, enviado_en)
  SELECT id, 'novedades', 'Ya puedes editar tu rifa (y tu rifa actual sigue igual)', novedades_en FROM usuarios WHERE novedades_en IS NOT NULL;
INSERT INTO correos (usuario_id, tipo, rifa_id, asunto, enviado_en)
  SELECT usuario_id, 'recordatorio', id, 'Recordatorio de ' || titulo, recordatorio_en FROM rifas WHERE recordatorio_en IS NOT NULL;

-- Ajustes que quien administra cambia sin desplegar: pausa general y días de
-- descanso entre dos correos a la misma persona.
CREATE TABLE ajustes (
  clave TEXT PRIMARY KEY,
  valor TEXT NOT NULL
);
INSERT INTO ajustes (clave, valor) VALUES ('correos_pausados', '0'), ('correos_descanso_dias', '7');
