import {
  Cliente,
  Documento,
  PerfilEmpresa,
  TrabajoFrecuente
} from '../types';

const DB_NAME = 'instalvert_offline_db';
const DB_VERSION = 1;

const BASE_KEYS = {
  PERFIL: 'instalvert_perfil_v2',
  CLIENTES: 'instalvert_clientes_v2',
  DOCUMENTOS: 'instalvert_documentos_v2',
  TRABAJOS: 'instalvert_trabajos_frecuentes_v2',
  PENDING_SYNC: 'instalvert_pending_sync_v2',
  SYNCED_IDS: 'instalvert_synced_ids_v2',
  SEEDED: 'instalvert_initial_seed_done_v2'
};

const LEGACY_V1_DOCS_KEY = 'instalvert_documentos_v1';
const LOCAL_AUTH_KEY = 'instalvert_local_auth_session_v2';
const LEGACY_LOCAL_AUTH_KEY = 'instalvert_local_auth_session_v1';

export interface LocalAuthSession {
  userId: string;
  email: string;
  name: string;
}

export interface PendingSyncQueue {
  perfilDirty: boolean;
  /**
   * true si el usuario cambió a mano los contadores en Ajustes: se suben tal cual.
   * Si no, al subir se toma el mayor entre este dispositivo y la nube para no repetir números.
   */
  perfilCountersManual?: boolean;
  upsertedClientes: string[];
  deletedClientes: string[];
  upsertedDocumentos: string[];
  deletedDocumentos: string[];
  upsertedTrabajos: string[];
  deletedTrabajos: string[];
}

export interface SyncedIdsRecord {
  clientes: string[];
  documentos: string[];
  trabajos: string[];
}

function scopedKey(baseKey: string, userScope: string): string {
  const safeScope = userScope.trim() || 'local_default';
  return `${baseKey}_u_${safeScope}`;
}

const currentYear = new Date().getFullYear();

export const DEFAULT_PERFIL_EMPRESA: PerfilEmpresa = {
  id: '00000000-0000-4000-8000-000000000001',
  nombre_empresa: '',
  nombre_comercial: '',
  cif: '',
  direccion: '',
  telefonos: '',
  email: '',
  iban: '',
  clausula_garantia: 'Esta Factura Garantiza el trabajo realizado por 3 años.',
  logo_data_url: null,
  portada_activa: true,
  portada_titulo: 'División Reformas',
  proximo_num_factura: 1,
  proximo_num_presupuesto: 1,
  anio_facturacion: currentYear,
  updated_at: new Date().toISOString()
};

export const INITIAL_TRABAJOS_FRECUENTES: TrabajoFrecuente[] = [
  {
    id: '10000000-0000-4000-8000-000000000001',
    titulo: 'PINTURA DE PAREDES ESCALERA',
    descripcion:
      'Raspado y preparación de soportes, emplastecido de grietas y desconchones, aplicación de fijador sellador y dos manos de pintura plástica lavable de primera calidad en caja de escalera y rellanos.',
    precio_orientativo: 1450,
    usos: 12,
    updated_at: new Date().toISOString()
  },
  {
    id: '10000000-0000-4000-8000-000000000002',
    titulo: 'REPARACIÓN Y PINTURA DE PATIO DE LUCES EN TRABAJOS VERTICALES',
    descripcion:
      'Montaje de cabeceras y descuelgue mediante técnicas de trabajo vertical sin andamios. Saneado de grietas y enfoscado suelto, sellado con masilla de poliuretano y aplicación de revestimiento pétreo impermeable para exteriores.',
    precio_orientativo: 1850,
    usos: 15,
    updated_at: new Date().toISOString()
  },
  {
    id: '10000000-0000-4000-8000-000000000003',
    titulo: 'SUSTITUCIÓN DE BAJANTE EN PATIO INTERIOR',
    descripcion:
      'Desmontaje y retirada de tramo de bajante deteriorada mediante descuelgue vertical, suministro e instalación de nueva tubería de PVC sanitario de 110 mm con abrazaderas isofónicas e injertos sellados.',
    precio_orientativo: 680,
    usos: 10,
    updated_at: new Date().toISOString()
  },
  {
    id: '10000000-0000-4000-8000-000000000004',
    titulo: 'IMPERMEABILIZACIÓN DE CUBIERTA Y TERRAZA',
    descripcion:
      'Limpieza profunda de superficie, sellado de juntas de dilatación y encuentros con paramentos, aplicación de membrana de caucho acrílico fibrado con malla de fibra de vidrio entrelazada (3 capas).',
    precio_orientativo: 1200,
    usos: 9,
    updated_at: new Date().toISOString()
  },
  {
    id: '10000000-0000-4000-8000-000000000005',
    titulo: 'REPARACIÓN DE FRENTE DE FORJADO Y CORNISAS EN FACHADA',
    descripcion:
      'Picado de zonas con riesgo de desprendimiento, pasivado de armaduras metálicas vistas, reconstrucción volumétrica con mortero tixotrópico de reparación estructural R4 y acabado en color fachada.',
    precio_orientativo: 950,
    usos: 8,
    updated_at: new Date().toISOString()
  },
  {
    id: '10000000-0000-4000-8000-000000000006',
    titulo: 'LIMPIEZA Y REPARACIÓN DE CANALONES Y LIMAHOYAS',
    descripcion:
      'Retirada de sedimentos, hojas y obstrucciones en canalones y embocaduras de bajantes, sellado de juntas y comprobación de evacuación de aguas pluviales.',
    precio_orientativo: 380,
    usos: 7,
    updated_at: new Date().toISOString()
  }
];

export const INITIAL_CLIENTES: Cliente[] = [];

export const INITIAL_DOCUMENTOS: Documento[] = [];

function openIndexedDB(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('kv')) {
          db.createObjectStore('kv');
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbSet(key: string, value: unknown): Promise<void> {
  const db = await openIndexedDB();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function idbGet<ValueType>(key: string): Promise<ValueType | null> {
  const db = await openIndexedDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction('kv', 'readonly');
      const req = tx.objectStore('kv').get(key);
      req.onsuccess = () => resolve((req.result as ValueType) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function lsGet<ValueType>(key: string, fallback: ValueType): ValueType {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as ValueType;
  } catch {
    return fallback;
  }
}

function lsSet(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Si localStorage está lleno, IndexedDB sigue guardando todo
  }
}

/**
 * Migra registros antiguos que tenían `cp_ciudad` a `codigo_postal` + `ciudad`.
 */
export function migrateLegacyClientShape<
  RecordType extends {
    codigo_postal?: string;
    ciudad?: string;
    cp_ciudad?: string;
  }
>(obj: RecordType): RecordType & { codigo_postal: string; ciudad: string } {
  if (
    typeof obj.codigo_postal === 'string' &&
    typeof obj.ciudad === 'string'
  ) {
    return obj as RecordType & { codigo_postal: string; ciudad: string };
  }
  const raw = (obj.cp_ciudad || '').trim();
  const cpMatch = raw.match(/^(\d{4,5})\s*(.*)$/);
  const codigo_postal = obj.codigo_postal ?? (cpMatch ? cpMatch[1] : '');
  const ciudad =
    obj.ciudad ??
    (cpMatch ? cpMatch[2].trim() || 'Madrid' : raw || 'Madrid');
  return {
    ...obj,
    codigo_postal,
    ciudad
  };
}

/**
 * Inicializa o carga el almacenamiento aislado exclusivamente para la cuenta indicada (`userScope`).
 * Así dos cuentas de Google distintas en el mismo móvil u ordenador jamás mezclan datos.
 */
export async function initOfflineStorage(userScope: string): Promise<{
  perfil: PerfilEmpresa;
  clientes: Cliente[];
  documentos: Documento[];
  trabajosFrecuentes: TrabajoFrecuente[];
}> {
  const perfilKey = scopedKey(BASE_KEYS.PERFIL, userScope);
  const clientesKey = scopedKey(BASE_KEYS.CLIENTES, userScope);
  const documentosKey = scopedKey(BASE_KEYS.DOCUMENTOS, userScope);
  const trabajosKey = scopedKey(BASE_KEYS.TRABAJOS, userScope);
  const seededKey = scopedKey(BASE_KEYS.SEEDED, userScope);

  const alreadySeeded = localStorage.getItem(seededKey);

  let perfil =
    (await idbGet<PerfilEmpresa>(perfilKey)) ||
    lsGet<PerfilEmpresa | null>(perfilKey, null);

  let clientes =
    (await idbGet<Cliente[]>(clientesKey)) ||
    lsGet<Cliente[] | null>(clientesKey, null);

  let documentos =
    (await idbGet<Documento[]>(documentosKey)) ||
    lsGet<Documento[] | null>(documentosKey, null);

  let trabajosFrecuentes =
    (await idbGet<TrabajoFrecuente[]>(trabajosKey)) ||
    lsGet<TrabajoFrecuente[] | null>(trabajosKey, null);

  if (!perfil) {
    perfil = {
      ...DEFAULT_PERFIL_EMPRESA,
      updated_at: new Date().toISOString()
    };
    await savePerfilLocal(userScope, perfil);
  }

  if (!alreadySeeded) {
    if (!clientes || clientes.length === 0) {
      clientes = [...INITIAL_CLIENTES];
      await saveClientesLocal(userScope, clientes);
    }
    if (!documentos || documentos.length === 0) {
      documentos = [...INITIAL_DOCUMENTOS];
      await saveDocumentosLocal(userScope, documentos);
    }
    if (!trabajosFrecuentes || trabajosFrecuentes.length === 0) {
      trabajosFrecuentes = INITIAL_TRABAJOS_FRECUENTES.map((trabajo) => ({
        ...trabajo
      }));
      await saveTrabajosLocal(userScope, trabajosFrecuentes);
    }
    localStorage.setItem(seededKey, 'true');
  }

  const migratedClientes = (clientes || []).map(migrateLegacyClientShape);
  const migratedDocumentos = (documentos || []).map((doc) => ({
    ...doc,
    cliente_snapshot: migrateLegacyClientShape(doc.cliente_snapshot)
  }));

  return {
    perfil: perfil || { ...DEFAULT_PERFIL_EMPRESA },
    clientes: migratedClientes,
    documentos: migratedDocumentos,
    trabajosFrecuentes:
      trabajosFrecuentes ||
      INITIAL_TRABAJOS_FRECUENTES.map((trabajo) => ({ ...trabajo }))
  };
}

/**
 * Lee posibles documentos guardados en la caché antigua v1 (sin usuario) únicamente
 * para rescatar ediciones pendientes de facturas cuyo ID ya pertenezca a ese mismo usuario en Supabase.
 */
export async function getLegacyUnscopedDocumentos(): Promise<Documento[]> {
  const fromIdb = await idbGet<Documento[]>(LEGACY_V1_DOCS_KEY);
  const rawList = fromIdb || lsGet<Documento[]>(LEGACY_V1_DOCS_KEY, []);
  if (!Array.isArray(rawList)) return [];
  return rawList.map((doc) => ({
    ...doc,
    cliente_snapshot: migrateLegacyClientShape(
      doc.cliente_snapshot || {
        nombre: '',
        cif: '',
        direccion: '',
        codigo_postal: '',
        ciudad: 'Madrid',
        telefono: ''
      }
    )
  }));
}

export async function savePerfilLocal(
  userScope: string,
  perfil: PerfilEmpresa
): Promise<void> {
  const key = scopedKey(BASE_KEYS.PERFIL, userScope);
  lsSet(key, perfil);
  await idbSet(key, perfil);
}

export async function saveClientesLocal(
  userScope: string,
  clientes: Cliente[]
): Promise<void> {
  const key = scopedKey(BASE_KEYS.CLIENTES, userScope);
  lsSet(key, clientes);
  await idbSet(key, clientes);
}

export async function saveDocumentosLocal(
  userScope: string,
  documentos: Documento[]
): Promise<void> {
  const key = scopedKey(BASE_KEYS.DOCUMENTOS, userScope);
  lsSet(key, documentos);
  await idbSet(key, documentos);
}

export async function saveTrabajosLocal(
  userScope: string,
  trabajos: TrabajoFrecuente[]
): Promise<void> {
  const key = scopedKey(BASE_KEYS.TRABAJOS, userScope);
  lsSet(key, trabajos);
  await idbSet(key, trabajos);
}

export function getPendingSyncQueue(userScope: string): PendingSyncQueue {
  return lsGet<PendingSyncQueue>(scopedKey(BASE_KEYS.PENDING_SYNC, userScope), {
    perfilDirty: false,
    upsertedClientes: [],
    deletedClientes: [],
    upsertedDocumentos: [],
    deletedDocumentos: [],
    upsertedTrabajos: [],
    deletedTrabajos: []
  });
}

export function savePendingSyncQueue(
  userScope: string,
  queue: PendingSyncQueue
): void {
  lsSet(scopedKey(BASE_KEYS.PENDING_SYNC, userScope), queue);
}

export function hasPendingSyncItems(queue: PendingSyncQueue): boolean {
  return (
    queue.perfilDirty ||
    queue.upsertedClientes.length > 0 ||
    queue.deletedClientes.length > 0 ||
    queue.upsertedDocumentos.length > 0 ||
    queue.deletedDocumentos.length > 0 ||
    queue.upsertedTrabajos.length > 0 ||
    queue.deletedTrabajos.length > 0
  );
}

export function getSyncedIdsForUser(userScope: string): SyncedIdsRecord {
  return lsGet<SyncedIdsRecord>(scopedKey(BASE_KEYS.SYNCED_IDS, userScope), {
    clientes: [],
    documentos: [],
    trabajos: []
  });
}

export function saveSyncedIdsForUser(
  userScope: string,
  record: SyncedIdsRecord
): void {
  lsSet(scopedKey(BASE_KEYS.SYNCED_IDS, userScope), record);
}

export function isDefaultSeededTrabajoId(id: string): boolean {
  return id.startsWith('10000000-0000-4000-8000-00000000000');
}

export function getLocalAuthSession(): LocalAuthSession | null {
  const session = lsGet<LocalAuthSession | null>(LOCAL_AUTH_KEY, null);
  if (session && session.userId && session.email) {
    return session;
  }
  return null;
}

export function setLocalAuthSession(session: LocalAuthSession | null): void {
  try {
    localStorage.removeItem(LEGACY_LOCAL_AUTH_KEY);
  } catch {
    // Ignorar
  }
  if (session) {
    lsSet(LOCAL_AUTH_KEY, session);
  } else {
    try {
      localStorage.removeItem(LOCAL_AUTH_KEY);
    } catch {
      // Ignorar
    }
  }
}

export function generateUUID(): string {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(
    /[xy]/g,
    (placeholder) => {
      const randomNibble = (Math.random() * 16) | 0;
      const uuidByte =
        placeholder === 'x' ? randomNibble : (randomNibble & 0x3) | 0x8;
      return uuidByte.toString(16);
    }
  );
}
