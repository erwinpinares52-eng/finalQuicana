# Estructuras Metálicas Quicaña — tienda y panel del dueño

## Estructura del proyecto

```text
MiProyecto/
├── cliente/                  Página pública y reservas
│   ├── index.html
│   ├── app.js                Catálogo, reservas a medida y proyectos
│   ├── ventas.js             Productos terminados, visor y reservas de venta
│   └── mi-reserva.js         Consulta, reprogramación y cancelación
├── admin/                    Panel privado del dueño
│   ├── admin.html
│   ├── admin.js
│   └── agenda-admin.js
├── assets/
│   ├── js/
│   │   ├── supabase-config.js  URL y clave pública del proyecto
│   │   ├── supabase-client.js  Cliente, sincronización y RPCs
│   │   ├── stock.js
│   │   └── agenda.js
│   ├── css/ventas.css
│   ├── img/
│   ├── imagenes-proyectos/
│   └── fonts/
├── database/
│   └── supabase.sql           Tablas, políticas RLS, funciones RPC y Storage
└── README.md
```

**La base de datos elegida es Supabase.** Se retiró el esquema de Oracle. `localStorage` se conserva como caché. Cuando Supabase está configurado, la tienda usa claves locales públicas separadas de las claves privadas del panel (incluidas las reservas en caché) para que la carga del catálogo no sobrescriba los datos administrativos.

## 1. Crear y configurar Supabase

1. Crea un proyecto en [Supabase](https://supabase.com/).
2. En el panel del proyecto, abre **SQL Editor** y ejecuta todo el archivo `database/supabase.sql`.
3. En **Authentication → Users**, crea el usuario del dueño con su correo y contraseña. No habilites el registro público de usuarios para este panel.
4. Copia el UUID de ese usuario y autorízalo en SQL Editor ejecutando esta sentencia, sustituyendo el correo:

   ```sql
   insert into public.emq_admins (user_id)
   select id from auth.users where email = 'tu-correo@ejemplo.com'
   on conflict (user_id) do nothing;
   ```

5. En **Project Settings → API**, copia la **Project URL** y la clave **Publishable** (también se acepta la clave antigua `anon`). Abre `assets/js/supabase-config.js` y reemplaza los dos valores de ejemplo:

   ```js
   window.EMQ_SUPABASE_CONFIG = {
     url: 'https://TU-PROYECTO.supabase.co',
     publishableKey: 'TU_CLAVE_PUBLICA_SUPABASE'
   };
   ```

   En esa configuración solo debe ir la clave pública. **Nunca pongas `service_role`, contraseñas ni claves secretas en archivos del navegador.**

6. Publica la carpeta raíz `MiProyecto` en Netlify. Mantén la estructura de carpetas y no publiques solamente `cliente/`.

## 2. Qué sincroniza Supabase

- Las reservas de trabajos a medida se registran mediante la función `emq_create_work_reservation`; el código `EMQ-0001` se genera en la base de datos para evitar que distintos clientes reciban el mismo código.
- Las reservas de productos terminados se validan en una transacción con bloqueo de la fila principal. Así se vuelve a comprobar el stock disponible justo antes de confirmar la reserva y el precio/nombre se toman del producto guardado en Supabase, no de los datos enviados por el navegador.
- El panel del dueño sincroniza reservas, productos, ventas, movimientos de stock y configuración en `emq_app_state`. Sus guardados usan una función SQL transaccional que bloquea la fila y fusiona los pedidos nuevos antes de escribir, para reducir el riesgo de sobrescritura entre clientes y panel.
- El inicio de sesión del panel usa **Supabase Auth**. El usuario debe existir en Authentication y estar autorizado en `emq_admins`.
- La consulta de «Mi reserva» verifica el código junto con el celular. Las acciones de postergar y cancelar también se guardan mediante funciones de Supabase.
- Las fotos que se agregan desde el panel se comprimen y suben al bucket público `emq-product-images`. Cualquier visitante puede descargar una imagen mediante su URL pública; el listado de archivos, la carga y la eliminación quedan limitados al administrador autorizado.
- La información personal de las reservas no se entrega en la lectura pública del catálogo. El visitante recibe solo los datos de productos activos y el resumen mínimo necesario para calcular las unidades reservadas.

La tabla `emq_app_state` mantiene el estado del proyecto como un documento JSONB para conservar la estructura de datos que ya utiliza la aplicación. Es una implementación inicial adecuada para este proyecto; si el volumen crece, convendrá separar reservas, ventas, productos y movimientos en tablas relacionales.

## 3. Ampliación de imágenes del catálogo

En la sección **Catálogo**, cada tarjeta ahora tiene un botón de ampliación sobre la foto. Al abrirlo, se muestra la imagen a pantalla completa. Se puede avanzar o retroceder entre los productos de la categoría seleccionada con los botones, las flechas del teclado o el gesto de deslizar en móvil. Ampliar una imagen no agrega ni quita el producto de la reserva; al tocar el resto de la tarjeta se mantiene la selección habitual.

La sección **Productos terminados en venta** conserva su visor de varios ángulos, deslizamiento y navegación entre productos.

Las selecciones de la reserva muestran ahora una miniatura junto al nombre de cada modelo. La reserva conserva los nombres en el campo `productos` para mantener la compatibilidad y agrega `productosDetalle` con la imagen de cada modelo. La consulta de «Mi reserva» también muestra esas miniaturas cuando están disponibles.

La sección **Nosotros** incluye tarjetas animadas para Facebook, TikTok y Gmail. Por ahora abren las páginas generales de las plataformas (Gmail abre una ventana de redacción); reemplaza sus enlaces por los perfiles oficiales y el correo de contacto del taller cuando tengas esas direcciones.

## 4. Modo local y pruebas

Si `supabase-config.js` conserva los valores de ejemplo, la aplicación trabaja en modo local con `localStorage`. Ese modo sirve para probar la interfaz, pero los datos no se comparten entre dispositivos.

Con Supabase configurado, primero inicia sesión en `admin/admin.html`. En la primera conexión, el panel conserva los datos locales de ese navegador y los sincroniza como estado inicial. Los cambios posteriores se sincronizan con la nube. Para no perder información, descarga periódicamente una copia JSON desde **Configuración → Copia de seguridad y datos**.

Para desarrollo local, sirve la carpeta raíz `MiProyecto` con un servidor estático y abre:

- Tienda: `http://localhost:8000/cliente/index.html`
- Panel: `http://localhost:8000/admin/admin.html`

Abre ambas páginas desde el mismo origen. Supabase también requiere conexión a Internet y que el proyecto esté activo.

## 5. Importante antes de usarlo con clientes reales

- No uses una clave `service_role` en el navegador. La clave pública está diseñada para usarse con las políticas RLS y las funciones RPC que incluye `database/supabase.sql`.
- Revisa que el usuario del dueño esté añadido a `emq_admins`. Un usuario de Auth que no esté autorizado no podrá leer ni modificar el estado del panel.
- Mantén deshabilitado el registro público de cuentas de administrador.
- La configuración de métodos de pago se muestra a los clientes porque forma parte de las instrucciones de pago del sitio. Introduce únicamente los datos que quieras publicar.
- Las reservas de venta dependen de que el panel del dueño se haya conectado al menos una vez y haya subido el catálogo/stock inicial a Supabase.
- Después de ejecutar el SQL, prueba desde otro dispositivo: crea una reserva, verifica que aparezca en el panel, cambia su estado y comprueba que el stock se actualice.

## 6. Catálogo y productos en venta (separados)

- **Catálogo:** modelos a medida, con varias medidas y precios por modelo, fotos y visibilidad. Sin stock.
- **Productos en venta:** productos terminados, con precio, fotos y stock.

Los datos anteriores se separan solos la primera vez que el dueño abre el panel. No hace falta volver a ejecutar el SQL.

No se incluyó la clave ni la URL de tu proyecto porque son datos que debes copiar desde tu cuenta de Supabase. Hasta que completes esos dos campos y ejecutes el SQL, el proyecto seguirá usando el modo local de respaldo.


## 7. Actualización del panel del dueño y asistente Gemini

El menú **Catálogo** administra los modelos a medida y **Productos en venta** administra los terminados. El panel del dueño conserva su buscador Gemini y la tienda incluye un buscador Gemini público de solo lectura.

### Activar Gemini (obligatorio para usar la IA real)

La función se ejecuta en Supabase Edge Functions; la API Key nunca se coloca en HTML ni JavaScript del navegador.

1. En Google AI Studio crea una API Key de Gemini.
2. Instala/abre Supabase CLI y, desde la carpeta raíz del proyecto Supabase, inicia sesión y vincula el proyecto:
   `supabase login`
   `supabase link --project-ref TU_PROJECT_REF`
3. Configura los secretos (no los subas a GitHub):
   `supabase secrets set GEMINI_API_KEY=TU_API_KEY`
   `supabase secrets set SUPABASE_URL=https://TU-PROYECTO.supabase.co`
   `supabase secrets set SUPABASE_ANON_KEY=TU_CLAVE_PUBLICA`
   `supabase secrets set SUPABASE_SERVICE_ROLE_KEY=TU_SERVICE_ROLE`
4. Despliega la función:
   `supabase functions deploy catalog-assistant`
5. La función utiliza la clave `service_role` únicamente en el servidor para leer el JSONB de `emq_app_state`.

La búsqueda pública filtra los productos activos y envía a Gemini únicamente nombre, categoría, descripción, medidas, precio, stock y variantes. No consulta ni transmite reservas, ventas, teléfonos, credenciales o datos de clientes. No dispone de herramientas para modificar la base de datos. El panel del dueño sigue protegido por el inicio de sesión; la búsqueda pública solo expone información del catálogo activo.

**Importante:** el asistente es de solo lectura y la respuesta generada por IA debe contrastarse con el producto guardado. Los precios oficiales son los del catálogo, no una estimación generada por Gemini. Nunca publiques la `service_role` ni `GEMINI_API_KEY` en el frontend o repositorio.


## Añadir Quicaña a la pantalla de inicio (PWA)

La página del cliente y el panel del dueño incluyen el botón **Añadir a inicio**. La instalación requiere publicar el sitio mediante HTTPS (Netlify ya proporciona HTTPS). En navegadores compatibles aparecerá el diálogo nativo; en iPhone/iPad se muestran instrucciones para usar Compartir → Añadir a pantalla de inicio en Safari.

Se añadieron `manifest.webmanifest`, `sw.js`, iconos en `assets/pwa/` y `assets/js/pwa-install.js`. El service worker almacena únicamente recursos estáticos de la interfaz y excluye expresamente las rutas de autenticación, base de datos y funciones de Supabase; la instalación no sustituye ni modifica la autenticación.
