import { supabase, isSupabaseConfigured } from './supabase';
import {
  getPendingSyncQueue,
  getSyncedIdsForUser,
  isDefaultSeededTrabajoId,
  migrateLegacyClientShape,
  saveClientesLocal,
  saveDocumentosLocal,
  savePendingSyncQueue,
  savePerfilLocal,
  saveSyncedIdsForUser,
  saveTrabajosLocal
} from './storage';
import {
  Cliente,
  Documento,
  IvaPorcentaje,
  PerfilEmpresa,
  TrabajoFrecuente
} from '../types';
import { getTodayISO } from '../utils/formatters';

export interface SyncDataState {
  perfil: PerfilEmpresa;
  clientes: Cliente[];
  documentos: Documento[];
  trabajosFrecuentes: TrabajoFrecuente[];
}

export interface SyncResult extends SyncDataState {
  success: boolean;
  hasSession: boolean;
  needsFollowUp?: boolean;
}

function hasCompanyFiscalData(perfil: PerfilEmpresa): boolean {
  return Boolean(
    perfil.nombre_empresa?.trim() ||
      perfil.cif?.trim() ||
      perfil.iban?.trim() ||
      perfil.direccion?.trim() ||
      perfil.telefonos?.trim()
  );
}

function isBlankSkeletonDoc(doc: Documento): boolean {
  const hasClientName = Boolean(doc.cliente_snapshot?.nombre?.trim());
  const hasReference = Boolean(
    doc.referencia?.trim() || doc.ubicacion_obra?.trim()
  );
  const hasWorkContent = (doc.partidas || []).some(
    (partida) =>
      Boolean(partida.titulo?.trim()) ||
      Boolean(partida.descripcion?.trim()) ||
      (Number(partida.precio_unitario) || 0) > 0
  );
  return (
    !hasClientName &&
    !hasReference &&
    !hasWorkContent &&
    (Number(doc.total) || 0) === 0
  );
}

function normalizeIva(raw: unknown): IvaPorcentaje {
  const numeric = Number(raw);
  if (numeric === 21 || numeric === 0 || numeric === 10) {
    return numeric;
  }
  return 10;
}

function normalizeRemotePerfil(
  remoteRaw: Partial<PerfilEmpresa>,
  fallback: PerfilEmpresa
): PerfilEmpresa {
  return {
    id: remoteRaw.id || fallback.id,
    user_id: remoteRaw.user_id || fallback.user_id,
    nombre_empresa: remoteRaw.nombre_empresa ?? '',
    cif: remoteRaw.cif ?? '',
    direccion: remoteRaw.direccion ?? '',
    telefonos: remoteRaw.telefonos ?? '',
    email: remoteRaw.email ?? '',
    iban: remoteRaw.iban ?? '',
    clausula_garantia:
      remoteRaw.clausula_garantia ??
      'Esta Factura Garantiza el trabajo realizado por 3 años.',
    logo_data_url: remoteRaw.logo_data_url ?? null,
    proximo_num_factura: Math.max(
      1,
      Number(remoteRaw.proximo_num_factura) || 1
    ),
    proximo_num_presupuesto: Math.max(
      1,
      Number(remoteRaw.proximo_num_presupuesto) || 1
    ),
    anio_facturacion:
      Number(remoteRaw.anio_facturacion) || new Date().getFullYear(),
    updated_at: remoteRaw.updated_at || new Date().toISOString()
  };
}

function normalizeRemoteCliente(remoteRaw: Cliente): Cliente {
  const migrated = migrateLegacyClientShape(remoteRaw);
  return {
    ...migrated,
    nombre: migrated.nombre ?? '',
    cif: migrated.cif ?? '',
    direccion: migrated.direccion ?? '',
    codigo_postal: migrated.codigo_postal ?? '',
    ciudad: migrated.ciudad ?? 'Madrid',
    telefono: migrated.telefono ?? '',
    created_at: migrated.created_at || new Date().toISOString(),
    updated_at: migrated.updated_at || new Date().toISOString()
  };
}

function normalizeRemoteDocumento(remoteRaw: Documento): Documento {
  const rawSnapshot = remoteRaw.cliente_snapshot || {
    nombre: '',
    cif: '',
    direccion: '',
    codigo_postal: '',
    ciudad: 'Madrid',
    telefono: ''
  };
  return {
    ...remoteRaw,
    numero: remoteRaw.numero ?? '001',
    referencia: remoteRaw.referencia ?? '',
    fecha: remoteRaw.fecha || getTodayISO(),
    ubicacion_obra: remoteRaw.ubicacion_obra ?? '',
    cliente_id: remoteRaw.cliente_id || null,
    cliente_snapshot: migrateLegacyClientShape(rawSnapshot),
    partidas: Array.isArray(remoteRaw.partidas) ? remoteRaw.partidas : [],
    iva_porcentaje: normalizeIva(remoteRaw.iva_porcentaje),
    base_imponible: Number(remoteRaw.base_imponible) || 0,
    iva_importe: Number(remoteRaw.iva_importe) || 0,
    total: Number(remoteRaw.total) || 0,
    notas: remoteRaw.notas ?? '',
    presupuesto_origen_id: remoteRaw.presupuesto_origen_id || null,
    presupuesto_origen_numero: remoteRaw.presupuesto_origen_numero || null,
    convertido_factura_id: remoteRaw.convertido_factura_id || null,
    convertido_factura_numero: remoteRaw.convertido_factura_numero || null,
    created_at: remoteRaw.created_at || new Date().toISOString(),
    updated_at: remoteRaw.updated_at || new Date().toISOString()
  };
}

function normalizeRemoteTrabajo(remoteRaw: TrabajoFrecuente): TrabajoFrecuente {
  return {
    ...remoteRaw,
    titulo: remoteRaw.titulo ?? '',
    descripcion: remoteRaw.descripcion ?? '',
    precio_orientativo: Number(remoteRaw.precio_orientativo) || 0,
    usos: Math.max(1, Number(remoteRaw.usos) || 1),
    updated_at: remoteRaw.updated_at || new Date().toISOString()
  };
}

/**
 * Sincroniza bidireccionalmente los datos locales (IndexedDB/localStorage)
 * con Supabase PostgreSQL cuando hay conexión y sesión de Google activa.
 * - Sube cambios realizados offline o antes de iniciar sesión sin perder ningún documento.
 * - Descarga datos creados en otros dispositivos (móvil <-> ordenador).
 * - Protege los datos fiscales frente a sobreescrituras accidentales desde un navegador vacío.
 */
export async function syncWithSupabase(
  getLatestState: () => SyncDataState
): Promise<SyncResult> {
  const initialSnapshot = getLatestState();

  if (!isSupabaseConfigured || !supabase || !navigator.onLine) {
    return {
      success: false,
      hasSession: false,
      ...initialSnapshot
    };
  }

  try {
    const {
      data: { session }
    } = await supabase.auth.getSession();

    if (!session?.user) {
      return {
        success: false,
        hasSession: false,
        ...getLatestState()
      };
    }

    const userId = session.user.id;
    let needsFollowUp = false;

    // 1. Procesar borrados pendientes en Supabase primero
    const queueAtStart = getPendingSyncQueue();
    const syncedIds = getSyncedIdsForUser(userId);

    if (queueAtStart.deletedClientes.length > 0) {
      const idsToDelete = [...queueAtStart.deletedClientes];
      const { error } = await supabase
        .from('clientes')
        .delete()
        .in('id', idsToDelete)
        .eq('user_id', userId);
      if (!error) {
        const liveQueue = getPendingSyncQueue();
        liveQueue.deletedClientes = liveQueue.deletedClientes.filter(
          (itemId) => !idsToDelete.includes(itemId)
        );
        savePendingSyncQueue(liveQueue);
        syncedIds.clientes = syncedIds.clientes.filter(
          (itemId) => !idsToDelete.includes(itemId)
        );
      }
    }

    if (queueAtStart.deletedDocumentos.length > 0) {
      const idsToDelete = [...queueAtStart.deletedDocumentos];
      const { error } = await supabase
        .from('documentos')
        .delete()
        .in('id', idsToDelete)
        .eq('user_id', userId);
      if (!error) {
        const liveQueue = getPendingSyncQueue();
        liveQueue.deletedDocumentos = liveQueue.deletedDocumentos.filter(
          (itemId) => !idsToDelete.includes(itemId)
        );
        savePendingSyncQueue(liveQueue);
        syncedIds.documentos = syncedIds.documentos.filter(
          (itemId) => !idsToDelete.includes(itemId)
        );
      }
    }

    if (queueAtStart.deletedTrabajos.length > 0) {
      const idsToDelete = [...queueAtStart.deletedTrabajos];
      const { error } = await supabase
        .from('trabajos_frecuentes')
        .delete()
        .in('id', idsToDelete)
        .eq('user_id', userId);
      if (!error) {
        const liveQueue = getPendingSyncQueue();
        liveQueue.deletedTrabajos = liveQueue.deletedTrabajos.filter(
          (itemId) => !idsToDelete.includes(itemId)
        );
        savePendingSyncQueue(liveQueue);
        syncedIds.trabajos = syncedIds.trabajos.filter(
          (itemId) => !idsToDelete.includes(itemId)
        );
      }
    }

    // 2. Descargar estado remoto actual desde Supabase para reconciliar sin pérdida de datos
    const [perfilRes, clientesRes, docsRes, trabajosRes] = await Promise.all([
      supabase
        .from('perfil_empresa')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle(),
      supabase
        .from('clientes')
        .select('*')
        .eq('user_id', userId)
        .order('nombre', { ascending: true }),
      supabase
        .from('documentos')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false }),
      supabase
        .from('trabajos_frecuentes')
        .select('*')
        .eq('user_id', userId)
        .order('usos', { ascending: false })
    ]);

    if (
      perfilRes.error ||
      clientesRes.error ||
      docsRes.error ||
      trabajosRes.error
    ) {
      return {
        success: false,
        hasSession: true,
        ...getLatestState()
      };
    }

    // =========================================================================
    // 3. Reconciliar Perfil de Empresa
    // =========================================================================
    const currentSnapshotForPerfil = getLatestState();
    const localPerfil = currentSnapshotForPerfil.perfil;
    const queueBeforePerfil = getPendingSyncQueue();
    const remotePerfil = perfilRes.data
      ? normalizeRemotePerfil(
          perfilRes.data as Partial<PerfilEmpresa>,
          localPerfil
        )
      : null;

    const localHasCompanyData = hasCompanyFiscalData(localPerfil);
    const remoteHasCompanyData = remotePerfil
      ? hasCompanyFiscalData(remotePerfil)
      : false;

    let resolvedPerfil = localPerfil;

    if (!localHasCompanyData && remotePerfil && remoteHasCompanyData) {
      // Este navegador está vacío y la nube ya tiene datos reales de empresa: adoptar siempre la nube
      resolvedPerfil = remotePerfil;
      if (queueBeforePerfil.perfilDirty) {
        const liveQueue = getPendingSyncQueue();
        liveQueue.perfilDirty = false;
        savePendingSyncQueue(liveQueue);
      }
    } else if (
      (queueBeforePerfil.perfilDirty &&
        (localHasCompanyData || !remoteHasCompanyData)) ||
      (localHasCompanyData && !remoteHasCompanyData) ||
      !remotePerfil
    ) {
      // Hay cambios locales pendientes o datos locales creados antes de sincronizar con una cuenta vacía
      const shouldMergeCounters =
        !queueBeforePerfil.perfilDirty &&
        remotePerfil &&
        remotePerfil.anio_facturacion === localPerfil.anio_facturacion;

      const perfilToUpload: PerfilEmpresa = {
        ...localPerfil,
        proximo_num_factura: shouldMergeCounters
          ? Math.max(
              localPerfil.proximo_num_factura,
              remotePerfil.proximo_num_factura
            )
          : localPerfil.proximo_num_factura,
        proximo_num_presupuesto: shouldMergeCounters
          ? Math.max(
              localPerfil.proximo_num_presupuesto,
              remotePerfil.proximo_num_presupuesto
            )
          : localPerfil.proximo_num_presupuesto
      };

      const payload = {
        user_id: userId,
        nombre_empresa: perfilToUpload.nombre_empresa || '',
        cif: perfilToUpload.cif || '',
        direccion: perfilToUpload.direccion || '',
        telefonos: perfilToUpload.telefonos || '',
        email: perfilToUpload.email || '',
        iban: perfilToUpload.iban || '',
        clausula_garantia: perfilToUpload.clausula_garantia || '',
        logo_data_url: perfilToUpload.logo_data_url || null,
        proximo_num_factura: Math.max(
          1,
          Math.round(Number(perfilToUpload.proximo_num_factura) || 1)
        ),
        proximo_num_presupuesto: Math.max(
          1,
          Math.round(Number(perfilToUpload.proximo_num_presupuesto) || 1)
        ),
        anio_facturacion: Math.round(
          Number(perfilToUpload.anio_facturacion) || new Date().getFullYear()
        )
      };

      const { data: upsertedPerfilData, error: upsertPerfilError } =
        await supabase
          .from('perfil_empresa')
          .upsert(payload, { onConflict: 'user_id' })
          .select('*')
          .maybeSingle();

      if (!upsertPerfilError) {
        const latestPerfilNow = getLatestState().perfil;
        if (latestPerfilNow.updated_at === localPerfil.updated_at) {
          const liveQueue = getPendingSyncQueue();
          liveQueue.perfilDirty = false;
          savePendingSyncQueue(liveQueue);
          resolvedPerfil = upsertedPerfilData
            ? normalizeRemotePerfil(
                upsertedPerfilData as Partial<PerfilEmpresa>,
                perfilToUpload
              )
            : perfilToUpload;
        } else {
          resolvedPerfil = latestPerfilNow;
          needsFollowUp = true;
        }
      }
    } else if (remotePerfil) {
      resolvedPerfil = remotePerfil;
    }

    // =========================================================================
    // 4. Reconciliar Clientes
    // =========================================================================
    const remoteClienteMap = new Map<string, Cliente>();
    for (const rawCliente of (clientesRes.data as Cliente[]) || []) {
      const normalized = normalizeRemoteCliente(rawCliente);
      remoteClienteMap.set(normalized.id, normalized);
    }

    const clientesSnapshot = getLatestState().clientes;
    const queueBeforeClientes = getPendingSyncQueue();
    const pendingClienteSet = new Set(queueBeforeClientes.upsertedClientes);
    const previouslySyncedClientes = new Set(syncedIds.clientes);

    const clientesToUpload = clientesSnapshot.filter(
      (cliente) =>
        !queueBeforeClientes.deletedClientes.includes(cliente.id) &&
        (pendingClienteSet.has(cliente.id) ||
          (!remoteClienteMap.has(cliente.id) &&
            !previouslySyncedClientes.has(cliente.id)))
    );

    if (clientesToUpload.length > 0) {
      const snapshotTimestamps = new Map(
        clientesToUpload.map((cliente) => [cliente.id, cliente.updated_at])
      );
      const payloads = clientesToUpload.map((cliente) => ({
        id: cliente.id,
        user_id: userId,
        nombre: cliente.nombre || 'Cliente',
        cif: cliente.cif || '',
        direccion: cliente.direccion || '',
        codigo_postal: cliente.codigo_postal || '',
        ciudad: cliente.ciudad || 'Madrid',
        telefono: cliente.telefono || '',
        updated_at: cliente.updated_at || new Date().toISOString()
      }));

      const { error: upsertClientesError } = await supabase
        .from('clientes')
        .upsert(payloads);

      if (!upsertClientesError) {
        const latestClientesNow = new Map(
          getLatestState().clientes.map((cliente) => [cliente.id, cliente])
        );
        const liveQueue = getPendingSyncQueue();
        const completedIds = new Set<string>();

        for (const uploadedCliente of clientesToUpload) {
          remoteClienteMap.set(
            uploadedCliente.id,
            normalizeRemoteCliente(uploadedCliente)
          );
          const liveItem = latestClientesNow.get(uploadedCliente.id);
          if (
            !liveItem ||
            liveItem.updated_at === snapshotTimestamps.get(uploadedCliente.id)
          ) {
            completedIds.add(uploadedCliente.id);
          } else {
            needsFollowUp = true;
          }
        }

        liveQueue.upsertedClientes = liveQueue.upsertedClientes.filter(
          (itemId) => !completedIds.has(itemId)
        );
        savePendingSyncQueue(liveQueue);
      }
    }

    const liveQueueAfterClientes = getPendingSyncQueue();
    const stillDirtyClientes = new Set(liveQueueAfterClientes.upsertedClientes);
    const deletedClienteIds = new Set(liveQueueAfterClientes.deletedClientes);
    const latestClientesMap = new Map(
      getLatestState().clientes.map((cliente) => [cliente.id, cliente])
    );

    const mergedClientesMap = new Map<string, Cliente>();
    for (const [clienteId, remoteCliente] of remoteClienteMap.entries()) {
      if (!deletedClienteIds.has(clienteId)) {
        mergedClientesMap.set(clienteId, remoteCliente);
      }
    }
    for (const dirtyId of stillDirtyClientes) {
      const localDirty = latestClientesMap.get(dirtyId);
      if (localDirty && !deletedClienteIds.has(dirtyId)) {
        mergedClientesMap.set(dirtyId, localDirty);
      }
    }
    for (const [clienteId, localCliente] of latestClientesMap.entries()) {
      if (
        !mergedClientesMap.has(clienteId) &&
        !previouslySyncedClientes.has(clienteId) &&
        !deletedClienteIds.has(clienteId)
      ) {
        mergedClientesMap.set(clienteId, localCliente);
      }
    }
    const resolvedClientes = Array.from(mergedClientesMap.values()).sort(
      (left, right) => left.nombre.localeCompare(right.nombre, 'es')
    );

    // =========================================================================
    // 5. Reconciliar Documentos (Presupuestos y Facturas)
    // =========================================================================
    const remoteDocMap = new Map<string, Documento>();
    for (const rawDoc of (docsRes.data as Documento[]) || []) {
      const normalized = normalizeRemoteDocumento(rawDoc);
      remoteDocMap.set(normalized.id, normalized);
    }

    const docsSnapshot = getLatestState().documentos;
    const queueBeforeDocs = getPendingSyncQueue();
    const pendingDocSet = new Set(queueBeforeDocs.upsertedDocumentos);
    const previouslySyncedDocs = new Set(syncedIds.documentos);

    const docsToUpload = docsSnapshot.filter((doc) => {
      if (queueBeforeDocs.deletedDocumentos.includes(doc.id)) return false;
      if (pendingDocSet.has(doc.id)) return true;
      const existingRemote = remoteDocMap.get(doc.id);
      if (!existingRemote && !previouslySyncedDocs.has(doc.id)) {
        return true;
      }
      if (
        existingRemote &&
        isBlankSkeletonDoc(existingRemote) &&
        !isBlankSkeletonDoc(doc)
      ) {
        return true;
      }
      return false;
    });

    if (docsToUpload.length > 0) {
      const snapshotTimestamps = new Map(
        docsToUpload.map((doc) => [doc.id, doc.updated_at])
      );
      const payloads = docsToUpload.map((doc) => ({
        id: doc.id,
        user_id: userId,
        tipo: doc.tipo,
        numero: doc.numero || '001',
        referencia: doc.referencia || '',
        fecha: doc.fecha || getTodayISO(),
        ubicacion_obra: doc.ubicacion_obra || '',
        cliente_id: doc.cliente_id || null,
        cliente_snapshot: doc.cliente_snapshot,
        partidas: (doc.partidas || []).map(
          ({ cantidad_input, precio_input, descuento_input, ...rest }) => rest
        ),
        iva_porcentaje: doc.iva_porcentaje,
        base_imponible: doc.base_imponible,
        iva_importe: doc.iva_importe,
        total: doc.total,
        notas: doc.notas || '',
        presupuesto_origen_id: doc.presupuesto_origen_id || null,
        presupuesto_origen_numero: doc.presupuesto_origen_numero || null,
        convertido_factura_id: doc.convertido_factura_id || null,
        convertido_factura_numero: doc.convertido_factura_numero || null,
        updated_at: doc.updated_at || new Date().toISOString()
      }));

      const { error: upsertDocsError } = await supabase
        .from('documentos')
        .upsert(payloads);

      if (!upsertDocsError) {
        const latestDocsNow = new Map(
          getLatestState().documentos.map((doc) => [doc.id, doc])
        );
        const liveQueue = getPendingSyncQueue();
        const completedIds = new Set<string>();

        for (const uploadedDoc of docsToUpload) {
          remoteDocMap.set(uploadedDoc.id, normalizeRemoteDocumento(uploadedDoc));
          const liveItem = latestDocsNow.get(uploadedDoc.id);
          if (
            !liveItem ||
            liveItem.updated_at === snapshotTimestamps.get(uploadedDoc.id)
          ) {
            completedIds.add(uploadedDoc.id);
          } else {
            needsFollowUp = true;
          }
        }

        liveQueue.upsertedDocumentos = liveQueue.upsertedDocumentos.filter(
          (itemId) => !completedIds.has(itemId)
        );
        savePendingSyncQueue(liveQueue);
      }
    }

    const liveQueueAfterDocs = getPendingSyncQueue();
    const stillDirtyDocs = new Set(liveQueueAfterDocs.upsertedDocumentos);
    const deletedDocIds = new Set(liveQueueAfterDocs.deletedDocumentos);
    const latestDocsMap = new Map(
      getLatestState().documentos.map((doc) => [doc.id, doc])
    );

    const mergedDocsMap = new Map<string, Documento>();
    for (const [docId, remoteDoc] of remoteDocMap.entries()) {
      if (!deletedDocIds.has(docId)) {
        mergedDocsMap.set(docId, remoteDoc);
      }
    }
    for (const dirtyId of stillDirtyDocs) {
      const localDirty = latestDocsMap.get(dirtyId);
      if (localDirty && !deletedDocIds.has(dirtyId)) {
        mergedDocsMap.set(dirtyId, localDirty);
      }
    }
    for (const [docId, localDoc] of latestDocsMap.entries()) {
      if (
        !mergedDocsMap.has(docId) &&
        !previouslySyncedDocs.has(docId) &&
        !deletedDocIds.has(docId)
      ) {
        mergedDocsMap.set(docId, localDoc);
      }
    }
    const resolvedDocumentos = Array.from(mergedDocsMap.values()).sort(
      (left, right) =>
        (Date.parse(right.created_at) || 0) - (Date.parse(left.created_at) || 0)
    );

    // =========================================================================
    // 6. Reconciliar Trabajos Frecuentes
    // =========================================================================
    const remoteTrabajoMap = new Map<string, TrabajoFrecuente>();
    for (const rawTrabajo of (trabajosRes.data as TrabajoFrecuente[]) || []) {
      const normalized = normalizeRemoteTrabajo(rawTrabajo);
      remoteTrabajoMap.set(normalized.id, normalized);
    }

    const trabajosSnapshot = getLatestState().trabajosFrecuentes;
    const queueBeforeTrabajos = getPendingSyncQueue();
    const pendingTrabajoSet = new Set(queueBeforeTrabajos.upsertedTrabajos);
    const previouslySyncedTrabajos = new Set(syncedIds.trabajos);

    const trabajosToUpload = trabajosSnapshot.filter(
      (trabajo) =>
        !isDefaultSeededTrabajoId(trabajo.id) &&
        !queueBeforeTrabajos.deletedTrabajos.includes(trabajo.id) &&
        (pendingTrabajoSet.has(trabajo.id) ||
          (!remoteTrabajoMap.has(trabajo.id) &&
            !previouslySyncedTrabajos.has(trabajo.id)))
    );

    if (trabajosToUpload.length > 0) {
      const snapshotTimestamps = new Map(
        trabajosToUpload.map((trabajo) => [trabajo.id, trabajo.updated_at])
      );
      const payloads = trabajosToUpload.map((trabajo) => ({
        id: trabajo.id,
        user_id: userId,
        titulo: trabajo.titulo,
        descripcion: trabajo.descripcion || '',
        precio_orientativo: Number(trabajo.precio_orientativo) || 0,
        usos: Math.max(1, Number(trabajo.usos) || 1),
        updated_at: trabajo.updated_at || new Date().toISOString()
      }));

      const { error: upsertTrabajosError } = await supabase
        .from('trabajos_frecuentes')
        .upsert(payloads);

      if (!upsertTrabajosError) {
        const latestTrabajosNow = new Map(
          getLatestState().trabajosFrecuentes.map((trabajo) => [
            trabajo.id,
            trabajo
          ])
        );
        const liveQueue = getPendingSyncQueue();
        const completedIds = new Set<string>();

        for (const uploadedTrabajo of trabajosToUpload) {
          remoteTrabajoMap.set(
            uploadedTrabajo.id,
            normalizeRemoteTrabajo(uploadedTrabajo)
          );
          const liveItem = latestTrabajosNow.get(uploadedTrabajo.id);
          if (
            !liveItem ||
            liveItem.updated_at === snapshotTimestamps.get(uploadedTrabajo.id)
          ) {
            completedIds.add(uploadedTrabajo.id);
          } else {
            needsFollowUp = true;
          }
        }

        liveQueue.upsertedTrabajos = liveQueue.upsertedTrabajos.filter(
          (itemId) => !completedIds.has(itemId)
        );
        savePendingSyncQueue(liveQueue);
      }
    }

    const liveQueueAfterTrabajos = getPendingSyncQueue();
    const stillDirtyTrabajos = new Set(liveQueueAfterTrabajos.upsertedTrabajos);
    const deletedTrabajoIds = new Set(liveQueueAfterTrabajos.deletedTrabajos);
    const latestTrabajosList = getLatestState().trabajosFrecuentes;

    const mergedTrabajosMap = new Map<string, TrabajoFrecuente>();
    const remoteTitles = new Set<string>();

    for (const [trabajoId, remoteTrabajo] of remoteTrabajoMap.entries()) {
      if (!deletedTrabajoIds.has(trabajoId)) {
        mergedTrabajosMap.set(trabajoId, remoteTrabajo);
        remoteTitles.add(remoteTrabajo.titulo.trim().toUpperCase());
      }
    }

    for (const localTrabajo of latestTrabajosList) {
      if (deletedTrabajoIds.has(localTrabajo.id)) continue;
      if (stillDirtyTrabajos.has(localTrabajo.id)) {
        mergedTrabajosMap.set(localTrabajo.id, localTrabajo);
      } else if (
        isDefaultSeededTrabajoId(localTrabajo.id) &&
        !remoteTitles.has(localTrabajo.titulo.trim().toUpperCase())
      ) {
        mergedTrabajosMap.set(localTrabajo.id, localTrabajo);
      }
    }

    const resolvedTrabajos = Array.from(mergedTrabajosMap.values()).sort(
      (left, right) => right.usos - left.usos
    );

    // 7. Guardar IDs sincronizados para este usuario y persistir copias locales
    saveSyncedIdsForUser(userId, {
      clientes: Array.from(remoteClienteMap.keys()),
      documentos: Array.from(remoteDocMap.keys()),
      trabajos: Array.from(remoteTrabajoMap.keys())
    });

    await Promise.all([
      savePerfilLocal(resolvedPerfil),
      saveClientesLocal(resolvedClientes),
      saveDocumentosLocal(resolvedDocumentos),
      saveTrabajosLocal(resolvedTrabajos)
    ]);

    return {
      success: true,
      hasSession: true,
      needsFollowUp,
      perfil: resolvedPerfil,
      clientes: resolvedClientes,
      documentos: resolvedDocumentos,
      trabajosFrecuentes: resolvedTrabajos
    };
  } catch {
    return {
      success: false,
      hasSession: false,
      ...getLatestState()
    };
  }
}
