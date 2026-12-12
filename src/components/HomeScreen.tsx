import React from 'react';
import { Download } from 'lucide-react';
import { Documento, PerfilEmpresa } from '../types';
import {
  findRepeatedNumbers,
  formatCurrencyES,
  formatDateES,
  formatInvoiceNumber,
  formatQuoteNumber
} from '../utils/formatters';
import { usePwaInstall } from '../utils/pwaInstall';

interface HomeScreenProps {
  perfil: PerfilEmpresa;
  documentos: Documento[];
  clientesCount: number;
  onNewPresupuesto: () => void;
  onNewFactura: () => void;
  /** true mientras se comprueba en la nube el siguiente número antes de crear */
  preparingNewDocument: boolean;
  onOpenHistorial: () => void;
  onOpenClientes: () => void;
  onOpenAjustes: () => void;
  onOpenDocumento: (doc: Documento, initialTab?: 'editar' | 'preview' | 'historial') => void;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  perfil,
  documentos,
  clientesCount,
  onNewPresupuesto,
  onNewFactura,
  preparingNewDocument,
  onOpenHistorial,
  onOpenClientes,
  onOpenAjustes,
  onOpenDocumento
}) => {
  const nextQuoteNum = formatQuoteNumber(perfil.proximo_num_presupuesto);
  const nextInvoiceNum = formatInvoiceNumber(
    perfil.proximo_num_factura,
    perfil.anio_facturacion
  );

  const recentDocs = documentos.slice(0, 5);
  const needsCompanySetup =
    !perfil.nombre_empresa.trim() || !perfil.cif.trim();
  const { canInstallPrompt, triggerInstall } = usePwaInstall();
  const repeatedNumbers = findRepeatedNumbers(documentos);

  return (
    <main className="mx-auto max-w-4xl px-4 py-6 pb-20 space-y-6">
      {/* Botón directo para instalar como aplicación nativa cuando el navegador lo permite */}
      {canInstallPrompt && (
        <section className="flex flex-col justify-between gap-3 rounded-xl border border-[#1B5E91]/30 bg-white p-4 shadow-2xs sm:flex-row sm:items-center">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Instalar aplicación en este dispositivo
            </h2>
            <p className="text-sm text-slate-600 sm:text-base">
              Añade el icono directo a tu pantalla de inicio para abrirla como una app.
            </p>
          </div>
          <button
            type="button"
            onClick={triggerInstall}
            className="flex min-h-[48px] shrink-0 items-center justify-center gap-2 rounded-lg bg-[#1B5E91] px-5 py-2.5 text-base font-bold text-white hover:bg-[#164d78]"
          >
            <Download className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>Instalar aplicación</span>
          </button>
        </section>
      )}

      {/* Aviso de primera configuración si aún no ha rellenado sus datos fiscales */}
      {needsCompanySetup && (
        <section className="rounded-xl border border-amber-300 bg-amber-50 p-5 space-y-3">
          <div>
            <h2 className="text-lg font-bold text-amber-950 sm:text-xl">
              Configura los datos de tu empresa
            </h2>
            <p className="mt-1 text-base text-amber-900">
              Antes de enviar tu primera factura o presupuesto, introduce el nombre de tu empresa, CIF, dirección e IBAN para que aparezcan en el documento PDF.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenAjustes}
            className="min-h-[48px] rounded-lg bg-[#1B5E91] px-5 py-2.5 text-base font-bold text-white hover:bg-[#164d78]"
          >
            Completar datos de empresa
          </button>
        </section>
      )}

      {/* Aviso de números repetidos (p. ej. documentos creados a la vez en dos dispositivos sin conexión) */}
      {repeatedNumbers.length > 0 && (
        <section
          role="alert"
          className="rounded-xl border border-red-300 bg-red-50 p-5 space-y-3"
        >
          <div>
            <h2 className="text-lg font-bold text-red-950 sm:text-xl">
              Hay números repetidos
            </h2>
            <p className="mt-1 text-base text-red-900">
              Puede pasar si se crearon a la vez en el móvil y en el ordenador sin
              conexión. Abre el que quieras cambiar y pulsa "Darle el siguiente
              número libre".
            </p>
          </div>
          <ul className="space-y-3">
            {repeatedNumbers.map((group) => (
              <li key={`${group.tipo}-${group.numero}`} className="space-y-1.5">
                <p className="text-base font-bold text-red-950 tabular-nums">
                  {group.tipo === 'factura' ? 'Factura' : 'Presupuesto'} {group.numero}
                </p>
                <div className="flex flex-wrap gap-2">
                  {group.documentos.map((doc) => (
                    <button
                      key={doc.id}
                      type="button"
                      onClick={() => onOpenDocumento(doc, 'editar')}
                      className="min-h-[44px] rounded-lg border border-red-300 bg-white px-3.5 py-2 text-left text-sm font-semibold text-slate-800 hover:bg-red-100"
                    >
                      {doc.cliente_snapshot.nombre || 'Sin cliente'} ·{' '}
                      <span className="tabular-nums">{formatDateES(doc.fecha)}</span>
                    </button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Acciones principales: Nuevo Presupuesto y Nueva Factura */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <button
          type="button"
          onClick={onNewFactura}
          disabled={preparingNewDocument}
          className="flex min-h-[96px] w-full flex-col justify-between rounded-xl bg-[#1B5E91] p-5 text-left text-white shadow-xs transition hover:bg-[#164d78] active:scale-[0.99] disabled:opacity-70"
        >
          <span className="text-2xl font-bold tracking-tight">
            Nueva Factura
          </span>
          <span className="mt-2 text-base font-medium text-blue-100 tabular-nums">
            {preparingNewDocument
              ? 'Comprobando el siguiente número...'
              : `Siguiente n.º ${nextInvoiceNum}`}
          </span>
        </button>

        <button
          type="button"
          onClick={onNewPresupuesto}
          disabled={preparingNewDocument}
          className="flex min-h-[96px] w-full flex-col justify-between rounded-xl border border-slate-300 bg-white p-5 text-left text-slate-900 shadow-xs transition hover:border-[#1B5E91] hover:bg-slate-50 active:scale-[0.99] disabled:opacity-70"
        >
          <span className="text-2xl font-bold tracking-tight text-[#1B5E91]">
            Nuevo Presupuesto
          </span>
          <span className="mt-2 text-base font-medium text-slate-600 tabular-nums">
            {preparingNewDocument
              ? 'Comprobando el siguiente número...'
              : `Siguiente n.º ${nextQuoteNum}`}
          </span>
        </button>
      </section>

      {/* Navegación principal: Historial, Clientes, Ajustes */}
      {/* En el móvil, una tarjeta por fila con el dato a la derecha para que no se parta */}
      <section aria-label="Menú principal" className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          {
            titulo: 'Historial',
            detalle: `${documentos.length} ${documentos.length === 1 ? 'documento' : 'documentos'}`,
            onClick: onOpenHistorial
          },
          {
            titulo: 'Clientes',
            detalle: `${clientesCount} ${clientesCount === 1 ? 'guardado' : 'guardados'}`,
            onClick: onOpenClientes
          },
          { titulo: 'Ajustes', detalle: 'Empresa y numeración', onClick: onOpenAjustes }
        ].map((item) => (
          <button
            key={item.titulo}
            type="button"
            onClick={item.onClick}
            className="flex min-h-[56px] items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-left shadow-2xs transition hover:border-slate-400 sm:min-h-[68px] sm:flex-col sm:items-start sm:justify-center sm:gap-0"
          >
            <span className="text-lg font-bold text-slate-900 sm:text-xl">{item.titulo}</span>
            <span className="text-right text-base font-medium text-slate-500 tabular-nums sm:text-left">
              {item.detalle}
            </span>
          </button>
        ))}
      </section>

      {/* Documentos recientes */}
      <section className="rounded-xl border border-slate-200 bg-white shadow-2xs overflow-hidden">
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-4 sm:px-5">
          <h2 className="text-lg font-bold text-slate-900 sm:text-xl">
            Documentos recientes
          </h2>
          <button
            type="button"
            onClick={onOpenHistorial}
            className="min-h-[48px] shrink-0 whitespace-nowrap rounded-lg px-2 py-2 text-base font-semibold text-[#1B5E91] hover:bg-slate-50 sm:px-3"
          >
            Ver todos<span className="hidden sm:inline"> →</span>
          </button>
        </div>

        {recentDocs.length === 0 ? (
          <p className="p-8 text-center text-lg font-medium text-slate-500">
            No hay documentos todavía.
          </p>
        ) : (
          <div className="divide-y divide-slate-200">
            {recentDocs.map((doc) => {
              const isFactura = doc.tipo === 'factura';
              return (
                <div key={doc.id} className="p-4 sm:p-5 hover:bg-slate-50/60">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      {/* Número y fecha nunca se parten: si no caben juntos, la fecha baja entera */}
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                        <span
                          className={`inline-block whitespace-nowrap rounded-md px-2.5 py-0.5 text-sm font-bold uppercase tracking-wide tabular-nums ${
                            isFactura
                              ? 'bg-[#1B5E91]/10 text-[#1B5E91]'
                              : 'bg-slate-200 text-slate-800'
                          }`}
                        >
                          {isFactura ? 'Factura' : 'Presupuesto'} {doc.numero}
                        </span>
                        <span className="whitespace-nowrap text-base font-medium text-slate-500 tabular-nums">
                          {formatDateES(doc.fecha)}
                        </span>
                      </div>
                      <h3 className="text-lg font-bold text-slate-900 sm:text-xl">
                        {doc.cliente_snapshot.nombre || 'Cliente sin nombre'}
                      </h3>
                      {doc.ubicacion_obra && (
                        <p className="text-base text-slate-600">
                          {doc.ubicacion_obra}
                        </p>
                      )}
                    </div>

                    <div className="w-full text-left sm:w-auto sm:text-right">
                      <span className="block text-xl font-bold text-slate-900 tabular-nums sm:text-2xl">
                        {formatCurrencyES(doc.total)}
                      </span>
                      <span className="text-sm font-medium text-slate-500 tabular-nums">
                        IVA {doc.iva_porcentaje}% incl.
                      </span>
                    </div>
                  </div>

                  {/* Acciones rápidas: solo Editar y Ver PDF / Enviar */}
                  <div className="mt-4 flex flex-wrap gap-2 sm:gap-2.5">
                    <button
                      type="button"
                      onClick={() => onOpenDocumento(doc, 'editar')}
                      className="min-h-[48px] flex-auto whitespace-nowrap rounded-lg bg-[#1B5E91] px-2 py-2.5 text-base font-semibold text-white hover:bg-[#164d78] sm:flex-1 sm:px-4"
                    >
                      Editar
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenDocumento(doc, 'preview')}
                      className="min-h-[48px] flex-auto whitespace-nowrap rounded-lg border border-slate-300 bg-white px-2 py-2.5 text-base font-semibold text-slate-800 hover:bg-slate-50 sm:flex-1 sm:px-4"
                    >
                      Ver PDF / Enviar
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
};
