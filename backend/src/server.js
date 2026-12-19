const fs = require('fs');
const http = require('http');
const path = require('path');
const express = require('express');
const cors = require('cors');
const multer = require('multer');
const { Server } = require('socket.io');
const dotenv = require('dotenv');
const rateLimit = require('express-rate-limit');

// Carga variables de entorno desde la raíz del repo y/o backend/.env
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../.env'), override: true });

const db = require('./db');
const { analizarFoto } = require('./ia');
const simuladorRouter = require('./modulos/simulador');
const verificadorRouter = require('./modulos/verificador');
const { savePhoto, UPLOADS_DIR, MIME_EXTENSIONS } = require('./storage');

const PORT = Number(process.env.PORT) || 3000;
const PUNTOS_SEGUROS_PATH = path.resolve(__dirname, '../data/puntos-seguros.json');
const PUNTOS_CRITICOS_PATH = path.resolve(__dirname, '../data/puntos-criticos.json');

const app = express();
app.set('trust proxy', 1);
const server = http.createServer(app);

const allowedOrigins = (process.env.CORS_ORIGINS || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);
const isProduction = process.env.NODE_ENV === 'production';
const developmentOrigins = ['http://localhost:5173', 'http://127.0.0.1:5173'];
const effectiveOrigins = allowedOrigins.length > 0
  ? allowedOrigins
  : (isProduction ? [] : developmentOrigins);
const corsOptions = {
  origin(origin, callback) {
    if (!origin || effectiveOrigins.includes(origin)) {
      callback(null, true);
    } else {
      callback(Object.assign(new Error('Origen no autorizado por CORS.'), { status: 403 }));
    }
  },
  methods: ['GET', 'POST', 'OPTIONS'],
  credentials: true
};
const io = new Server(server, {
  cors: corsOptions
});

app.use(cors(corsOptions));
app.use(express.json({ limit: process.env.JSON_LIMIT || '1mb' }));
app.use('/uploads', express.static(UPLOADS_DIR));
app.use('/api', rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.RATE_LIMIT_MAX || 300),
  standardHeaders: 'draft-7',
  legacyHeaders: false
}));

app.get('/health', async (_req, res) => {
  try {
    const database = await db.healthcheck();
    res.json({ status: 'ok', database });
  } catch (error) {
    console.error('Healthcheck falló:', error);
    res.status(503).json({ status: 'degraded', error: 'Base de datos no disponible.' });
  }
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter(_req, file, cb) {
    if (Object.keys(MIME_EXTENSIONS).includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(Object.assign(new Error('Tipo de archivo no permitido.'), { status: 400 }), false);
    }
  }
});

const TIPOS_VALIDOS = new Set(['inundacion', 'socavon', 'bloqueo', 'deslave', 'otro']);
const GRAVEDADES_VALIDAS = new Set(['baja', 'media', 'alta']);

// ==================== UTILIDADES GEOGRÁFICAS ====================

function haversineMetros(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (g) => (g * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Crea un polígono cuadrado de ~80 m de lado alrededor de un punto (40 m de radio)
function crearCuadradoEvitar(lat, lng, ladoMetros = 80) {
  const mitad = ladoMetros / 2;
  const dLat = mitad / 111320;
  const cosLat = Math.max(Math.cos((lat * Math.PI) / 180), 0.01);
  const dLng = mitad / (111320 * cosLat);

  const anillo = [
    [lng - dLng, lat - dLat],
    [lng + dLng, lat - dLat],
    [lng + dLng, lat + dLat],
    [lng - dLng, lat + dLat],
    [lng - dLng, lat - dLat]
  ];
  return [anillo];
}

// Verifica si un punto (lng, lat) cae dentro de un anillo poligonal (ray-casting)
function puntoEnAnillo(lng, lat, anillo) {
  let dentro = false;
  for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
    const xi = anillo[i][0];
    const yi = anillo[i][1];
    const xj = anillo[j][0];
    const yj = anillo[j][1];
    const intersecta =
      yi > lat !== yj > lat &&
      lng < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersecta) dentro = !dentro;
  }
  return dentro;
}

function leerPuntosSeguros() {
  const raw = fs.readFileSync(PUNTOS_SEGUROS_PATH, 'utf8');
  return JSON.parse(raw);
}

function leerPuntosCriticos() {
  if (!fs.existsSync(PUNTOS_CRITICOS_PATH)) return [];
  const raw = fs.readFileSync(PUNTOS_CRITICOS_PATH, 'utf8');
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed : [];
}

async function obtenerReportesUltimas24h() {
  return db.listarReportes24h();
}

// Consulta opcional al módulo simulador de Leonel para sumar zonas inundadas a evitar
async function obtenerPoligonosSimulador() {
  try {
    const respPronostico = await fetch(
      `http://127.0.0.1:${PORT}/api/simulador/pronostico`,
      { signal: AbortSignal.timeout(2000) }
    );
    if (!respPronostico.ok) return [];
    const pronostico = await respPronostico.json();
    const lluvia = Number(pronostico?.lluvia_24h_mm);
    if (!Number.isFinite(lluvia) || lluvia <= 0) return [];

    const respZonas = await fetch(
      `http://127.0.0.1:${PORT}/api/simulador/zonas?lluvia_mm=${encodeURIComponent(lluvia)}`,
      { signal: AbortSignal.timeout(2000) }
    );
    if (!respZonas.ok) return [];
    const geojson = await respZonas.json();
    if (!Array.isArray(geojson?.features)) return [];

    const poligonos = [];
    for (const feature of geojson.features) {
      const geom = feature?.geometry;
      if (!geom) continue;
      if (geom.type === 'Polygon' && Array.isArray(geom.coordinates)) {
        poligonos.push(geom.coordinates);
      } else if (geom.type === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
        poligonos.push(...geom.coordinates);
      }
    }
    return poligonos;
  } catch {
    return [];
  }
}

// Obtiene la clave ORS válida desde variables de entorno (ignorando placeholders)
function obtenerClaveORS() {
  const raw = String(process.env.ORS_API_KEY || '').trim();
  if (!raw || /^(tu[_-]?clave|your[_-]?api|placeholder|changeme)/i.test(raw)) {
    return null;
  }
  return raw;
}

// Verifica si algún vértice de una ruta LineString cae dentro de los polígonos a evitar
function detectarPoligonoCruzado(coordsLineString, poligonos) {
  if (!Array.isArray(coordsLineString) || !Array.isArray(poligonos)) return null;
  for (const poly of poligonos) {
    const anillo = poly?.[0];
    if (!Array.isArray(anillo)) continue;
    for (const pt of coordsLineString) {
      if (puntoEnAnillo(pt[0], pt[1], anillo)) {
        return anillo;
      }
    }
  }
  return null;
}

// Consulta ruta peatonal real por calles usando OpenRouteService (soporta avoid_polygons)
async function consultarOpenRouteService(origen, destino, poligonosEvitar, apiKey) {
  const bodyORS = {
    coordinates: [
      [origen.lng, origen.lat],
      [destino.lng, destino.lat]
    ]
  };

  if (poligonosEvitar.length > 0) {
    bodyORS.options = {
      avoid_polygons: {
        type: 'MultiPolygon',
        coordinates: poligonosEvitar
      }
    };
  }

  const respORS = await fetch(
    'https://api.openrouteservice.org/v2/directions/foot-walking/geojson',
    {
      method: 'POST',
      headers: {
        Authorization: apiKey,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(bodyORS),
      signal: AbortSignal.timeout(9000)
    }
  );

  if (!respORS.ok) {
    const detalle = await respORS.text().catch(() => '');
    throw new Error(`OpenRouteService respondió ${respORS.status}: ${detalle.slice(0, 200)}`);
  }

  const geojson = await respORS.json();
  const feature = geojson?.features?.[0];
  const coords = feature?.geometry?.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) {
    throw new Error('OpenRouteService no devolvió una geometría de ruta válida.');
  }

  const summary = feature?.properties?.summary || {};
  const distancia_m = Math.round(summary.distance ?? 0);
  const duracion_s = Math.round(summary.duration ?? distancia_m / 1.3);

  return {
    ruta: geojson,
    distancia_m,
    duracion_s,
    proveedor: 'OpenRouteService',
    zonasEvitadas: poligonosEvitar.length
  };
}

// Consulta ruta peatonal real por calles en servidores públicos OSRM (OpenStreetMap)
async function pedirRutaOSRM(puntosCoord) {
  const listaCoords = puntosCoord.map(([lng, lat]) => `${lng},${lat}`).join(';');
  const endpoints = [
    {
      url: `https://routing.openstreetmap.de/routed-foot/route/v1/foot/${listaCoords}?overview=full&geometries=geojson`,
      esPeatonal: true
    },
    {
      url: `https://router.project-osrm.org/route/v1/foot/${listaCoords}?overview=full&geometries=geojson`,
      esPeatonal: false
    }
  ];

  let ultimoError = null;
  for (const endpoint of endpoints) {
    try {
      const resp = await fetch(endpoint.url, { signal: AbortSignal.timeout(9000) });
      if (!resp.ok) {
        ultimoError = new Error(`OSRM respondió ${resp.status}`);
        continue;
      }
      const data = await resp.json();
      const route = data?.routes?.[0];
      const coords = route?.geometry?.coordinates;
      if (data?.code !== 'Ok' || !Array.isArray(coords) || coords.length < 2) {
        ultimoError = new Error(`OSRM sin ruta válida (${data?.code || 'desconocido'})`);
        continue;
      }

      const distancia_m = Math.round(route.distance);
      // En el servidor FOSSGIS la duración ya es peatonal; en el mirror general se estima a ~1.3 m/s
      const duracion_s = endpoint.esPeatonal
        ? Math.max(1, Math.round(route.duration))
        : Math.max(1, Math.round(distancia_m / 1.3));

      return {
        ruta: {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              properties: { proveedor: 'OpenStreetMap (OSRM)' },
              geometry: route.geometry
            }
          ]
        },
        distancia_m,
        duracion_s,
        proveedor: 'OpenStreetMap (OSRM)'
      };
    } catch (err) {
      ultimoError = err;
    }
  }

  throw ultimoError || new Error('No fue posible contactar el servicio de rutas.');
}

// Calcula una ruta real con OSRM e intenta rodear por calles si cruza una zona reportada/inundada
async function consultarRutaOSRM(origen, destino, poligonosEvitar) {
  const directa = await pedirRutaOSRM([
    [origen.lng, origen.lat],
    [destino.lng, destino.lat]
  ]);

  if (poligonosEvitar.length === 0) {
    return { ...directa, zonasEvitadas: 0, cruzaRiesgo: false };
  }

  const coordsBase = directa.ruta.features[0].geometry.coordinates;
  const anilloCruzado = detectarPoligonoCruzado(coordsBase, poligonosEvitar);
  if (!anilloCruzado) {
    return { ...directa, zonasEvitadas: poligonosEvitar.length, cruzaRiesgo: false };
  }

  // Calcula centro del polígono bloqueado y prueba un punto de desvío lateral por calles (~160 m)
  const centroLng =
    anilloCruzado.reduce((acc, p) => acc + p[0], 0) / anilloCruzado.length;
  const centroLat =
    anilloCruzado.reduce((acc, p) => acc + p[1], 0) / anilloCruzado.length;

  const dx = destino.lng - origen.lng;
  const dy = destino.lat - origen.lat;
  const norm = Math.hypot(dx, dy) || 1;
  const offsetDeg = 160 / 111320;
  const candidatos = [
    [centroLng - (dy / norm) * offsetDeg, centroLat + (dx / norm) * offsetDeg],
    [centroLng + (dy / norm) * offsetDeg, centroLat - (dx / norm) * offsetDeg]
  ];

  for (const waypoint of candidatos) {
    try {
      const desvio = await pedirRutaOSRM([
        [origen.lng, origen.lat],
        waypoint,
        [destino.lng, destino.lat]
      ]);
      const coordsDesvio = desvio.ruta.features[0].geometry.coordinates;
      if (!detectarPoligonoCruzado(coordsDesvio, poligonosEvitar)) {
        return { ...desvio, zonasEvitadas: poligonosEvitar.length, cruzaRiesgo: false };
      }
    } catch {
      // Intenta con el siguiente desvío candidato
    }
  }

  return { ...directa, zonasEvitadas: 0, cruzaRiesgo: true };
}

// ==================== MÓDULOS DE COMPAÑEROS ====================

app.use('/api/simulador', simuladorRouter);
app.use('/api/verificar', verificadorRouter);

// ==================== RUTAS DE IA DE MAIGUA ====================

// Análisis visual independiente para ciudadanos y pruebas del módulo.
app.post('/api/ia/foto', upload.single('foto'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Adjunta una fotografía.' });
  }

  const tipoRaw = String(req.body.tipo || 'otro').toLowerCase().trim();
  const tipo = TIPOS_VALIDOS.has(tipoRaw) ? tipoRaw : 'otro';
  const ext = req.file.mimetype === 'image/png' ? '.png' : req.file.mimetype === 'image/webp' ? '.webp' : '.jpg';
  const tempPhotoPath = path.join(UPLOADS_DIR, `.analysis-${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`);
  fs.writeFileSync(tempPhotoPath, req.file.buffer);

  try {
    const fotoUrl = await savePhoto(req.file);
    const resultado = await analizarFoto(tempPhotoPath, tipo);
    return res.json({
      tipo,
      foto: fotoUrl,
      ...resultado
    });
  } catch (error) {
    console.error('Error en POST /api/ia/foto:', error);
    return res.status(502).json({
      tipo,
      foto: null,
      verificado: false,
      gravedad: null,
      explicacion:
        'No fue posible completar el análisis automático. El reporte no fue eliminado.'
    });
  } finally {
    if (fs.existsSync(tempPhotoPath)) fs.unlinkSync(tempPhotoPath);
  }
});

// ==================== RUTAS DE HÉCTOR ====================

// GET /api/reportes - Reportes de las últimas 24 horas
app.get('/api/reportes', async (_req, res, next) => {
  try {
    const reportes = await obtenerReportesUltimas24h();
    res.json(reportes);
  } catch (error) {
    next(error);
  }
});

// Consulta puntual utilizada por enlaces de automatizaciones.
app.get('/api/reportes/:id', async (req, res, next) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(id)) {
    return res.status(400).json({ error: 'Identificador de reporte inválido.' });
  }

  try {
    const reporte = await db.obtenerReporte(id);
    if (!reporte) {
      return res.status(404).json({ error: 'Reporte no encontrado.' });
    }
    return res.json(reporte);
  } catch (error) {
    return next(error);
  }
});

// POST /api/reportes - Crea un reporte, analiza foto con IA, emite por Socket.IO y avisa a n8n
app.post('/api/reportes', upload.single('foto'), async (req, res) => {
  try {
    const tipoRaw = String(req.body.tipo || 'otro').toLowerCase().trim();
    const tipo = TIPOS_VALIDOS.has(tipoRaw) ? tipoRaw : 'otro';
    const descripcion = String(req.body.descripcion || '').trim();
    const lat = Number.parseFloat(req.body.lat);
    const lng = Number.parseFloat(req.body.lng);

    if (!Number.isFinite(lat) || !Number.isFinite(lng) ||
        lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return res.status(400).json({ error: 'Latitud y longitud inválidas.' });
    }

    let fotoUrl = null;
    let tempPhotoPath = null;
    if (req.file) {
      fotoUrl = await savePhoto(req.file);
      const ext = req.file.mimetype === 'image/png' ? '.png' : req.file.mimetype === 'image/webp' ? '.webp' : '.jpg';
      tempPhotoPath = path.join(UPLOADS_DIR, `.analysis-${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`);
      fs.writeFileSync(tempPhotoPath, req.file.buffer);
    }
    const fecha = new Date().toISOString();

    const reporteCreado = await db.crearReporte({
      tipo,
      descripcion,
      lat,
      lng,
      foto: fotoUrl,
      gravedad: null,
      verificado: 0,
      fecha
    });
    const reporteId = reporteCreado.id;

    // Llama a analizarFoto(rutaFoto, tipo) del módulo de IA (Maigua).
    let analisisIA = null;
    if (tempPhotoPath) {
      try {
        const resultadoIA = await analizarFoto(tempPhotoPath, tipo);
        analisisIA = {
          coincide: Boolean(resultadoIA?.verificado),
          gravedad: resultadoIA?.gravedad || null,
          explicacion: resultadoIA?.explicacion || ''
        };
        const verificado = resultadoIA?.verificado ? 1 : 0;
        const gravedadRaw = resultadoIA?.gravedad
          ? String(resultadoIA.gravedad).toLowerCase()
          : null;
        const gravedad = GRAVEDADES_VALIDAS.has(gravedadRaw) ? gravedadRaw : null;

        await db.actualizarAnalisis(reporteId, {
          verificado: Boolean(verificado),
          gravedad,
          coincide: resultadoIA?.verificado,
          explicacion: resultadoIA?.explicacion,
          resultado: resultadoIA
        });
      } catch (errIA) {
        console.warn('Error al analizar foto con IA (continúa sin verificar):', errIA.message);
        analisisIA = {
          coincide: false,
          gravedad: null,
          explicacion: 'No fue posible completar el análisis automático.'
        };
      }
    }

    const reporte = await db.obtenerReporte(reporteId);
    if (tempPhotoPath && fs.existsSync(tempPhotoPath)) fs.unlinkSync(tempPhotoPath);

    // Emite en tiempo real a todos los clientes conectados
    const reporteConIA = analisisIA ? { ...reporte, analisis_ia: analisisIA } : reporte;

    io.emit('nuevo_reporte', reporteConIA);

    // Envía el reporte al webhook de n8n sin bloquear la respuesta si falla
    const webhookUrl = process.env.N8N_WEBHOOK_REPORTE;
    if (webhookUrl) {
      fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(reporteConIA),
        signal: AbortSignal.timeout(5000)
      }).catch((errWebhook) => {
        console.warn('No se pudo notificar a n8n:', errWebhook.message);
      });
    }

    res.status(201).json(reporteConIA);
  } catch (error) {
    console.error('Error al crear reporte:', error);
    res.status(500).json({ error: 'No se pudo guardar el reporte.' });
  }
});

// GET /api/puntos-seguros - Lee los puntos seguros desde JSON
app.get('/api/puntos-seguros', (_req, res) => {
  try {
    const puntos = leerPuntosSeguros();
    res.json(puntos);
  } catch (error) {
    console.error('Error al leer puntos seguros:', error);
    res.status(500).json({ error: 'No se pudieron leer los puntos seguros.' });
  }
});

// GET /api/puntos-criticos - Lee socavones y zonas inundables documentadas en Santo Domingo
app.get('/api/puntos-criticos', (_req, res) => {
  try {
    const puntos = leerPuntosCriticos();
    res.json(puntos);
  } catch (error) {
    console.error('Error al leer puntos críticos:', error);
    res.status(500).json({ error: 'No se pudieron leer los puntos críticos.' });
  }
});

// POST /api/ruta - Calcula una ruta real por calles hacia el punto seguro más cercano o elegido
app.post('/api/ruta', async (req, res) => {
  try {
    const lat = Number.parseFloat(req.body?.origen?.lat);
    const lng = Number.parseFloat(req.body?.origen?.lng);

    if (!Number.isFinite(lat) || !Number.isFinite(lng) ||
        lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return res.status(400).json({ error: 'Se requiere origen: { lat, lng } válido.' });
    }

    const origen = { lat, lng };
    const puntosSeguros = leerPuntosSeguros();

    if (!Array.isArray(puntosSeguros) || puntosSeguros.length === 0) {
      return res.status(500).json({ error: 'No hay puntos seguros configurados.' });
    }

    // Permite elegir un destino específico (destinoId o destino { lat, lng }) o usar el punto seguro más cercano
    let destino = null;
    if (req.body?.destinoId !== undefined && req.body?.destinoId !== null && req.body?.destinoId !== '') {
      const idBuscado = Number(req.body.destinoId);
      destino = puntosSeguros.find((p) => Number(p.id) === idBuscado) || null;
      if (!destino) {
        return res.status(404).json({ error: 'El punto seguro seleccionado no existe.' });
      }
    } else if (
      Number.isFinite(Number.parseFloat(req.body?.destino?.lat)) &&
      Number.isFinite(Number.parseFloat(req.body?.destino?.lng))
    ) {
      destino = {
        id: 'personalizado',
        nombre: String(req.body?.destino?.nombre || 'Destino seleccionado'),
        lat: Number.parseFloat(req.body.destino.lat),
        lng: Number.parseFloat(req.body.destino.lng)
      };
    } else {
      let menorDistancia = Infinity;
      for (const punto of puntosSeguros) {
        const d = haversineMetros(origen.lat, origen.lng, punto.lat, punto.lng);
        if (d < menorDistancia) {
          menorDistancia = d;
          destino = punto;
        }
      }
    }

    // Arma polígonos a evitar (cuadrados de ~80 m alrededor de reportes de las últimas 24 h y socavones críticos)
    const reportes = await obtenerReportesUltimas24h();
    const poligonosReportes = reportes.map((r) => crearCuadradoEvitar(r.lat, r.lng, 80));

    const puntosCriticos = leerPuntosCriticos();
    const poligonosCriticos = puntosCriticos
      .filter((p) => p.tipo === 'socavon' || p.gravedad === 'alta')
      .map((p) => crearCuadradoEvitar(p.lat, p.lng, 80));

    // Suma zonas inundadas del simulador si responde
    const poligonosSimulador = await obtenerPoligonosSimulador();

    // Excluye polígonos que envuelvan directamente el origen o destino para evitar rechazo de ORS
    const todosPoligonos = [...poligonosReportes, ...poligonosCriticos, ...poligonosSimulador].filter((poly) => {
      const anilloExterior = poly[0];
      if (!Array.isArray(anilloExterior)) return false;
      const cubreOrigen = puntoEnAnillo(origen.lng, origen.lat, anilloExterior);
      const cubreDestino = puntoEnAnillo(destino.lng, destino.lat, anilloExterior);
      return !cubreOrigen && !cubreDestino;
    });

    // 1. Intenta primero OpenRouteService si ORS_API_KEY está configurada
    const apiKey = obtenerClaveORS();
    if (apiKey) {
      try {
        const resultadoORS = await consultarOpenRouteService(
          origen,
          destino,
          todosPoligonos,
          apiKey
        );
        const aviso =
          todosPoligonos.length > 0
            ? `Ruta peatonal por calles reales evitando ${todosPoligonos.length} zona(s) de riesgo.`
            : null;

        return res.json({
          origen,
          destino,
          ruta: resultadoORS.ruta,
          distancia_m: resultadoORS.distancia_m,
          duracion_s: resultadoORS.duracion_s,
          proveedor: resultadoORS.proveedor,
          aviso
        });
      } catch (errORS) {
        console.warn('OpenRouteService falló, intentando respaldo de calles reales (OSRM):', errORS.message);
      }
    }

    // 2. Respaldo de rutas REALES por calles (OpenStreetMap / OSRM), nunca línea recta
    try {
      const resultadoOSRM = await consultarRutaOSRM(origen, destino, todosPoligonos);
      let aviso = null;
      if (resultadoOSRM.cruzaRiesgo) {
        aviso =
          'Ruta trazada por calles reales, pero existe una zona reportada cerca del trayecto. Extrema precauciones.';
      } else if (resultadoOSRM.zonasEvitadas > 0) {
        aviso = `Ruta peatonal por calles reales evitando ${resultadoOSRM.zonasEvitadas} zona(s) reportada(s).`;
      } else if (!apiKey) {
        aviso = 'Ruta peatonal por calles reales vía OpenStreetMap.';
      }

      return res.json({
        origen,
        destino,
        ruta: resultadoOSRM.ruta,
        distancia_m: resultadoOSRM.distancia_m,
        duracion_s: resultadoOSRM.duracion_s,
        proveedor: resultadoOSRM.proveedor,
        aviso
      });
    } catch (errOSRM) {
      console.error('Servicios externos de rutas no disponibles:', errOSRM.message);
      return res.status(503).json({
        error:
          'El servicio externo de rutas no está disponible en este momento. No se pudo calcular una ruta real por calles; verifica tu conexión e intenta nuevamente.'
      });
    }
  } catch (error) {
    console.error('Error en POST /api/ruta:', error);
    res.status(500).json({ error: 'No se pudo calcular la ruta.' });
  }
});

// ==================== SOCKET.IO Y ARRANQUE ====================

io.on('connection', (socket) => {
  console.log(`Cliente conectado por Socket.IO: ${socket.id}`);
  socket.on('disconnect', () => {
    console.log(`Cliente desconectado: ${socket.id}`);
  });
});

app.use((error, _req, res, _next) => {
  if (error instanceof multer.MulterError) {
    return res.status(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: error.message });
  }
  const status = Number(error.status) || 500;
  console.error('Error de servidor:', error);
  return res.status(status).json({
    error: status >= 500 ? 'Error interno del servidor.' : error.message
  });
});

server.listen(PORT, () => {
  console.log(`Backend RutaSegura SD corriendo en http://localhost:${PORT}`);
});

process.on('SIGTERM', async () => {
  server.close(async () => {
    await db.close();
    process.exit(0);
  });
});
