import React, { useEffect, useState } from 'react';
import { Search, Trash2, X } from 'lucide-react';
import {
  Cliente,
  Documento,
  IvaPorcentaje,
  PartidaTrabajo,
  PerfilEmpresa,
  TrabajoFrecuente
} from '../types';
import {
  type BloquePartidas,
  type PartidaConMeta,
  calculateDocumentTotals,
  calculateLineSubtotal,
  findSameNumberDocs,
  formatCurrencyES,
  formatDateES,
  formatDiscountES,
  formatEditableDecimal,
  groupPartidasByCapitulo,
  hasAnyCapitulo,
  isCapituloPartida,
  normalizeSpanishPhone,
  normalizeSpanishTaxId,
  parseDecimalInput,
  parseDiscountInput,
  parseQuantityInput,
  round2,
  validateSpanishPhone,
  validateSpanishTaxId
} from '../utils/formatters';
import { generateUUID } from '../lib/storage';
import { A4DocumentPreview } from './A4DocumentPreview';

interface DocumentViewProps {
  documento: Documento | null;
  allDocumentos: Documento[];
  perfil: PerfilEmpresa;
  clientes: Cliente[];
  trabajosFrecuentes: TrabajoFrecuente[];
  activeTab: 'editar' | 'preview' | 'historial';
  onTabChange: (tab: 'editar' | 'preview' | 'historial') => void;
  onUpdateDocumento: (updated: Documento) => void;
  onSelectOtherDocumento: (doc: Documento, tab?: 'editar' | 'preview' | 'historial') => void;
  onConvertPresupuestoToFactura: (presupuesto: Documento) => void;
  onDuplicateDocumento: (doc: Documento) => void;
  onAssignNextNumber: (doc: Documento) => void;
  onSaveClienteFromDoc: (cliente: Cliente) => void;
  onRememberTrabajoFrecuente: (partida: PartidaTrabajo) => void;
  onRequestDeleteTrabajoFrecuente: (trabajo: TrabajoFrecuente) => void;
  onRequestDeleteDocumento: (doc: Documento) => void;
  onRequestDeletePartida: (
    partida: PartidaTrabajo,
    label: string,
    onConfirmRun: () => void
  ) => void;
  onRequestDeleteCapitulo: (
    codigoCapitulo: string,
    tituloCapitulo: string,
    trabajosCount: number,
    onConfirmRun: () => void
  ) => void;
}

export const DocumentView: React.FC<DocumentViewProps> = ({
  documento,
  allDocumentos,
  perfil,
  clientes,
  trabajosFrecuentes,
  activeTab,
  onTabChange,
  onUpdateDocumento,
  onSelectOtherDocumento,
  onConvertPresupuestoToFactura,
  onDuplicateDocumento,
  onAssignNextNumber,
  onSaveClienteFromDoc,
  onRememberTrabajoFrecuente,
  onRequestDeleteTrabajoFrecuente,
  onRequestDeleteDocumento,
  onRequestDeletePartida,
  onRequestDeleteCapitulo
}) => {
  const [showClientPicker, setShowClientPicker] = useState(false);
  const [clientSearch, setClientSearch] = useState('');
  const [clientSavedToast, setClientSavedToast] = useState<string | null>(null);
  const [savedFrequentPartidaId, setSavedFrequentPartidaId] = useState<string | null>(
    null
  );

  const [frequentPickerTargetIndex, setFrequentPickerTargetIndex] = useState<
    number | null
  >(null);
  const [frequentSearch, setFrequentSearch] = useState('');

  const [historyFilter, setHistoryFilter] = useState<
    'todos' | 'factura' | 'presupuesto'
  >('todos');
  const [historySearch, setHistorySearch] = useState('');

  // Bloquear el scroll del fondo mientras haya un modal abierto
  useEffect(() => {
    const hasModalOpen = showClientPicker || frequentPickerTargetIndex !== null;
    if (!hasModalOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [showClientPicker, frequentPickerTargetIndex]);

  const isFactura = documento?.tipo === 'factura';
  const sameNumberDocs = documento
    ? findSameNumberDocs(documento, allDocumentos)
    : [];
  // El número nuevo es del año en curso: una factura de otro año se corrige a mano
  const canAssignNextNumber =
    !isFactura ||
    Boolean(documento?.numero.trim().endsWith(`/${new Date().getFullYear()}`));

  const updateDocWithTotals = (
    partial: Partial<Documento>,
    newPartidas?: PartidaTrabajo[],
    newIva?: IvaPorcentaje
  ) => {
    if (!documento) return;
    const partidasToCalc = newPartidas ?? documento.partidas;
    const ivaToCalc = newIva ?? documento.iva_porcentaje;
    const { partidasActualizadas, base_imponible, iva_importe, total } =
      calculateDocumentTotals(partidasToCalc, ivaToCalc);

    const updated: Documento = {
      ...documento,
      ...partial,
      partidas: partidasActualizadas,
      iva_porcentaje: ivaToCalc,
      base_imponible,
      iva_importe,
      total,
      updated_at: new Date().toISOString()
    };

    onUpdateDocumento(updated);
  };

  const handleClientFieldChange = (
    field: keyof Documento['cliente_snapshot'],
    value: string
  ) => {
    if (!documento) return;
    const nextSnapshot = {
      ...documento.cliente_snapshot,
      [field]: value
    };

    const shouldAutoFillUbicacion =
      !documento.ubicacion_obra &&
      (field === 'direccion' || field === 'codigo_postal' || field === 'ciudad');

    updateDocWithTotals({
      cliente_snapshot: nextSnapshot,
      ...(shouldAutoFillUbicacion
        ? {
            ubicacion_obra: [
              nextSnapshot.direccion,
              [nextSnapshot.codigo_postal, nextSnapshot.ciudad]
                .filter(Boolean)
                .join(' ')
            ]
              .filter(Boolean)
              .join(', ')
          }
        : {})
    });
  };

  const handlePickSavedClient = (cli: Cliente) => {
    if (!documento) return;
    const fullUbicacion = [
      cli.direccion,
      [cli.codigo_postal, cli.ciudad].filter(Boolean).join(' ')
    ]
      .filter(Boolean)
      .join(', ');
    updateDocWithTotals({
      cliente_id: cli.id,
      cliente_snapshot: {
        nombre: cli.nombre,
        cif: cli.cif,
        direccion: cli.direccion,
        codigo_postal: cli.codigo_postal,
        ciudad: cli.ciudad,
        telefono: cli.telefono,
        info_adicional: cli.info_adicional || ''
      },
      ubicacion_obra: documento.ubicacion_obra || fullUbicacion
    });
    setShowClientPicker(false);
    setClientSearch('');
  };

  // Comprobar si el cliente actual del documento ya existe en la agenda y si tiene cambios respecto a ella
  const snap = documento?.cliente_snapshot ?? {
    nombre: '',
    cif: '',
    direccion: '',
    codigo_postal: '',
    ciudad: '',
    telefono: ''
  };
  const normalizedSnapName = snap.nombre.trim().toLowerCase();
  const normalizedSnapCif = normalizeSpanishTaxId(snap.cif);

  const matchedAgendaCliente = documento
    ? clientes.find((cliente) => cliente.id === documento.cliente_id) ||
      clientes.find((cliente) => {
        const sameName =
          normalizedSnapName.length > 0 &&
          cliente.nombre.trim().toLowerCase() === normalizedSnapName;
        const sameCif =
          normalizedSnapCif.length >= 9 &&
          normalizeSpanishTaxId(cliente.cif) === normalizedSnapCif;
        return sameName || sameCif;
      }) ||
      null
    : null;

  const docTaxIdWarning = documento
    ? validateSpanishTaxId(snap.cif, { requireForInvoice: isFactura }).warning
    : null;
  const docPhoneWarning = documento
    ? validateSpanishPhone(snap.telefono).warning
    : null;

  const hasChangesFromAgenda = matchedAgendaCliente
    ? (snap.nombre || '').trim() !== (matchedAgendaCliente.nombre || '').trim() ||
      normalizeSpanishTaxId(snap.cif || '') !==
        normalizeSpanishTaxId(matchedAgendaCliente.cif || '') ||
      (snap.direccion || '').trim() !==
        (matchedAgendaCliente.direccion || '').trim() ||
      (snap.codigo_postal || '').trim() !==
        (matchedAgendaCliente.codigo_postal || '').trim() ||
      (snap.ciudad || '').trim() !== (matchedAgendaCliente.ciudad || '').trim() ||
      normalizeSpanishPhone(snap.telefono || '') !==
        normalizeSpanishPhone(matchedAgendaCliente.telefono || '') ||
      (snap.info_adicional || '').trim() !==
        (matchedAgendaCliente.info_adicional || '').trim()
    : false;

  // Guardar o actualizar los datos actuales del cliente en la agenda reutilizable
  const handleSaveCurrentClientToAgenda = () => {
    if (!(snap.nombre || '').trim()) return;

    const now = new Date().toISOString();
    const existing = matchedAgendaCliente;

    const clientToSave: Cliente = {
      id: existing ? existing.id : generateUUID(),
      nombre: (snap.nombre || '').trim(),
      cif: normalizeSpanishTaxId(snap.cif || ''),
      direccion: (snap.direccion || '').trim(),
      codigo_postal: (snap.codigo_postal || '').trim(),
      ciudad: (snap.ciudad || '').trim(),
      telefono: normalizeSpanishPhone(snap.telefono || ''),
      info_adicional: (snap.info_adicional || '').trim(),
      created_at: existing ? existing.created_at : now,
      updated_at: now
    };

    onSaveClienteFromDoc(clientToSave);
    updateDocWithTotals({ cliente_id: clientToSave.id });
    setClientSavedToast(
      existing
        ? 'Datos del cliente actualizados en la agenda.'
        : 'Cliente guardado en la agenda.'
    );
    setTimeout(() => setClientSavedToast(null), 3000);
  };

  const handlePartidaTextChange = (
    index: number,
    field: 'titulo' | 'descripcion',
    value: string
  ) => {
    if (!documento) return;
    const next = documento.partidas.map((p, idx) =>
      idx === index ? { ...p, [field]: value } : p
    );
    updateDocWithTotals({}, next);
  };

  const handleSavePartidaAsFrequent = (partida: PartidaTrabajo) => {
    if (partida.titulo.trim().length < 3) return;
    onRememberTrabajoFrecuente(partida);
    setSavedFrequentPartidaId(partida.id);
    setTimeout(() => {
      setSavedFrequentPartidaId((prev) => (prev === partida.id ? null : prev));
    }, 3000);
  };

  const handlePartidaNumberChange = (
    index: number,
    field: 'cantidad' | 'precio_unitario' | 'descuento_porcentaje',
    rawInput: string
  ) => {
    if (!documento) return;

    const next = documento.partidas.map((partida, idx) => {
      if (idx !== index) return partida;

      if (field === 'cantidad') {
        const { cantidad, cantidad_texto } = parseQuantityInput(rawInput);
        return {
          ...partida,
          cantidad,
          cantidad_texto,
          cantidad_input: rawInput,
          subtotal: calculateLineSubtotal(
            cantidad,
            partida.precio_unitario,
            partida.descuento_porcentaje
          )
        };
      }

      if (field === 'descuento_porcentaje') {
        const { descuento_porcentaje, sanitizedInput } =
          parseDiscountInput(rawInput);
        return {
          ...partida,
          descuento_porcentaje,
          descuento_input: sanitizedInput,
          subtotal: calculateLineSubtotal(
            partida.cantidad,
            partida.precio_unitario,
            descuento_porcentaje
          )
        };
      }

      const precioUnitario = parseDecimalInput(rawInput);
      return {
        ...partida,
        precio_unitario: precioUnitario,
        precio_input: rawInput,
        subtotal: calculateLineSubtotal(
          partida.cantidad,
          precioUnitario,
          partida.descuento_porcentaje
        )
      };
    });

    updateDocWithTotals({}, next);
  };

  const handlePartidaNumberBlur = (
    index: number,
    field: 'cantidad' | 'precio_unitario' | 'descuento_porcentaje'
  ) => {
    if (!documento) return;
    const inputField =
      field === 'cantidad'
        ? 'cantidad_input'
        : field === 'descuento_porcentaje'
          ? 'descuento_input'
          : 'precio_input';
    const next = documento.partidas.map((partida, idx) => {
      if (idx !== index) return partida;
      return {
        ...partida,
        [inputField]: undefined
      };
    });
    updateDocWithTotals({}, next);
  };

  const createBlankPartida = (): PartidaTrabajo => ({
    id: generateUUID(),
    tipo: 'trabajo',
    titulo: '',
    descripcion: '',
    cantidad: 1,
    precio_unitario: 0,
    subtotal: 0
  });

  const createBlankCapitulo = (): PartidaTrabajo => ({
    id: generateUUID(),
    tipo: 'capitulo',
    titulo: '',
    descripcion: '',
    cantidad: 0,
    precio_unitario: 0,
    subtotal: 0
  });

  const handleAddBlankPartida = () => {
    if (!documento) return;
    const firstChapterIdx = documento.partidas.findIndex((p) =>
      isCapituloPartida(p)
    );
    const nueva = createBlankPartida();
    if (firstChapterIdx === -1) {
      updateDocWithTotals({}, [...documento.partidas, nueva]);
      return;
    }
    const next = [
      ...documento.partidas.slice(0, firstChapterIdx),
      nueva,
      ...documento.partidas.slice(firstChapterIdx)
    ];
    updateDocWithTotals({}, next);
  };

  const handleAddCapitulo = () => {
    if (!documento) return;
    const nuevoCapitulo = createBlankCapitulo();

    // Primer capítulo: los trabajos que ya había pasan a formar el Capítulo 01
    if (!hasAnyCapitulo(documento.partidas)) {
      updateDocWithTotals({}, [nuevoCapitulo, ...documento.partidas]);
      return;
    }

    updateDocWithTotals({}, [
      ...documento.partidas,
      nuevoCapitulo,
      createBlankPartida()
    ]);
  };

  const handleAddPartidaToCapitulo = (bloque: BloquePartidas) => {
    if (!documento || bloque.capituloFlatIndex === null) return;
    const insertIndex =
      bloque.trabajos.length > 0
        ? bloque.trabajos[bloque.trabajos.length - 1].flatIndex + 1
        : bloque.capituloFlatIndex + 1;
    const next = [
      ...documento.partidas.slice(0, insertIndex),
      createBlankPartida(),
      ...documento.partidas.slice(insertIndex)
    ];
    updateDocWithTotals({}, next);
  };

  const handlePickTrabajoFrecuente = (trabajo: TrabajoFrecuente) => {
    if (!documento || frequentPickerTargetIndex === null) return;
    const targetIdx = frequentPickerTargetIndex;
    const next = documento.partidas.map((partida, idx) => {
      if (idx !== targetIdx) return partida;
      const nuevoPrecio =
        trabajo.precio_orientativo > 0
          ? trabajo.precio_orientativo
          : partida.precio_unitario;
      return {
        ...partida,
        titulo: trabajo.titulo,
        descripcion: trabajo.descripcion,
        precio_unitario: nuevoPrecio,
        precio_input: undefined,
        subtotal: calculateLineSubtotal(
          partida.cantidad,
          nuevoPrecio,
          partida.descuento_porcentaje
        )
      };
    });
    updateDocWithTotals({}, next);
    setFrequentPickerTargetIndex(null);
    setFrequentSearch('');
  };

  // Un trabajo se mueve de uno en uno; en el borde de su capítulo pasa al capítulo de al lado
  const canMovePartida = (flatIndex: number, direction: 'up' | 'down'): boolean => {
    if (!documento) return false;
    const target = direction === 'up' ? flatIndex - 1 : flatIndex + 1;
    if (target < 0 || target >= documento.partidas.length) return false;
    // El primer trabajo del primer capítulo no se saca fuera de todos los capítulos
    if (direction === 'up' && target === 0 && isCapituloPartida(documento.partidas[0])) {
      return false;
    }
    return true;
  };

  const handleMovePartida = (flatIndex: number, direction: 'up' | 'down') => {
    if (!documento || !canMovePartida(flatIndex, direction)) return;
    const target = direction === 'up' ? flatIndex - 1 : flatIndex + 1;
    const next = [...documento.partidas];
    const temp = next[flatIndex];
    next[flatIndex] = next[target];
    next[target] = temp;
    updateDocWithTotals({}, next);
  };

  const bloquesPartidas = documento
    ? groupPartidasByCapitulo(documento.partidas)
    : [];
  const docHasCapitulos = bloquesPartidas.some((b) => b.capitulo !== null);
  const capitulosCount = bloquesPartidas.filter((b) => b.capitulo !== null).length;
  const trabajosCount = bloquesPartidas.reduce(
    (acc, b) => acc + b.trabajos.length,
    0
  );
  const firstCapituloBlockIndex = bloquesPartidas.findIndex(
    (b) => b.capitulo !== null
  );

  const handleMoveCapitulo = (blockIndex: number, direction: 'up' | 'down') => {
    if (!documento) return;
    const bloques = bloquesPartidas;
    const targetBlockIndex = direction === 'up' ? blockIndex - 1 : blockIndex + 1;
    if (targetBlockIndex < 0 || targetBlockIndex >= bloques.length) return;
    if (!bloques[blockIndex].capitulo || !bloques[targetBlockIndex].capitulo) return;

    const reorderedBlocks = [...bloques];
    const temp = reorderedBlocks[blockIndex];
    reorderedBlocks[blockIndex] = reorderedBlocks[targetBlockIndex];
    reorderedBlocks[targetBlockIndex] = temp;

    const flattened: PartidaTrabajo[] = [];
    for (const b of reorderedBlocks) {
      if (b.capitulo) flattened.push(b.capitulo);
      for (const item of b.trabajos) {
        flattened.push(item.partida);
      }
    }
    updateDocWithTotals({}, flattened);
  };

  const handleDeletePartidaClick = (
    partida: PartidaTrabajo,
    flatIndex: number,
    label: string
  ) => {
    if (!documento) return;
    onRequestDeletePartida(partida, label, () => {
      const remaining = documento.partidas.filter((_, idx) => idx !== flatIndex);
      const finalPartidas =
        remaining.length > 0 ? remaining : [createBlankPartida()];
      updateDocWithTotals({}, finalPartidas);
    });
  };

  const handleDeleteCapituloClick = (bloque: BloquePartidas) => {
    if (!documento || !bloque.capitulo || !bloque.codigoCapitulo) return;
    const idsToRemove = new Set<string>([
      bloque.capitulo.id,
      ...bloque.trabajos.map((item) => item.partida.id)
    ]);

    onRequestDeleteCapitulo(
      bloque.codigoCapitulo,
      bloque.capitulo.titulo,
      bloque.trabajos.length,
      () => {
        const remaining = documento.partidas.filter(
          (item) => !idsToRemove.has(item.id)
        );
        const finalPartidas =
          remaining.length > 0 ? remaining : [createBlankPartida()];
        updateDocWithTotals({}, finalPartidas);
      }
    );
  };

  const renderPartidaCard = (item: PartidaConMeta) => {
    const { partida, flatIndex, numeroEnGrupo, codigo } = item;
    // Dentro de un capítulo se identifica por su código (ej. "Trabajo 02.01")
    const trabajoLabel = `Trabajo ${codigo ?? numeroEnGrupo}`;
    const canMoveUp = canMovePartida(flatIndex, 'up');
    const canMoveDown = canMovePartida(flatIndex, 'down');

    const cantidadDisplay =
      partida.cantidad_input !== undefined
        ? partida.cantidad_input
        : partida.cantidad_texto ||
          formatEditableDecimal(partida.cantidad);

    const precioDisplay =
      partida.precio_input !== undefined
        ? partida.precio_input
        : formatEditableDecimal(partida.precio_unitario);

    const descuentoDisplay =
      partida.descuento_input !== undefined
        ? partida.descuento_input
        : formatEditableDecimal(partida.descuento_porcentaje ?? 0);

    const importeBrutoLinea = round2(
      partida.cantidad * partida.precio_unitario
    );
    const ahorroDescuentoLinea = round2(
      importeBrutoLinea - partida.subtotal
    );
    const tieneDescuentoLinea =
      (partida.descuento_porcentaje ?? 0) > 0;

    const cleanTitle = (partida.titulo || '').trim().toUpperCase();
    const matchedFrequent =
      cleanTitle.length >= 3
        ? trabajosFrecuentes.find(
            (t) => t.titulo.trim().toUpperCase() === cleanTitle
          ) || null
        : null;
    const hasFrequentTextChanges = matchedFrequent
      ? (partida.descripcion || '').trim() !==
        (matchedFrequent.descripcion || '').trim()
      : false;

    return (
      <div
        key={partida.id}
        className="rounded-xl border border-slate-300 bg-[#F8FAFC] p-4 space-y-3.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
          <span className="text-base font-bold text-slate-800 tabular-nums">
            {trabajoLabel}
          </span>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setFrequentPickerTargetIndex(flatIndex)}
              className="min-h-[48px] rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-base font-semibold text-[#1B5E91] hover:bg-slate-50"
            >
              Elegir de trabajos frecuentes
            </button>

            {(canMoveUp || canMoveDown) && (
              <>
                <button
                  type="button"
                  disabled={!canMoveUp}
                  onClick={() => handleMovePartida(flatIndex, 'up')}
                  className="min-h-[48px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-base font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  Subir ↑
                </button>

                <button
                  type="button"
                  disabled={!canMoveDown}
                  onClick={() => handleMovePartida(flatIndex, 'down')}
                  className="min-h-[48px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-base font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  Bajar ↓
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() =>
                handleDeletePartidaClick(partida, flatIndex, trabajoLabel)
              }
              className="min-h-[48px] rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-base font-semibold text-red-700 hover:bg-red-50"
            >
              Borrar trabajo
            </button>
          </div>
        </div>

        <div>
          <label className="mb-1 block text-base font-semibold text-slate-700">
            Título del trabajo
          </label>
          <input
            type="text"
            value={partida.titulo}
            onChange={(e) =>
              handlePartidaTextChange(flatIndex, 'titulo', e.target.value)
            }
            placeholder="PINTURA DE PAREDES ESCALERA"
            className="min-h-[50px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-lg font-bold uppercase text-slate-900"
          />
        </div>

        <div>
          <label className="mb-1 block text-base font-semibold text-slate-700">
            Descripción detallada
          </label>
          <textarea
            rows={3}
            value={partida.descripcion}
            onChange={(e) =>
              handlePartidaTextChange(
                flatIndex,
                'descripcion',
                e.target.value
              )
            }
            placeholder="Detalle de materiales, metros cuadrados o zonas..."
            className="w-full rounded-lg border border-slate-300 bg-white p-3.5 text-lg leading-relaxed text-slate-900"
          />
        </div>

        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div>
            <label className="mb-1 block text-base font-semibold text-slate-700">
              Cantidad
            </label>
            <input
              type="text"
              inputMode="text"
              autoComplete="off"
              spellCheck={false}
              value={cantidadDisplay}
              onChange={(event) =>
                handlePartidaNumberChange(
                  flatIndex,
                  'cantidad',
                  event.target.value
                )
              }
              onBlur={() =>
                handlePartidaNumberBlur(flatIndex, 'cantidad')
              }
              placeholder="Ej: 1, 1 UD, 14 m2"
              className="min-h-[50px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-lg font-bold text-slate-900 tabular-nums"
            />
          </div>

          <div>
            <label className="mb-1 block text-base font-semibold text-slate-700">
              Precio (€)
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={precioDisplay}
              onChange={(event) =>
                handlePartidaNumberChange(
                  flatIndex,
                  'precio_unitario',
                  event.target.value
                )
              }
              onBlur={() =>
                handlePartidaNumberBlur(flatIndex, 'precio_unitario')
              }
              placeholder="0,00"
              className="min-h-[50px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-lg font-bold text-slate-900 tabular-nums"
            />
          </div>

          <div>
            <label className="mb-1 block text-base font-semibold text-slate-700">
              Descuento (%)
            </label>
            <div className="relative">
              <input
                type="text"
                inputMode="decimal"
                value={descuentoDisplay}
                onChange={(event) =>
                  handlePartidaNumberChange(
                    flatIndex,
                    'descuento_porcentaje',
                    event.target.value
                  )
                }
                onBlur={() =>
                  handlePartidaNumberBlur(
                    flatIndex,
                    'descuento_porcentaje'
                  )
                }
                placeholder="0"
                className="min-h-[50px] w-full rounded-lg border border-slate-300 bg-white pl-3.5 pr-8 py-2.5 text-lg font-bold text-slate-900 tabular-nums"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-base font-bold text-slate-400"
              >
                %
              </span>
            </div>
          </div>

          {/* En el móvil va en su propia franja a todo el ancho para que el importe no se parta */}
          <div className="col-span-2 flex flex-col justify-center rounded-lg border border-slate-300 bg-white px-3.5 py-2 md:col-span-1">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Importe sin IVA
            </span>
            <span className="mt-0.5 whitespace-nowrap text-xl font-bold text-slate-900 tabular-nums md:whitespace-normal">
              {formatCurrencyES(partida.subtotal)}
            </span>
            {tieneDescuentoLinea && ahorroDescuentoLinea > 0 && (
              <span className="text-xs font-semibold text-emerald-700 tabular-nums">
                Dto. {formatDiscountES(partida.descuento_porcentaje)} (-
                {formatCurrencyES(ahorroDescuentoLinea)})
              </span>
            )}
          </div>
        </div>

        {/* Guardado / actualización explícita en Trabajos Frecuentes (sin comparar precio) */}
        {cleanTitle.length >= 3 &&
          (savedFrequentPartidaId === partida.id ? (
            <div className="pt-1">
              <span className="text-sm font-semibold text-emerald-800">
                {matchedFrequent
                  ? 'Trabajo frecuente actualizado.'
                  : 'Guardado en trabajos frecuentes.'}
              </span>
            </div>
          ) : !matchedFrequent ? (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => handleSavePartidaAsFrequent(partida)}
                className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Guardar en trabajos frecuentes
              </button>
            </div>
          ) : hasFrequentTextChanges ? (
            <div className="pt-1 space-y-1">
              <button
                type="button"
                onClick={() => handleSavePartidaAsFrequent(partida)}
                className="min-h-[44px] rounded-lg border border-[#1B5E91] bg-white px-3.5 py-1.5 text-sm font-semibold text-[#1B5E91] hover:bg-slate-50"
              >
                Actualizar este trabajo frecuente
              </button>
              <p className="text-xs text-slate-500">
                Si no lo pulsas, el cambio solo se aplicará a este documento.
              </p>
            </div>
          ) : null)}
      </div>
    );
  };

  const filteredClientes = clientes.filter((cliente) => {
    const query = clientSearch.toLowerCase().trim();
    if (!query) return true;
    return (
      cliente.nombre.toLowerCase().includes(query) ||
      cliente.direccion.toLowerCase().includes(query) ||
      cliente.cif.toLowerCase().includes(query)
    );
  });

  const filteredTrabajos = trabajosFrecuentes.filter((trabajo) => {
    const query = frequentSearch.toLowerCase().trim();
    if (!query) return true;
    return (
      trabajo.titulo.toLowerCase().includes(query) ||
      trabajo.descripcion.toLowerCase().includes(query)
    );
  });

  const filteredHistorial = allDocumentos.filter((doc) => {
    if (historyFilter !== 'todos' && doc.tipo !== historyFilter) return false;
    const query = historySearch.toLowerCase().trim();
    if (!query) return true;
    return (
      doc.numero.toLowerCase().includes(query) ||
      doc.cliente_snapshot.nombre.toLowerCase().includes(query) ||
      doc.ubicacion_obra.toLowerCase().includes(query) ||
      doc.referencia.toLowerCase().includes(query)
    );
  });

  const effectiveTab = documento ? activeTab : 'historial';

  return (
    <div className="mx-auto max-w-4xl px-4 py-5 pb-28">
      {/* Pestañas superiores: Editar | Vista previa (Historial solo desde Inicio) */}
      {documento && (
        <nav
          aria-label="Vista de documento"
          className="no-print mb-6 grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-slate-200/70 p-1.5"
        >
          {(
            [
              { id: 'editar', label: 'Editar' },
              { id: 'preview', label: 'Vista previa' }
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange(tab.id)}
              className={`min-h-[52px] rounded-lg px-3 py-2.5 text-lg font-bold transition ${
                effectiveTab === tab.id
                  ? 'bg-[#1B5E91] text-white shadow-xs'
                  : 'text-slate-700 hover:bg-white/60'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>
      )}

      {/* =====================================================================
          PESTAÑA 1: EDITAR DOCUMENTO
          ===================================================================== */}
      {effectiveTab === 'editar' && documento && (
        <div className="space-y-6">
          {/* Datos de cabecera del documento */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
              <div className="flex items-center gap-3">
                <span className="rounded-md bg-[#1B5E91] px-3 py-1 text-base font-bold uppercase tracking-wide text-white">
                  {isFactura ? 'Factura' : 'Presupuesto'}
                </span>
                <span className="text-2xl font-bold text-slate-900 tabular-nums">
                  {documento.numero}
                </span>
              </div>

              <div className="flex w-full flex-wrap items-center gap-2.5 sm:w-auto">
                {!isFactura && (
                  <button
                    type="button"
                    onClick={() => onConvertPresupuestoToFactura(documento)}
                    className="min-h-[48px] w-full rounded-lg border border-[#1B5E91] bg-white px-4 py-2 text-base font-bold text-[#1B5E91] hover:bg-slate-50 sm:w-auto"
                  >
                    Convertir en Factura
                  </button>
                )}

                <div className="flex w-full items-center gap-2.5 sm:w-auto">
                  <button
                    type="button"
                    onClick={() => onDuplicateDocumento(documento)}
                    className="min-h-[48px] flex-1 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-4 py-2 text-base font-semibold text-slate-800 hover:bg-slate-50 sm:flex-initial"
                  >
                    Duplicar
                  </button>

                  <button
                    type="button"
                    onClick={() => onRequestDeleteDocumento(documento)}
                    className="flex min-h-[48px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-4 py-2 text-base font-semibold text-red-700 hover:bg-red-50 sm:flex-initial"
                  >
                    <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Borrar</span>
                  </button>
                </div>
              </div>
            </div>

            {documento.presupuesto_origen_numero && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-base font-medium text-slate-700">
                Originada desde el Presupuesto{' '}
                <strong className="tabular-nums">
                  {documento.presupuesto_origen_numero}
                </strong>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-base font-semibold text-slate-700">
                  {isFactura ? 'N.º Factura' : 'N.º Presupuesto'}
                </label>
                <input
                  type="text"
                  value={documento.numero}
                  onChange={(e) => updateDocWithTotals({ numero: e.target.value })}
                  className="min-h-[50px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-lg font-bold text-slate-900 tabular-nums"
                />
              </div>

              <div>
                <label className="mb-1 block text-base font-semibold text-slate-700">
                  Fecha
                </label>
                <input
                  type="date"
                  value={documento.fecha}
                  onChange={(e) => updateDocWithTotals({ fecha: e.target.value })}
                  className="min-h-[50px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-lg font-semibold text-slate-900 tabular-nums"
                />
              </div>

              <div>
                <label className="mb-1 block text-base font-semibold text-slate-700">
                  Referencia (REF.)
                </label>
                <input
                  type="text"
                  value={documento.referencia}
                  onChange={(e) => updateDocWithTotals({ referencia: e.target.value })}
                  placeholder="Ej: FACHADA / PATIO"
                  className="min-h-[50px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-lg font-medium text-slate-900 uppercase"
                />
              </div>
            </div>

            {sameNumberDocs.length > 0 && (
              <div
                role="alert"
                className="rounded-lg border border-red-300 bg-red-50 p-4 space-y-3"
              >
                <p className="text-base font-semibold text-red-900">
                  Número repetido. También lo tiene:{' '}
                  {sameNumberDocs
                    .map(
                      (other) =>
                        `${other.cliente_snapshot.nombre || 'Sin cliente'} (${formatDateES(other.fecha)})`
                    )
                    .join(', ')}
                </p>
                {canAssignNextNumber ? (
                  <button
                    type="button"
                    onClick={() => onAssignNextNumber(documento)}
                    className="min-h-[48px] rounded-lg bg-red-700 px-4 py-2 text-base font-bold text-white hover:bg-red-800"
                  >
                    Darle el siguiente número libre
                  </button>
                ) : (
                  <p className="text-sm text-red-900">
                    Es de un año anterior: cambia el número a mano.
                  </p>
                )}
              </div>
            )}
          </section>

          {/* SECCIÓN CLIENTE / COMUNIDAD */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
            <div className="flex flex-col justify-between gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-center">
              <h2 className="text-xl font-bold text-slate-900">
                Cliente / Comunidad
              </h2>

              <button
                type="button"
                onClick={() => setShowClientPicker(true)}
                className="min-h-[50px] rounded-lg bg-[#1B5E91] px-5 py-2.5 text-base font-bold text-white hover:bg-[#164d78]"
              >
                Seleccionar Cliente Guardado
              </button>
            </div>

            {clientSavedToast && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-base font-semibold text-emerald-900">
                {clientSavedToast}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-base font-semibold text-slate-700">
                  Nombre o Comunidad de Propietarios
                </label>
                <input
                  type="text"
                  value={documento.cliente_snapshot.nombre}
                  onChange={(e) => handleClientFieldChange('nombre', e.target.value)}
                  placeholder="Comunidad de Propietarios C/ ..."
                  className="min-h-[50px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-lg font-semibold text-slate-900"
                />
              </div>

              <div>
                <label className="mb-1 block text-base font-semibold text-slate-700">
                  CIF / NIF {isFactura ? '(recomendado en factura)' : '(opcional)'}
                </label>
                <input
                  type="text"
                  value={documento.cliente_snapshot.cif}
                  onChange={(event) => handleClientFieldChange('cif', event.target.value)}
                  onBlur={() =>
                    handleClientFieldChange(
                      'cif',
                      normalizeSpanishTaxId(documento.cliente_snapshot.cif)
                    )
                  }
                  placeholder="H-28119345"
                  className={`min-h-[50px] w-full rounded-lg border bg-white px-3.5 py-2.5 text-lg font-medium text-slate-900 uppercase tabular-nums ${
                    docTaxIdWarning ? 'border-amber-400' : 'border-slate-300'
                  }`}
                />
                {docTaxIdWarning && (
                  <p className="mt-1.5 rounded-md border border-amber-200 bg-amber-50 px-3 py-1.5 text-sm font-medium text-amber-900">
                    {docTaxIdWarning}
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1 block text-base font-semibold text-slate-700">
                  Teléfono
                </label>
                <input
                  type="tel"
                  value={documento.cliente_snapshot.telefono}
                  onChange={(event) =>
                    handleClientFieldChange('telefono', event.target.value)
                  }
                  onBlur={() =>
                    handleClientFieldChange(
                      'telefono',
                      normalizeSpanishPhone(documento.cliente_snapshot.telefono)
                    )
                  }
                  placeholder="600 000 000"
                  className={`min-h-[50px] w-full rounded-lg border bg-white px-3.5 py-2.5 text-lg font-medium text-slate-900 tabular-nums ${
                    docPhoneWarning ? 'border-amber-400' : 'border-slate-300'
                  }`}
                />
                {docPhoneWarning && (
                  <p className="mt-1.5 rounded-md border border-amber-200 bg-amber-50 px-3 py-1.5 text-sm font-medium text-amber-900">
                    {docPhoneWarning}
                  </p>
                )}
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block text-base font-semibold text-slate-700">
                  Dirección fiscal
                </label>
                <input
                  type="text"
                  value={documento.cliente_snapshot.direccion}
                  onChange={(e) => handleClientFieldChange('direccion', e.target.value)}
                  placeholder="Calle y número"
                  className="min-h-[50px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-lg font-medium text-slate-900"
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
                    value={documento.cliente_snapshot.codigo_postal}
                    onChange={(e) =>
                      handleClientFieldChange('codigo_postal', e.target.value)
                    }
                    placeholder="28027"
                    className="min-h-[50px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-lg font-medium text-slate-900 tabular-nums"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-base font-semibold text-slate-700">
                    Ciudad
                  </label>
                  <input
                    type="text"
                    value={documento.cliente_snapshot.ciudad}
                    onChange={(e) => handleClientFieldChange('ciudad', e.target.value)}
                    placeholder="Madrid"
                    className="min-h-[50px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-lg font-medium text-slate-900"
                  />
                </div>
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block text-base font-semibold text-slate-700">
                  Ubicación de la obra
                </label>
                <input
                  type="text"
                  value={documento.ubicacion_obra}
                  onChange={(e) =>
                    updateDocWithTotals({ ubicacion_obra: e.target.value })
                  }
                  placeholder="Dirección donde se realizan los trabajos"
                  className="min-h-[50px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-lg font-medium text-slate-900"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block text-base font-semibold text-slate-700">
                  Información adicional del cliente
                </label>
                <input
                  type="text"
                  value={documento.cliente_snapshot.info_adicional || ''}
                  onChange={(e) =>
                    handleClientFieldChange('info_adicional', e.target.value)
                  }
                  placeholder="Administrador, persona de contacto, portal, referencia..."
                  className="min-h-[50px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-lg font-medium text-slate-900"
                />
              </div>
            </div>

            {snap.nombre.trim().length > 2 &&
              (!matchedAgendaCliente ? (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={handleSaveCurrentClientToAgenda}
                    className="min-h-[48px] rounded-lg border border-slate-300 bg-slate-50 px-4 py-2 text-base font-semibold text-slate-800 hover:bg-slate-100"
                  >
                    Guardar en mi agenda de clientes
                  </button>
                </div>
              ) : hasChangesFromAgenda ? (
                <div className="pt-1 space-y-1.5">
                  <button
                    type="button"
                    onClick={handleSaveCurrentClientToAgenda}
                    className="min-h-[48px] rounded-lg border border-[#1B5E91] bg-white px-4 py-2 text-base font-semibold text-[#1B5E91] hover:bg-slate-50"
                  >
                    Actualizar datos de este cliente en la agenda
                  </button>
                  <p className="text-sm text-slate-500">
                    Si no lo pulsas, el cambio solo se aplicará a este documento.
                  </p>
                </div>
              ) : null)}
          </section>

          {/* SECCIÓN TRABAJOS Y CAPÍTULOS */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-5">
            <div className="border-b border-slate-200 pb-3">
              <h2 className="text-xl font-bold text-slate-900">
                {isFactura ? 'Trabajos realizados' : 'Trabajos del presupuesto'}{' '}
                {docHasCapitulos
                  ? `(${capitulosCount} ${
                      capitulosCount === 1 ? 'capítulo' : 'capítulos'
                    } · ${trabajosCount} ${
                      trabajosCount === 1 ? 'trabajo' : 'trabajos'
                    })`
                  : `(${trabajosCount})`}
              </h2>
            </div>

            <div className="space-y-5">
              {bloquesPartidas.map((bloque, blockIndex) => {
                // Trabajos sueltos (sin capítulo)
                if (!bloque.capitulo || bloque.capituloFlatIndex === null) {
                  return (
                    <div key="sin-capitulo" className="space-y-4">
                      {bloque.trabajos.map((item) => renderPartidaCard(item))}
                      {docHasCapitulos && (
                        <button
                          type="button"
                          onClick={handleAddBlankPartida}
                          className="min-h-[48px] w-full rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-base font-semibold text-slate-800 hover:bg-slate-50"
                        >
                          + Añadir trabajo suelto
                        </button>
                      )}
                    </div>
                  );
                }

                const cap = bloque.capitulo;
                const capFlatIndex = bloque.capituloFlatIndex;
                const codigoCap = bloque.codigoCapitulo ?? '01';
                const canMoveUp =
                  capitulosCount > 1 && blockIndex > firstCapituloBlockIndex;
                const canMoveDown =
                  capitulosCount > 1 && blockIndex < bloquesPartidas.length - 1;
                const tituloMayus = cap.titulo.trim().toUpperCase();

                return (
                  <div
                    key={cap.id}
                    className="rounded-xl border-2 border-[#1B5E91]/35 bg-slate-50/70 p-4 space-y-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300/80 pb-3">
                      <span className="rounded-md bg-[#1B5E91] px-3 py-1 text-base font-bold uppercase tracking-wide text-white tabular-nums">
                        Capítulo {codigoCap}
                      </span>

                      <div className="flex flex-wrap items-center gap-2">
                        {capitulosCount > 1 && (
                          <>
                            <button
                              type="button"
                              disabled={!canMoveUp}
                              onClick={() =>
                                handleMoveCapitulo(blockIndex, 'up')
                              }
                              className="min-h-[46px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-base font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                            >
                              Subir ↑
                            </button>

                            <button
                              type="button"
                              disabled={!canMoveDown}
                              onClick={() =>
                                handleMoveCapitulo(blockIndex, 'down')
                              }
                              className="min-h-[46px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-base font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                            >
                              Bajar ↓
                            </button>
                          </>
                        )}

                        <button
                          type="button"
                          onClick={() => handleDeleteCapituloClick(bloque)}
                          className="min-h-[46px] rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-base font-semibold text-red-700 hover:bg-red-50"
                        >
                          Borrar capítulo
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-base font-semibold text-slate-700">
                        Nombre del capítulo
                      </label>
                      <input
                        type="text"
                        value={cap.titulo}
                        onChange={(e) =>
                          handlePartidaTextChange(
                            capFlatIndex,
                            'titulo',
                            e.target.value
                          )
                        }
                        placeholder="Ej: MEDIOS AUXILIARES, FACHADA, PINTURA..."
                        className="min-h-[50px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-lg font-bold uppercase text-slate-900"
                      />
                    </div>

                    {bloque.trabajos.length === 0 ? (
                      <p className="rounded-lg border border-dashed border-slate-300 bg-white px-4 py-4 text-center text-base text-slate-500">
                        Este capítulo no tiene trabajos todavía. Pulsa el botón de abajo para añadir uno. Mientras esté vacío no saldrá en el PDF.
                      </p>
                    ) : (
                      <div className="space-y-4">
                        {bloque.trabajos.map((item) => renderPartidaCard(item))}
                      </div>
                    )}

                    <div className="space-y-3 pt-1">
                      <button
                        type="button"
                        onClick={() => handleAddPartidaToCapitulo(bloque)}
                        className="min-h-[52px] w-full rounded-lg border-2 border-[#1B5E91] bg-white px-4 py-2.5 text-base font-bold text-[#1B5E91] hover:bg-blue-50/50"
                      >
                        + Añadir trabajo al Capítulo {codigoCap}
                      </button>

                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-300 bg-white px-4 py-3 tabular-nums">
                        <span className="text-base font-bold uppercase text-slate-800">
                          Total Capítulo {codigoCap}
                          {tituloMayus ? ` ${tituloMayus}` : ''}
                        </span>
                        <span className="text-lg font-bold text-[#1B5E91]">
                          {formatCurrencyES(bloque.subtotal)}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {docHasCapitulos ? (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={handleAddCapitulo}
                  className="min-h-[54px] w-full rounded-lg bg-[#1B5E91] px-5 py-3 text-lg font-bold text-white hover:bg-[#164d78]"
                >
                  + Añadir capítulo {String(capitulosCount + 1).padStart(2, '0')}
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={handleAddBlankPartida}
                  className="min-h-[54px] w-full rounded-lg bg-[#1B5E91] px-5 py-3 text-lg font-bold text-white hover:bg-[#164d78]"
                >
                  + Añadir otro trabajo
                </button>
                <button
                  type="button"
                  onClick={handleAddCapitulo}
                  className="min-h-[54px] w-full rounded-lg border-2 border-[#1B5E91] bg-white px-5 py-3 text-lg font-bold text-[#1B5E91] hover:bg-blue-50/50"
                >
                  + Añadir capítulo 01
                </button>
              </div>
            )}
          </section>

          {/* SECCIÓN IVA Y OBSERVACIONES */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
            <h2 className="text-xl font-bold text-slate-900">IVA y Notas</h2>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {[
                {
                  value: 10 as IvaPorcentaje,
                  title: '10% IVA',
                  subtitle: 'Comunidades / Rehabilitación'
                },
                {
                  value: 21 as IvaPorcentaje,
                  title: '21% IVA',
                  subtitle: 'General'
                },
                {
                  value: 0 as IvaPorcentaje,
                  title: '0% IVA',
                  subtitle: 'Exento'
                }
              ].map((option) => {
                const selected = documento.iva_porcentaje === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => updateDocWithTotals({}, undefined, option.value)}
                    className={`flex min-h-[68px] flex-col items-center justify-center rounded-lg border p-3.5 text-center transition ${
                      selected
                        ? 'border-[#1B5E91] bg-[#1B5E91] text-white'
                        : 'border-slate-300 bg-white text-slate-900 hover:bg-slate-50'
                    }`}
                  >
                    <span className="text-xl font-bold tabular-nums">
                      {option.title}
                    </span>
                    <span
                      className={`text-sm font-medium ${
                        selected ? 'text-blue-100' : 'text-slate-500'
                      }`}
                    >
                      {option.subtitle}
                    </span>
                  </button>
                );
              })}
            </div>

            <div>
              <label className="mb-1 block text-base font-semibold text-slate-700">
                Observaciones al pie (opcional)
              </label>
              <textarea
                rows={3}
                value={documento.notas}
                onChange={(e) => updateDocWithTotals({ notas: e.target.value })}
                placeholder="Validez del presupuesto, forma de pago, referencias..."
                className="w-full rounded-lg border border-slate-300 bg-white p-3.5 text-lg text-slate-900"
              />
            </div>
          </section>

          {/* RESUMEN DE IMPORTES */}
          <section className="rounded-xl border border-slate-300 bg-white p-5 shadow-2xs space-y-4">
            <div className="space-y-2.5 text-lg">
              <div className="flex items-center justify-between text-slate-700">
                <span>Importe sin IVA</span>
                <span className="font-semibold text-slate-900 tabular-nums">
                  {formatCurrencyES(documento.base_imponible)}
                </span>
              </div>

              <div className="flex items-center justify-between text-slate-700">
                <span>IVA ({documento.iva_porcentaje}%)</span>
                <span className="font-semibold text-slate-900 tabular-nums">
                  {formatCurrencyES(documento.iva_importe)}
                </span>
              </div>

              <div className="flex items-center justify-between border-t border-slate-200 pt-3 text-xl font-bold text-slate-900 sm:text-2xl">
                <span>Total (IVA incluido)</span>
                <span className="text-[#1B5E91] tabular-nums">
                  {formatCurrencyES(documento.total)}
                </span>
              </div>
            </div>
          </section>

          {/* Barra inferior fija de resumen */}
          <div className="no-print fixed bottom-0 left-0 right-0 z-30 border-t border-slate-300 bg-white/95 px-4 py-3 shadow-lg backdrop-blur-xs">
            <div className="mx-auto flex max-w-4xl items-center justify-center sm:justify-between gap-3">
              <div className="flex flex-wrap items-baseline justify-center gap-x-4 gap-y-0.5 tabular-nums">
                <span className="text-sm text-slate-600 sm:text-base">
                  Sin IVA: <strong className="text-slate-900">{formatCurrencyES(documento.base_imponible)}</strong>
                </span>
                <span className="text-sm text-slate-600 sm:text-base">
                  IVA {documento.iva_porcentaje}%:{' '}
                  <strong className="text-slate-900">{formatCurrencyES(documento.iva_importe)}</strong>
                </span>
                <span className="text-lg font-bold text-[#1B5E91] sm:text-xl">
                  Total: {formatCurrencyES(documento.total)}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          PESTAÑA 2: VISTA PREVIA A4
          ===================================================================== */}
      {effectiveTab === 'preview' && documento && (
        <A4DocumentPreview
          documento={documento}
          perfil={perfil}
        />
      )}

      {/* =====================================================================
          PESTAÑA 3: HISTORIAL
          ===================================================================== */}
      {effectiveTab === 'historial' && (
        <div className="space-y-5">
          <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs space-y-4 sm:p-5">
            <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
              Historial de documentos
            </h1>

            {/* Cada botón toma el ancho de su texto; si no caben, bajan de línea en vez de desbordarse */}
            <div className="flex flex-wrap gap-2">
              {[
                { id: 'todos' as const, label: 'Todos' },
                { id: 'factura' as const, label: 'Facturas' },
                { id: 'presupuesto' as const, label: 'Presupuestos' }
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setHistoryFilter(tab.id)}
                  className={`min-h-[48px] flex-auto whitespace-nowrap rounded-lg border px-2 py-2 text-base font-semibold transition sm:px-3 ${
                    historyFilter === tab.id
                      ? 'border-[#1B5E91] bg-[#1B5E91] text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Buscar por número, comunidad o dirección..."
                className="min-h-[50px] w-full rounded-lg border border-slate-300 bg-[#F8FAFC] pl-11 pr-4 py-2.5 text-lg text-slate-900"
              />
            </div>
          </section>

          <div className="rounded-xl border border-slate-200 bg-white shadow-2xs divide-y divide-slate-200 overflow-hidden">
            {filteredHistorial.length === 0 ? (
              <p className="p-8 text-center text-lg font-medium text-slate-500">
                No se encontraron documentos.
              </p>
            ) : (
              filteredHistorial.map((item) => {
                const itemIsFactura = item.tipo === 'factura';
                const isCurrent = Boolean(documento && item.id === documento.id);

                return (
                  <div
                    key={item.id}
                    className={`p-4 sm:p-5 ${
                      isCurrent ? 'bg-blue-50/30' : 'hover:bg-slate-50/60'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        {/* Número y fecha nunca se parten: si no caben juntos, la fecha baja entera */}
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                          <span
                            className={`inline-block whitespace-nowrap rounded-md px-2.5 py-0.5 text-sm font-bold uppercase tabular-nums ${
                              itemIsFactura
                                ? 'bg-[#1B5E91]/10 text-[#1B5E91]'
                                : 'bg-slate-200 text-slate-800'
                            }`}
                          >
                            {itemIsFactura ? 'Factura' : 'Presupuesto'} {item.numero}
                          </span>
                          <span className="whitespace-nowrap text-base text-slate-500 tabular-nums">
                            {formatDateES(item.fecha)}
                          </span>
                        </div>

                        <h3 className="text-lg font-bold text-slate-900 sm:text-xl">
                          {item.cliente_snapshot.nombre || 'Cliente sin nombre'}
                        </h3>

                        {item.ubicacion_obra && (
                          <p className="text-base text-slate-600">
                            {item.ubicacion_obra}
                          </p>
                        )}
                      </div>

                      <div className="w-full text-left tabular-nums sm:w-auto sm:text-right">
                        <span className="block text-xl font-bold text-slate-900 sm:text-2xl">
                          {formatCurrencyES(item.total)}
                        </span>
                        <span className="text-sm text-slate-500">
                          IVA {item.iva_porcentaje}%
                        </span>
                      </div>
                    </div>

                    {/* Editar / Ver PDF / Borrar en una fila; convertir en factura se hace desde Editar */}
                    <div className="mt-4 flex flex-wrap gap-2 sm:gap-2.5">
                      <button
                        type="button"
                        onClick={() => onSelectOtherDocumento(item, 'editar')}
                        className="min-h-[48px] flex-auto whitespace-nowrap rounded-lg bg-[#1B5E91] px-2 py-2 text-base font-semibold text-white hover:bg-[#164d78] sm:flex-1 sm:px-4"
                      >
                        Editar
                      </button>

                      <button
                        type="button"
                        onClick={() => onSelectOtherDocumento(item, 'preview')}
                        className="min-h-[48px] flex-auto whitespace-nowrap rounded-lg border border-slate-300 bg-white px-2 py-2 text-base font-semibold text-slate-800 hover:bg-slate-50 sm:flex-1 sm:px-4"
                      >
                        Ver PDF / Enviar
                      </button>

                      <button
                        type="button"
                        onClick={() => onRequestDeleteDocumento(item)}
                        className="flex min-h-[48px] flex-auto items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-2 py-2 text-base font-semibold text-red-700 hover:bg-red-50 sm:flex-none sm:px-3.5"
                      >
                        <Trash2 className="hidden h-4 w-4 shrink-0 sm:block" aria-hidden="true" />
                        <span>Borrar</span>
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* MODAL SELECCIONAR CLIENTE GUARDADO */}
      {showClientPicker && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 overscroll-contain"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[88vh] w-full max-w-xl flex-col rounded-xl border border-slate-300 bg-white p-5 shadow-xl">
            <div className="flex shrink-0 items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-xl font-bold text-slate-900">
                Seleccionar Cliente Guardado
              </h2>
              <button
                type="button"
                onClick={() => setShowClientPicker(false)}
                className="flex min-h-[48px] items-center gap-1.5 rounded-lg border border-slate-300 px-3.5 py-1.5 text-base font-semibold text-slate-700 hover:bg-slate-50"
              >
                <X className="h-5 w-5" aria-hidden="true" />
                <span>Cerrar</span>
              </button>
            </div>

            <div className="relative my-3.5 shrink-0">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={clientSearch}
                onChange={(e) => setClientSearch(e.target.value)}
                placeholder="Buscar comunidad o calle..."
                className="min-h-[50px] w-full rounded-lg border border-slate-300 bg-[#F8FAFC] pl-11 pr-4 py-2.5 text-lg"
              />
            </div>

            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain">
              {filteredClientes.length === 0 ? (
                <p className="py-8 text-center text-base text-slate-500">
                  No se encontraron clientes.
                </p>
              ) : (
                filteredClientes.map((cli) => (
                  <button
                    key={cli.id}
                    type="button"
                    onClick={() => handlePickSavedClient(cli)}
                    className="flex w-full flex-col items-start rounded-lg border border-slate-200 bg-white p-3.5 text-left transition hover:border-[#1B5E91] hover:bg-slate-50"
                  >
                    <span className="text-lg font-bold text-slate-900">
                      {cli.nombre}
                    </span>
                    <span className="mt-0.5 text-base text-slate-600">
                      {[
                        cli.cif ? `CIF: ${cli.cif}` : '',
                        cli.direccion,
                        [cli.codigo_postal, cli.ciudad].filter(Boolean).join(' ')
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL SELECCIONAR TRABAJO FRECUENTE */}
      {frequentPickerTargetIndex !== null && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 overscroll-contain"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[88vh] w-full max-w-xl flex-col rounded-xl border border-slate-300 bg-white p-5 shadow-xl">
            <div className="flex shrink-0 items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-xl font-bold text-slate-900">
                Trabajos frecuentes
              </h2>
              <button
                type="button"
                onClick={() => setFrequentPickerTargetIndex(null)}
                className="flex min-h-[48px] items-center gap-1.5 rounded-lg border border-slate-300 px-3.5 py-1.5 text-base font-semibold text-slate-700 hover:bg-slate-50"
              >
                <X className="h-5 w-5" aria-hidden="true" />
                <span>Cerrar</span>
              </button>
            </div>

            <div className="relative my-3.5 shrink-0">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={frequentSearch}
                onChange={(e) => setFrequentSearch(e.target.value)}
                placeholder="Buscar pintura, bajante, patio..."
                className="min-h-[50px] w-full rounded-lg border border-slate-300 bg-[#F8FAFC] pl-11 pr-4 py-2.5 text-lg"
              />
            </div>

            <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto overscroll-contain">
              {filteredTrabajos.map((trabajo) => (
                <div
                  key={trabajo.id}
                  className="flex items-start justify-between gap-2 rounded-lg border border-slate-200 bg-white p-3.5 transition hover:border-[#1B5E91] hover:bg-slate-50"
                >
                  <button
                    type="button"
                    onClick={() => handlePickTrabajoFrecuente(trabajo)}
                    className="flex-1 text-left"
                  >
                    <div className="flex w-full items-baseline justify-between gap-2">
                      <span className="text-base font-bold uppercase text-slate-900">
                        {trabajo.titulo}
                      </span>
                      {trabajo.precio_orientativo > 0 && (
                        <span className="shrink-0 text-base font-bold text-[#1B5E91] tabular-nums">
                          {formatCurrencyES(trabajo.precio_orientativo)}
                        </span>
                      )}
                    </div>
                    {trabajo.descripcion && (
                      <p className="mt-1 text-base text-slate-600 line-clamp-2">
                        {trabajo.descripcion}
                      </p>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => onRequestDeleteTrabajoFrecuente(trabajo)}
                    title="Eliminar de trabajos frecuentes"
                    className="flex min-h-[44px] shrink-0 items-center justify-center rounded-lg border border-slate-200 px-2.5 text-slate-500 hover:border-red-300 hover:bg-red-50 hover:text-red-700"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
