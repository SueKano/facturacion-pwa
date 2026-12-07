import React, { useCallback, useEffect, useState } from 'react';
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
  saveClientesLocal,
  saveDocumentosLocal,
  savePendingSyncQueue,
  savePerfilLocal,
  saveTrabajosLocal,
  setLocalAuthSession
} from './lib/storage';
import { isSupabaseConfigured, supabase } from './lib/supabase';
import { syncWithSupabase } from './lib/sync';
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

  // Navegación
  const [screen, setScreen] = useState<AppScreen>('home');
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [docTab, setDocTab] = useState<'editar' | 'preview' | 'historial'>('editar');

  // Modal de confirmación obligatoria antes de borrar (Documento, Cliente o Partida)
  const [deleteModal, setDeleteModal] = useState<ConfirmDeleteRequest | null>(null);

  // 1. Inicializar almacenamiento local e inicio de sesión permanente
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
      setPerfil(checkedPerfil);
      setClientes(localData.clientes);
      setDocumentos(localData.documentos);
      setTrabajosFrecuentes(localData.trabajosFrecuentes);

      // Comprobar sesión persistente en Supabase o local
      const cachedLocalUser = getLocalAuthSession();
      if (cachedLocalUser) {
        setUserEmail(cachedLocalUser.email);
      }

      if (isSupabaseConfigured && supabase) {
        try {
          const {
            data: { session }
          } = await supabase.auth.getSession();
          if (session?.user?.email && mounted) {
            setUserEmail(session.user.email);
            setLocalAuthSession({
              email: session.user.email,
              name: session.user.user_metadata?.full_name || 'Usuario'
            });
          }
        } catch {
          // Modo offline silencioso
        }
      }

      if (mounted) {
        setReady(true);
      }
    }

    bootstrap();

    if (isSupabaseConfigured && supabase) {
      const {
        data: { subscription }
      } = supabase.auth.onAuthStateChange((_event, session) => {
        if (session?.user?.email) {
          setUserEmail(session.user.email);
          setLocalAuthSession({
            email: session.user.email,
            name: session.user.user_metadata?.full_name || 'Usuario'
          });
        }
      });
      return () => {
        mounted = false;
        subscription.unsubscribe();
      };
    }

    return () => {
      mounted = false;
    };
  }, []);

  // 2. Sincronización automática con Supabase al recuperar conexión
  const triggerCloudSync = useCallback(
    async (
      currentPerfil: PerfilEmpresa,
      currentClientes: Cliente[],
      currentDocumentos: Documento[],
      currentTrabajos: TrabajoFrecuente[]
    ) => {
      if (!navigator.onLine) {
        setSyncStatus('offline');
        return;
      }

      if (!isSupabaseConfigured || !supabase) {
        setSyncStatus('synced');
        return;
      }

      setSyncStatus('syncing');
      const result = await syncWithSupabase({
        perfil: currentPerfil,
        clientes: currentClientes,
        documentos: currentDocumentos,
        trabajosFrecuentes: currentTrabajos
      });

      if (result.success) {
        setPerfil(result.perfil);
        setClientes(result.clientes);
        setDocumentos(result.documentos);
        setTrabajosFrecuentes(result.trabajosFrecuentes);
      }
      setSyncStatus(navigator.onLine ? 'synced' : 'offline');
    },
    []
  );

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      setSyncStatus('synced');
      triggerCloudSync(perfil, clientes, documentos, trabajosFrecuentes);
    };
    const handleOffline = () => {
      setIsOnline(false);
      setSyncStatus('offline');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [perfil, clientes, documentos, trabajosFrecuentes, triggerCloudSync]);

  // 3. Inicio de sesión con Google (signInWithOAuth) con respaldo local persistente
  const handleGoogleLogin = async () => {
    if (isSupabaseConfigured && supabase && navigator.onLine) {
      try {
        const { error } = await supabase.auth.signInWithOAuth({
          provider: 'google',
          options: {
            redirectTo: window.location.origin,
            queryParams: {
              access_type: 'offline',
              prompt: 'consent'
            }
          }
        });
        if (!error) return;
      } catch {
        // Si aún no está activado OAuth o no hay red, entra con la cuenta preconfigurada de Instalvert
      }
    }

    // Sesión permanente local con la cuenta oficial de Instalvert
    const defaultSession = {
      email: perfil.email || 'modo-local@dispositivo',
      name: perfil.nombre_empresa || 'Mi Empresa'
    };
    setLocalAuthSession(defaultSession);
    setUserEmail(defaultSession.email);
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
    setPerfil(updatedPerfil);
    await savePerfilLocal(updatedPerfil);

    const syncQueue = getPendingSyncQueue();
    syncQueue.perfilDirty = true;
    savePendingSyncQueue(syncQueue);

    triggerCloudSync(updatedPerfil, clientes, documentos, trabajosFrecuentes);
  };

  // Helper compartido para guardar documento + contador actualizado y abrirlo en Editar
  const commitDocumentsAndProfile = async (
    nextDocs: Documento[],
    nextPerfil: PerfilEmpresa,
    upsertedDocIds: string[],
    openDocId: string
  ) => {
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

    triggerCloudSync(nextPerfil, clientes, nextDocs, trabajosFrecuentes);
  };

  // 5. Creación de Nuevo Presupuesto y Nueva Factura con autonumeración inteligente
  const createNewDocument = async (tipo: 'presupuesto' | 'factura') => {
    const { perfil: checkedPerfil } = ensureCurrentYearProfile(perfil);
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

    const nextDocs = [nuevoDoc, ...documentos];
    await commitDocumentsAndProfile(nextDocs, nextPerfil, [nuevoDoc.id], nuevoDoc.id);
  };

  // 6. Conversión Presupuesto -> Factura con 1 toque
  const handleConvertPresupuestoToFactura = async (presupuesto: Documento) => {
    const { perfil: checkedPerfil } = ensureCurrentYearProfile(perfil);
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
      ...documentos.map((doc) => (doc.id === presupuesto.id ? updatedPresupuesto : doc))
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
    const { perfil: checkedPerfil } = ensureCurrentYearProfile(perfil);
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

    const nextDocs = [copiaDoc, ...documentos];
    await commitDocumentsAndProfile(nextDocs, nextPerfil, [copiaDoc.id], copiaDoc.id);
  };

  // 7. Actualizar documento en tiempo real
  const handleUpdateDocumento = async (updatedDoc: Documento) => {
    const nextDocs = documentos.map((doc) =>
      doc.id === updatedDoc.id ? updatedDoc : doc
    );
    setDocumentos(nextDocs);
    await saveDocumentosLocal(nextDocs);

    const syncQueue = getPendingSyncQueue();
    if (!syncQueue.upsertedDocumentos.includes(updatedDoc.id)) {
      syncQueue.upsertedDocumentos.push(updatedDoc.id);
    }
    savePendingSyncQueue(syncQueue);
  };

  // 8. Guardar / Actualizar Cliente
  const handleSaveCliente = async (cliente: Cliente) => {
    const exists = clientes.some((item) => item.id === cliente.id);
    const nextClientes = exists
      ? clientes.map((item) => (item.id === cliente.id ? cliente : item))
      : [cliente, ...clientes];

    setClientes(nextClientes);
    await saveClientesLocal(nextClientes);

    const syncQueue = getPendingSyncQueue();
    if (!syncQueue.upsertedClientes.includes(cliente.id)) {
      syncQueue.upsertedClientes.push(cliente.id);
    }
    savePendingSyncQueue(syncQueue);

    triggerCloudSync(perfil, nextClientes, documentos, trabajosFrecuentes);
  };

  // 9. Guardar / Actualizar Trabajo Frecuente
  const handleRememberTrabajoFrecuente = async (partida: PartidaTrabajo) => {
    const cleanTitle = partida.titulo.trim().toUpperCase();
    if (cleanTitle.length < 4) return;

    const existing = trabajosFrecuentes.find(
      (trabajo) => trabajo.titulo.trim().toUpperCase() === cleanTitle
    );

    const now = new Date().toISOString();
    let nextTrabajos: TrabajoFrecuente[];
    let changedId: string;

    if (existing) {
      changedId = existing.id;
      const updatedItem: TrabajoFrecuente = {
        ...existing,
        descripcion: partida.descripcion.trim() || existing.descripcion,
        precio_orientativo:
          partida.precio_unitario > 0
            ? partida.precio_unitario
            : existing.precio_orientativo,
        usos: existing.usos + 1,
        updated_at: now
      };
      nextTrabajos = trabajosFrecuentes.map((trabajo) =>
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
      nextTrabajos = [nuevoTrabajo, ...trabajosFrecuentes];
    }

    setTrabajosFrecuentes(nextTrabajos);
    await saveTrabajosLocal(nextTrabajos);

    const syncQueue = getPendingSyncQueue();
    if (!syncQueue.upsertedTrabajos.includes(changedId)) {
      syncQueue.upsertedTrabajos.push(changedId);
    }
    savePendingSyncQueue(syncQueue);
  };

  const handleSaveManualTrabajoFrecuente = async (trabajo: TrabajoFrecuente) => {
    const next = [trabajo, ...trabajosFrecuentes];
    setTrabajosFrecuentes(next);
    await saveTrabajosLocal(next);

    const syncQueue = getPendingSyncQueue();
    syncQueue.upsertedTrabajos.push(trabajo.id);
    savePendingSyncQueue(syncQueue);

    triggerCloudSync(perfil, clientes, documentos, next);
  };

  const handleDeleteTrabajoFrecuente = async (id: string) => {
    const next = trabajosFrecuentes.filter((trabajo) => trabajo.id !== id);
    setTrabajosFrecuentes(next);
    await saveTrabajosLocal(next);

    const syncQueue = getPendingSyncQueue();
    syncQueue.deletedTrabajos.push(id);
    savePendingSyncQueue(syncQueue);

    triggerCloudSync(perfil, clientes, documentos, next);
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
        const nextDocs = documentos.filter((item) => item.id !== doc.id);
        setDocumentos(nextDocs);
        await saveDocumentosLocal(nextDocs);

        const syncQueue = getPendingSyncQueue();
        syncQueue.deletedDocumentos.push(doc.id);
        syncQueue.upsertedDocumentos = syncQueue.upsertedDocumentos.filter(
          (itemId) => itemId !== doc.id
        );
        savePendingSyncQueue(syncQueue);

        setDeleteModal(null);
        if (activeDocId === doc.id) {
          setActiveDocId(nextDocs.length > 0 ? nextDocs[0].id : null);
          setScreen('home');
        }
        triggerCloudSync(perfil, clientes, nextDocs, trabajosFrecuentes);
      }
    });
  };

  const requestDeleteCliente = (cliente: Cliente) => {
    setDeleteModal({
      targetType: 'cliente',
      subtitle: `${cliente.nombre}${cliente.cif ? ' (' + cliente.cif + ')' : ''}`,
      onConfirm: async () => {
        const nextClientes = clientes.filter((item) => item.id !== cliente.id);
        setClientes(nextClientes);
        await saveClientesLocal(nextClientes);

        const syncQueue = getPendingSyncQueue();
        syncQueue.deletedClientes.push(cliente.id);
        syncQueue.upsertedClientes = syncQueue.upsertedClientes.filter(
          (itemId) => itemId !== cliente.id
        );
        savePendingSyncQueue(syncQueue);

        setDeleteModal(null);
        triggerCloudSync(perfil, nextClientes, documentos, trabajosFrecuentes);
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
        onGoHome={() => setScreen('home')}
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
          onTabChange={setDocTab}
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
