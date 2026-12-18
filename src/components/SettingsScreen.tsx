import React, { useEffect, useRef, useState } from 'react';
import { Download, Lock, Unlock } from 'lucide-react';
import { PerfilEmpresa } from '../types';
import { formatInvoiceNumber, formatQuoteNumber } from '../utils/formatters';
import { usePwaInstall } from '../utils/pwaInstall';

interface SettingsScreenProps {
  perfil: PerfilEmpresa;
  onSavePerfil: (
    nuevoPerfil: PerfilEmpresa,
    options: { countersEdited: boolean }
  ) => Promise<void>;
  onLogout: () => Promise<void>;
  userEmail: string;
}

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  perfil,
  onSavePerfil,
  onLogout,
  userEmail
}) => {
  const isProfileIncomplete =
    !perfil.nombre_empresa.trim() || !perfil.cif.trim();
  const [isUnlocked, setIsUnlocked] = useState(isProfileIncomplete);
  const [formData, setFormData] = useState<PerfilEmpresa>({ ...perfil });
  const [savedBanner, setSavedBanner] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastPerfilUpdatedAtRef = useRef<string>(perfil.updated_at);
  // Perfil con el que se empezó a editar: sirve para saber si se tocaron los contadores a mano
  const editStartPerfilRef = useRef<PerfilEmpresa>(perfil);
  const { canInstallPrompt, isInstalled, triggerInstall } = usePwaInstall();

  useEffect(() => {
    const formWasEmpty =
      !formData.nombre_empresa.trim() && !formData.cif.trim();
    const incomingHasData =
      Boolean(perfil.nombre_empresa.trim()) || Boolean(perfil.cif.trim());
    const updatedExternally =
      perfil.updated_at !== lastPerfilUpdatedAtRef.current;

    if (updatedExternally && (!isUnlocked || (formWasEmpty && incomingHasData))) {
      setFormData({ ...perfil });
      editStartPerfilRef.current = perfil;
      setIsUnlocked(!perfil.nombre_empresa.trim() || !perfil.cif.trim());
    }
    lastPerfilUpdatedAtRef.current = perfil.updated_at;
  }, [perfil, isUnlocked, formData.nombre_empresa, formData.cif]);

  const handleUnlock = () => {
    setFormData({ ...perfil });
    editStartPerfilRef.current = perfil;
    setIsUnlocked(true);
    setSavedBanner(false);
  };

  const handleCancelEdit = () => {
    setFormData({ ...perfil });
    editStartPerfilRef.current = perfil;
    setIsUnlocked(false);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const updated: PerfilEmpresa = {
      ...formData,
      proximo_num_factura: Math.max(1, Number(formData.proximo_num_factura) || 1),
      proximo_num_presupuesto: Math.max(
        1,
        Number(formData.proximo_num_presupuesto) || 1
      ),
      anio_facturacion:
        Number(formData.anio_facturacion) || new Date().getFullYear(),
      updated_at: new Date().toISOString()
    };
    const editStart = editStartPerfilRef.current;
    const countersEdited =
      updated.proximo_num_factura !== editStart.proximo_num_factura ||
      updated.proximo_num_presupuesto !== editStart.proximo_num_presupuesto ||
      updated.anio_facturacion !== editStart.anio_facturacion;
    await onSavePerfil(updated, { countersEdited });
    setIsUnlocked(false);
    setSavedBanner(true);
  };

  const handleLogoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const rawDataUrl = reader.result;
      const img = new Image();
      img.onload = () => {
        const maxSide = 512;
        const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
        const targetWidth = Math.max(1, Math.round(img.width * scale));
        const targetHeight = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetWidth;
        canvas.height = targetHeight;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
          const pngUrl = canvas.toDataURL('image/png');
          setFormData((prev) => ({
            ...prev,
            logo_data_url: pngUrl
          }));
        } else {
          setFormData((prev) => ({
            ...prev,
            logo_data_url: rawDataUrl
          }));
        }
      };
      img.onerror = () => {
        setFormData((prev) => ({
          ...prev,
          logo_data_url: rawDataUrl
        }));
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  };

  const previewInvoiceNum = formatInvoiceNumber(
    formData.proximo_num_factura,
    formData.anio_facturacion
  );
  const previewQuoteNum = formatQuoteNumber(formData.proximo_num_presupuesto);
  const portadaActiva = formData.portada_activa !== false;

  return (
    <main className="mx-auto max-w-3xl px-4 py-6 pb-24 space-y-5">
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">
              Datos de la Empresa
            </h1>
            <p className="mt-0.5 text-base text-slate-600">
              {isUnlocked
                ? 'Ya puedes cambiar los datos. Al terminar pulsa "Guardar cambios".'
                : 'Los datos están bloqueados con candado para no borrarlos sin querer.'}
            </p>
          </div>

          {!isUnlocked ? (
            <button
              type="button"
              onClick={handleUnlock}
              className="flex min-h-[52px] items-center justify-center gap-2 rounded-lg bg-[#1B5E91] px-5 py-3 text-base font-bold text-white hover:bg-[#164d78]"
            >
              <Unlock className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span>Modificar datos de empresa</span>
            </button>
          ) : (
            <span className="inline-flex min-h-[48px] items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-base font-semibold text-amber-900">
              <Unlock className="h-4 w-4" aria-hidden="true" />
              <span>Modo edición</span>
            </span>
          )}
        </div>

        {savedBanner && (
          <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-base font-semibold text-emerald-900">
            Cambios guardados y bloqueados de nuevo.
          </div>
        )}
      </section>

      <form onSubmit={handleSave} className="space-y-5">
        {/* Logotipo */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <h2 className="text-lg font-bold text-slate-900">Logo corporativo</h2>
            {!isUnlocked && (
              <span className="flex items-center gap-1 text-sm font-medium text-slate-500">
                <Lock className="h-4 w-4" aria-hidden="true" /> Bloqueado
              </span>
            )}
          </div>

          <div className="mt-4 flex flex-col items-center gap-5 sm:flex-row">
            {/* Sin deformar ni recortar, como sale en el PDF */}
            {formData.logo_data_url ? (
              <img
                src={formData.logo_data_url}
                alt="Logo de la empresa"
                className="h-20 w-auto max-w-[200px] shrink-0 object-contain"
              />
            ) : (
              <img
                src="/logo-instalvert.svg"
                alt="Logo de la empresa"
                className="h-20 w-20 shrink-0 rounded-lg"
              />
            )}

            {isUnlocked ? (
              <div className="flex flex-wrap gap-2.5">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml"
                  onChange={handleLogoFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[48px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-base font-semibold text-slate-800 hover:bg-slate-50"
                >
                  Cambiar imagen de logo
                </button>

                {formData.logo_data_url && (
                  <button
                    type="button"
                    onClick={() =>
                      setFormData((prev) => ({ ...prev, logo_data_url: null }))
                    }
                    className="min-h-[48px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-base font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Restaurar logo por defecto
                  </button>
                )}
              </div>
            ) : (
              <p className="text-base text-slate-600">
                Aparece en la cabecera de facturas y presupuestos PDF.
              </p>
            )}
          </div>
        </section>

        {/* Contadores */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <h2 className="text-lg font-bold text-slate-900">
              Números de factura y presupuesto
            </h2>
            {!isUnlocked && (
              <span className="flex items-center gap-1 text-sm font-medium text-slate-500">
                <Lock className="h-4 w-4" aria-hidden="true" /> Bloqueado
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-base font-semibold text-slate-700">
                Próximo número de presupuesto
              </label>
              <input
                type="number"
                min={1}
                disabled={!isUnlocked}
                value={formData.proximo_num_presupuesto}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    proximo_num_presupuesto: parseInt(e.target.value, 10) || 1
                  })
                }
                className="min-h-[50px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-lg font-bold text-slate-900 tabular-nums disabled:bg-slate-100 disabled:text-slate-600"
              />
              <span className="mt-1 block text-sm font-medium text-slate-500 tabular-nums">
                El siguiente saldrá como: {previewQuoteNum}
              </span>
            </div>

            <div>
              <label className="mb-1 block text-base font-semibold text-slate-700">
                Próximo número de factura ({formData.anio_facturacion})
              </label>
              <input
                type="number"
                min={1}
                disabled={!isUnlocked}
                value={formData.proximo_num_factura}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    proximo_num_factura: parseInt(e.target.value, 10) || 1
                  })
                }
                className="min-h-[50px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-lg font-bold text-slate-900 tabular-nums disabled:bg-slate-100 disabled:text-slate-600"
              />
              <span className="mt-1 block text-sm font-medium text-slate-500 tabular-nums">
                La siguiente saldrá como: {previewInvoiceNum}
              </span>
            </div>
          </div>
        </section>

        {/* Carta de presentación de los presupuestos */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <h2 className="text-lg font-bold text-slate-900">
              Carta de presentación
            </h2>
            {!isUnlocked && (
              <span className="flex items-center gap-1 text-sm font-medium text-slate-500">
                <Lock className="h-4 w-4" aria-hidden="true" /> Bloqueado
              </span>
            )}
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-base text-slate-600">
              {portadaActiva
                ? 'Sale como primera página en el PDF de todos los presupuestos.'
                : 'Los presupuestos salen sin carta de presentación.'}
            </p>
            <button
              type="button"
              role="switch"
              aria-checked={portadaActiva}
              disabled={!isUnlocked}
              onClick={() =>
                setFormData({ ...formData, portada_activa: !portadaActiva })
              }
              className={`min-h-[48px] shrink-0 rounded-lg border px-5 py-2 text-base font-bold transition disabled:opacity-60 ${
                portadaActiva
                  ? 'border-[#1B5E91] bg-[#1B5E91] text-white'
                  : 'border-slate-300 bg-white text-slate-700'
              }`}
            >
              {portadaActiva ? 'Activada' : 'Desactivada'}
            </button>
          </div>

          {portadaActiva && (
            <div>
              <label className="mb-1 block text-base font-semibold text-slate-700">
                Título de la carta
              </label>
              <input
                type="text"
                disabled={!isUnlocked}
                value={formData.portada_titulo ?? 'División Reformas'}
                onChange={(e) =>
                  setFormData({ ...formData, portada_titulo: e.target.value })
                }
                placeholder="Ej: División Reformas"
                className="min-h-[50px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-lg font-semibold text-slate-900 disabled:bg-slate-100 disabled:text-slate-700"
              />
            </div>
          )}
        </section>

        {/* Datos fiscales */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <h2 className="text-lg font-bold text-slate-900">Datos fiscales</h2>
            {!isUnlocked && (
              <span className="flex items-center gap-1 text-sm font-medium text-slate-500">
                <Lock className="h-4 w-4" aria-hidden="true" /> Solo lectura
              </span>
            )}
          </div>

          <div className="space-y-4">
            <div>
              <label className="mb-1 block text-base font-semibold text-slate-700">
                Nombre comercial (opcional)
              </label>
              <input
                type="text"
                disabled={!isUnlocked}
                value={formData.nombre_comercial || ''}
                onChange={(e) =>
                  setFormData({ ...formData, nombre_comercial: e.target.value })
                }
                placeholder="Ej: INSTALVERT"
                className="min-h-[50px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-lg font-semibold text-slate-900 disabled:bg-slate-100 disabled:text-slate-700"
              />
              <p className="mt-1 text-sm text-slate-500">
                Sale en grande en la cabecera de facturas y presupuestos, con la
                razón social debajo.
              </p>
            </div>

            <div>
              <label className="mb-1 block text-base font-semibold text-slate-700">
                Razón social
              </label>
              <input
                type="text"
                disabled={!isUnlocked}
                value={formData.nombre_empresa}
                onChange={(e) =>
                  setFormData({ ...formData, nombre_empresa: e.target.value })
                }
                placeholder="Ej: Reformas y Obras S.L."
                className="min-h-[50px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-lg font-semibold text-slate-900 disabled:bg-slate-100 disabled:text-slate-700"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-base font-semibold text-slate-700">
                  CIF
                </label>
                <input
                  type="text"
                  disabled={!isUnlocked}
                  value={formData.cif}
                  onChange={(e) =>
                    setFormData({ ...formData, cif: e.target.value })
                  }
                  placeholder="Ej: B-00000000"
                  className="min-h-[50px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-lg font-semibold text-slate-900 tabular-nums disabled:bg-slate-100 disabled:text-slate-700"
                />
              </div>

              <div>
                <label className="mb-1 block text-base font-semibold text-slate-700">
                  Teléfonos
                </label>
                <input
                  type="text"
                  disabled={!isUnlocked}
                  value={formData.telefonos}
                  onChange={(e) =>
                    setFormData({ ...formData, telefonos: e.target.value })
                  }
                  placeholder="Ej: 600 000 000"
                  className="min-h-[50px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-lg font-semibold text-slate-900 tabular-nums disabled:bg-slate-100 disabled:text-slate-700"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-base font-semibold text-slate-700">
                Dirección
              </label>
              <input
                type="text"
                disabled={!isUnlocked}
                value={formData.direccion}
                onChange={(e) =>
                  setFormData({ ...formData, direccion: e.target.value })
                }
                placeholder="Ej: C/ Mayor Nº 10, Madrid 28001"
                className="min-h-[50px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-lg font-semibold text-slate-900 disabled:bg-slate-100 disabled:text-slate-700"
              />
            </div>

            <div>
              <label className="mb-1 block text-base font-semibold text-slate-700">
                Email
              </label>
              <input
                type="email"
                disabled={!isUnlocked}
                value={formData.email}
                onChange={(e) =>
                  setFormData({ ...formData, email: e.target.value })
                }
                placeholder="Ej: contacto@tuempresa.com"
                className="min-h-[50px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-lg font-semibold text-slate-900 disabled:bg-slate-100 disabled:text-slate-700"
              />
            </div>

            <div>
              <label className="mb-1 block text-base font-semibold text-slate-700">
                Cuenta bancaria (IBAN)
              </label>
              <input
                type="text"
                disabled={!isUnlocked}
                value={formData.iban}
                onChange={(e) =>
                  setFormData({ ...formData, iban: e.target.value })
                }
                placeholder="Ej: ES00 0000 0000 0000 0000 0000"
                className="min-h-[50px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-lg font-bold text-slate-900 tabular-nums disabled:bg-slate-100 disabled:text-slate-700"
              />
            </div>

            <div>
              <label className="mb-1 block text-base font-semibold text-slate-700">
                Cláusula fija de garantía
              </label>
              <input
                type="text"
                disabled={!isUnlocked}
                value={formData.clausula_garantia}
                onChange={(e) =>
                  setFormData({ ...formData, clausula_garantia: e.target.value })
                }
                className="min-h-[50px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-lg font-semibold text-slate-900 disabled:bg-slate-100 disabled:text-slate-700"
              />
            </div>
          </div>

          {isUnlocked && (
            <div className="flex flex-col gap-3 pt-3 sm:flex-row">
              <button
                type="submit"
                className="min-h-[54px] flex-1 rounded-lg bg-[#1B5E91] px-5 py-3 text-lg font-bold text-white hover:bg-[#164d78]"
              >
                Guardar cambios
              </button>
              <button
                type="button"
                onClick={handleCancelEdit}
                className="min-h-[54px] rounded-lg border border-slate-300 bg-white px-5 py-3 text-lg font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
            </div>
          )}
        </section>
      </form>

      {!isInstalled && (
        <section className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-2xs sm:flex-row sm:items-center">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Aplicación en el dispositivo
            </h2>
            <p className="mt-0.5 text-base text-slate-600">
              {canInstallPrompt
                ? 'Instala la aplicación para abrirla directamente desde tu pantalla de inicio.'
                : 'Para instalarla, abre el menú del navegador (⋮) y pulsa "Instalar aplicación" o "Añadir a pantalla de inicio".'}
            </p>
          </div>
          {canInstallPrompt && (
            <button
              type="button"
              onClick={triggerInstall}
              className="flex min-h-[48px] shrink-0 items-center justify-center gap-2 rounded-lg bg-[#1B5E91] px-5 py-2.5 text-base font-bold text-white hover:bg-[#164d78]"
            >
              <Download className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span>Instalar aplicación</span>
            </button>
          )}
        </section>
      )}

      <section className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-2xs sm:flex-row sm:items-center">
        <div>
          <span className="block text-sm font-medium text-slate-500">
            Sesión iniciada como
          </span>
          <span className="text-lg font-bold text-slate-900">{userEmail}</span>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="min-h-[48px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-base font-semibold text-slate-700 hover:bg-slate-50"
        >
          Cerrar sesión
        </button>
      </section>
    </main>
  );
};
