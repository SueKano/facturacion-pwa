import { supabase, isSupabaseConfigured } from './supabase';
import {
  getPendingSyncQueue,
  savePendingSyncQueue,
  savePerfilLocal,
  saveClientesLocal,
  saveDocumentosLocal,
  saveTrabajosLocal
} from './storage';
import {
  Cliente,
  Documento,
  PerfilEmpresa,
  TrabajoFrecuente
} from '../types';

function mergeRemoteAndLocal<ItemType extends { id: string }>(
  remoteItems: ItemType[],
  localItems: ItemType[]
): ItemType[] {
  const merged = new Map(remoteItems.map((item) => [item.id, item]));
  for (const localItem of localItems) {
    if (!merged.has(localItem.id)) {
      merged.set(localItem.id, localItem);
    }
  }
  return Array.from(merged.values());
}

/**
 * Sincroniza de forma silenciosa y segura los datos locales (IndexedDB/localStorage)
 * con Supabase PostgreSQL cuando hay conexión a Internet y sesión activa.
 * Nunca lanza errores técnicos ni códigos HTTP al usuario.
 */
export async function syncWithSupabase(currentState: {
  perfil: PerfilEmpresa;
  clientes: Cliente[];
  documentos: Documento[];
  trabajosFrecuentes: TrabajoFrecuente[];
}): Promise<{
  success: boolean;
  perfil: PerfilEmpresa;
  clientes: Cliente[];
  documentos: Documento[];
  trabajosFrecuentes: TrabajoFrecuente[];
}> {
  if (!isSupabaseConfigured || !supabase || !navigator.onLine) {
    return {
      success: false,
      ...currentState
    };
  }

  try {
    const {
      data: { session }
    } = await supabase.auth.getSession();

    if (!session?.user) {
      return {
        success: false,
        ...currentState
      };
    }

    const userId = session.user.id;
    const queue = getPendingSyncQueue();

    let nextPerfil = { ...currentState.perfil };
    let nextClientes = [...currentState.clientes];
    let nextDocumentos = [...currentState.documentos];
    let nextTrabajos = [...currentState.trabajosFrecuentes];

    // 1. Subir cambios pendientes de Perfil Empresa
    if (queue.perfilDirty) {
      const payload = {
        user_id: userId,
        nombre_empresa: nextPerfil.nombre_empresa,
        cif: nextPerfil.cif,
        direccion: nextPerfil.direccion,
        telefonos: nextPerfil.telefonos,
        email: nextPerfil.email,
        iban: nextPerfil.iban,
        clausula_garantia: nextPerfil.clausula_garantia,
        logo_data_url: nextPerfil.logo_data_url,
        proximo_num_factura: nextPerfil.proximo_num_factura,
        proximo_num_presupuesto: nextPerfil.proximo_num_presupuesto,
        anio_facturacion: nextPerfil.anio_facturacion
      };
      const { error } = await supabase
        .from('perfil_empresa')
        .upsert(payload, { onConflict: 'user_id' });
      if (!error) {
        queue.perfilDirty = false;
      }
    }

    // 2. Procesar borrados pendientes en Supabase
    if (queue.deletedClientes.length > 0) {
      const { error } = await supabase
        .from('clientes')
        .delete()
        .in('id', queue.deletedClientes)
        .eq('user_id', userId);
      if (!error) queue.deletedClientes = [];
    }

    if (queue.deletedDocumentos.length > 0) {
      const { error } = await supabase
        .from('documentos')
        .delete()
        .in('id', queue.deletedDocumentos)
        .eq('user_id', userId);
      if (!error) queue.deletedDocumentos = [];
    }

    if (queue.deletedTrabajos.length > 0) {
      const { error } = await supabase
        .from('trabajos_frecuentes')
        .delete()
        .in('id', queue.deletedTrabajos)
        .eq('user_id', userId);
      if (!error) queue.deletedTrabajos = [];
    }

    // 3. Subir clientes creados/modificados offline
    if (queue.upsertedClientes.length > 0) {
      const pendingClienteIds = new Set(queue.upsertedClientes);
      const toPush = nextClientes
        .filter((cliente) => pendingClienteIds.has(cliente.id))
        .map((cliente) => ({
          id: cliente.id,
          user_id: userId,
          nombre: cliente.nombre,
          cif: cliente.cif,
          direccion: cliente.direccion,
          codigo_postal: cliente.codigo_postal,
          ciudad: cliente.ciudad,
          telefono: cliente.telefono,
          updated_at: cliente.updated_at
        }));
      if (toPush.length > 0) {
        const { error } = await supabase.from('clientes').upsert(toPush);
        if (!error) queue.upsertedClientes = [];
      } else {
        queue.upsertedClientes = [];
      }
    }

    // 4. Subir documentos creados/modificados offline
    if (queue.upsertedDocumentos.length > 0) {
      const pendingDocIds = new Set(queue.upsertedDocumentos);
      const toPush = nextDocumentos
        .filter((doc) => pendingDocIds.has(doc.id))
        .map((doc) => ({
          id: doc.id,
          user_id: userId,
          tipo: doc.tipo,
          numero: doc.numero,
          referencia: doc.referencia,
          fecha: doc.fecha,
          ubicacion_obra: doc.ubicacion_obra,
          cliente_id: doc.cliente_id,
          cliente_snapshot: doc.cliente_snapshot,
          partidas: doc.partidas.map(
            ({ cantidad_input, precio_input, descuento_input, ...rest }) => rest
          ),
          iva_porcentaje: doc.iva_porcentaje,
          base_imponible: doc.base_imponible,
          iva_importe: doc.iva_importe,
          total: doc.total,
          notas: doc.notas,
          presupuesto_origen_id: doc.presupuesto_origen_id || null,
          presupuesto_origen_numero: doc.presupuesto_origen_numero || null,
          convertido_factura_id: doc.convertido_factura_id || null,
          convertido_factura_numero: doc.convertido_factura_numero || null,
          updated_at: doc.updated_at
        }));
      if (toPush.length > 0) {
        const { error } = await supabase.from('documentos').upsert(toPush);
        if (!error) queue.upsertedDocumentos = [];
      } else {
        queue.upsertedDocumentos = [];
      }
    }

    // 5. Subir trabajos frecuentes creados/modificados offline
    if (queue.upsertedTrabajos.length > 0) {
      const pendingTrabajoIds = new Set(queue.upsertedTrabajos);
      const toPush = nextTrabajos
        .filter((trabajo) => pendingTrabajoIds.has(trabajo.id))
        .map((trabajo) => ({
          id: trabajo.id,
          user_id: userId,
          titulo: trabajo.titulo,
          descripcion: trabajo.descripcion,
          precio_orientativo: trabajo.precio_orientativo,
          usos: trabajo.usos,
          updated_at: trabajo.updated_at
        }));
      if (toPush.length > 0) {
        const { error } = await supabase.from('trabajos_frecuentes').upsert(toPush);
        if (!error) queue.upsertedTrabajos = [];
      } else {
        queue.upsertedTrabajos = [];
      }
    }

    savePendingSyncQueue(queue);

    // 6. Descargar datos actualizados desde Supabase y fusionar
    const [perfilRes, clientesRes, docsRes, trabajosRes] = await Promise.all([
      supabase.from('perfil_empresa').select('*').eq('user_id', userId).maybeSingle(),
      supabase.from('clientes').select('*').eq('user_id', userId).order('nombre', { ascending: true }),
      supabase.from('documentos').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
      supabase.from('trabajos_frecuentes').select('*').eq('user_id', userId).order('usos', { ascending: false })
    ]);

    if (perfilRes.data && !queue.perfilDirty) {
      nextPerfil = { ...nextPerfil, ...perfilRes.data };
      await savePerfilLocal(nextPerfil);
    }

    if (clientesRes.data && clientesRes.data.length > 0) {
      nextClientes = mergeRemoteAndLocal(clientesRes.data as Cliente[], nextClientes);
      await saveClientesLocal(nextClientes);
    }

    if (docsRes.data && docsRes.data.length > 0) {
      nextDocumentos = mergeRemoteAndLocal(docsRes.data as Documento[], nextDocumentos);
      await saveDocumentosLocal(nextDocumentos);
    }

    if (trabajosRes.data && trabajosRes.data.length > 0) {
      nextTrabajos = mergeRemoteAndLocal(trabajosRes.data as TrabajoFrecuente[], nextTrabajos);
      await saveTrabajosLocal(nextTrabajos);
    }

    return {
      success: true,
      perfil: nextPerfil,
      clientes: nextClientes,
      documentos: nextDocumentos,
      trabajosFrecuentes: nextTrabajos
    };
  } catch {
    return {
      success: false,
      ...currentState
    };
  }
}
