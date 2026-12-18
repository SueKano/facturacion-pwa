import React, { useEffect } from 'react';
import { AlertTriangle } from 'lucide-react';
import { DeleteTargetType } from '../types';

interface ConfirmDeleteModalProps {
  isOpen: boolean;
  targetType: DeleteTargetType;
  subtitle?: string;
  onCancel: () => void;
  onConfirm: () => void;
}

const EXACT_MESSAGES: Record<DeleteTargetType, string> = {
  documento: '¿Estás seguro de que quieres borrar este documento? Esta acción es irreversible.',
  cliente: '¿Estás seguro de que quieres borrar este cliente? Esta acción es irreversible.',
  partida: '¿Estás seguro de que quieres borrar este trabajo? Esta acción es irreversible.',
  capitulo:
    '¿Estás seguro de que quieres borrar este capítulo y todos los trabajos que contiene? Esta acción es irreversible.',
  trabajo_frecuente:
    '¿Estás seguro de que quieres borrar este trabajo frecuente? Esta acción es irreversible.'
};

export const ConfirmDeleteModal: React.FC<ConfirmDeleteModalProps> = ({
  isOpen,
  targetType,
  subtitle,
  onCancel,
  onConfirm
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const message = EXACT_MESSAGES[targetType];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-delete-title"
    >
      <div className="w-full max-w-lg rounded-xl border border-slate-300 bg-white p-6 shadow-xl sm:p-8">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-red-50 text-red-600">
          <AlertTriangle className="h-8 w-8" aria-hidden="true" />
        </div>

        <h2
          id="modal-delete-title"
          className="text-center text-xl font-bold leading-snug text-slate-900 sm:text-2xl"
        >
          {message}
        </h2>

        {subtitle && (
          <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-center text-base font-semibold text-slate-700">
            {subtitle}
          </div>
        )}

        <div className="mt-7 flex flex-col gap-3.5">
          <button
            type="button"
            onClick={onCancel}
            autoFocus
            className="min-h-[58px] w-full rounded-lg bg-[#1B5E91] px-6 py-3.5 text-lg font-bold text-white transition hover:bg-[#164d78]"
          >
            Cancelar
          </button>

          <button
            type="button"
            onClick={onConfirm}
            className="min-h-[58px] w-full rounded-lg bg-red-600 px-6 py-3.5 text-lg font-bold text-white transition hover:bg-red-700"
          >
            Sí, borrar definitivamente
          </button>
        </div>
      </div>
    </div>
  );
};
