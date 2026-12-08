-- Límite de ventas gratis (VENTAS_GRATIS en shared/src/precios.ts): las rifas
-- gratis sin Plus reciben hasta 30 números tomados. Las rifas que ya existían
-- cuando se agregó el límite quedan sin él: se crearon con otra promesa.
ALTER TABLE rifas ADD COLUMN sin_limite INTEGER NOT NULL DEFAULT 0;
UPDATE rifas SET sin_limite = 1;
