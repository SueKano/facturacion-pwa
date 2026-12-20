import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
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
  hasPendingSyncItems,
  initOfflineStorage,
  isDefaultSeededTrabajoId,
  type LocalAuthSession,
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
  findSameNumberDocs,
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

// Espacio local único cuando la app funciona sin Supabase configurado
const LOCAL_MODE_USER_ID = 'local_default';

// Espera máxima a la nube antes de numerar un documento nuevo (con mala cobertura se sigue sin ella)
const NUMBERING_SYNC_TIMEOUT_MS = 4000;

const createEmptyState = (): SyncDataState => ({
  perfil: { ...DEFAULT_PERFIL_EMPRESA },
  clientes: [],
  documentos: [],
  trabajosFrecuentes: []
});

function toLocalAuthSession(user: User): LocalAuthSession {
  return {
    userId: user.id,
    email: user.email || '',
    name: user.user_metadata?.full_name || 'Usuario'
  };
}

export const App: React.FC = () => {
  const [ready, setReady] = useState(false);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [loginNotice, setLoginNotice] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(
    typeof navigator !== 'undefined' && navigator.onLine ? 'synced' : 'offline'
  );

  // Datos de la cuenta activa (cada cuenta tiene su propio almacenamiento en el dispositivo)
  const [perfil, setPerfil] = useState<PerfilEmpresa>(DEFAULT_PERFIL_EMPRESA);
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [documentos, setDocumentos] = useState<Documento[]>([]);
  const [trabajosFrecuentes, setTrabajosFrecuentes] = useState<TrabajoFrecuente[]>([]);

  // Referencia viva al último estado para sincronizar sin cierres obsoletos ni perder pulsaciones
  const stateRef = useRef<SyncDataState>(createEmptyState());
  // Cuenta cuyos datos están cargados en pantalla (null = ninguna, o cargando otra cuenta)
  const activeUserIdRef = useRef<string | null>(null);
  // Cambia en cada cambio de cuenta para descartar cargas que ya no corresponden
  const scopeGenerationRef = useRef(0);
  const scopeLoadRef = useRef<{
    userId: string;
    promise: Promise<boolean>;
  } | null>(null);
  const syncInFlightRef = useRef(false);
  // Sincronización en curso, para poder esperar a que termine (p. ej. antes de numerar)
  const syncPromiseRef = useRef<Promise<boolean> | null>(null);
  // Creación de un documento nuevo en curso (mientras se comprueba el siguiente número)
  const creatingDocumentRef = useRef(false);
  const [preparingNewDocument, setPreparingNewDocument] = useState(false);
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

    if (!activeUserIdRef.current) {
      return false;
    }

    if (syncInFlightRef.current) {
      // Ya hay una en marcha: dará otra vuelta al terminar. Quien espere, espera a esa.
      pendingFollowUpRef.current = true;
      return syncPromiseRef.current ?? true;
    }

    syncInFlightRef.current = true;
    const syncRun = (async (): Promise<boolean> => {
      setSyncStatus('syncing');
      let outcome: 'none' | 'ok' | 'error' = 'none';
      let lastErrorDetail: string | null = null;

      try {
        for (let attempt = 0; attempt < 3; attempt++) {
          // Siempre se sincroniza la cuenta activa en este momento
          const userId: string | null = activeUserIdRef.current;
          if (!userId) break;

          pendingFollowUpRef.current = false;

          // Si durante la petición se cierra sesión o se cambia de cuenta, esta sincronización
          // sigue viendo los últimos datos de SU cuenta, nunca la pantalla vacía ni otra cuenta.
          let lastStateOfUser = stateRef.current;
          const getStateOfUser = (): SyncDataState => {
            if (activeUserIdRef.current === userId) {
              lastStateOfUser = stateRef.current;
            }
            return lastStateOfUser;
          };

          const result = await syncWithSupabase(userId, getStateOfUser);

          // Si se cambió de cuenta durante la petición, este resultado no se aplica
          if (activeUserIdRef.current !== userId) {
            outcome = 'none';
            continue;
          }

          if (result.success) {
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
            outcome = result.hasWriteErrors ? 'error' : 'ok';
          } else {
            outcome = 'error';
          }
          lastErrorDetail = outcome === 'error' ? result.errorDetail ?? null : null;

          if (!pendingFollowUpRef.current && !result.needsFollowUp) {
            break;
          }
        }
      } finally {
        syncInFlightRef.current = false;
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          setSyncStatus('offline');
        } else {
          setSyncStatus(outcome === 'error' ? 'error' : 'synced');
        }
        // Motivo técnico solo en la consola: la pantalla mantiene el aviso sencillo
        if (outcome === 'error') {
          console.warn(
            '[sync] La nube rechazó la sincronización:',
            lastErrorDetail || 'Sin detalle del error'
          );
        }
      }

      return outcome === 'ok';
    })();
    syncPromiseRef.current = syncRun;
    return syncRun;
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

  // Vacía la memoria de la app (datos, pantalla abierta y modales) sin tocar lo guardado en el dispositivo
  const resetInMemoryState = useCallback(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    pendingFollowUpRef.current = false;

    const emptyState = createEmptyState();
    stateRef.current = emptyState;
    setPerfil(emptyState.perfil);
    setClientes(emptyState.clientes);
    setDocumentos(emptyState.documentos);
    setTrabajosFrecuentes(emptyState.trabajosFrecuentes);

    setScreen('home');
    setActiveDocId(null);
    setDocTab('editar');
    setDeleteModal(null);
  }, []);

  // Abre los datos guardados en este dispositivo SOLO para la cuenta indicada.
  // Si había otra cuenta cargada, se descarta de memoria antes de mostrar nada.
  const activateUserScope = useCallback(
    async (session: LocalAuthSession): Promise<boolean> => {
      if (activeUserIdRef.current === session.userId) {
        setUserEmail(session.email);
        return true;
      }

      const loadInFlight = scopeLoadRef.current;
      if (loadInFlight && loadInFlight.userId === session.userId) {
        return loadInFlight.promise;
      }

      const generation = ++scopeGenerationRef.current;
      activeUserIdRef.current = null;
      resetInMemoryState();

      const loadPromise = (async () => {
        const localData = await initOfflineStorage(session.userId);
        const { perfil: checkedPerfil, changed } = ensureCurrentYearProfile(
          localData.perfil
        );
        if (changed) {
          await savePerfilLocal(session.userId, checkedPerfil);
        }

        // Mientras se cargaba se cerró sesión o se entró con otra cuenta
        if (generation !== scopeGenerationRef.current) {
          return false;
        }

        stateRef.current = {
          perfil: checkedPerfil,
          clientes: localData.clientes,
          documentos: localData.documentos,
          trabajosFrecuentes: localData.trabajosFrecuentes
        };
        activeUserIdRef.current = session.userId;

        setPerfil(checkedPerfil);
        setClientes(localData.clientes);
        setDocumentos(localData.documentos);
        setTrabajosFrecuentes(localData.trabajosFrecuentes);
        setLoginNotice(null);
        setUserEmail(session.email);
        return true;
      })();

      scopeLoadRef.current = { userId: session.userId, promise: loadPromise };
      try {
        return await loadPromise;
      } finally {
        if (scopeLoadRef.current?.promise === loadPromise) {
          scopeLoadRef.current = null;
        }
      }
    },
    [resetInMemoryState]
  );

  // Cierra la cuenta en pantalla: nada de sus datos queda visible para la siguiente
  const deactivateUserScope = useCallback(() => {
    scopeGenerationRef.current += 1;
    scopeLoadRef.current = null;
    activeUserIdRef.current = null;
    resetInMemoryState();
    setUserEmail(null);
  }, [resetInMemoryState]);

  // 1. Comprobar la sesión de Google, abrir los datos de ESA cuenta y sincronizar
  useEffect(() => {
    let mounted = true;

    async function bootstrap() {
      const cachedLocalSession = getLocalAuthSession();
      let sessionToOpen: LocalAuthSession | null = null;
      let activeCloudSession = false;

      if (isSupabaseConfigured && supabase) {
        try {
          const {
            data: { session }
          } = await supabase.auth.getSession();
          if (session?.user?.email) {
            sessionToOpen = toLocalAuthSession(session.user);
            setLocalAuthSession(sessionToOpen);
            activeCloudSession = true;
          } else if (!navigator.onLine && cachedLocalSession) {
            // Sin cobertura: reabrir la última cuenta que no cerró sesión en este dispositivo
            sessionToOpen = cachedLocalSession;
          } else {
            setLocalAuthSession(null);
          }
        } catch {
          sessionToOpen = cachedLocalSession;
        }
      } else {
        sessionToOpen = cachedLocalSession;
      }

      if (!mounted) return;
      if (sessionToOpen) {
        await activateUserScope(sessionToOpen);
      }

      if (!mounted) return;
      setReady(true);

      if (activeCloudSession) {
        await runCloudSync();
      }
    }

    void bootstrap();

    if (isSupabaseConfigured && supabase) {
      const {
        data: { subscription }
      } = supabase.auth.onAuthStateChange((event, session) => {
        if (session?.user?.email) {
          const localSession = toLocalAuthSession(session.user);
          setLocalAuthSession(localSession);
          if (
            event === 'SIGNED_IN' ||
            event === 'TOKEN_REFRESHED' ||
            event === 'USER_UPDATED' ||
            event === 'INITIAL_SESSION'
          ) {
            void activateUserScope(localSession).then((activated) => {
              // La sincronización inicial ya la lanza bootstrap()
              if (activated && mounted && event !== 'INITIAL_SESSION') {
                void runCloudSync();
              }
            });
          }
        } else if (event === 'SIGNED_OUT') {
          setLocalAuthSession(null);
          deactivateUserScope();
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
  }, [runCloudSync, activateUserScope, deactivateUserScope]);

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
    setLoginNotice(null);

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
        // Se avisa abajo
      }
      setLoginNotice(
        'No se ha podido conectar con Google. Inténtalo de nuevo en unos segundos.'
      );
      return;
    }

    if (!isSupabaseConfigured) {
      // Sin nube configurada: un único espacio local en este dispositivo
      const localSession: LocalAuthSession = {
        userId: LOCAL_MODE_USER_ID,
        email: 'modo-local@dispositivo',
        name: 'Mi Empresa'
      };
      setLocalAuthSession(localSession);
      await activateUserScope(localSession);
      return;
    }

    // Sin internet solo se puede reabrir la última cuenta que no cerró sesión.
    // Entrar sin verificar en otra cuenta mezclaría datos.
    const cachedLocalSession = getLocalAuthSession();
    if (cachedLocalSession) {
      await activateUserScope(cachedLocalSession);
      return;
    }
    setLoginNotice(
      'Sin internet no se puede iniciar sesión. Conéctate y vuelve a pulsar el botón.'
    );
  };

  const handleLogout = async () => {
    // Intentar subir antes los cambios pendientes de esta cuenta.
    // Si no se puede, siguen guardados en su espacio del dispositivo y se subirán al volver a entrar.
    const userId = activeUserIdRef.current;
    if (
      userId &&
      navigator.onLine &&
      hasPendingSyncItems(getPendingSyncQueue(userId))
    ) {
      await runCloudSync();
    }

    deactivateUserScope();
    setLocalAuthSession(null);

    if (isSupabaseConfigured && supabase) {
      try {
        await supabase.auth.signOut();
      } catch {
        // Ignorar errores de red al cerrar sesión
      }
    }
  };

  // 4. Acciones de Perfil / Ajustes
  const handleSavePerfil = async (
    updatedPerfil: PerfilEmpresa,
    { countersEdited }: { countersEdited: boolean }
  ) => {
    const userId = activeUserIdRef.current;
    if (!userId) return;

    // Si no se tocaron los contadores, se conservan los actuales: pueden haber subido
    // mientras se editaba (por ejemplo, una factura creada en otro dispositivo)
    const currentPerfil = stateRef.current.perfil;
    const perfilToSave: PerfilEmpresa = countersEdited
      ? updatedPerfil
      : {
          ...updatedPerfil,
          proximo_num_factura: currentPerfil.proximo_num_factura,
          proximo_num_presupuesto: currentPerfil.proximo_num_presupuesto,
          anio_facturacion: currentPerfil.anio_facturacion
        };

    stateRef.current = { ...stateRef.current, perfil: perfilToSave };
    setPerfil(perfilToSave);
    await savePerfilLocal(userId, perfilToSave);

    const syncQueue = getPendingSyncQueue(userId);
    syncQueue.perfilDirty = true;
    if (countersEdited) {
      syncQueue.perfilCountersManual = true;
    }
    savePendingSyncQueue(userId, syncQueue);

    await runCloudSync();
  };

  // Helper compartido para guardar documento + contador actualizado y abrirlo en Editar
  const commitDocumentsAndProfile = async (
    nextDocs: Documento[],
    nextPerfil: PerfilEmpresa,
    upsertedDocIds: string[],
    openDocId: string
  ) => {
    const userId = activeUserIdRef.current;
    if (!userId) return;

    stateRef.current = {
      ...stateRef.current,
      perfil: nextPerfil,
      documentos: nextDocs
    };
    setPerfil(nextPerfil);
    setDocumentos(nextDocs);

    await Promise.all([
      savePerfilLocal(userId, nextPerfil),
      saveDocumentosLocal(userId, nextDocs)
    ]);

    const syncQueue = getPendingSyncQueue(userId);
    syncQueue.perfilDirty = true;
    for (const docId of upsertedDocIds) {
      if (!syncQueue.upsertedDocumentos.includes(docId)) {
        syncQueue.upsertedDocumentos.push(docId);
      }
    }
    savePendingSyncQueue(userId, syncQueue);

    setActiveDocId(openDocId);
    setDocTab('editar');
    setScreen('documento');

    void runCloudSync();
  };

  // Antes de dar un número nuevo, ponerse al día con la nube (si hay conexión) para no repetir
  // un número que ya haya usado otro dispositivo. Con mala cobertura no se espera más de la cuenta.
  const refreshBeforeNumbering = async () => {
    if (!isSupabaseConfigured || !supabase || !navigator.onLine) return;
    await Promise.race([
      runCloudSync(),
      new Promise((resolve) => setTimeout(resolve, NUMBERING_SYNC_TIMEOUT_MS))
    ]);
  };

  // Un solo documento nuevo a la vez: una doble pulsación mientras se comprueba el número no crea dos
  const withFreshNumbering = async (create: () => Promise<void>) => {
    if (creatingDocumentRef.current) return;
    creatingDocumentRef.current = true;
    setPreparingNewDocument(true);
    try {
      await refreshBeforeNumbering();
      await create();
    } finally {
      creatingDocumentRef.current = false;
      setPreparingNewDocument(false);
    }
  };

  // 5. Creación de Nuevo Presupuesto y Nueva Factura con autonumeración inteligente
  const createNewDocument = (tipo: 'presupuesto' | 'factura') =>
    withFreshNumbering(() => createNewDocumentNow(tipo));

  const createNewDocumentNow = async (tipo: 'presupuesto' | 'factura') => {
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
        telefono: '',
        info_adicional: ''
      },
      // Todo documento nuevo empieza ya con el Capítulo 01 y su primer trabajo
      partidas: [
        {
          id: generateUUID(),
          tipo: 'capitulo',
          titulo: '',
          descripcion: '',
          cantidad: 0,
          precio_unitario: 0,
          subtotal: 0
        },
        {
          id: generateUUID(),
          tipo: 'trabajo',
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
  const handleConvertPresupuestoToFactura = (presupuesto: Documento) =>
    withFreshNumbering(() => convertPresupuestoToFacturaNow(presupuesto));

  const convertPresupuestoToFacturaNow = async (presupuestoPulsado: Documento) => {
    // Versión más reciente tras sincronizar (puede haberse editado en otro dispositivo)
    const presupuesto =
      stateRef.current.documentos.find((doc) => doc.id === presupuestoPulsado.id) ??
      presupuestoPulsado;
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
  const handleDuplicateDocumento = (doc: Documento) =>
    withFreshNumbering(() => duplicateDocumentoNow(doc));

  const duplicateDocumentoNow = async (docPulsado: Documento) => {
    // Versión más reciente tras sincronizar (puede haberse editado en otro dispositivo)
    const doc =
      stateRef.current.documentos.find((item) => item.id === docPulsado.id) ??
      docPulsado;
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

  // 6c. Corregir un número repetido: el documento recibe el siguiente número libre y el contador avanza
  const handleAssignNextNumber = (doc: Documento) =>
    withFreshNumbering(() => assignNextNumberNow(doc));

  const assignNextNumberNow = async (docPulsado: Documento) => {
    const currentDocs = stateRef.current.documentos;
    const doc = currentDocs.find((item) => item.id === docPulsado.id);
    // Tras sincronizar puede que ya no esté repetido (corregido en el otro dispositivo)
    if (!doc || findSameNumberDocs(doc, currentDocs).length === 0) return;

    const { perfil: checkedPerfil } = ensureCurrentYearProfile(
      stateRef.current.perfil
    );
    const isFacturaDoc = doc.tipo === 'factura';
    const nuevoNumero = isFacturaDoc
      ? formatInvoiceNumber(
          checkedPerfil.proximo_num_factura,
          checkedPerfil.anio_facturacion
        )
      : formatQuoteNumber(checkedPerfil.proximo_num_presupuesto);

    const now = new Date().toISOString();
    const nextPerfil: PerfilEmpresa = {
      ...checkedPerfil,
      proximo_num_factura: isFacturaDoc
        ? checkedPerfil.proximo_num_factura + 1
        : checkedPerfil.proximo_num_factura,
      proximo_num_presupuesto: isFacturaDoc
        ? checkedPerfil.proximo_num_presupuesto
        : checkedPerfil.proximo_num_presupuesto + 1,
      updated_at: now
    };

    // También se actualiza la referencia en el presupuesto/factura enlazado
    const changedIds = [doc.id];
    const nextDocs = currentDocs.map((item) => {
      if (item.id === doc.id) {
        return { ...item, numero: nuevoNumero, updated_at: now };
      }
      if (isFacturaDoc && item.id === doc.presupuesto_origen_id) {
        changedIds.push(item.id);
        return { ...item, convertido_factura_numero: nuevoNumero, updated_at: now };
      }
      if (!isFacturaDoc && item.id === doc.convertido_factura_id) {
        changedIds.push(item.id);
        return { ...item, presupuesto_origen_numero: nuevoNumero, updated_at: now };
      }
      return item;
    });

    await commitDocumentsAndProfile(nextDocs, nextPerfil, changedIds, doc.id);
  };

  // 7. Actualizar documento en tiempo real con subida diferida automática a la nube
  const handleUpdateDocumento = async (updatedDoc: Documento) => {
    const userId = activeUserIdRef.current;
    if (!userId) return;

    const nextDocs = stateRef.current.documentos.map((doc) =>
      doc.id === updatedDoc.id ? updatedDoc : doc
    );
    stateRef.current = { ...stateRef.current, documentos: nextDocs };
    setDocumentos(nextDocs);
    await saveDocumentosLocal(userId, nextDocs);

    const syncQueue = getPendingSyncQueue(userId);
    if (!syncQueue.upsertedDocumentos.includes(updatedDoc.id)) {
      syncQueue.upsertedDocumentos.push(updatedDoc.id);
    }
    savePendingSyncQueue(userId, syncQueue);

    scheduleDebouncedCloudSync(1000);
  };

  // 8. Guardar / Actualizar Cliente
  const handleSaveCliente = async (cliente: Cliente) => {
    const userId = activeUserIdRef.current;
    if (!userId) return;

    const currentClientes = stateRef.current.clientes;
    const exists = currentClientes.some((item) => item.id === cliente.id);
    const nextClientes = exists
      ? currentClientes.map((item) => (item.id === cliente.id ? cliente : item))
      : [cliente, ...currentClientes];

    stateRef.current = { ...stateRef.current, clientes: nextClientes };
    setClientes(nextClientes);
    await saveClientesLocal(userId, nextClientes);

    const syncQueue = getPendingSyncQueue(userId);
    if (!syncQueue.upsertedClientes.includes(cliente.id)) {
      syncQueue.upsertedClientes.push(cliente.id);
    }
    savePendingSyncQueue(userId, syncQueue);

    void runCloudSync();
  };

  // 9. Guardar / Actualizar Trabajo Frecuente
  const handleRememberTrabajoFrecuente = async (partida: PartidaTrabajo) => {
    const userId = activeUserIdRef.current;
    if (!userId) return;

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
    await saveTrabajosLocal(userId, nextTrabajos);

    const syncQueue = getPendingSyncQueue(userId);
    if (!syncQueue.upsertedTrabajos.includes(changedId)) {
      syncQueue.upsertedTrabajos.push(changedId);
    }
    savePendingSyncQueue(userId, syncQueue);

    void runCloudSync();
  };

  const handleSaveManualTrabajoFrecuente = async (trabajo: TrabajoFrecuente) => {
    const userId = activeUserIdRef.current;
    if (!userId) return;

    const next = [trabajo, ...stateRef.current.trabajosFrecuentes];
    stateRef.current = { ...stateRef.current, trabajosFrecuentes: next };
    setTrabajosFrecuentes(next);
    await saveTrabajosLocal(userId, next);

    const syncQueue = getPendingSyncQueue(userId);
    if (!syncQueue.upsertedTrabajos.includes(trabajo.id)) {
      syncQueue.upsertedTrabajos.push(trabajo.id);
    }
    savePendingSyncQueue(userId, syncQueue);

    void runCloudSync();
  };

  const handleDeleteTrabajoFrecuente = async (id: string) => {
    const userId = activeUserIdRef.current;
    if (!userId) return;

    const next = stateRef.current.trabajosFrecuentes.filter(
      (trabajo) => trabajo.id !== id
    );
    stateRef.current = { ...stateRef.current, trabajosFrecuentes: next };
    setTrabajosFrecuentes(next);
    await saveTrabajosLocal(userId, next);

    const syncQueue = getPendingSyncQueue(userId);
    if (!isDefaultSeededTrabajoId(id) && !syncQueue.deletedTrabajos.includes(id)) {
      syncQueue.deletedTrabajos.push(id);
    }
    syncQueue.upsertedTrabajos = syncQueue.upsertedTrabajos.filter(
      (itemId) => itemId !== id
    );
    savePendingSyncQueue(userId, syncQueue);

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
        const userId = activeUserIdRef.current;
        if (!userId) {
          setDeleteModal(null);
          return;
        }

        const nextDocs = stateRef.current.documentos.filter(
          (item) => item.id !== doc.id
        );
        stateRef.current = { ...stateRef.current, documentos: nextDocs };
        setDocumentos(nextDocs);
        await saveDocumentosLocal(userId, nextDocs);

        const syncQueue = getPendingSyncQueue(userId);
        if (!syncQueue.deletedDocumentos.includes(doc.id)) {
          syncQueue.deletedDocumentos.push(doc.id);
        }
        syncQueue.upsertedDocumentos = syncQueue.upsertedDocumentos.filter(
          (itemId) => itemId !== doc.id
        );
        savePendingSyncQueue(userId, syncQueue);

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
        const userId = activeUserIdRef.current;
        if (!userId) {
          setDeleteModal(null);
          return;
        }

        const nextClientes = stateRef.current.clientes.filter(
          (item) => item.id !== cliente.id
        );
        stateRef.current = { ...stateRef.current, clientes: nextClientes };
        setClientes(nextClientes);
        await saveClientesLocal(userId, nextClientes);

        const syncQueue = getPendingSyncQueue(userId);
        if (!syncQueue.deletedClientes.includes(cliente.id)) {
          syncQueue.deletedClientes.push(cliente.id);
        }
        syncQueue.upsertedClientes = syncQueue.upsertedClientes.filter(
          (itemId) => itemId !== cliente.id
        );
        savePendingSyncQueue(userId, syncQueue);

        setDeleteModal(null);
        void runCloudSync();
      }
    });
  };

  const requestDeletePartida = (
    partida: PartidaTrabajo,
    label: string,
    onConfirmRun: () => void
  ) => {
    setDeleteModal({
      targetType: 'partida',
      subtitle: `${label}: ${partida.titulo?.trim() || 'Sin título'}`,
      onConfirm: () => {
        onConfirmRun();
        setDeleteModal(null);
      }
    });
  };

  const requestDeleteCapitulo = (
    codigoCapitulo: string,
    tituloCapitulo: string,
    trabajosCount: number,
    onConfirmRun: () => void
  ) => {
    const titlePart = tituloCapitulo.trim()
      ? ` — ${tituloCapitulo.trim().toUpperCase()}`
      : '';
    const trabajosPart =
      trabajosCount === 0
        ? 'Sin trabajos dentro'
        : trabajosCount === 1
          ? 'Se borrará también 1 trabajo incluido'
          : `Se borrarán también los ${trabajosCount} trabajos incluidos`;

    setDeleteModal({
      targetType: 'capitulo',
      subtitle: `CAPÍTULO ${codigoCapitulo}${titlePart} · ${trabajosPart}`,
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

  // Si no ha iniciado sesión aún, mostrar la pantalla limpia con el único botón grande de Google.
  // Sin el logo de ninguna cuenta: aquí todavía no se sabe quién va a entrar.
  if (!userEmail) {
    return (
      <LoginScreen
        onGoogleLogin={handleGoogleLogin}
        logoDataUrl={null}
        notice={loginNotice}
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
          preparingNewDocument={preparingNewDocument}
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
          onAssignNextNumber={handleAssignNextNumber}
          onSaveClienteFromDoc={handleSaveCliente}
          onRememberTrabajoFrecuente={handleRememberTrabajoFrecuente}
          onRequestDeleteTrabajoFrecuente={requestDeleteTrabajoFrecuente}
          onRequestDeleteDocumento={requestDeleteDocumento}
          onRequestDeletePartida={requestDeletePartida}
          onRequestDeleteCapitulo={requestDeleteCapitulo}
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
