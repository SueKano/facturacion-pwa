import React, { useState } from 'react';
import { Search, Trash2, X } from 'lucide-react';
import { Cliente, TrabajoFrecuente } from '../types';
import {
  formatCurrencyES,
  normalizeSpanishPhone,
  normalizeSpanishTaxId,
  parseDecimalInput,
  validateSpanishPhone,
  validateSpanishTaxId
} from '../utils/formatters';
import { generateUUID } from '../lib/storage';

interface ClientsScreenProps {
  clientes: Cliente[];
  trabajosFrecuentes: TrabajoFrecuente[];
  onSaveCliente: (cliente: Cliente) => void;
  onRequestDeleteCliente: (cliente: Cliente) => void;
  onSaveTrabajoFrecuente: (trabajo: TrabajoFrecuente) => void;
  onRequestDeleteTrabajoFrecuente: (trabajo: TrabajoFrecuente) => void;
}

export const ClientsScreen: React.FC<ClientsScreenProps> = ({
  clientes,
  trabajosFrecuentes,
  onSaveCliente,
  onRequestDeleteCliente,
  onSaveTrabajoFrecuente,
  onRequestDeleteTrabajoFrecuente
}) => {
  const [activeSubTab, setActiveSubTab] = useState<'clientes' | 'trabajos'>('clientes');
  const [searchQuery, setSearchQuery] = useState('');
  const [editingCliente, setEditingCliente] = useState<Cliente | null>(null);
  const [isCreatingNew, setIsCreatingNew] = useState(false);

  const [showNewTrabajo, setShowNewTrabajo] = useState(false);
  const [tituloTrabajo, setTituloTrabajo] = useState('');
  const [descTrabajo, setDescTrabajo] = useState('');
  const [precioTrabajo, setPrecioTrabajo] = useState('');

  const startNewCliente = () => {
    const now = new Date().toISOString();
    setEditingCliente({
      id: generateUUID(),
      nombre: '',
      cif: '',
      direccion: '',
      codigo_postal: '',
      ciudad: 'Madrid',
      telefono: '',
      info_adicional: '',
      created_at: now,
      updated_at: now
    });
    setIsCreatingNew(true);
  };

  const startEditCliente = (cli: Cliente) => {
    setEditingCliente({ ...cli });
    setIsCreatingNew(false);
  };

  const duplicateMatch = editingCliente
    ? clientes.find((cliente) => {
        if (cliente.id === editingCliente.id) return false;
        const editName = editingCliente.nombre.trim().toLowerCase();
        const editCif = normalizeSpanishTaxId(editingCliente.cif);
        const sameName =
          editName.length > 0 && cliente.nombre.trim().toLowerCase() === editName;
        const sameCif =
          editCif.length >= 9 && normalizeSpanishTaxId(cliente.cif) === editCif;
        return sameName || sameCif;
      }) || null
    : null;

  const clientTaxIdWarning = editingCliente
    ? validateSpanishTaxId(editingCliente.cif).warning
    : null;
  const clientPhoneWarning = editingCliente
    ? validateSpanishPhone(editingCliente.telefono).warning
    : null;

  const handleSubmitCliente = (event: React.FormEvent) => {
    event.preventDefault();
    if (!editingCliente || !editingCliente.nombre.trim() || duplicateMatch) return;

    const updated: Cliente = {
      ...editingCliente,
      nombre: (editingCliente.nombre || '').trim(),
      cif: normalizeSpanishTaxId(editingCliente.cif || ''),
      direccion: (editingCliente.direccion || '').trim(),
      codigo_postal: (editingCliente.codigo_postal || '').trim(),
      ciudad: (editingCliente.ciudad || '').trim(),
      telefono: normalizeSpanishPhone(editingCliente.telefono || ''),
      info_adicional: (editingCliente.info_adicional || '').trim(),
      updated_at: new Date().toISOString()
    };

    onSaveCliente(updated);
    setEditingCliente(null);
    setIsCreatingNew(false);
  };

  const duplicateTrabajo = showNewTrabajo
    ? trabajosFrecuentes.find(
        (trabajo) =>
          tituloTrabajo.trim().length > 0 &&
          trabajo.titulo.trim().toUpperCase() === tituloTrabajo.trim().toUpperCase()
      ) || null
    : null;

  const handleAddTrabajoFrecuente = (event: React.FormEvent) => {
    event.preventDefault();
    if (!tituloTrabajo.trim() || duplicateTrabajo) return;

    const nuevo: TrabajoFrecuente = {
      id: generateUUID(),
      titulo: tituloTrabajo.trim().toUpperCase(),
      descripcion: descTrabajo.trim(),
      precio_orientativo: parseDecimalInput(precioTrabajo),
      usos: 1,
      updated_at: new Date().toISOString()
    };
    onSaveTrabajoFrecuente(nuevo);
    setTituloTrabajo('');
    setDescTrabajo('');
    setPrecioTrabajo('');
    setShowNewTrabajo(false);
  };

  const filteredClientes = clientes.filter((cliente) => {
    const query = searchQuery.toLowerCase().trim();
    if (!query) return true;
    return (
      cliente.nombre.toLowerCase().includes(query) ||
      cliente.cif.toLowerCase().includes(query) ||
      cliente.direccion.toLowerCase().includes(query) ||
      cliente.telefono.toLowerCase().includes(query)
    );
  });

  return (
    <main className="mx-auto max-w-4xl px-4 py-6 pb-24 space-y-5">
      {/* Selector superior */}
      <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-slate-200/70 p-1.5">
        <button
          type="button"
          onClick={() => setActiveSubTab('clientes')}
          className={`min-h-[52px] rounded-lg px-4 py-2.5 text-lg font-bold transition ${
            activeSubTab === 'clientes'
              ? 'bg-[#1B5E91] text-white shadow-xs'
              : 'text-slate-700 hover:bg-white/60'
          }`}
        >
          Clientes ({clientes.length})
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('trabajos')}
          className={`min-h-[52px] rounded-lg px-4 py-2.5 text-lg font-bold transition ${
            activeSubTab === 'trabajos'
              ? 'bg-[#1B5E91] text-white shadow-xs'
              : 'text-slate-700 hover:bg-white/60'
          }`}
        >
          Trabajos frecuentes ({trabajosFrecuentes.length})
        </button>
      </div>

      {activeSubTab === 'clientes' ? (
        <section className="space-y-5">
          {editingCliente ? (
            /* VISTA EXCLUSIVA DE CREACIÓN / EDICIÓN DE CLIENTE (sin buscador ni lista alrededor) */
            <form
              onSubmit={handleSubmitCliente}
              className="rounded-xl border border-slate-300 bg-white p-5 shadow-sm space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
                <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
                  {isCreatingNew
                    ? 'Nuevo Cliente o Comunidad'
                    : 'Editar Cliente o Comunidad'}
                </h1>
                <button
                  type="button"
                  onClick={() => setEditingCliente(null)}
                  className="flex min-h-[48px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-base font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <span>← Volver a la lista de clientes</span>
                </button>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-base font-semibold text-slate-700">
                    Nombre o Comunidad de Propietarios *
                  </label>
                  <input
                    type="text"
                    required
                    autoFocus
                    value={editingCliente.nombre}
                    onChange={(e) =>
                      setEditingCliente({ ...editingCliente, nombre: e.target.value })
                    }
                    placeholder="Comunidad de Propietarios C/ ..."
                    className="min-h-[50px] w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-lg font-semibold text-slate-900"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-base font-semibold text-slate-700">
                    CIF / NIF
                  </label>
                  <input
                    type="text"
                    value={editingCliente.cif}
                    onChange={(event) =>
                      setEditingCliente({ ...editingCliente, cif: event.target.value })
                    }
                    onBlur={() =>
                      setEditingCliente({
                        ...editingCliente,
                        cif: normalizeSpanishTaxId(editingCliente.cif)
                      })
                    }
                    placeholder="H-28119345"
                    className="min-h-[50px] w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-lg uppercase tabular-nums"
                  />
                  {clientTaxIdWarning && (
                    <p className="mt-1.5 rounded-md border border-amber-200 bg-amber-50 px-3 py-1.5 text-sm font-medium text-amber-900">
                      {clientTaxIdWarning}
                    </p>
                  )}
                </div>

                <div>
                  <label className="mb-1 block text-base font-semibold text-slate-700">
                    Teléfono
                  </label>
                  <input
                    type="tel"
                    value={editingCliente.telefono}
                    onChange={(event) =>
                      setEditingCliente({ ...editingCliente, telefono: event.target.value })
                    }
                    onBlur={() =>
                      setEditingCliente({
                        ...editingCliente,
                        telefono: normalizeSpanishPhone(editingCliente.telefono)
                      })
                    }
                    placeholder="600 000 000"
                    className="min-h-[50px] w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-lg tabular-nums"
                  />
                  {clientPhoneWarning && (
                    <p className="mt-1.5 rounded-md border border-amber-200 bg-amber-50 px-3 py-1.5 text-sm font-medium text-amber-900">
                      {clientPhoneWarning}
                    </p>
                  )}
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1 block text-base font-semibold text-slate-700">
                    Dirección (Calle y número)
                  </label>
                  <input
                    type="text"
                    value={editingCliente.direccion}
                    onChange={(e) =>
                      setEditingCliente({
                        ...editingCliente,
                        direccion: e.target.value
                      })
                    }
                    placeholder="C/ Alcalá Nº 312"
                    className="min-h-[50px] w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-lg"
                  />
                </div>

                <div className="grid grid-cols-2 gap-4 sm:col-span-2">
                  <div>
                    <label className="mb-1 block text-base font-semibold text-slate-700">
                      Código Postal
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={10}
                      value={editingCliente.codigo_postal}
                      onChange={(e) =>
                        setEditingCliente({
                          ...editingCliente,
                          codigo_postal: e.target.value
                        })
                      }
                      placeholder="28027"
                      className="min-h-[50px] w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-lg tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-base font-semibold text-slate-700">
                      Ciudad
                    </label>
                    <input
                      type="text"
                      value={editingCliente.ciudad}
                      onChange={(e) =>
                        setEditingCliente({
                          ...editingCliente,
                          ciudad: e.target.value
                        })
                      }
                      placeholder="Madrid"
                      className="min-h-[50px] w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-lg"
                    />
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1 block text-base font-semibold text-slate-700">
                    Información adicional
                  </label>
                  <input
                    type="text"
                    value={editingCliente.info_adicional || ''}
                    onChange={(e) =>
                      setEditingCliente({
                        ...editingCliente,
                        info_adicional: e.target.value
                      })
                    }
                    placeholder="Administrador, persona de contacto, portal, referencia..."
                    className="min-h-[50px] w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-lg"
                  />
                </div>
              </div>

              {duplicateMatch && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 space-y-2.5">
                  <p className="text-base font-semibold text-amber-950">
                    Ya existe un cliente en tu agenda con este nombre o CIF:{' '}
                    <strong>{duplicateMatch.nombre}</strong>
                  </p>
                  <button
                    type="button"
                    onClick={() => startEditCliente(duplicateMatch)}
                    className="min-h-[44px] rounded-lg border border-amber-400 bg-white px-4 py-1.5 text-base font-semibold text-amber-950 hover:bg-amber-100"
                  >
                    Abrir ficha de este cliente para editarlo
                  </button>
                </div>
              )}

              <div className="pt-2">
                <button
                  type="submit"
                  disabled={Boolean(duplicateMatch)}
                  className="min-h-[54px] w-full rounded-lg bg-[#1B5E91] px-5 py-3 text-lg font-bold text-white hover:bg-[#164d78] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Guardar Cliente
                </button>
              </div>
            </form>
          ) : (
            /* VISTA DE AGENDA Y BUSCADOR DE CLIENTES */
            <>
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                  <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
                    Agenda de Clientes y Comunidades
                  </h1>
                  <button
                    type="button"
                    onClick={startNewCliente}
                    className="min-h-[50px] rounded-lg bg-[#1B5E91] px-5 py-2.5 text-base font-bold text-white hover:bg-[#164d78]"
                  >
                    + Nuevo Cliente
                  </button>
                </div>

                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Buscar cliente guardado por nombre, calle, CIF o teléfono..."
                    className="min-h-[50px] w-full rounded-lg border border-slate-300 bg-[#F8FAFC] pl-11 pr-4 py-2.5 text-lg text-slate-900"
                  />
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white shadow-2xs divide-y divide-slate-200 overflow-hidden">
                {filteredClientes.length === 0 ? (
                  <p className="p-8 text-center text-lg text-slate-500">
                    No se encontraron clientes.
                  </p>
                ) : (
                  filteredClientes.map((cli) => (
                    <div
                      key={cli.id}
                      className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center sm:p-5"
                    >
                      <div className="space-y-1">
                        <h3 className="text-lg font-bold text-slate-900 sm:text-xl">
                          {cli.nombre}
                        </h3>
                        <p className="text-base text-slate-600 tabular-nums">
                          {[
                            cli.cif ? `CIF: ${cli.cif}` : '',
                            cli.telefono ? `Tel.: ${cli.telefono}` : '',
                            cli.direccion,
                            [cli.codigo_postal, cli.ciudad].filter(Boolean).join(' ')
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                        {cli.info_adicional?.trim() && (
                          <p className="text-sm text-slate-500">
                            {cli.info_adicional}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-2.5">
                        <button
                          type="button"
                          onClick={() => startEditCliente(cli)}
                          className="min-h-[48px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-base font-semibold text-slate-800 hover:bg-slate-50"
                        >
                          Editar
                        </button>

                        <button
                          type="button"
                          onClick={() => onRequestDeleteCliente(cli)}
                          className="flex min-h-[48px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-base font-semibold text-red-700 hover:bg-red-50"
                        >
                          <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>Borrar</span>
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </section>
      ) : (
        <section className="space-y-5">
          {showNewTrabajo ? (
            <form
              onSubmit={handleAddTrabajoFrecuente}
              className="rounded-xl border border-slate-300 bg-white p-5 shadow-sm space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
                <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
                  Nuevo trabajo frecuente
                </h1>
                <button
                  type="button"
                  onClick={() => setShowNewTrabajo(false)}
                  className="min-h-[48px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-base font-semibold text-slate-700 hover:bg-slate-50"
                >
                  ← Volver a trabajos frecuentes
                </button>
              </div>
              <div>
                <label className="mb-1 block text-base font-semibold text-slate-700">
                  Título del trabajo *
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={tituloTrabajo}
                  onChange={(e) => setTituloTrabajo(e.target.value)}
                  className="min-h-[50px] w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-lg font-bold uppercase"
                />
              </div>
              <div>
                <label className="mb-1 block text-base font-semibold text-slate-700">
                  Descripción
                </label>
                <textarea
                  rows={3}
                  value={descTrabajo}
                  onChange={(e) => setDescTrabajo(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 p-3.5 text-lg"
                />
              </div>
              <div>
                <label className="mb-1 block text-base font-semibold text-slate-700">
                  Precio (€) (opcional)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={precioTrabajo}
                  onChange={(e) => setPrecioTrabajo(e.target.value)}
                  className="min-h-[50px] w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-lg tabular-nums"
                />
              </div>
              {duplicateTrabajo && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 p-3.5 text-base font-semibold text-amber-950">
                  Ya existe un trabajo frecuente con este título en tu lista:{' '}
                  <strong>{duplicateTrabajo.titulo}</strong>
                </div>
              )}

              <div className="pt-1">
                <button
                  type="submit"
                  disabled={Boolean(duplicateTrabajo)}
                  className="min-h-[54px] w-full rounded-lg bg-[#1B5E91] px-5 py-3 text-lg font-bold text-white hover:bg-[#164d78] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Guardar trabajo frecuente
                </button>
              </div>
            </form>
          ) : (
            <>
              <div className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-2xs sm:flex-row sm:items-center">
                <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
                  Trabajos frecuentes
                </h1>
                <button
                  type="button"
                  onClick={() => setShowNewTrabajo(true)}
                  className="min-h-[50px] rounded-lg bg-[#1B5E91] px-5 py-2.5 text-base font-bold text-white hover:bg-[#164d78]"
                >
                  + Añadir trabajo frecuente
                </button>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white shadow-2xs divide-y divide-slate-200 overflow-hidden">
                {trabajosFrecuentes.map((t) => (
                  <div key={t.id} className="p-4 sm:p-5 space-y-2">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h3 className="text-base font-bold uppercase text-slate-900 sm:text-lg">
                        {t.titulo}
                      </h3>
                      {t.precio_orientativo > 0 && (
                        <span className="text-base font-bold text-[#1B5E91] tabular-nums">
                          {formatCurrencyES(t.precio_orientativo)}
                        </span>
                      )}
                    </div>
                    {t.descripcion && (
                      <p className="text-base text-slate-600 whitespace-pre-line">
                        {t.descripcion}
                      </p>
                    )}
                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        onClick={() => onRequestDeleteTrabajoFrecuente(t)}
                        className="min-h-[48px] rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-sm font-semibold text-red-700 hover:bg-red-50"
                      >
                        Quitar de la lista
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      )}
    </main>
  );
};
