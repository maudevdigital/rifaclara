-- Ventas en persona: el organizador anota desde el panel los números que vendió
-- con el talonario de papel. Entran a la misma grilla, al límite gratis y al sorteo.
ALTER TABLE reservas ADD COLUMN origen TEXT NOT NULL DEFAULT 'online'; -- online, persona
