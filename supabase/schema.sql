-- ============================================================================
-- GESTIÓN DE FACTURAS Y PRESUPUESTOS - ESQUEMA SQL PARA SUPABASE
-- Copia y pega este script completo en el SQL Editor de tu proyecto Supabase
-- y pulsa "Run".
-- ============================================================================

-- Extensión para generar UUIDs
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Función auxiliar para actualizar automáticamente la columna updated_at
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ============================================================================
-- 1. TABLA: perfil_empresa
-- Guarda los datos fiscales de la empresa, logo y contadores de numeración
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.perfil_empresa (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  nombre_empresa TEXT NOT NULL DEFAULT '',
  nombre_comercial TEXT NOT NULL DEFAULT '',
  cif TEXT NOT NULL DEFAULT '',
  direccion TEXT NOT NULL DEFAULT '',
  telefonos TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  iban TEXT NOT NULL DEFAULT '',
  clausula_garantia TEXT NOT NULL DEFAULT 'Esta Factura Garantiza el trabajo realizado por 3 años.',
  logo_data_url TEXT DEFAULT NULL,
  portada_activa BOOLEAN NOT NULL DEFAULT TRUE,
  portada_titulo TEXT NOT NULL DEFAULT 'División Reformas',
  proximo_num_factura INTEGER NOT NULL DEFAULT 1,
  proximo_num_presupuesto INTEGER NOT NULL DEFAULT 1,
  anio_facturacion INTEGER NOT NULL DEFAULT EXTRACT(YEAR FROM CURRENT_DATE)::INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT perfil_empresa_user_id_unique UNIQUE (user_id)
);

-- Bases de datos creadas antes de existir el nombre comercial
ALTER TABLE public.perfil_empresa
  ADD COLUMN IF NOT EXISTS nombre_comercial TEXT NOT NULL DEFAULT '';

-- Bases de datos creadas antes de existir la carta de presentación de los presupuestos
ALTER TABLE public.perfil_empresa
  ADD COLUMN IF NOT EXISTS portada_activa BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS portada_titulo TEXT NOT NULL DEFAULT 'División Reformas';

DROP TRIGGER IF EXISTS trg_perfil_empresa_updated_at ON public.perfil_empresa;
CREATE TRIGGER trg_perfil_empresa_updated_at
  BEFORE UPDATE ON public.perfil_empresa
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 2. TABLA: clientes
-- Agenda reutilizable de Clientes y Comunidades de Propietarios
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.clientes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  nombre TEXT NOT NULL,
  cif TEXT NOT NULL DEFAULT '',
  direccion TEXT NOT NULL DEFAULT '',
  codigo_postal TEXT NOT NULL DEFAULT '',
  ciudad TEXT NOT NULL DEFAULT 'Madrid',
  telefono TEXT NOT NULL DEFAULT '',
  info_adicional TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Bases de datos creadas antes de existir el campo libre del cliente
ALTER TABLE public.clientes
  ADD COLUMN IF NOT EXISTS info_adicional TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_clientes_user_id ON public.clientes(user_id);
CREATE INDEX IF NOT EXISTS idx_clientes_nombre ON public.clientes(nombre);

DROP TRIGGER IF EXISTS trg_clientes_updated_at ON public.clientes;
CREATE TRIGGER trg_clientes_updated_at
  BEFORE UPDATE ON public.clientes
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 3. TABLA: documentos
-- Almacena todos los Presupuestos y Facturas con copia estática del cliente
-- y array JSONB de partidas para preservar el documento histórico intacto
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.documentos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  tipo TEXT NOT NULL CHECK (tipo IN ('presupuesto', 'factura')),
  numero TEXT NOT NULL,
  referencia TEXT NOT NULL DEFAULT '',
  fecha DATE NOT NULL DEFAULT CURRENT_DATE,
  ubicacion_obra TEXT NOT NULL DEFAULT '',
  cliente_id UUID DEFAULT NULL,
  cliente_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  partidas JSONB NOT NULL DEFAULT '[]'::jsonb,
  iva_porcentaje NUMERIC(5,2) NOT NULL DEFAULT 10,
  base_imponible NUMERIC(12,2) NOT NULL DEFAULT 0,
  iva_importe NUMERIC(12,2) NOT NULL DEFAULT 0,
  total NUMERIC(12,2) NOT NULL DEFAULT 0,
  notas TEXT NOT NULL DEFAULT '',
  presupuesto_origen_id UUID DEFAULT NULL,
  presupuesto_origen_numero TEXT DEFAULT NULL,
  convertido_factura_id UUID DEFAULT NULL,
  convertido_factura_numero TEXT DEFAULT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_documentos_user_id ON public.documentos(user_id);
CREATE INDEX IF NOT EXISTS idx_documentos_tipo ON public.documentos(tipo);
CREATE INDEX IF NOT EXISTS idx_documentos_fecha ON public.documentos(fecha DESC);

DROP TRIGGER IF EXISTS trg_documentos_updated_at ON public.documentos;
CREATE TRIGGER trg_documentos_updated_at
  BEFORE UPDATE ON public.documentos
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 4. TABLA: trabajos_frecuentes
-- Memoria inteligente de títulos y descripciones de trabajos habituales
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.trabajos_frecuentes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  titulo TEXT NOT NULL,
  descripcion TEXT NOT NULL DEFAULT '',
  precio_orientativo NUMERIC(12,2) NOT NULL DEFAULT 0,
  usos INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_trabajos_frecuentes_user_id ON public.trabajos_frecuentes(user_id);

DROP TRIGGER IF EXISTS trg_trabajos_frecuentes_updated_at ON public.trabajos_frecuentes;
CREATE TRIGGER trg_trabajos_frecuentes_updated_at
  BEFORE UPDATE ON public.trabajos_frecuentes
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 5. SEGURIDAD: ROW LEVEL SECURITY (RLS) PARA USUARIO AUTENTICADO
-- ============================================================================
-- Permiso de acceso a las tablas para quien ha iniciado sesión. Sin él Supabase
-- responde 403 (permission denied) aunque existan las políticas RLS de abajo,
-- que siguen limitando cada cuenta a sus propias filas.
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON public.perfil_empresa, public.clientes, public.documentos, public.trabajos_frecuentes
  TO authenticated;

-- Aviso de actividad para el workflow keep-supabase-alive de GitHub (evita la pausa
-- por inactividad). Solo devuelve true y no lee ninguna tabla.
CREATE OR REPLACE FUNCTION public.keep_alive()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$ SELECT true $$;

ALTER TABLE public.perfil_empresa ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clientes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.documentos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trabajos_frecuentes ENABLE ROW LEVEL SECURITY;

-- Políticas para perfil_empresa
DROP POLICY IF EXISTS "perfil_empresa_select_own" ON public.perfil_empresa;
CREATE POLICY "perfil_empresa_select_own"
  ON public.perfil_empresa FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "perfil_empresa_insert_own" ON public.perfil_empresa;
CREATE POLICY "perfil_empresa_insert_own"
  ON public.perfil_empresa FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "perfil_empresa_update_own" ON public.perfil_empresa;
CREATE POLICY "perfil_empresa_update_own"
  ON public.perfil_empresa FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "perfil_empresa_delete_own" ON public.perfil_empresa;
CREATE POLICY "perfil_empresa_delete_own"
  ON public.perfil_empresa FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

-- Políticas para clientes
DROP POLICY IF EXISTS "clientes_select_own" ON public.clientes;
CREATE POLICY "clientes_select_own"
  ON public.clientes FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "clientes_insert_own" ON public.clientes;
CREATE POLICY "clientes_insert_own"
  ON public.clientes FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "clientes_update_own" ON public.clientes;
CREATE POLICY "clientes_update_own"
  ON public.clientes FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "clientes_delete_own" ON public.clientes;
CREATE POLICY "clientes_delete_own"
  ON public.clientes FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

-- Políticas para documentos
DROP POLICY IF EXISTS "documentos_select_own" ON public.documentos;
CREATE POLICY "documentos_select_own"
  ON public.documentos FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "documentos_insert_own" ON public.documentos;
CREATE POLICY "documentos_insert_own"
  ON public.documentos FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "documentos_update_own" ON public.documentos;
CREATE POLICY "documentos_update_own"
  ON public.documentos FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "documentos_delete_own" ON public.documentos;
CREATE POLICY "documentos_delete_own"
  ON public.documentos FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

-- Políticas para trabajos_frecuentes
DROP POLICY IF EXISTS "trabajos_frecuentes_select_own" ON public.trabajos_frecuentes;
CREATE POLICY "trabajos_frecuentes_select_own"
  ON public.trabajos_frecuentes FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "trabajos_frecuentes_insert_own" ON public.trabajos_frecuentes;
CREATE POLICY "trabajos_frecuentes_insert_own"
  ON public.trabajos_frecuentes FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "trabajos_frecuentes_update_own" ON public.trabajos_frecuentes;
CREATE POLICY "trabajos_frecuentes_update_own"
  ON public.trabajos_frecuentes FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "trabajos_frecuentes_delete_own" ON public.trabajos_frecuentes;
CREATE POLICY "trabajos_frecuentes_delete_own"
  ON public.trabajos_frecuentes FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

-- ============================================================================
-- 6. TRIGGER AUTOMÁTICO AL INICIAR SESIÓN POR PRIMERA VEZ
-- Crea el perfil vacío de empresa para que el usuario rellene sus datos
-- ============================================================================
CREATE OR REPLACE FUNCTION public.handle_new_user_perfil()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.perfil_empresa (
    user_id,
    nombre_empresa,
    cif,
    direccion,
    telefonos,
    email,
    iban,
    clausula_garantia,
    proximo_num_factura,
    proximo_num_presupuesto,
    anio_facturacion
  ) VALUES (
    NEW.id,
    '',
    '',
    '',
    '',
    COALESCE(NEW.email, ''),
    '',
    'Esta Factura Garantiza el trabajo realizado por 3 años.',
    1,
    1,
    EXTRACT(YEAR FROM CURRENT_DATE)::INTEGER
  )
  ON CONFLICT (user_id) DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_auth_user_created_instalvert ON auth.users;
DROP TRIGGER IF EXISTS on_auth_user_created_perfil ON auth.users;
CREATE TRIGGER on_auth_user_created_perfil
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user_perfil();
