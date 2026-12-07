import React from 'react';
import { ArrowLeft, CloudOff, RefreshCw, TriangleAlert } from 'lucide-react';
import { SyncStatus } from '../types';

interface TopStatusHeaderProps {
  syncStatus: SyncStatus;
  isOnline: boolean;
  showHomeButton: boolean;
  onGoHome: () => void;
  logoDataUrl: string | null;
}

export const TopStatusHeader: React.FC<TopStatusHeaderProps> = ({
  syncStatus,
  isOnline,
  showHomeButton,
  onGoHome,
  logoDataUrl
}) => {
  const showOfflineBanner = !isOnline || syncStatus === 'offline';
  const isSyncing = syncStatus === 'syncing';
  const hasSyncError = syncStatus === 'error';

  return (
    <header className="no-print sticky top-0 z-30 border-b border-slate-200 bg-white">
      {/* Aviso ámbar solo cuando realmente no hay conexión */}
      {showOfflineBanner && (
        <div
          role="status"
          className="flex items-center justify-center gap-2 bg-amber-50 px-4 py-2 text-center text-base font-semibold text-amber-900 border-b border-amber-200"
        >
          <CloudOff className="h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
          <span>
            Sin internet: guardado en el móvil, se pasará al ordenador cuando vuelva la señal
          </span>
        </div>
      )}

      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-3 py-2.5 sm:px-4 sm:py-3">
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
          {showHomeButton && (
            <button
              type="button"
              onClick={onGoHome}
              className="flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 transition hover:bg-slate-50 active:bg-slate-100 sm:min-h-[48px] sm:px-4 sm:text-base"
            >
              <ArrowLeft className="h-4 w-4 shrink-0 text-slate-700 sm:h-5 sm:w-5" aria-hidden="true" />
              <span>Inicio</span>
            </button>
          )}

          <button
            type="button"
            onClick={onGoHome}
            className="flex min-w-0 items-center gap-2.5 rounded-lg py-1 text-left"
          >
            <img
              src={logoDataUrl || '/logo-instalvert.svg'}
              alt="Logo empresa"
              className="h-9 w-9 shrink-0 rounded-lg border border-slate-200 object-contain bg-[#1B5E91] sm:h-11 sm:w-11"
            />
            <div className="min-w-0">
              <span className="block truncate text-base font-bold tracking-tight text-slate-900 sm:text-xl">
                Gestión Obras
              </span>
              <span
                className={`block truncate text-[11px] font-medium uppercase tracking-wider text-slate-500 sm:text-xs ${
                  showHomeButton ? 'hidden sm:block' : ''
                }`}
              >
                Facturación y Presupuestos
              </span>
            </div>
          </button>
        </div>

        {/* Aviso cuando la nube rechazó cambios: siguen guardados en el móvil y se reintentará */}
        {!showOfflineBanner && hasSyncError && (
          <div
            role="status"
            className="flex shrink-0 items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-900 sm:gap-2 sm:px-3.5 sm:py-1.5 sm:text-sm"
          >
            <TriangleAlert
              className="h-3.5 w-3.5 shrink-0 text-red-700 sm:h-4 sm:w-4"
              aria-hidden="true"
            />
            <span className="whitespace-nowrap">
              Sin subir a la nube, se reintentará
            </span>
          </div>
        )}

        {/* Indicador de estado discreto y humano */}
        {!showOfflineBanner && !hasSyncError && (
          <div
            role="status"
            className="flex shrink-0 items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50/70 px-2.5 py-1 text-xs font-semibold text-emerald-900 sm:gap-2 sm:px-3.5 sm:py-1.5 sm:text-sm"
          >
            {isSyncing ? (
              <>
                <RefreshCw
                  className="h-3.5 w-3.5 shrink-0 animate-spin text-emerald-700"
                  aria-hidden="true"
                />
                <span className="whitespace-nowrap">Sincronizando...</span>
              </>
            ) : (
              <>
                <span
                  className="h-2 w-2 shrink-0 rounded-full bg-emerald-600 sm:h-2.5 sm:w-2.5"
                  aria-hidden="true"
                />
                <span className="whitespace-nowrap">Todo guardado y al día</span>
              </>
            )}
          </div>
        )}
      </div>
    </header>
  );
};
