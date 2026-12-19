/**
 * Integración de IA de RutaSegura SD (Maigua).
 * Compatible con Node.js 20+ y API Chat Completions compatible con OpenAI.
 *
 * La IA solo analiza lo que aparece en una imagen. No puede certificar fecha,
 * ubicación ni autenticidad de una fotografía.
 */

const fs = require('fs');
const path = require('path');

const PROVEEDOR = String(process.env.IA_PROVEEDOR || '').trim().toLowerCase();
const API_URL =
  process.env.IA_API_URL ||
  (PROVEEDOR === 'ollama'
    ? 'http://127.0.0.1:11434/api/chat'
    : 'https://api.openai.com/v1/chat/completions');
const ES_OLLAMA =
  PROVEEDOR === 'ollama' ||
  /(localhost|127\.0\.0\.1):11434/i.test(API_URL) ||
  /ollama/i.test(API_URL);
const MODEL = process.env.IA_MODELO || (ES_OLLAMA ? 'llama3.2:3b' : 'gpt-4o-mini');
const MODEL_VISION = process.env.IA_MODELO_VISION || MODEL;
const OLLAMA_NUM_GPU =
  process.env.OLLAMA_NUM_GPU !== undefined && process.env.OLLAMA_NUM_GPU !== ''
    ? Number(process.env.OLLAMA_NUM_GPU)
    : undefined;
const claveConfigurada = String(process.env.IA_API_KEY || '').trim();
const API_KEY =
  !claveConfigurada ||
  /^(tu[_-]?api[_-]?key|your[_-]?api[_-]?key|changeme|placeholder)$/i.test(claveConfigurada)
    ? null
    : claveConfigurada;
const IA_DISPONIBLE = Boolean(API_KEY || ES_OLLAMA);

function obtenerUrlOllamaChat() {
  if (/\/api\/chat$/i.test(API_URL)) return API_URL;
  return API_URL.replace(/\/v1\/chat\/completions$/i, '/api/chat');
}

function extraerJson(content) {
  if (typeof content !== 'string') {
    throw new Error('La respuesta de IA no contiene texto.');
  }

  const limpio = content
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');

  try {
    return JSON.parse(limpio);
  } catch {
    const inicio = limpio.indexOf('{');
    const fin = limpio.lastIndexOf('}');
    if (inicio >= 0 && fin > inicio) {
      return JSON.parse(limpio.slice(inicio, fin + 1));
    }
    throw new Error('La IA devolvió una respuesta JSON inválida.');
  }
}

async function consultarIA(messages, modelo = MODEL) {
  if (!IA_DISPONIBLE) {
    throw new Error('Falta configurar IA_API_KEY o IA_PROVEEDOR=ollama en el archivo .env.');
  }

  // Modo nativo Ollama (/api/chat): controla contexto, mantiene el modelo en GPU/RAM (keep_alive) y fuerza JSON limpio
  if (ES_OLLAMA) {
    const ollamaMessages = messages.map((m) => {
      if (Array.isArray(m.content)) {
        const textos = m.content
          .filter((p) => p.type === 'text')
          .map((p) => p.text)
          .join('\n');
        const imagenes = m.content
          .filter((p) => p.type === 'image_url' && p.image_url?.url)
          .map((p) => String(p.image_url.url).replace(/^data:[^;]+;base64,/, ''));
        return imagenes.length > 0
          ? { role: m.role, content: textos, images: imagenes }
          : { role: m.role, content: textos };
      }
      return m;
    });

    const respuesta = await fetch(obtenerUrlOllamaChat(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: modelo,
        messages: ollamaMessages,
        stream: false,
        format: 'json',
        keep_alive: '30m',
        options: {
          temperature: 0.05,
          num_predict: 220,
          num_ctx: 2048,
          ...(Number.isFinite(OLLAMA_NUM_GPU) ? { num_gpu: OLLAMA_NUM_GPU } : {})
        }
      }),
      signal: AbortSignal.timeout(90000)
    });

    if (!respuesta.ok) {
      const detalle = await respuesta.text().catch(() => '');
      throw new Error(
        `Ollama respondió ${respuesta.status}: ${detalle.slice(0, 250)}`
      );
    }

    const datos = await respuesta.json();
    const contenido = datos?.message?.content;
    return extraerJson(contenido);
  }

  // Modo OpenAI / proveedor cloud compatible con Chat Completions
  const headers = { 'Content-Type': 'application/json' };
  if (API_KEY) {
    headers.Authorization = `Bearer ${API_KEY}`;
  }

  const respuesta = await fetch(API_URL, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: modelo,
      messages,
      temperature: 0.1,
      response_format: { type: 'json_object' }
    }),
    signal: AbortSignal.timeout(25000)
  });

  if (!respuesta.ok) {
    const detalle = await respuesta.text().catch(() => '');
    throw new Error(
      `El proveedor de IA respondió ${respuesta.status}: ${detalle.slice(0, 250)}`
    );
  }

  const datos = await respuesta.json();
  const contenido = datos?.choices?.[0]?.message?.content;
  return extraerJson(contenido);
}

/**
 * Analiza una imagen de un reporte ciudadano.
 * @param {string|null} rutaFoto Ruta absoluta del archivo subido.
 * @param {string} tipo inundacion|bloqueo|deslave|otro
 */
async function analizarFoto(rutaFoto, tipo) {
  if (!rutaFoto || !fs.existsSync(rutaFoto)) {
    return {
      verificado: false,
      gravedad: null,
      explicacion: 'No se recibió una fotografía válida.'
    };
  }

  if (!IA_DISPONIBLE) {
    return {
      verificado: false,
      gravedad: null,
      explicacion: 'Análisis visual pendiente: configura IA_API_KEY o Ollama con modelo de visión.'
    };
  }

  const extension = path.extname(rutaFoto).toLowerCase();
  const mimePorExtension = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp'
  };
  const mime = mimePorExtension[extension];

  if (!mime) {
    return {
      verificado: false,
      gravedad: null,
      explicacion: 'Formato no admitido. Utiliza JPG, PNG o WEBP.'
    };
  }

  const imagenBase64 = fs.readFileSync(rutaFoto).toString('base64');

  let resultado;
  try {
    resultado = await consultarIA(
      [
        {
          role: 'system',
          content: [
            'Eres un asistente visual de apoyo para reportes de gestión de riesgos.',
            'Analiza solo los elementos visibles en la fotografía.',
            'No afirmes que la foto es reciente, auténtica ni que pertenece a Santo Domingo.',
            'No deduzcas coordenadas ni identidades.',
            'Determina si el contenido visible es compatible con el tipo de incidente indicado.',
            'La gravedad es baja, media o alta solo como estimación visual; si no hay evidencia clara usa null.',
            'Devuelve exclusivamente JSON con las propiedades:',
            '{"coincide":boolean,"gravedad":"baja|media|alta|null","explicacion":"texto breve"}'
          ].join(' ')
        },
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: `Tipo de incidente declarado por el ciudadano: ${tipo}. Evalúa si la imagen muestra evidencia visual compatible.`
            },
            {
              type: 'image_url',
              image_url: {
                url: `data:${mime};base64,${imagenBase64}`,
                detail: 'low'
              }
            }
          ]
        }
      ],
      MODEL_VISION
    );
  } catch (err) {
    if (ES_OLLAMA && /vision|image|multimodal|does not support|400/i.test(err.message)) {
      return {
        verificado: false,
        gravedad: null,
        explicacion: `El modelo local de Ollama (${MODEL_VISION}) solo analiza texto. Para fotografías configura IA_MODELO_VISION (ej. llava o llama3.2-vision) o usa una API con visión.`
      };
    }
    throw err;
  }

  const gravedades = new Set(['baja', 'media', 'alta']);
  const gravedad = gravedades.has(String(resultado.gravedad).toLowerCase())
    ? String(resultado.gravedad).toLowerCase()
    : null;

  return {
    verificado: Boolean(resultado.coincide),
    gravedad,
    explicacion: String(
      resultado.explicacion || 'La imagen fue analizada, pero no se obtuvo una conclusión clara.'
    ).slice(0, 500)
  };
}

/**
 * Verifica un rumor contra comunicados oficiales cargados localmente.
 * No clasifica un rumor como verdadero/falso si no existe evidencia concreta.
 */
async function verificarTexto(texto, comunicados = []) {
  const comunicadosValidos = Array.isArray(comunicados)
    ? comunicados.filter((c) => c && c.titulo && c.resumen && c.url)
    : [];

  if (comunicadosValidos.length === 0) {
    if (!IA_DISPONIBLE) {
      return {
        veredicto: 'dudoso',
        explicacion:
          'No hay comunicados oficiales específicos cargados y el servicio de IA no está configurado. El mensaje no puede confirmarse; consulta las fuentes institucionales antes de compartirlo.',
        fuentes: [],
        modo: 'sin_ia_ni_comunicados'
      };
    }

    // La IA puede explicar qué afirmación contiene el rumor, pero nunca
    // marcarlo como verdadero o falso sin evidencia oficial cargada.
    const orientacion = await consultarIA([
      {
        role: 'system',
        content: [
          'Eres un asistente de verificación de información de emergencias.',
          'No se han proporcionado comunicados oficiales para contrastar el mensaje.',
          'Por esta razón, SIEMPRE devuelve veredicto "dudoso".',
          'No utilices conocimiento general para afirmar que el hecho ocurrió o no ocurrió.',
          'Explica brevemente qué afirmación contiene el mensaje y qué dato debe confirmarse con una autoridad.',
          'No inventes enlaces, fechas ni fuentes.',
          'Devuelve JSON: {"veredicto":"dudoso","explicacion":"máximo 500 caracteres","fuentes":[]}.'
        ].join(' ')
      },
      {
        role: 'user',
        content: `MENSAJE NO CONFIRMADO:\n${texto}`
      }
    ]);

    return {
      veredicto: 'dudoso',
      explicacion: String(
        orientacion.explicacion ||
        'No hay comunicados oficiales específicos cargados para contrastar este mensaje. Consulta las fuentes institucionales antes de compartirlo.'
      ).slice(0, 700),
      fuentes: [],
      modo: 'ia_sin_comunicados'
    };
  }

  if (!IA_DISPONIBLE) {
    return {
      veredicto: 'dudoso',
      explicacion:
        'Hay comunicados disponibles, pero el análisis automático no está habilitado. Configura IA_API_KEY o Ollama y contrasta directamente las fuentes.',
      fuentes: comunicadosValidos.slice(0, 5).map((c) => ({
        nombre: c.entidad,
        titulo: c.titulo,
        fecha: c.fecha,
        url: c.url
      })),
      modo: 'sin_ia'
    };
  }

  const contextoLegible = comunicadosValidos
    .map(
      (c, i) =>
        `[${i + 1}] ${c.entidad} (${c.fecha}) — ${c.titulo}\nResumen: ${c.resumen}\nURL: ${c.url}`
    )
    .join('\n\n');

  const resultado = await consultarIA([
    {
      role: 'system',
      content: [
        'Eres un verificador de rumores de emergencias en Santo Domingo de los Tsáchilas, Ecuador.',
        'Compara el MENSAJE únicamente contra los COMUNICADOS OFICIALES enumerados.',
        'Reglas estrictas:',
        '1) Devuelve "confiable" si un comunicado confirma directamente lo que dice el mensaje.',
        '2) Devuelve "falso" si un comunicado contradice explícitamente lo que afirma el mensaje (por ejemplo, si el mensaje habla de evacuación obligatoria de toda la ciudad pero el comunicado dice que no dispone evacuación generalizada).',
        '3) Devuelve SIEMPRE "dudoso" con "fuentes": [] si el hecho o tema NO aparece mencionado ni desmentido en los comunicados (ausencia de información NUNCA es "falso").',
        '4) En "fuentes" incluye solo el comunicado usado copiando su URL exacta.',
        '5) Explicación breve en máximo 2 frases claras en español.',
        'Responde SOLO JSON: {"veredicto":"confiable|dudoso|falso","explicacion":"...","fuentes":[{"nombre":"entidad","titulo":"título","url":"URL exacta"}]}'
      ].join('\n')
    },
    {
      role: 'user',
      content: `COMUNICADOS OFICIALES:\n${contextoLegible}\n\nMENSAJE A VERIFICAR:\n${texto}`
    }
  ]);

  const opciones = new Set(['confiable', 'dudoso', 'falso']);
  const veredicto = opciones.has(resultado.veredicto)
    ? resultado.veredicto
    : 'dudoso';

  const urlsPermitidas = new Set(comunicadosValidos.map((c) => c.url));
  const fuentes = Array.isArray(resultado.fuentes)
    ? resultado.fuentes
        .filter((f) => f && urlsPermitidas.has(f.url))
        .slice(0, 5)
    : [];

  return {
    veredicto,
    explicacion: String(
      resultado.explicacion || 'No existe evidencia suficiente para emitir un veredicto.'
    ).slice(0, 700),
    fuentes,
    modo: ES_OLLAMA ? `ollama (${MODEL})` : 'ia'
  };
}

module.exports = { analizarFoto, verificarTexto };
