const express = require('express');
const fs = require('fs');
const path = require('path');
const { verificarTexto } = require('../ia');

const router = express.Router();
const COMUNICADOS_PATH = path.resolve(
  __dirname,
  '../../data/comunicados.json'
);

function leerCatalogo() {
  try {
    const datos = JSON.parse(fs.readFileSync(COMUNICADOS_PATH, 'utf8'));
    return {
      comunicados: Array.isArray(datos.comunicados) ? datos.comunicados : [],
      fuentes: Array.isArray(datos.fuentes) ? datos.fuentes : []
    };
  } catch (error) {
    console.error('Error leyendo comunicados oficiales:', error.message);
    return { comunicados: [], fuentes: [] };
  }
}

router.post('/', async (req, res) => {
  const texto = String(req.body?.texto || '').trim();

  if (texto.length < 12) {
    return res.status(400).json({
      error: 'Escribe un mensaje de al menos 12 caracteres.'
    });
  }

  if (texto.length > 3000) {
    return res.status(413).json({
      error: 'El mensaje no puede superar los 3000 caracteres.'
    });
  }

  try {
    const { comunicados, fuentes: catalogoFuentes } = leerCatalogo();
    const resultado = await verificarTexto(texto, comunicados);

    return res.json({
      ...resultado,
      fuentes_consulta: catalogoFuentes
    });
  } catch (error) {
    console.error('Error en POST /api/verificar:', error);
    return res.status(502).json({
      veredicto: 'dudoso',
      explicacion:
        'El servicio de verificación no está disponible. Comprueba el mensaje directamente en los canales oficiales.',
      fuentes: [],
      fuentes_consulta: [],
      error: 'No se pudo completar el análisis.'
    });
  }
});

router.leerCatalogo = leerCatalogo;

module.exports = router;
