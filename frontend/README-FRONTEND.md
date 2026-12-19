# Frontend — RutaSegura SD (Guía de mejoras y despliegue en Vercel)

## 1. Diagnóstico inicial encontrado
Al revisar el código original del frontend (`frontend/`) se identificaron los siguientes problemas críticos para producción y experiencia de usuario:

1. **Rutas de API y fotos hardcodeadas (`/api/...`, `/uploads/...`):** Todas las llamadas dependían del proxy local de Vite (`localhost:5173 -> localhost:3000`). Al desplegar en **Vercel**, estas rutas fallaban con `404` y las fotografías de reportes quedaban rotas.
2. **Socket.IO acoplado al mismo origen (`io()`):** En Vercel, el frontend estático no tiene servidor Socket.IO en el mismo dominio; se requería una conexión configurable por variable de entorno con reconexión automática y fallback `['websocket', 'polling']`.
3. **Pantalla de entrada directa al mapa sin contexto:** El usuario abría la web sin explicación de qué hace la plataforma ni resumen del estado actual de Santo Domingo.
4. **Falta de sincronización en tiempo real entre vistas:** Solo el mapa escuchaba `nuevo_reporte`; el inicio y el simulador no se actualizaban en vivo.
5. **UX mejorable en móvil y verificador:** El verificador de fotos no mostraba vista previa de la imagen ni opción `Socavón`, no existía botón para copiar el resultado del verificador para WhatsApp, y faltaba configuración de SPA para Vercel (`vercel.json`).

---

## 2. Mejoras implementadas (sin eliminar funcionalidades ni inventar geografía)

### Integración con backend y preparación para Vercel
- **`frontend/src/config/api.js`:** Helpers `apiUrl(ruta)` y `mediaUrl(ruta)` controlados por `VITE_API_URL` (vacío en local para usar el proxy de Vite; URL pública del servidor en producción).
- **`frontend/src/config/socket.js`:** Cliente Socket.IO centralizado (`crearSocket()`) controlado por `VITE_SOCKET_URL` (hereda `VITE_API_URL` si no se define), con `transports: ['websocket', 'polling']` y reconexión automática.
- **`frontend/vercel.json`:** Configuración lista de Vite + rewrites SPA (`/(.*) -> /index.html`).
- **`frontend/.env.example`:** Plantilla documentada de variables de entorno para Vercel y entorno local.
- **`frontend/vite.config.js`:** `allowedHosts: true` habilitado para pruebas locales mediante túneles HTTPS.

### Diseño general y experiencia móvil/escritorio
- **`frontend/src/components/Inicio.jsx`:** Nueva pantalla de inicio con Hero informativo, 4 tarjetas KPI conectadas en tiempo real al backend (`pronostico`, `puntos-criticos`, `puntos-seguros`, `reportes` + Socket.IO), explicación de los 3 módulos, flujo en 3 pasos y enlaces a canales oficiales `.gob.ec`.
- **`frontend/src/App.jsx` y `frontend/index.html`:** Nuevo header responsive con logo SVG, favicon propio, tipografía *Plus Jakarta Sans* y navegación clara de 4 secciones (`Inicio`, `Mapa y rutas`, `Simulador`, `Verificar rumor`).

### Mapa, Simulador y Verificador
- **`frontend/src/components/MapaRutas.jsx`:** Conectado a `apiUrl`, `mediaUrl` y `crearSocket()`; indicador en vivo `Online/Offline`, 4 filtros táctiles independientes (`Seguros`, `Socavones`, `Inundables`, `Reportes 24h`), guía rápida no intrusiva y selector táctil de 5 tipos de incidente en el modal de reporte.
- **`frontend/src/components/Simulador.jsx`:** Conectado a `apiUrl` y `crearSocket()` para recibir reportes ciudadanos en tiempo real sobre las zonas simuladas, capa opcional de socavones documentados (`/api/puntos-criticos`), contornos orgánicos con doble capa de agua y HUD flotante.
- **`frontend/src/components/Verificador.jsx` y `Verificador.css`:** Conectado a `apiUrl` y `mediaUrl`; opción `Socavón` en análisis visual, vista previa de fotografía seleccionada, botón **Copiar para WhatsApp** y botón **Limpiar** conservando todos los avisos y validaciones originales.

---

## 3. Cómo desplegar en Vercel (paso a paso)

1. En **Vercel**, importar el repositorio `erickmaigua/hackaton-tsachitech-fest`.
2. Configurar el proyecto:
   - **Root Directory:** `frontend`
   - **Framework Preset:** `Vite`
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
3. Agregar las **Environment Variables** en Vercel (Settings → Environment Variables):
   - `VITE_API_URL` = URL pública del backend desplegado (ejemplo: `https://tu-backend.onrender.com`, sin barra `/` al final).
   - `VITE_SOCKET_URL` = *(opcional)* solo si Socket.IO corre en un host distinto al de la API; si es el mismo servidor, puede omitirse.
4. Hacer **Deploy**.
5. En el backend (responsabilidad del servidor), asegurarse de permitir el dominio de Vercel en CORS (`origin: '*'` o la URL exacta de Vercel) para REST y Socket.IO.
