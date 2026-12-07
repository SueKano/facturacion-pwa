import {
  Cliente,
  Documento,
  PerfilEmpresa,
  TrabajoFrecuente
} from '../types';

const DB_NAME = 'instalvert_offline_db';
const DB_VERSION = 1;

const LS_KEYS = {
  PERFIL: 'instalvert_perfil_v1',
  CLIENTES: 'instalvert_clientes_v1',
  DOCUMENTOS: 'instalvert_documentos_v1',
  TRABAJOS: 'instalvert_trabajos_frecuentes_v1',
  PENDING_SYNC: 'instalvert_pending_sync_v1',
  SYNCED_IDS_PREFIX: 'instalvert_synced_ids_v1_',
  LOCAL_AUTH: 'instalvert_local_auth_session_v1',
  SEEDED: 'instalvert_initial_seed_done_v1'
};

export interface SyncedIdsRecord {
  clientes: string[];
  documentos: string[];
  trabajos: string[];
}

export interface PendingSyncQueue {
  perfilDirty: boolean;
  upsertedClientes: string[];
  deletedClientes: string[];
  upsertedDocumentos: string[];
  deletedDocumentos: string[];
  upsertedTrabajos: string[];
  deletedTrabajos: string[];
}

const currentYear = new Date().getFullYear();

export const DEFAULT_PERFIL_EMPRESA: PerfilEmpresa = {
  id: '00000000-0000-4000-8000-000000000001',
  nombre_empresa: '',
  cif: '',
  direccion: '',
  telefonos: '',
  email: '',
  iban: '',
  clausula_garantia: 'Esta Factura Garantiza el trabajo realizado por 3 años.',
  logo_data_url: null,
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

async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openIndexedDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction('kv', 'readonly');
      const req = tx.objectStore('kv').get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function lsGet<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function lsSet(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Si localStorage está lleno (por ejemplo una imagen grande), IndexedDB sigue guardando todo
  }
}

/**
 * Migra registros antiguos que tenían `cp_ciudad` a `codigo_postal` + `ciudad`.
 */
export function migrateLegacyClientShape<
  T extends { codigo_postal?: string; ciudad?: string; cp_ciudad?: string }
>(obj: T): T & { codigo_postal: string; ciudad: string } {
  if (typeof obj.codigo_postal === 'string' && typeof obj.ciudad === 'string') {
    return obj as T & { codigo_postal: string; ciudad: string };
  }
  const raw = (obj.cp_ciudad || '').trim();
  const cpMatch = raw.match(/^(\d{4,5})\s*(.*)$/);
  const codigo_postal = obj.codigo_postal ?? (cpMatch ? cpMatch[1] : '');
  const ciudad = obj.ciudad ?? (cpMatch ? cpMatch[2].trim() || 'Madrid' : raw || 'Madrid');
  return {
    ...obj,
    codigo_postal,
    ciudad
  };
}

/**
 * Inicializa los datos por defecto en el primer arranque si no hay datos previos.
 */
export async function initOfflineStorage(): Promise<{
  perfil: PerfilEmpresa;
  clientes: Cliente[];
  documentos: Documento[];
  trabajosFrecuentes: TrabajoFrecuente[];
}> {
  const alreadySeeded = localStorage.getItem(LS_KEYS.SEEDED);

  let perfil =
    (await idbGet<PerfilEmpresa>(LS_KEYS.PERFIL)) ||
    lsGet<PerfilEmpresa | null>(LS_KEYS.PERFIL, null);

  let clientes =
    (await idbGet<Cliente[]>(LS_KEYS.CLIENTES)) ||
    lsGet<Cliente[] | null>(LS_KEYS.CLIENTES, null);

  let documentos =
    (await idbGet<Documento[]>(LS_KEYS.DOCUMENTOS)) ||
    lsGet<Documento[] | null>(LS_KEYS.DOCUMENTOS, null);

  let trabajosFrecuentes =
    (await idbGet<TrabajoFrecuente[]>(LS_KEYS.TRABAJOS)) ||
    lsGet<TrabajoFrecuente[] | null>(LS_KEYS.TRABAJOS, null);

  if (!perfil) {
    perfil = DEFAULT_PERFIL_EMPRESA;
    await savePerfilLocal(perfil);
  }

  if (!alreadySeeded) {
    if (!clientes || clientes.length === 0) {
      clientes = INITIAL_CLIENTES;
      await saveClientesLocal(clientes);
    }
    if (!documentos || documentos.length === 0) {
      documentos = INITIAL_DOCUMENTOS;
      await saveDocumentosLocal(documentos);
    }
    if (!trabajosFrecuentes || trabajosFrecuentes.length === 0) {
      trabajosFrecuentes = INITIAL_TRABAJOS_FRECUENTES;
      await saveTrabajosLocal(trabajosFrecuentes);
    }
    localStorage.setItem(LS_KEYS.SEEDED, 'true');
  }

  const migratedClientes = (clientes || []).map(migrateLegacyClientShape);
  const migratedDocumentos = (documentos || []).map((doc) => ({
    ...doc,
    cliente_snapshot: migrateLegacyClientShape(doc.cliente_snapshot)
  }));

  return {
    perfil: perfil || DEFAULT_PERFIL_EMPRESA,
    clientes: migratedClientes,
    documentos: migratedDocumentos,
    trabajosFrecuentes: trabajosFrecuentes || INITIAL_TRABAJOS_FRECUENTES
  };
}

export async function savePerfilLocal(perfil: PerfilEmpresa): Promise<void> {
  lsSet(LS_KEYS.PERFIL, perfil);
  await idbSet(LS_KEYS.PERFIL, perfil);
}

export async function saveClientesLocal(clientes: Cliente[]): Promise<void> {
  lsSet(LS_KEYS.CLIENTES, clientes);
  await idbSet(LS_KEYS.CLIENTES, clientes);
}

export async function saveDocumentosLocal(documentos: Documento[]): Promise<void> {
  lsSet(LS_KEYS.DOCUMENTOS, documentos);
  await idbSet(LS_KEYS.DOCUMENTOS, documentos);
}

export async function saveTrabajosLocal(trabajos: TrabajoFrecuente[]): Promise<void> {
  lsSet(LS_KEYS.TRABAJOS, trabajos);
  await idbSet(LS_KEYS.TRABAJOS, trabajos);
}

export function getPendingSyncQueue(): PendingSyncQueue {
  return lsGet<PendingSyncQueue>(LS_KEYS.PENDING_SYNC, {
    perfilDirty: false,
    upsertedClientes: [],
    deletedClientes: [],
    upsertedDocumentos: [],
    deletedDocumentos: [],
    upsertedTrabajos: [],
    deletedTrabajos: []
  });
}

export function savePendingSyncQueue(queue: PendingSyncQueue): void {
  lsSet(LS_KEYS.PENDING_SYNC, queue);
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

export function getSyncedIdsForUser(userId: string): SyncedIdsRecord {
  return lsGet<SyncedIdsRecord>(`${LS_KEYS.SYNCED_IDS_PREFIX}${userId}`, {
    clientes: [],
    documentos: [],
    trabajos: []
  });
}

export function saveSyncedIdsForUser(
  userId: string,
  record: SyncedIdsRecord
): void {
  lsSet(`${LS_KEYS.SYNCED_IDS_PREFIX}${userId}`, record);
}

export function isDefaultSeededTrabajoId(id: string): boolean {
  return id.startsWith('10000000-0000-4000-8000-00000000000');
}

export function getLocalAuthSession(): { email: string; name: string } | null {
  return lsGet<{ email: string; name: string } | null>(LS_KEYS.LOCAL_AUTH, null);
}

export function setLocalAuthSession(session: { email: string; name: string } | null): void {
  if (session) {
    lsSet(LS_KEYS.LOCAL_AUTH, session);
  } else {
    localStorage.removeItem(LS_KEYS.LOCAL_AUTH);
  }
}

export function generateUUID(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (placeholder) => {
    const randomNibble = (Math.random() * 16) | 0;
    const uuidByte = placeholder === 'x' ? randomNibble : (randomNibble & 0x3) | 0x8;
    return uuidByte.toString(16);
  });
}
