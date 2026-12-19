// Módulo del simulador de inundaciones (Leonel)
// Se monta en server.js como: app.use('/api/simulador', require('./modulos/simulador'));
// También expone calcularZonas() y obtenerPronostico() para uso interno (cálculo de rutas).
const express = require('express');
const fs = require('fs');
const path = require('path');

const router = express.Router();

const RUTA_ZONAS = path.join(__dirname, '..', '..', 'data', 'zonas.geojson');
const LAT = -0.2537; // centro aproximado de Santo Domingo de los Tsáchilas
const LNG = -79.1719;
const TREINTA_MIN = 30 * 60 * 1000;
const LLUVIA_MAX_MM = 1000;

let cachePronostico = null;
let horaCache = 0;
let pronosticoEnCurso = null;

// Se lee el archivo en cada pedido para que los cambios en zonas.geojson
// se reflejen sin reiniciar el servidor
function leerZonas() {
  return JSON.parse(fs.readFileSync(RUTA_ZONAS, 'utf8'));
}

// Nivel según cuánto supera la lluvia al umbral estimado de la zona
function calcularNivel(lluvia, umbral) {
  const exceso = lluvia - umbral;
  if (exceso < 20) return 'bajo';
  if (exceso <= 50) return 'medio';
  return 'alto';
}

const PESO_NIVEL = { alto: 3, medio: 2, bajo: 1 };

function fechaEcuador() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Guayaquil' });
}

/** Devuelve el GeoJSON de zonas afectadas para una lluvia en mm. */
function calcularZonas(lluvia) {
  const zonas = leerZonas();
  const features = Array.isArray(zonas.features) ? zonas.features : [];
  const resumen = { alto: 0, medio: 0, bajo: 0 };

  const afectadas = features
    .filter((f) => Number.isFinite(Number(f?.properties?.umbral_mm)) && lluvia >= Number(f.properties.umbral_mm))
    .map((f) => {
      const umbral = Number(f.properties.umbral_mm);
      const exceso_mm = Math.round((lluvia - umbral) * 10) / 10;
      const nivel = calcularNivel(lluvia, umbral);
      resumen[nivel] += 1;

      return {
        ...f,
        properties: {
          ...f.properties,
          nivel,
          exceso_mm
        }
      };
    })
    // Ordena primero las zonas de mayor riesgo para destacarlas en la interfaz
    .sort((a, b) => {
      const diffNivel =
        (PESO_NIVEL[b.properties.nivel] || 0) - (PESO_NIVEL[a.properties.nivel] || 0);
      if (diffNivel !== 0) return diffNivel;
      return (b.properties.exceso_mm || 0) - (a.properties.exceso_mm || 0);
    });

  return {
    type: 'FeatureCollection',
    lluvia_mm: lluvia,
    total_zonas: features.length,
    resumen,
    es_simulacion_referencial: true,
    features: afectadas
  };
}

async function consultarOpenMeteo() {
  const url =
    'https://api.open-meteo.com/v1/forecast' +
    `?latitude=${LAT}&longitude=${LNG}` +
    '&daily=precipitation_sum&timezone=America%2FGuayaquil&forecast_days=1';

  const respuesta = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!respuesta.ok) throw new Error(`Open-Meteo respondió ${respuesta.status}`);

  const datos = await respuesta.json();
  const lluvia = datos?.daily?.precipitation_sum?.[0];
  if (typeof lluvia !== 'number') throw new Error('La respuesta no trae la lluvia');

  return {
    lluvia_24h_mm: Math.round(lluvia * 10) / 10,
    fecha: datos.daily.time?.[0] || fechaEcuador(),
    fuente: 'Open-Meteo (datos meteorológicos)',
    aviso: null
  };
}

/** Pronóstico de lluvia de hoy con caché de 30 min. Nunca lanza error. */
async function obtenerPronostico() {
  if (cachePronostico && Date.now() - horaCache < TREINTA_MIN) {
    return cachePronostico;
  }
  // Evita varias consultas simultáneas a Open-Meteo.
  if (!pronosticoEnCurso) {
    pronosticoEnCurso = consultarOpenMeteo()
      .then((pronostico) => {
        cachePronostico = pronostico;
        horaCache = Date.now();
        return pronostico;
      })
      .catch((error) => {
        console.error('Error del pronóstico:', error.message);
        return {
          lluvia_24h_mm: 0,
          fecha: fechaEcuador(),
          fuente: 'No disponible',
          aviso: 'No se pudo obtener el pronóstico real de hoy. Puedes probar escenarios moviendo la barra manualmente.'
        };
      })
      .finally(() => {
        pronosticoEnCurso = null;
      });
  }
  return pronosticoEnCurso;
}

// GET /api/simulador/zonas?lluvia_mm=80
router.get('/zonas', (req, res) => {
  const lluvia = req.query.lluvia_mm === undefined ? 0 : Number(req.query.lluvia_mm);
  if (!Number.isFinite(lluvia) || lluvia < 0 || lluvia > LLUVIA_MAX_MM) {
    return res.status(400).json({
      error: `lluvia_mm debe ser un número entre 0 y ${LLUVIA_MAX_MM}`
    });
  }

  try {
    return res.json(calcularZonas(lluvia));
  } catch (error) {
    console.error('Error leyendo zonas.geojson:', error.message);
    return res.status(500).json({ error: 'No se pudo leer zonas.geojson' });
  }
});

// GET /api/simulador/pronostico
router.get('/pronostico', async (_req, res) => {
  res.json(await obtenerPronostico());
});

router.calcularZonas = calcularZonas;
router.obtenerPronostico = obtenerPronostico;

module.exports = router;
