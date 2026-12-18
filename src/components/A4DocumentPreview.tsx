import React, { useEffect, useRef, useState } from 'react';
import { Download, Printer, Share2, ZoomIn, ZoomOut } from 'lucide-react';
import { Documento, PerfilEmpresa } from '../types';
import {
  buildDescriptivePdfFilename,
  formatCurrencyES,
  formatDateES,
  formatDiscountES,
  formatQuantityDisplay,
  getCoverLetterTexts,
  getPartidasParaImprimir,
  groupPartidasByCapitulo,
  hasAnyCapitulo,
  isCapituloPartida,
  isCoverPageEnabled
} from '../utils/formatters';
import {
  downloadInstalvertPdf,
  printInstalvertPdf,
  shareOrDownloadInstalvertPdf
} from '../utils/pdfGenerator';

const A4_WIDTH_PX = 794;
const A4_MIN_HEIGHT_PX = 1123;

interface A4DocumentPreviewProps {
  documento: Documento;
  perfil: PerfilEmpresa;
}

export const A4DocumentPreview: React.FC<A4DocumentPreviewProps> = ({
  documento,
  perfil
}) => {
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [isZoomed, setIsZoomed] = useState(false);
  const [fitScale, setFitScale] = useState(1);
  const [sheetHeight, setSheetHeight] = useState(A4_MIN_HEIGHT_PX);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);

  const isFactura = documento.tipo === 'factura';
  const pdfFilename = buildDescriptivePdfFilename(documento);

  useEffect(() => {
    const viewportEl = viewportRef.current;
    const sheetEl = sheetRef.current;
    if (!viewportEl || !sheetEl) return;

    const updateDimensions = () => {
      const availableWidth = viewportEl.clientWidth;
      if (availableWidth > 0) {
        const nextScale = Math.min(1, availableWidth / A4_WIDTH_PX);
        setFitScale(nextScale);
      }
      if (sheetEl.offsetHeight > 0) {
        setSheetHeight(sheetEl.offsetHeight);
      }
    };

    updateDimensions();

    const observer = new ResizeObserver(updateDimensions);
    observer.observe(viewportEl);
    observer.observe(sheetEl);

    return () => observer.disconnect();
  }, [documento, perfil]);

  const handleShareWhatsApp = async () => {
    setSharing(true);
    setFeedbackMsg(null);
    try {
      const res = await shareOrDownloadInstalvertPdf(documento, perfil);
      if (res.method === 'shared') {
        setFeedbackMsg(`Documento compartido (${res.filename}).`);
      } else if (res.method === 'downloaded') {
        setFeedbackMsg(`PDF guardado: ${res.filename}`);
      }
    } finally {
      setSharing(false);
    }
  };

  const handleDownloadDirect = () => {
    const fname = downloadInstalvertPdf(documento, perfil);
    setFeedbackMsg(`PDF descargado: ${fname}`);
  };

  const cliente = documento.cliente_snapshot;
  const cpCiudad = [cliente.codigo_postal, cliente.ciudad].filter(Boolean).join(' ');
  const ubicacionObra =
    documento.ubicacion_obra?.trim() ||
    [cliente.direccion, cpCiudad].filter(Boolean).join(', ');

  const activeScale = isZoomed ? 1 : fitScale;
  const canToggleZoom = fitScale < 0.96;
  const showCoverPage = isCoverPageEnabled(documento, perfil);
  const carta = getCoverLetterTexts(documento, perfil);

  // Igual que en el PDF: los capítulos que aún no tienen trabajos no se muestran
  const partidasImprimibles = getPartidasParaImprimir(documento.partidas);
  const hasCapitulos = hasAnyCapitulo(partidasImprimibles);
  const bloquesPartidas = groupPartidasByCapitulo(partidasImprimibles);
  const hasAnyDiscount = partidasImprimibles.some(
    (partida) =>
      !isCapituloPartida(partida) && (partida.descuento_porcentaje ?? 0) > 0
  );
  const totalTableCols = 4 + (hasCapitulos ? 1 : 0) + (hasAnyDiscount ? 1 : 0);

  const renderCompanyHeader = () => (
    <div className="flex flex-row items-center justify-between gap-6 border-b-2 border-[#1B5E91] pb-5">
      {/* Mismo tamaño que en el PDF: 34 mm de alto como máximo y 70 mm de ancho, sin deformar */}
      {perfil.logo_data_url ? (
        <img
          src={perfil.logo_data_url}
          alt="Logo empresa"
          className="h-32 w-auto max-w-[265px] shrink-0 object-contain"
        />
      ) : (
        <img
          src="/logo-instalvert.svg"
          alt="Logo empresa"
          className="h-32 w-32 shrink-0 rounded-md"
        />
      )}

      <div className="text-right space-y-0.5">
        {/* Nombre comercial en grande y razón social debajo (si hay nombre comercial) */}
        <h1 className="text-xl font-bold text-[#1B5E91]">
          {perfil.nombre_comercial?.trim() ||
            perfil.nombre_empresa ||
            'Nombre de tu empresa (configurar en Ajustes)'}
        </h1>
        {perfil.nombre_comercial?.trim() && perfil.nombre_empresa && (
          <p className="text-sm font-bold text-slate-700">
            {perfil.nombre_empresa}
          </p>
        )}
        <p className="text-base font-bold text-slate-900 tabular-nums">
          CIF: {perfil.cif}
        </p>
        <p className="text-sm text-slate-700">{perfil.direccion}</p>
        <p className="text-sm text-slate-700 tabular-nums">
          Tel.: {perfil.telefonos}
        </p>
        <p className="text-sm text-slate-700">Email: {perfil.email}</p>
      </div>
    </div>
  );

  return (
    <div className="space-y-5 pb-28">
      {/* Barra superior: Descargar PDF e Imprimir */}
      <div className="no-print rounded-xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <button
            type="button"
            onClick={handleDownloadDirect}
            className="flex min-h-[54px] items-center justify-center gap-2.5 rounded-lg bg-[#1B5E91] px-5 py-3 text-lg font-bold text-white transition hover:bg-[#164d78]"
          >
            <Download className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>Descargar PDF</span>
          </button>

          <button
            type="button"
            onClick={() => printInstalvertPdf(documento, perfil)}
            className="flex min-h-[54px] items-center justify-center gap-2.5 rounded-lg border border-slate-300 bg-white px-5 py-3 text-lg font-semibold text-slate-800 transition hover:bg-slate-50"
          >
            <Printer className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>Imprimir</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="min-w-0 flex-1 truncate text-sm font-medium text-slate-500">
            Archivo: {pdfFilename}
          </p>

          {canToggleZoom && (
            <button
              type="button"
              onClick={() => setIsZoomed((prev) => !prev)}
              className="flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-1.5 text-sm font-semibold text-slate-800 hover:bg-slate-100"
            >
              {isZoomed ? (
                <>
                  <ZoomOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Ajustar a pantalla</span>
                </>
              ) : (
                <>
                  <ZoomIn className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Ampliar lectura</span>
                </>
              )}
            </button>
          )}
        </div>

        {feedbackMsg && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-base font-semibold text-emerald-900">
            {feedbackMsg}
          </div>
        )}
      </div>

      {/* =====================================================================
          VISOR DE HOJA A4 REAL (Proporción exacta 210x297 mm escalada sin deformar)
          ===================================================================== */}
      <div className="rounded-xl bg-slate-200/80 p-2 sm:p-6">
        <div
          ref={viewportRef}
          className={`mx-auto w-full max-w-[794px] ${
            isZoomed ? 'overflow-x-auto pb-2' : 'overflow-hidden'
          }`}
        >
          <div
            style={{
              width: isZoomed ? `${A4_WIDTH_PX}px` : '100%',
              height: `${Math.ceil(sheetHeight * activeScale)}px`
            }}
            className="relative"
          >
            <div
              ref={sheetRef}
              style={{
                width: `${A4_WIDTH_PX}px`,
                transform: `scale(${activeScale})`,
                transformOrigin: 'top left'
              }}
              className="space-y-6"
            >
              {/* HOJA 1 OPCIONAL: PORTADA / CARTA DE PRESENTACIÓN (SOLO PRESUPUESTOS) */}
              {showCoverPage && (
                <div
                  style={{ minHeight: `${A4_MIN_HEIGHT_PX}px` }}
                  className="print-only-sheet relative flex flex-col justify-between overflow-hidden border border-slate-300 bg-white p-11 text-slate-900 shadow-md print:break-after-page"
                >
                  <div>
                    {/* Cabecera de empresa */}
                    {renderCompanyHeader()}

                    {/* Título centrado subrayado (ej. División Reformas), configurable en Ajustes */}
                    {carta.titulo && (
                      <div className="mt-7 text-center">
                        <span className="inline-block border-b-2 border-[#1E3A8A] pb-0.5 font-serif text-2xl font-bold italic text-[#1E3A8A]">
                          {carta.titulo}
                        </span>
                      </div>
                    )}

                    {/* Referencia y fecha a la derecha */}
                    <div className="mt-12 text-right space-y-2.5">
                      <p className="text-xl font-bold text-slate-900 tabular-nums">
                        {carta.referencia}
                      </p>
                      <p className="text-base text-slate-800">{carta.lugarYFecha}</p>
                    </div>

                    {/* Cuerpo formal de la carta */}
                    <div className="mt-14 space-y-8 text-base leading-relaxed text-slate-900">
                      <p>{carta.saludo}</p>

                      <p className="text-justify">
                        {carta.introduccion}{' '}
                        <span className="font-bold italic text-[#0284C7] underline decoration-[#0284C7] decoration-2 underline-offset-4">
                          {carta.asunto}
                        </span>
                      </p>

                      <p className="text-justify">{carta.cierre}</p>

                      <p className="pt-8 pr-8 text-right text-base text-slate-900">
                        {carta.firma}
                      </p>
                    </div>
                  </div>

                  {/* Pie de portada: Departamento Técnico-Comercial, Email, círculo decorativo y Ejemplar */}
                  <div className="mt-12 space-y-8">
                    <div className="text-center space-y-1.5">
                      {perfil.telefonos?.trim() && (
                        <p className="font-serif text-sm font-bold uppercase tracking-wide text-[#1E3A8A] tabular-nums">
                          DEPARTAMENTO TÉCNICO-COMERCIAL: {perfil.telefonos}
                        </p>
                      )}
                      {perfil.email?.trim() && (
                        <p className="font-serif text-sm text-slate-800">
                          E-mail: {perfil.email}
                        </p>
                      )}
                    </div>

                    <div className="relative flex items-end justify-between pt-4">
                      <div className="relative flex h-14 w-14 items-center justify-center rounded-full bg-[#1B5E91]/25">
                        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#1B5E91]/75 text-base font-semibold text-white tabular-nums">
                          1
                        </div>
                      </div>

                      <span className="pb-2 text-xs font-bold text-[#2563EB]">
                        Ejemplar para el interesado.
                      </span>

                      <div className="pointer-events-none absolute bottom-1 left-10 right-0 h-[1px] bg-[#1B5E91]/35" />
                    </div>
                  </div>
                </div>
              )}

              {/* HOJA PRINCIPAL DEL PRESUPUESTO / FACTURA */}
              <div
                style={{ minHeight: `${A4_MIN_HEIGHT_PX}px` }}
                className="print-only-sheet flex flex-col justify-between border border-slate-300 bg-white p-11 text-slate-900 shadow-md"
              >
                {/* BLOQUE SUPERIOR Y CUERPO DE LA FACTURA / PRESUPUESTO */}
                <div>
                  {/* 1. CABECERA */}
                  {renderCompanyHeader()}

                {/* 2. METADATOS Y CLIENTE */}
                <div className="mt-4 flex flex-row items-center justify-between gap-4 border border-slate-400 bg-slate-50 px-3.5 py-2.5">
                  <div className="text-sm font-bold text-slate-900">
                    <span>REF.: </span>
                    <span className="font-semibold">
                      {documento.referencia?.trim() ||
                        ubicacionObra ||
                        'TRABAJOS VERTICALES Y REFORMAS'}
                    </span>
                  </div>
                  <div className="shrink-0 text-base font-bold text-[#1B5E91] tabular-nums">
                    {isFactura ? 'N.º FACTURA: ' : 'N.º PRESUPUESTO: '}
                    <span>{documento.numero}</span>
                  </div>
                </div>

                <div className="mt-2.5 grid grid-cols-12 border border-slate-400 bg-white">
                  <div className="col-span-8 border-r border-slate-400 p-3.5 space-y-1">
                    <span className="block text-xs font-bold uppercase tracking-wider text-slate-500">
                      CLIENTE
                    </span>
                    <p className="text-base font-bold text-slate-900">
                      {cliente.nombre || 'Cliente sin especificar'}
                    </p>
                    <div className="flex flex-wrap gap-x-5 gap-y-0.5 text-sm text-slate-700 tabular-nums">
                      {cliente.cif && <span>CIF/NIF: {cliente.cif}</span>}
                      {cliente.telefono && <span>Tel.: {cliente.telefono}</span>}
                    </div>
                    {cliente.direccion && (
                      <p className="text-sm text-slate-700">
                        Dirección: {cliente.direccion}
                      </p>
                    )}
                    {cpCiudad && (
                      <p className="text-sm text-slate-700 tabular-nums">
                        {cpCiudad}
                      </p>
                    )}
                    {cliente.info_adicional?.trim() && (
                      <p className="text-sm text-slate-700 whitespace-pre-line">
                        {cliente.info_adicional}
                      </p>
                    )}
                  </div>

                  <div className="col-span-4 flex flex-col items-center justify-center bg-slate-50/60 p-3.5 text-center">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      FECHA
                    </span>
                    <span className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
                      {formatDateES(documento.fecha)}
                    </span>
                  </div>
                </div>

                {/* 3. CUERPO Y TABLA DE 4 COLUMNAS */}
                <div className="mt-6 text-center">
                  <h2 className="inline-block border-b-2 border-slate-900 pb-0.5 text-base font-bold tracking-wide text-slate-900">
                    {isFactura ? 'TRABAJOS REALIZADOS' : 'PRESUPUESTO DE TRABAJOS'}
                  </h2>
                </div>

                {ubicacionObra && (
                  <div className="mt-3.5 border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm">
                    <span className="font-bold text-slate-900">
                      UBICACIÓN DE LA OBRA:{' '}
                    </span>
                    <span className="text-slate-800">{ubicacionObra}</span>
                  </div>
                )}

                <div className="mt-3.5 border border-slate-400">
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="bg-[#1B5E91] text-white">
                        {hasCapitulos && (
                          <th className="w-16 py-2.5 px-2.5 text-left text-xs font-bold uppercase tracking-wider">
                            Cód.
                          </th>
                        )}
                        <th className="py-2.5 px-3.5 text-xs font-bold uppercase tracking-wider">
                          Descripción de los trabajos
                        </th>
                        <th className="w-24 py-2.5 px-2.5 text-right text-xs font-bold uppercase tracking-wider">
                          Cant.
                        </th>
                        <th
                          className={`${
                            hasAnyDiscount ? 'w-24' : 'w-28'
                          } py-2.5 px-3 text-right text-xs font-bold uppercase tracking-wider`}
                        >
                          Precio
                        </th>
                        {hasAnyDiscount && (
                          <th className="w-16 py-2.5 px-2.5 text-right text-xs font-bold uppercase tracking-wider">
                            Dto.
                          </th>
                        )}
                        <th
                          className={`${
                            hasAnyDiscount ? 'w-28' : 'w-32'
                          } py-2.5 px-3.5 text-right text-xs font-bold uppercase tracking-wider`}
                        >
                          Importe
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-300">
                      {bloquesPartidas.map((bloque, blockIdx) => {
                        const cap = bloque.capitulo;
                        const capTitleUpper = cap?.titulo.trim().toUpperCase() || '';
                        const capHeading = cap
                          ? `CAPÍTULO ${bloque.codigoCapitulo}${
                              capTitleUpper ? `  ${capTitleUpper}` : ''
                            }`
                          : '';
                        const capTotalLabel = cap
                          ? `TOTAL CAPÍTULO ${bloque.codigoCapitulo}${
                              capTitleUpper ? ` ${capTitleUpper}` : ''
                            }`
                          : '';

                        return (
                          <React.Fragment key={cap ? cap.id : `bloque-${blockIdx}`}>
                            {cap && (
                              <tr className="bg-slate-200/80">
                                <td
                                  colSpan={totalTableCols}
                                  className="py-2.5 px-3.5 text-sm font-bold uppercase tracking-wide text-slate-900"
                                >
                                  {capHeading}
                                </td>
                              </tr>
                            )}

                            {bloque.trabajos.map((item) => {
                              const { partida, codigo, numeroEnGrupo } = item;
                              return (
                                <tr key={partida.id} className="bg-white">
                                  {hasCapitulos && (
                                    <td className="py-3 px-2.5 align-top text-xs font-bold text-slate-600 tabular-nums whitespace-nowrap">
                                      {codigo || ''}
                                    </td>
                                  )}
                                  <td className="py-3 px-3.5 align-top">
                                    <p className="text-sm font-bold uppercase text-slate-900">
                                      {partida.titulo || `Trabajo ${numeroEnGrupo}`}
                                    </p>
                                    {partida.descripcion && (
                                      <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-slate-700">
                                        {partida.descripcion}
                                      </p>
                                    )}
                                  </td>
                                  <td className="py-3 px-2.5 text-right align-top text-sm font-medium text-slate-900 tabular-nums whitespace-nowrap">
                                    {formatQuantityDisplay(partida)}
                                  </td>
                                  <td className="py-3 px-3 text-right align-top text-sm text-slate-800 tabular-nums whitespace-nowrap">
                                    {formatCurrencyES(partida.precio_unitario)}
                                  </td>
                                  {hasAnyDiscount && (
                                    <td className="py-3 px-2.5 text-right align-top text-sm text-slate-700 tabular-nums whitespace-nowrap">
                                      {formatDiscountES(partida.descuento_porcentaje)}
                                    </td>
                                  )}
                                  <td className="py-3 px-3.5 text-right align-top text-sm font-bold text-slate-900 tabular-nums whitespace-nowrap">
                                    {formatCurrencyES(partida.subtotal)}
                                  </td>
                                </tr>
                              );
                            })}

                            {cap && (
                              <tr className="bg-slate-50">
                                <td
                                  colSpan={totalTableCols - 1}
                                  className="py-2.5 px-3.5 text-sm font-bold uppercase text-slate-900"
                                >
                                  {capTotalLabel}
                                </td>
                                <td className="py-2.5 px-3.5 text-right text-sm font-bold text-slate-900 tabular-nums whitespace-nowrap">
                                  {formatCurrencyES(bloque.subtotal)}
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {documento.notas?.trim() && (
                  <div className="mt-3 border border-slate-300 bg-slate-50 p-3 text-sm text-slate-700 whitespace-pre-line">
                    {documento.notas}
                  </div>
                )}
              </div>

              {/* 4. PIE DE HOJA A4: TOTALES, FIRMA, GARANTÍA E IBAN */}
              <div className="mt-8">
                <div className="grid grid-cols-12 gap-4 items-stretch">
                  <div className="col-span-5 flex min-w-0 flex-col items-center justify-between border border-slate-400 p-3.5 text-center">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                      FIRMA LA EMPRESA
                    </span>
                    <div className="my-4 h-10" />
                    {/* Nombres largos: salto de línea dentro de la caja, incluso palabras sin espacios */}
                    <span className="max-w-full text-xs font-medium text-slate-500 [overflow-wrap:anywhere]">
                      {perfil.nombre_empresa || 'La empresa'}
                      {perfil.cif ? ` · ${perfil.cif}` : ''}
                    </span>
                  </div>

                  <div className="col-span-7 flex flex-col justify-between border border-slate-400 bg-white">
                    <div className="p-3.5 space-y-1.5 text-sm tabular-nums">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-700">
                          {isFactura
                            ? 'Importe de la factura:'
                            : 'Importe del presupuesto:'}
                        </span>
                        <span className="font-bold text-slate-900">
                          {formatCurrencyES(documento.base_imponible)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-700">
                          IVA ({documento.iva_porcentaje}%):
                        </span>
                        <span className="font-bold text-slate-900">
                          {formatCurrencyES(documento.iva_importe)}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between bg-[#1B5E91] px-3.5 py-2.5 text-white tabular-nums">
                      <span className="text-base font-bold">
                        Total, IVA incluido:
                      </span>
                      <span className="text-lg font-bold">
                        {formatCurrencyES(documento.total)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Garantía (en facturas) + Cuenta IBAN */}
                <div className="mt-4 border border-slate-300 bg-slate-50 p-3 text-center space-y-1">
                  {isFactura && (
                    <p className="text-sm font-bold text-slate-900">
                      {perfil.clausula_garantia ||
                        'Esta Factura Garantiza el trabajo realizado por 3 años.'}
                    </p>
                  )}
                  <p className="text-sm font-bold text-[#1B5E91] tabular-nums">
                    NÚMERO DE CUENTA DE TRANSFERENCIAS - {perfil.iban}
                  </p>
                </div>

                {/* Pie de empresa centrado */}
                <div className="mt-4 flex items-center justify-between border-t border-slate-300 pt-2.5 text-xs text-slate-500">
                  <span className="flex-1 text-center">
                    {perfil.nombre_empresa} · CIF: {perfil.cif} · {perfil.direccion} ·
                    Tel: {perfil.telefonos}
                  </span>
                  <span className="shrink-0 tabular-nums">
                    {showCoverPage ? '2/2' : '1/1'}
                  </span>
                </div>
              </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Botón flotante de envío por WhatsApp */}
      <div className="no-print fixed bottom-0 left-0 right-0 z-30 border-t border-slate-300 bg-white/95 p-3 shadow-lg backdrop-blur-xs">
        <div className="mx-auto max-w-3xl">
          <button
            type="button"
            onClick={handleShareWhatsApp}
            disabled={sharing}
            className="flex min-h-[56px] w-full items-center justify-center gap-2.5 rounded-lg bg-emerald-700 px-6 py-3 text-lg font-bold text-white shadow-xs transition hover:bg-emerald-800"
          >
            <Share2 className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>
              {sharing
                ? 'Preparando PDF...'
                : 'Enviar por WhatsApp / Compartir PDF'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
