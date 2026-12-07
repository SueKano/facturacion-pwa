import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Cliente,
  ConfirmDeleteRequest,
  Documento,
  PartidaTrabajo,
  PerfilEmpresa,
  SyncStatus,
  TrabajoFrecuente
} from './types';
import {
  DEFAULT_PERFIL_EMPRESA,
  generateUUID,
  getLocalAuthSession,
  getPendingSyncQueue,
  initOfflineStorage,
  isDefaultSeededTrabajoId,
  saveClientesLocal,
  saveDocumentosLocal,
  savePendingSyncQueue,
  savePerfilLocal,
  saveTrabajosLocal,
  setLocalAuthSession
} from './lib/storage';
import { isSupabaseConfigured, supabase } from './lib/supabase';
import { SyncDataState, syncWithSupabase } from './lib/sync';
import {
  ensureCurrentYearProfile,
  formatDateES,
  formatInvoiceNumber,
  formatQuoteNumber,
  getTodayISO
} from './utils/formatters';
import { TopStatusHeader } from './components/TopStatusHeader';
import { LoginScreen } from './components/LoginScreen';
import { HomeScreen } from './components/HomeScreen';
import { DocumentView } from './components/DocumentView';
import { ClientsScreen } from './components/ClientsScreen';
import { SettingsScreen } from './components/SettingsScreen';
import { ConfirmDeleteModal } from './components/ConfirmDeleteModal';

type AppScreen = 'home' | 'documento' | 'clientes' | 'ajustes';

export const App: React.FC = () => {
  const [ready, setReady] = useState(false);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(
    typeof navigator !== 'undefined' && navigator.onLine ? 'synced' : 'offline'
  );

  // Datos principales con soporte Offline-First
  const [perfil, setPerfil] = useState<PerfilEmpresa>(DEFAULT_PERFIL_EMPRESA);
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [documentos, setDocumentos] = useState<Documento[]>([]);
  const [trabajosFrecuentes, setTrabajosFrecuentes] = useState<TrabajoFrecuente[]>([]);

  // Referencia viva al último estado para sincronizar sin cierres obsoletos ni perder pulsaciones
  const stateRef = useRef<SyncDataState>({
    perfil: DEFAULT_PERFIL_EMPRESA,
    clientes: [],
    documentos: [],
    trabajosFrecuentes: []
  });
  const localBootstrappedRef = useRef(false);
  const syncInFlightRef = useRef(false);
  const pendingFollowUpRef = useRef(false);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    stateRef.current = {
      perfil,
      clientes,
      documentos,
      trabajosFrecuentes
    };
  }, [perfil, clientes, documentos, trabajosFrecuentes]);

  // Navegación
  const [screen, setScreen] = useState<AppScreen>('home');
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [docTab, setDocTab] = useState<'editar' | 'preview' | 'historial'>('editar');

  // Modal de confirmación obligatoria antes de borrar (Documento, Cliente o Partida)
  const [deleteModal, setDeleteModal] = useState<ConfirmDeleteRequest | null>(null);

  // Motor único de sincronización con control de concurrencia
  const runCloudSync = useCallback(async (): Promise<boolean> => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setSyncStatus('offline');
      return false;
    }

    if (!isSupabaseConfigured || !supabase) {
      setSyncStatus('synced');
      return true;
    }

    if (!localBootstrappedRef.current) {
      return false;
    }

    if (syncInFlightRef.current) {
      pendingFollowUpRef.current = true;
      return true;
    }

    syncInFlightRef.current = true;
    setSyncStatus('syncing');
    let overallSuccess = false;

    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        pendingFollowUpRef.current = false;
        const result = await syncWithSupabase(() => stateRef.current);

        if (result.success) {
          overallSuccess = true;
          stateRef.current = {
            perfil: result.perfil,
            clientes: result.clientes,
            documentos: result.documentos,
            trabajosFrecuentes: result.trabajosFrecuentes
          };
          setPerfil(result.perfil);
          setClientes(result.clientes);
          setDocumentos(result.documentos);
          setTrabajosFrecuentes(result.trabajosFrecuentes);
        }

        if (!pendingFollowUpRef.current && !result.needsFollowUp) {
          break;
        }
      }
    } finally {
      syncInFlightRef.current = false;
      setSyncStatus(
        typeof navigator === 'undefined' || navigator.onLine
          ? 'synced'
          : 'offline'
      );
    }

    return overallSuccess;
  }, []);

  const scheduleDebouncedCloudSync = useCallback(
    (delayMs = 1000) => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = setTimeout(() => {
        debounceTimerRef.current = null;
        void runCloudSync();
      }, delayMs);
    },
    [runCloudSync]
  );

  // 1. Inicializar almacenamiento local, sesión de Google y primera sincronización inmediata
  useEffect(() => {
    let mounted = true;

    async function bootstrap() {
      const localData = await initOfflineStorage();
      const { perfil: checkedPerfil, changed } = ensureCurrentYearProfile(
        localData.perfil
      );
      if (changed) {
        await savePerfilLocal(checkedPerfil);
      }

      if (!mounted) return;
      stateRef.current = {
        perfil: checkedPerfil,
        clientes: localData.clientes,
        documentos: localData.documentos,
        trabajosFrecuentes: localData.trabajosFrecuentes
      };
      localBootstrappedRef.current = true;

      setPerfil(checkedPerfil);
      setClientes(localData.clientes);
      setDocumentos(localData.documentos);
      setTrabajosFrecuentes(localData.trabajosFrecuentes);

      // Comprobar sesión persistente en Supabase (o respaldo offline si no hay cobertura)
      const cachedLocalUser = getLocalAuthSession();
      let activeCloudSession = false;

      if (isSupabaseConfigured && supabase) {
        try {
          const {
            data: { session }
          } = await supabase.auth.getSession();
          if (session?.user?.email && mounted) {
            activeCloudSession = true;
            setUserEmail(session.user.email);
            setLocalAuthSession({
              email: session.user.email,
              name: session.user.user_metadata?.full_name || 'Usuario'
            });
          } else if (mounted) {
            if (!navigator.onLine && cachedLocalUser) {
              setUserEmail(cachedLocalUser.email);
            } else {
              setLocalAuthSession(null);
              setUserEmail(null);
            }
          }
        } catch {
          if (cachedLocalUser && mounted) {
            setUserEmail(cachedLocalUser.email);
          }
        }
      } else if (cachedLocalUser && mounted) {
        setUserEmail(cachedLocalUser.email);
      }

      if (mounted) {
        setReady(true);
      }

      if (mounted && activeCloudSession) {
        await runCloudSync();
      }
    }

    void bootstrap();

    if (isSupabaseConfigured && supabase) {
      const {
        data: { subscription }
      } = supabase.auth.onAuthStateChange((event, session) => {
        if (session?.user?.email) {
          setUserEmail(session.user.email);
          setLocalAuthSession({
            email: session.user.email,
            name: session.user.user_metadata?.full_name || 'Usuario'
          });
          if (
            localBootstrappedRef.current &&
            (event === 'SIGNED_IN' ||
              event === 'TOKEN_REFRESHED' ||
              event === 'INITIAL_SESSION')
          ) {
            void runCloudSync();
          }
        }
      });
      return () => {
        mounted = false;
        if (debounceTimerRef.current) {
          clearTimeout(debounceTimerRef.current);
        }
        subscription.unsubscribe();
      };
    }

    return () => {
      mounted = false;
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, [runCloudSync]);

  // 2. Sincronización automática al recuperar conexión, volver a la pestaña o minimizar en el móvil
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      setSyncStatus('synced');
      void runCloudSync();
    };
    const handleOffline = () => {
      setIsOnline(false);
      setSyncStatus('offline');
    };
    const handleWindowFocus = () => {
      if (navigator.onLine) {
        void runCloudSync();
      }
    };
    const handleVisibilityChange = () => {
      if (!navigator.onLine) return;
      if (
        document.visibilityState === 'visible' ||
        debounceTimerRef.current !== null
      ) {
        void runCloudSync();
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('focus', handleWindowFocus);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('focus', handleWindowFocus);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [runCloudSync]);

  // 3. Inicio de sesión con Google (signInWithOAuth) con respaldo local cuando no hay conexión
  const handleGoogleLogin = async () => {
    if (isSupabaseConfigured && supabase && navigator.onLine) {
      try {
        const { error } = await supabase.auth.signInWithOAuth({
          provider: 'google',
          options: {
            redirectTo: window.location.origin,
            queryParams: {
              prompt: 'select_account'
            }
          }
        });
        if (!error) return;
      } catch {
        // Si aún no está activado OAuth o no hay red, entra en modo local
      }
    }

    if (!isSupabaseConfigured || !navigator.onLine) {
      const defaultSession = {
        email: perfil.email || 'modo-local@dispositivo',
        name: perfil.nombre_empresa || 'Mi Empresa'
      };
      setLocalAuthSession(defaultSession);
      setUserEmail(defaultSession.email);
    }
  };

  const handleLogout = async () => {
    if (isSupabaseConfigured && supabase) {
      try {
        await supabase.auth.signOut();
      } catch {
        // Ignorar errores de red al cerrar sesión
      }
    }
    setLocalAuthSession(null);
    setUserEmail(null);
    setScreen('home');
  };

  // 4. Acciones de Perfil / Ajustes
  const handleSavePerfil = async (updatedPerfil: PerfilEmpresa) => {
    stateRef.current = { ...stateRef.current, perfil: updatedPerfil };
    setPerfil(updatedPerfil);
    await savePerfilLocal(updatedPerfil);

    const syncQueue = getPendingSyncQueue();
    syncQueue.perfilDirty = true;
    savePendingSyncQueue(syncQueue);

    await runCloudSync();
  };

  // Helper compartido para guardar documento + contador actualizado y abrirlo en Editar
  const commitDocumentsAndProfile = async (
    nextDocs: Documento[],
    nextPerfil: PerfilEmpresa,
    upsertedDocIds: string[],
    openDocId: string
  ) => {
    stateRef.current = {
      ...stateRef.current,
      perfil: nextPerfil,
      documentos: nextDocs
    };
    setPerfil(nextPerfil);
    setDocumentos(nextDocs);

    await Promise.all([
      savePerfilLocal(nextPerfil),
      saveDocumentosLocal(nextDocs)
    ]);

    const syncQueue = getPendingSyncQueue();
    syncQueue.perfilDirty = true;
    for (const docId of upsertedDocIds) {
      if (!syncQueue.upsertedDocumentos.includes(docId)) {
        syncQueue.upsertedDocumentos.push(docId);
      }
    }
    savePendingSyncQueue(syncQueue);

    setActiveDocId(openDocId);
    setDocTab('editar');
    setScreen('documento');

    void runCloudSync();
  };

  // 5. Creación de Nuevo Presupuesto y Nueva Factura con autonumeración inteligente
  const createNewDocument = async (tipo: 'presupuesto' | 'factura') => {
    const { perfil: checkedPerfil } = ensureCurrentYearProfile(
      stateRef.current.perfil
    );
    const numero =
      tipo === 'factura'
        ? formatInvoiceNumber(
            checkedPerfil.proximo_num_factura,
            checkedPerfil.anio_facturacion
          )
        : formatQuoteNumber(checkedPerfil.proximo_num_presupuesto);

    const now = new Date().toISOString();
    const nuevoDoc: Documento = {
      id: generateUUID(),
      tipo,
      numero,
      referencia: '',
      fecha: getTodayISO(),
      ubicacion_obra: '',
      cliente_id: null,
      cliente_snapshot: {
        nombre: '',
        cif: '',
        direccion: '',
        codigo_postal: '',
        ciudad: 'Madrid',
        telefono: ''
      },
      partidas: [
        {
          id: generateUUID(),
          titulo: '',
          descripcion: '',
          cantidad: 1,
          precio_unitario: 0,
          subtotal: 0
        }
      ],
      iva_porcentaje: 10, // 10% (Comunidades / Rehabilitación) por defecto
      base_imponible: 0,
      iva_importe: 0,
      total: 0,
      notas:
        tipo === 'presupuesto'
          ? 'Validez del presupuesto: 30 días. Materiales y medios auxiliares incluidos.'
          : '',
      created_at: now,
      updated_at: now
    };

    // Incrementar contador correlativo automáticamente
    const nextPerfil: PerfilEmpresa = {
      ...checkedPerfil,
      proximo_num_factura:
        tipo === 'factura'
          ? checkedPerfil.proximo_num_factura + 1
          : checkedPerfil.proximo_num_factura,
      proximo_num_presupuesto:
        tipo === 'presupuesto'
          ? checkedPerfil.proximo_num_presupuesto + 1
          : checkedPerfil.proximo_num_presupuesto,
      updated_at: now
    };

    const nextDocs = [nuevoDoc, ...stateRef.current.documentos];
    await commitDocumentsAndProfile(nextDocs, nextPerfil, [nuevoDoc.id], nuevoDoc.id);
  };

  // 6. Conversión Presupuesto -> Factura con 1 toque
  const handleConvertPresupuestoToFactura = async (presupuesto: Documento) => {
    const { perfil: checkedPerfil } = ensureCurrentYearProfile(
      stateRef.current.perfil
    );
    const nextFacturaNumero = formatInvoiceNumber(
      checkedPerfil.proximo_num_factura,
      checkedPerfil.anio_facturacion
    );

    const now = new Date().toISOString();
    const referenciaPresupuestoTexto = `Trabajos realizados según Presupuesto ${
      presupuesto.numero
    } emitido el ${formatDateES(presupuesto.fecha)}.`;

    const nuevaFactura: Documento = {
      id: generateUUID(),
      tipo: 'factura',
      numero: nextFacturaNumero,
      referencia: presupuesto.referencia || `SEGÚN ${presupuesto.numero}`,
      fecha: getTodayISO(),
      ubicacion_obra: presupuesto.ubicacion_obra,
      cliente_id: presupuesto.cliente_id,
      cliente_snapshot: { ...presupuesto.cliente_snapshot },
      partidas: presupuesto.partidas.map((partida) => ({
        ...partida,
        id: generateUUID(),
        cantidad_input: undefined,
        precio_input: undefined,
        descuento_input: undefined
      })),
      iva_porcentaje: presupuesto.iva_porcentaje,
      base_imponible: presupuesto.base_imponible,
      iva_importe: presupuesto.iva_importe,
      total: presupuesto.total,
      notas: referenciaPresupuestoTexto,
      presupuesto_origen_id: presupuesto.id,
      presupuesto_origen_numero: presupuesto.numero,
      created_at: now,
      updated_at: now
    };

    const nextPerfil: PerfilEmpresa = {
      ...checkedPerfil,
      proximo_num_factura: checkedPerfil.proximo_num_factura + 1,
      updated_at: now
    };

    const updatedPresupuesto: Documento = {
      ...presupuesto,
      convertido_factura_id: nuevaFactura.id,
      convertido_factura_numero: nuevaFactura.numero,
      updated_at: now
    };

    const nextDocs = [
      nuevaFactura,
      ...stateRef.current.documentos.map((doc) =>
        doc.id === presupuesto.id ? updatedPresupuesto : doc
      )
    ];

    await commitDocumentsAndProfile(
      nextDocs,
      nextPerfil,
      [nuevaFactura.id, updatedPresupuesto.id],
      nuevaFactura.id
    );
  };

  // 6b. Duplicar cualquier presupuesto o factura con el siguiente número disponible
  const handleDuplicateDocumento = async (doc: Documento) => {
    const { perfil: checkedPerfil } = ensureCurrentYearProfile(
      stateRef.current.perfil
    );
    const nextNumero =
      doc.tipo === 'factura'
        ? formatInvoiceNumber(
            checkedPerfil.proximo_num_factura,
            checkedPerfil.anio_facturacion
          )
        : formatQuoteNumber(checkedPerfil.proximo_num_presupuesto);

    const now = new Date().toISOString();
    const copiaDoc: Documento = {
      ...doc,
      id: generateUUID(),
      numero: nextNumero,
      fecha: getTodayISO(),
      cliente_snapshot: { ...doc.cliente_snapshot },
      partidas: doc.partidas.map((partida) => ({
        ...partida,
        id: generateUUID(),
        cantidad_input: undefined,
        precio_input: undefined,
        descuento_input: undefined
      })),
      presupuesto_origen_id: null,
      presupuesto_origen_numero: null,
      convertido_factura_id: null,
      convertido_factura_numero: null,
      created_at: now,
      updated_at: now
    };

    const nextPerfil: PerfilEmpresa = {
      ...checkedPerfil,
      proximo_num_factura:
        doc.tipo === 'factura'
          ? checkedPerfil.proximo_num_factura + 1
          : checkedPerfil.proximo_num_factura,
      proximo_num_presupuesto:
        doc.tipo === 'presupuesto'
          ? checkedPerfil.proximo_num_presupuesto + 1
          : checkedPerfil.proximo_num_presupuesto,
      updated_at: now
    };

    const nextDocs = [copiaDoc, ...stateRef.current.documentos];
    await commitDocumentsAndProfile(nextDocs, nextPerfil, [copiaDoc.id], copiaDoc.id);
  };

  // 7. Actualizar documento en tiempo real con subida diferida automática a la nube
  const handleUpdateDocumento = async (updatedDoc: Documento) => {
    const nextDocs = stateRef.current.documentos.map((doc) =>
      doc.id === updatedDoc.id ? updatedDoc : doc
    );
    stateRef.current = { ...stateRef.current, documentos: nextDocs };
    setDocumentos(nextDocs);
    await saveDocumentosLocal(nextDocs);

    const syncQueue = getPendingSyncQueue();
    if (!syncQueue.upsertedDocumentos.includes(updatedDoc.id)) {
      syncQueue.upsertedDocumentos.push(updatedDoc.id);
    }
    savePendingSyncQueue(syncQueue);

    scheduleDebouncedCloudSync(1000);
  };

  // 8. Guardar / Actualizar Cliente
  const handleSaveCliente = async (cliente: Cliente) => {
    const currentClientes = stateRef.current.clientes;
    const exists = currentClientes.some((item) => item.id === cliente.id);
    const nextClientes = exists
      ? currentClientes.map((item) => (item.id === cliente.id ? cliente : item))
      : [cliente, ...currentClientes];

    stateRef.current = { ...stateRef.current, clientes: nextClientes };
    setClientes(nextClientes);
    await saveClientesLocal(nextClientes);

    const syncQueue = getPendingSyncQueue();
    if (!syncQueue.upsertedClientes.includes(cliente.id)) {
      syncQueue.upsertedClientes.push(cliente.id);
    }
    savePendingSyncQueue(syncQueue);

    void runCloudSync();
  };

  // 9. Guardar / Actualizar Trabajo Frecuente
  const handleRememberTrabajoFrecuente = async (partida: PartidaTrabajo) => {
    const cleanTitle = partida.titulo.trim().toUpperCase();
    if (cleanTitle.length < 4) return;

    const currentTrabajos = stateRef.current.trabajosFrecuentes;
    const existing = currentTrabajos.find(
      (trabajo) => trabajo.titulo.trim().toUpperCase() === cleanTitle
    );

    const now = new Date().toISOString();
    let nextTrabajos: TrabajoFrecuente[];
    let changedId: string;

    if (existing) {
      changedId = isDefaultSeededTrabajoId(existing.id)
        ? generateUUID()
        : existing.id;
      const updatedItem: TrabajoFrecuente = {
        ...existing,
        id: changedId,
        descripcion: partida.descripcion.trim() || existing.descripcion,
        precio_orientativo:
          partida.precio_unitario > 0
            ? partida.precio_unitario
            : existing.precio_orientativo,
        usos: existing.usos + 1,
        updated_at: now
      };
      nextTrabajos = currentTrabajos.map((trabajo) =>
        trabajo.id === existing.id ? updatedItem : trabajo
      );
    } else {
      const nuevoTrabajo: TrabajoFrecuente = {
        id: generateUUID(),
        titulo: cleanTitle,
        descripcion: partida.descripcion.trim(),
        precio_orientativo: partida.precio_unitario > 0 ? partida.precio_unitario : 0,
        usos: 1,
        updated_at: now
      };
      changedId = nuevoTrabajo.id;
      nextTrabajos = [nuevoTrabajo, ...currentTrabajos];
    }

    stateRef.current = {
      ...stateRef.current,
      trabajosFrecuentes: nextTrabajos
    };
    setTrabajosFrecuentes(nextTrabajos);
    await saveTrabajosLocal(nextTrabajos);

    const syncQueue = getPendingSyncQueue();
    if (!syncQueue.upsertedTrabajos.includes(changedId)) {
      syncQueue.upsertedTrabajos.push(changedId);
    }
    savePendingSyncQueue(syncQueue);

    void runCloudSync();
  };

  const handleSaveManualTrabajoFrecuente = async (trabajo: TrabajoFrecuente) => {
    const next = [trabajo, ...stateRef.current.trabajosFrecuentes];
    stateRef.current = { ...stateRef.current, trabajosFrecuentes: next };
    setTrabajosFrecuentes(next);
    await saveTrabajosLocal(next);

    const syncQueue = getPendingSyncQueue();
    if (!syncQueue.upsertedTrabajos.includes(trabajo.id)) {
      syncQueue.upsertedTrabajos.push(trabajo.id);
    }
    savePendingSyncQueue(syncQueue);

    void runCloudSync();
  };

  const handleDeleteTrabajoFrecuente = async (id: string) => {
    const next = stateRef.current.trabajosFrecuentes.filter(
      (trabajo) => trabajo.id !== id
    );
    stateRef.current = { ...stateRef.current, trabajosFrecuentes: next };
    setTrabajosFrecuentes(next);
    await saveTrabajosLocal(next);

    const syncQueue = getPendingSyncQueue();
    if (!isDefaultSeededTrabajoId(id) && !syncQueue.deletedTrabajos.includes(id)) {
      syncQueue.deletedTrabajos.push(id);
    }
    syncQueue.upsertedTrabajos = syncQueue.upsertedTrabajos.filter(
      (itemId) => itemId !== id
    );
    savePendingSyncQueue(syncQueue);

    void runCloudSync();
  };

  const requestDeleteTrabajoFrecuente = (trabajo: TrabajoFrecuente) => {
    setDeleteModal({
      targetType: 'trabajo_frecuente',
      subtitle: trabajo.titulo,
      onConfirm: async () => {
        await handleDeleteTrabajoFrecuente(trabajo.id);
        setDeleteModal(null);
      }
    });
  };

  // 10. Borrado seguro con modal obligatorio
  const requestDeleteDocumento = (doc: Documento) => {
    const tipoNombre = doc.tipo === 'factura' ? 'Factura' : 'Presupuesto';
    setDeleteModal({
      targetType: 'documento',
      subtitle: `${tipoNombre} ${doc.numero} — ${
        doc.cliente_snapshot.nombre || 'Sin cliente'
      }`,
      onConfirm: async () => {
        const nextDocs = stateRef.current.documentos.filter(
          (item) => item.id !== doc.id
        );
        stateRef.current = { ...stateRef.current, documentos: nextDocs };
        setDocumentos(nextDocs);
        await saveDocumentosLocal(nextDocs);

        const syncQueue = getPendingSyncQueue();
        if (!syncQueue.deletedDocumentos.includes(doc.id)) {
          syncQueue.deletedDocumentos.push(doc.id);
        }
        syncQueue.upsertedDocumentos = syncQueue.upsertedDocumentos.filter(
          (itemId) => itemId !== doc.id
        );
        savePendingSyncQueue(syncQueue);

        setDeleteModal(null);
        if (activeDocId === doc.id) {
          setActiveDocId(nextDocs.length > 0 ? nextDocs[0].id : null);
          setScreen('home');
        }
        void runCloudSync();
      }
    });
  };

  const requestDeleteCliente = (cliente: Cliente) => {
    setDeleteModal({
      targetType: 'cliente',
      subtitle: `${cliente.nombre}${cliente.cif ? ' (' + cliente.cif + ')' : ''}`,
      onConfirm: async () => {
        const nextClientes = stateRef.current.clientes.filter(
          (item) => item.id !== cliente.id
        );
        stateRef.current = { ...stateRef.current, clientes: nextClientes };
        setClientes(nextClientes);
        await saveClientesLocal(nextClientes);

        const syncQueue = getPendingSyncQueue();
        if (!syncQueue.deletedClientes.includes(cliente.id)) {
          syncQueue.deletedClientes.push(cliente.id);
        }
        syncQueue.upsertedClientes = syncQueue.upsertedClientes.filter(
          (itemId) => itemId !== cliente.id
        );
        savePendingSyncQueue(syncQueue);

        setDeleteModal(null);
        void runCloudSync();
      }
    });
  };

  const requestDeletePartida = (
    partida: PartidaTrabajo,
    index: number,
    onConfirmRun: () => void
  ) => {
    setDeleteModal({
      targetType: 'partida',
      subtitle: `Trabajo ${index + 1}: ${
        partida.titulo?.trim() || 'Sin título'
      }`,
      onConfirm: () => {
        onConfirmRun();
        setDeleteModal(null);
      }
    });
  };

  if (!ready) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] p-6 text-center">
        <p className="text-2xl font-black text-[#1B5E91]">
          Abriendo aplicación...
        </p>
      </div>
    );
  }

  // Si no ha iniciado sesión aún, mostrar la pantalla limpia con el único botón grande de Google
  if (!userEmail) {
    return (
      <LoginScreen
        onGoogleLogin={handleGoogleLogin}
        logoDataUrl={perfil.logo_data_url}
      />
    );
  }

  const currentDocumento = activeDocId
    ? documentos.find((doc) => doc.id === activeDocId) || null
    : null;

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900">
      {/* Cabecera siempre visible con indicador humano en español y botón a Inicio */}
      <TopStatusHeader
        syncStatus={syncStatus}
        isOnline={isOnline}
        showHomeButton={screen !== 'home'}
        onGoHome={() => {
          if (debounceTimerRef.current) {
            void runCloudSync();
          }
          setScreen('home');
        }}
        logoDataUrl={perfil.logo_data_url}
      />

      {/* Pantalla 1: INICIO */}
      {screen === 'home' && (
        <HomeScreen
          perfil={perfil}
          documentos={documentos}
          clientesCount={clientes.length}
          onNewPresupuesto={() => createNewDocument('presupuesto')}
          onNewFactura={() => createNewDocument('factura')}
          onOpenHistorial={() => {
            setActiveDocId(null);
            setDocTab('historial');
            setScreen('documento');
          }}
          onOpenClientes={() => setScreen('clientes')}
          onOpenAjustes={() => setScreen('ajustes')}
          onOpenDocumento={(doc, initialTab = 'editar') => {
            setActiveDocId(doc.id);
            setDocTab(initialTab);
            setScreen('documento');
          }}
        />
      )}

      {/* Pantalla 2: VISTA DE DOCUMENTO (Editar | Vista previa | Historial) o HISTORIAL GLOBAL */}
      {screen === 'documento' && (currentDocumento || docTab === 'historial') && (
        <DocumentView
          documento={currentDocumento}
          allDocumentos={documentos}
          perfil={perfil}
          clientes={clientes}
          trabajosFrecuentes={trabajosFrecuentes}
          activeTab={docTab}
          onTabChange={(nextTab) => {
            if (debounceTimerRef.current) {
              void runCloudSync();
            }
            setDocTab(nextTab);
          }}
          onUpdateDocumento={handleUpdateDocumento}
          onSelectOtherDocumento={(doc, tab = 'editar') => {
            setActiveDocId(doc.id);
            setDocTab(tab);
          }}
          onConvertPresupuestoToFactura={handleConvertPresupuestoToFactura}
          onDuplicateDocumento={handleDuplicateDocumento}
          onSaveClienteFromDoc={handleSaveCliente}
          onRememberTrabajoFrecuente={handleRememberTrabajoFrecuente}
          onRequestDeleteTrabajoFrecuente={requestDeleteTrabajoFrecuente}
          onRequestDeleteDocumento={requestDeleteDocumento}
          onRequestDeletePartida={requestDeletePartida}
        />
      )}

      {/* Pantalla 3: AGENDA DE CLIENTES Y TRABAJOS FRECUENTES */}
      {screen === 'clientes' && (
        <ClientsScreen
          clientes={clientes}
          trabajosFrecuentes={trabajosFrecuentes}
          onSaveCliente={handleSaveCliente}
          onRequestDeleteCliente={requestDeleteCliente}
          onSaveTrabajoFrecuente={handleSaveManualTrabajoFrecuente}
          onRequestDeleteTrabajoFrecuente={requestDeleteTrabajoFrecuente}
        />
      )}

      {/* Pantalla 4: AJUSTES DE EMPRESA "A PRUEBA DE ACCIDENTES" */}
      {screen === 'ajustes' && (
        <SettingsScreen
          perfil={perfil}
          onSavePerfil={handleSavePerfil}
          onLogout={handleLogout}
          userEmail={userEmail}
        />
      )}

      {/* MODAL GRANDE OBLIGATORIO DE CONFIRMACIÓN DE BORRADO */}
      <ConfirmDeleteModal
        isOpen={Boolean(deleteModal)}
        targetType={deleteModal?.targetType || 'documento'}
        subtitle={deleteModal?.subtitle}
        onCancel={() => setDeleteModal(null)}
        onConfirm={() => deleteModal?.onConfirm()}
      />
    </div>
  );
};

export default App;
