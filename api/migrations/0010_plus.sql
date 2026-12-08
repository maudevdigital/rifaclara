-- Plus: pago único por rifa (tramo 'plus' en pagos). plus_en = cuándo se activó.
ALTER TABLE rifas ADD COLUMN plus_en INTEGER;

-- Rifas destacadas de la portada: abiertas y con Plus.
CREATE INDEX rifas_destacadas ON rifas (estado, plus_en) WHERE plus_en IS NOT NULL;
