# Guía de Configuración: Supabase + Google OAuth

Esta guía explica cómo conectar la aplicación con tu cuenta de **Supabase** para que todos los presupuestos, facturas, clientes y ajustes se sincronicen automáticamente entre el móvil Android y el ordenador.

> **Nota importante:** La aplicación está diseñada con arquitectura **Offline-First**. Incluso antes de configurar Supabase (o cuando no haya cobertura en un portal o sótano), la app funciona al 100% guardando todo en la memoria interna del dispositivo (`IndexedDB` + `localStorage`) y sincroniza automáticamente en cuanto detecta conexión y sesión activa.

---

## Paso 1: Crear las tablas en Supabase (SQL Editor)

1. Entra en [https://supabase.com](https://supabase.com) y abre tu proyecto.
2. En el menú lateral izquierdo, pulsa en **SQL Editor** -> **New query**.
3. Copia todo el contenido del archivo [`supabase/schema.sql`](./supabase/schema.sql) de este proyecto, pégalo en el editor y pulsa **Run**.
4. Esto creará las 4 tablas (`perfil_empresa`, `clientes`, `documentos` y `trabajos_frecuentes`) con sus políticas de seguridad **RLS** activadas para el usuario autenticado.

---

## Paso 2: Configurar las variables de entorno (`.env`)

1. En tu proyecto de Supabase, ve a **Project Settings (icono de engranaje)** -> **API**.
2. Copia el **Project URL** y la clave **`anon` `public`**.
3. En la raíz de la carpeta `facturacion-beto`, crea un archivo llamado `.env` (puedes duplicar `.env.example`) con este contenido:

```env
VITE_SUPABASE_URL=https://xxxxxxxxxxxx.supabase.co
VITE_SUPABASE_ANON_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
```

---

## Paso 3: Activar Google OAuth en Supabase

1. Abre [Google Cloud Console](https://console.cloud.google.com/) con tu cuenta de Google.
2. Ve a **APIs y servicios** -> **Pantalla de consentimiento de OAuth**:
   - Selecciona **Externo**, rellena el nombre de la aplicación (`Gestión de Facturas`) y el correo de soporte.
3. Ve a **Credenciales** -> **Crear credenciales** -> **ID de cliente de OAuth**:
   - Tipo de aplicación: **Aplicación web**.
   - En **Orígenes de JavaScript autorizados**, añade la URL de tu app (por ejemplo `http://localhost:5173` y tu dominio de producción en Vercel/Netlify).
   - En **URI de redireccionamiento autorizados**, pega la URL de Callback que te da Supabase en **Authentication -> Providers -> Google** (tiene el formato `https://<tu-proyecto>.supabase.co/auth/v1/callback`).
4. Copia el **ID de cliente (Client ID)** y el **Secreto del cliente (Client Secret)** que te muestra Google.
5. Vuelve a **Supabase** -> **Authentication** -> **Providers** -> **Google**:
   - Activa el interruptor **Enable Sign in with Google**.
   - Pega el **Client ID** y el **Client Secret** y pulsa **Save**.
6. Por último, en **Supabase** -> **Authentication** -> **URL Configuration**:
   - En **Site URL**, pon la dirección donde publiques la web (o `http://localhost:5173` en local).
   - En **Redirect URLs**, añade `http://localhost:5173/**` y la URL de tu dominio en producción (`https://tu-dominio.vercel.app/**`).

---

## Paso 4: Arrancar o Compilar la PWA

```bash
# Instalar dependencias con pnpm
pnpm install

# Ejecutar en modo desarrollo
pnpm dev

# Compilar para producción (PWA lista para instalar en Android y PC)
pnpm build
```
