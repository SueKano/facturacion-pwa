import React, { useState } from 'react';
import { Download, Printer, Share2 } from 'lucide-react';
import { Documento, PerfilEmpresa } from '../types';
import {
  buildDescriptivePdfFilename,
  formatCurrencyES,
  formatDateES,
  formatNumberES
} from '../utils/formatters';
import {
  downloadInstalvertPdf,
  printInstalvertPdf,
  shareOrDownloadInstalvertPdf
} from '../utils/pdfGenerator';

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

  const isFactura = documento.tipo === 'factura';
  const pdfFilename = buildDescriptivePdfFilename(documento);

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

  const cli = documento.cliente_snapshot;
  const cpCiudad = [cli.codigo_postal, cli.ciudad].filter(Boolean).join(' ');
  const ubicacionObra =
    documento.ubicacion_obra?.trim() ||
    [cli.direccion, cpCiudad].filter(Boolean).join(', ');

  return (
    <div className="space-y-5 pb-28">
      {/* Barra superior: Descargar PDF e Imprimir (el envío por WhatsApp va fijo abajo) */}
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

        <p className="text-sm font-medium text-slate-500 truncate">
          Archivo: {pdfFilename}
        </p>

        {feedbackMsg && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-base font-semibold text-emerald-900">
            {feedbackMsg}
          </div>
        )}
      </div>

      {/* =====================================================================
          VISOR DE HOJA A4 EN PAPEL (Bordes rectos y líneas técnicas de factura real)
          ===================================================================== */}
      <div className="rounded-xl bg-slate-200/80 p-1.5 sm:p-6">
        <div className="print-only-sheet mx-auto max-w-[794px] border border-slate-300 bg-white p-3.5 shadow-md sm:p-10 text-slate-900">
          {/* 1. CABECERA */}
          <div className="flex flex-col justify-between gap-4 border-b-2 border-[#1B5E91] pb-5 sm:flex-row sm:items-start">
            <img
              src={perfil.logo_data_url || '/logo-instalvert.svg'}
              alt="Logo empresa"
              className="h-20 w-20 shrink-0 rounded-md border border-slate-200 bg-[#1B5E91] object-contain"
            />

            <div className="text-left sm:text-right space-y-0.5">
              <h1 className="text-lg font-bold text-[#1B5E91] sm:text-xl">
                {perfil.nombre_empresa || 'Nombre de tu empresa (configurar en Ajustes)'}
              </h1>
              <p className="text-base font-bold text-slate-900 tabular-nums">
                CIF: {perfil.cif}
              </p>
              <p className="text-sm text-slate-700 sm:text-base">{perfil.direccion}</p>
              <p className="text-sm text-slate-700 tabular-nums sm:text-base">
                Tel.: {perfil.telefonos}
              </p>
              <p className="text-sm text-slate-700 sm:text-base">
                Email: {perfil.email}
              </p>
            </div>
          </div>

          {/* 2. METADATOS Y CLIENTE (Cajas rectas de factura española) */}
          <div className="mt-4 flex flex-col justify-between gap-1 border border-slate-400 bg-slate-50 px-3.5 py-2.5 sm:flex-row sm:items-center">
            <div className="text-sm font-bold text-slate-900 sm:text-base">
              <span>REF.: </span>
              <span className="font-semibold">
                {documento.referencia?.trim() ||
                  ubicacionObra ||
                  'TRABAJOS VERTICALES Y REFORMAS'}
              </span>
            </div>
            <div className="text-base font-bold text-[#1B5E91] tabular-nums sm:text-lg">
              {isFactura ? 'N.º FACTURA: ' : 'N.º PRESUPUESTO: '}
              <span>{documento.numero}</span>
            </div>
          </div>

          <div className="mt-2.5 grid grid-cols-1 border border-slate-400 bg-white sm:grid-cols-12">
            <div className="p-3.5 sm:col-span-8 sm:border-r sm:border-slate-400 space-y-1">
              <span className="block text-xs font-bold uppercase tracking-wider text-slate-500">
                CLIENTE
              </span>
              <p className="text-base font-bold text-slate-900 sm:text-lg">
                {cli.nombre || 'Cliente sin especificar'}
              </p>
              <div className="flex flex-wrap gap-x-5 gap-y-0.5 text-sm text-slate-700 tabular-nums sm:text-base">
                {cli.cif && <span>CIF/NIF: {cli.cif}</span>}
                {cli.telefono && <span>Tel.: {cli.telefono}</span>}
              </div>
              {(cli.direccion || cpCiudad) && (
                <p className="text-sm text-slate-700 sm:text-base">
                  Dirección: {[cli.direccion, cpCiudad].filter(Boolean).join(' - ')}
                </p>
              )}
            </div>

            <div className="flex flex-col justify-center border-t border-slate-300 bg-slate-50/60 p-3.5 sm:col-span-4 sm:items-center sm:border-t-0 sm:text-center">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                FECHA
              </span>
              <span className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
                {formatDateES(documento.fecha)}
              </span>
            </div>
          </div>

          {/* 3. CUERPO */}
          <div className="mt-6 text-center">
            <h2 className="inline-block border-b-2 border-slate-900 pb-0.5 text-base font-bold tracking-wide text-slate-900 sm:text-lg">
              {isFactura ? 'TRABAJOS REALIZADOS' : 'PRESUPUESTO DE TRABAJOS'}
            </h2>
          </div>

          {ubicacionObra && (
            <div className="mt-3.5 border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm sm:text-base">
              <span className="font-bold text-slate-900">UBICACIÓN DE LA OBRA: </span>
              <span className="text-slate-800">{ubicacionObra}</span>
            </div>
          )}

          {/* Tabla formal de partidas (móvil compacto sin desbordes / escritorio e impresión 4 columnas) */}
          <div className="mt-3.5 border border-slate-400">
            {/* Vista móvil (< 640px): evita que la tabla de 4 columnas se corte a la derecha */}
            <div className="sm:hidden print:hidden divide-y divide-slate-300">
              <div className="bg-[#1B5E91] px-3 py-2 text-xs font-bold uppercase tracking-wider text-white">
                Descripción e importe de los trabajos
              </div>
              {documento.partidas.map((partida, index) => (
                <div key={partida.id} className="bg-white p-3 space-y-2">
                  <p className="text-sm font-bold uppercase text-slate-900">
                    {partida.titulo || `Trabajo ${index + 1}`}
                  </p>
                  {partida.descripcion && (
                    <p className="whitespace-pre-line text-sm leading-relaxed text-slate-700">
                      {partida.descripcion}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-2 text-sm tabular-nums">
                    <span className="text-slate-600 whitespace-nowrap">
                      {formatNumberES(partida.cantidad, false)} ×{' '}
                      {formatCurrencyES(partida.precio_unitario)}
                    </span>
                    <span className="font-bold text-slate-900 whitespace-nowrap">
                      {formatCurrencyES(partida.subtotal)}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {/* Vista escritorio / impresión A4 (4 columnas clásicas) */}
            <table className="hidden w-full border-collapse text-left sm:table print:table">
              <thead>
                <tr className="bg-[#1B5E91] text-white">
                  <th className="py-2.5 px-3.5 text-xs font-bold uppercase tracking-wider sm:text-sm">
                    Descripción de los trabajos
                  </th>
                  <th className="py-2.5 px-2 text-right text-xs font-bold uppercase tracking-wider sm:text-sm w-16">
                    Cant.
                  </th>
                  <th className="py-2.5 px-3 text-right text-xs font-bold uppercase tracking-wider sm:text-sm w-28">
                    Precio
                  </th>
                  <th className="py-2.5 px-3.5 text-right text-xs font-bold uppercase tracking-wider sm:text-sm w-32">
                    Importe
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-300">
                {documento.partidas.map((partida, index) => (
                  <tr key={partida.id} className="bg-white">
                    <td className="py-3 px-3.5 align-top">
                      <p className="text-sm font-bold uppercase text-slate-900 sm:text-base">
                        {partida.titulo || `Trabajo ${index + 1}`}
                      </p>
                      {partida.descripcion && (
                        <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-slate-700 sm:text-base">
                          {partida.descripcion}
                        </p>
                      )}
                    </td>
                    <td className="py-3 px-2 text-right align-top text-sm font-medium text-slate-900 tabular-nums whitespace-nowrap sm:text-base">
                      {formatNumberES(partida.cantidad, false)}
                    </td>
                    <td className="py-3 px-3 text-right align-top text-sm text-slate-800 tabular-nums whitespace-nowrap sm:text-base">
                      {formatCurrencyES(partida.precio_unitario)}
                    </td>
                    <td className="py-3 px-3.5 text-right align-top text-sm font-bold text-slate-900 tabular-nums whitespace-nowrap sm:text-base">
                      {formatCurrencyES(partida.subtotal)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {documento.notas?.trim() && (
            <div className="mt-3 border border-slate-300 bg-slate-50 p-3 text-sm text-slate-700 whitespace-pre-line sm:text-base">
              {documento.notas}
            </div>
          )}

          {/* 4. TOTALES Y FIRMA */}
          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-12 sm:items-stretch">
            <div className="flex flex-col items-center justify-between border border-slate-400 p-3.5 text-center sm:col-span-5">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                FIRMA LA EMPRESA
              </span>
              <div className="my-4 h-10" />
              <span className="text-xs font-medium text-slate-500">
                {perfil.nombre_empresa || 'La empresa'}
                {perfil.cif ? ` · ${perfil.cif}` : ''}
              </span>
            </div>

            <div className="border border-slate-400 bg-white sm:col-span-7 flex flex-col justify-between">
              <div className="p-3.5 space-y-1.5 text-sm sm:text-base tabular-nums">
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
                <span className="text-base font-bold sm:text-lg">
                  Total, IVA incluido:
                </span>
                <span className="text-lg font-bold sm:text-xl">
                  {formatCurrencyES(documento.total)}
                </span>
              </div>
            </div>
          </div>

          {/* Garantía (en facturas) + Cuenta IBAN */}
          <div className="mt-5 border border-slate-300 bg-slate-50 p-3.5 text-center space-y-1">
            {isFactura && (
              <p className="text-sm font-bold text-slate-900 sm:text-base">
                {perfil.clausula_garantia ||
                  'Esta Factura Garantiza el trabajo realizado por 3 años.'}
              </p>
            )}
            <p className="text-sm font-bold text-[#1B5E91] tabular-nums sm:text-base">
              NÚMERO DE CUENTA DE TRANSFERENCIAS - {perfil.iban}
            </p>
          </div>

          {/* Pie de empresa centrado */}
          <div className="mt-5 border-t border-slate-300 pt-2.5 text-center text-xs text-slate-500">
            {perfil.nombre_empresa} · CIF: {perfil.cif} · {perfil.direccion} · Tel:{' '}
            {perfil.telefonos}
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
