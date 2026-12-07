import React, { useState } from 'react';

interface LoginScreenProps {
  onGoogleLogin: () => Promise<void>;
  logoDataUrl: string | null;
  notice?: string | null;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  onGoogleLogin,
  logoDataUrl,
  notice
}) => {
  const [loading, setLoading] = useState(false);

  const handleLoginClick = async () => {
    setLoading(true);
    try {
      await onGoogleLogin();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#F8FAFC] p-4 sm:p-6">
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex flex-col items-center text-center">
          <img
            src={logoDataUrl || '/logo-instalvert.svg'}
            alt="Logo"
            className="mb-4 h-20 w-20 rounded-xl border border-slate-200 bg-[#1B5E91] object-contain"
          />
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Gestión de Facturas y Presupuestos
          </h1>
          <p className="mt-1 text-base font-medium text-slate-600">
            Reformas, comunidades y servicios
          </p>
        </div>

        {notice && (
          <p
            role="alert"
            className="mt-6 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-center text-base font-semibold text-amber-900"
          >
            {notice}
          </p>
        )}

        <div className="mt-8">
          <button
            type="button"
            onClick={handleLoginClick}
            disabled={loading}
            className="flex min-h-[60px] w-full items-center justify-center gap-3.5 rounded-lg bg-[#1B5E91] px-5 py-3.5 text-lg font-bold text-white shadow-xs transition hover:bg-[#164d78] active:scale-[0.99] disabled:opacity-60"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-white p-1.5">
              <svg viewBox="0 0 24 24" className="h-6 w-6" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.74-.06-1.47-.19-2.18H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.06Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                />
              </svg>
            </span>
            <span>
              {loading ? 'Accediendo...' : 'Entrar con mi cuenta de Google'}
            </span>
          </button>
        </div>

        <p className="mt-5 text-center text-sm font-medium text-slate-500">
          Sesión permanente en este dispositivo · Disponible sin conexión
        </p>
      </div>
    </div>
  );
};
