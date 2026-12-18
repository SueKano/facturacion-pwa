export type TipoDocumento = 'presupuesto' | 'factura';

export type IvaPorcentaje = 10 | 21 | 0;

export type SyncStatus = 'synced' | 'offline' | 'syncing' | 'error';

export interface PerfilEmpresa {
  id: string;
  user_id?: string;
  nombre_empresa: string;
  /** Nombre comercial (p. ej. "INSTALVERT"): sale grande en la cabecera, con la razón social debajo */
  nombre_comercial?: string;
  cif: string;
  direccion: string;
  telefonos: string;
  email: string;
  iban: string;
  clausula_garantia: string;
  logo_data_url: string | null;
  /** Carta de presentación como primera página de los presupuestos (activa si no es false) */
  portada_activa?: boolean;
  /** Título centrado de la carta de presentación (ej. "División Reformas") */
  portada_titulo?: string;
  proximo_num_factura: number;
  proximo_num_presupuesto: number;
  anio_facturacion: number;
  updated_at: string;
}

export interface Cliente {
  id: string;
  user_id?: string;
  nombre: string;
  cif: string;
  direccion: string;
  codigo_postal: string;
  ciudad: string;
  telefono: string;
  /** Campo libre opcional para cualquier dato adicional del cliente */
  info_adicional?: string;
  created_at: string;
  updated_at: string;
}

export interface ClienteSnapshot {
  nombre: string;
  cif: string;
  direccion: string;
  codigo_postal: string;
  ciudad: string;
  telefono: string;
  /** Campo libre opcional para cualquier dato adicional del cliente */
  info_adicional?: string;
}

export interface PartidaTrabajo {
  id: string;
  /** 'capitulo' marca una cabecera de capítulo; si se omite o es 'trabajo', es una partida normal */
  tipo?: 'trabajo' | 'capitulo';
  titulo: string;
  descripcion: string;
  cantidad: number;
  /** Etiqueta completa cuando la cantidad incluye unidad o letras (ej. "1 UD", "14 m2") */
  cantidad_texto?: string;
  precio_unitario: number;
  /** Porcentaje de descuento sobre el importe sin IVA de este trabajo (0 a 100, admite decimales como 0.5) */
  descuento_porcentaje?: number;
  subtotal: number;
  /** Texto temporal mientras el usuario escribe (permite escribir "12,", "0,5" o "14 ") */
  cantidad_input?: string;
  precio_input?: string;
  descuento_input?: string;
}

export interface TrabajoFrecuente {
  id: string;
  user_id?: string;
  titulo: string;
  descripcion: string;
  precio_orientativo: number;
  usos: number;
  updated_at: string;
}

export interface Documento {
  id: string;
  user_id?: string;
  tipo: TipoDocumento;
  numero: string;
  referencia: string;
  fecha: string; // YYYY-MM-DD
  ubicacion_obra: string;
  cliente_id: string | null;
  cliente_snapshot: ClienteSnapshot;
  partidas: PartidaTrabajo[];
  iva_porcentaje: IvaPorcentaje;
  base_imponible: number;
  iva_importe: number;
  total: number;
  notas: string;
  presupuesto_origen_id?: string | null;
  presupuesto_origen_numero?: string | null;
  convertido_factura_id?: string | null;
  convertido_factura_numero?: string | null;
  created_at: string;
  updated_at: string;
}

export type DeleteTargetType =
  | 'documento'
  | 'cliente'
  | 'partida'
  | 'capitulo'
  | 'trabajo_frecuente';

export interface ConfirmDeleteRequest {
  targetType: DeleteTargetType;
  subtitle?: string;
  onConfirm: () => void;
}
