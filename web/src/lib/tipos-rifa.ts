/** Lo que se edita de una rifa, tal como lo devuelve GET /api/rifas/:id/edicion. */
export interface DatosRifa {
  titulo: string; descripcion: string; premios: string[]; precio: number; desde: number; hasta: number;
  mediosPago: string; whatsapp: string; cierreEn: number; horasReserva: number; maxPorPersona: number;
}

export interface Edicion {
  id: string; slug: string; estado: string; editable: boolean; foto: string | null; zonaHoraria: string;
  conVentas: boolean; plusHasta: number | null; rifa: DatosRifa;
}
