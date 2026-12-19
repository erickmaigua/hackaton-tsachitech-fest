// Integración directa con Telegram (equivalente a los flujos n8n 01 y 02, sin necesitar n8n).
//  - Alertas: cada reporte nuevo se envía a TELEGRAM_CHAT_ID.
//  - Bot verificador: responde rumores con /api/verificar (long polling, no requiere URL pública).
require('./env');
const { verificarTexto } = require('./ia');

const TOKEN_RAW = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
// Formato de @BotFather: 123456789:AA...; cualquier otro valor (placeholder) se ignora.
const TOKEN = /^\d+:[\w-]{20,}$/.test(TOKEN_RAW) ? TOKEN_RAW : '';
const CHAT_ID = String(process.env.TELEGRAM_CHAT_ID || '').trim();
const API = `https://api.telegram.org/bot${TOKEN}`;
const FRONTEND_URL = String(process.env.FRONTEND_URL || '').trim().replace(/\/+$/, '');

const ICONO_TIPO = { inundacion: '🌊', socavon: '🕳️', bloqueo: '🚧', deslave: '⛰️', otro: '⚠️' };
const ICONO_GRAVEDAD = { alta: '🔴', media: '🟠', baja: '🟡' };
const ICONO_VEREDICTO = { confiable: '✅', dudoso: '⚠️', falso: '❌' };

let activo = false;
let offset = 0;
let leerComunicados = () => [];

function habilitado() {
  return Boolean(TOKEN);
}

async function llamar(metodo, cuerpo, timeoutMs = 15000) {
  const resp = await fetch(`${API}/${metodo}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(cuerpo || {}),
    signal: AbortSignal.timeout(timeoutMs)
  });
  const datos = await resp.json().catch(() => ({}));
  if (!datos.ok) {
    throw new Error(`Telegram ${metodo}: ${datos.description || resp.status}`);
  }
  return datos.result;
}

function enviarMensaje(chatId, texto, extra = {}) {
  return llamar('sendMessage', {
    chat_id: chatId,
    text: texto.slice(0, 4000),
    disable_web_page_preview: true,
    ...extra
  });
}

// ---------------- Alertas de reportes ----------------

function textoAlerta(reporte) {
  const tipo = reporte.tipo || 'otro';
  const gravedad = reporte.gravedad || reporte.analisis_ia?.gravedad || null;
  const lineas = [
    `🚨 RUTASEGURA SD | NUEVO REPORTE`,
    `${ICONO_TIPO[tipo] || '⚠️'} Tipo: ${tipo.toUpperCase()}`,
    `${ICONO_GRAVEDAD[gravedad] || '⚪'} Gravedad: ${gravedad ? gravedad.toUpperCase() : 'SIN ESTIMAR'}`,
    `🤖 IA: ${reporte.verificado ? 'foto compatible con el incidente' : 'sin verificar'}`
  ];
  if (reporte.descripcion) lineas.push(`📝 ${reporte.descripcion.slice(0, 500)}`);
  if (reporte.analisis_ia?.explicacion) lineas.push(`🔎 ${reporte.analisis_ia.explicacion.slice(0, 400)}`);
  lineas.push(`📍 https://www.google.com/maps?q=${reporte.lat},${reporte.lng}`);
  if (FRONTEND_URL) lineas.push(`🗺️ Mapa en vivo: ${FRONTEND_URL}`);
  lineas.push('', 'Evita la zona y sigue los canales oficiales (ECU 911: 911).');
  return lineas.join('\n');
}

/** Envía la alerta de un reporte. No lanza errores: Telegram nunca bloquea un reporte. */
function notificarReporte(reporte) {
  if (!habilitado() || !CHAT_ID) return;
  enviarMensaje(CHAT_ID, textoAlerta(reporte)).catch((error) => {
    console.warn('No se pudo enviar la alerta a Telegram:', error.message);
  });
}

// ---------------- Bot verificador ----------------

const AYUDA = [
  '👋 Soy el bot verificador de RutaSegura SD.',
  '',
  'Escríbeme o reenvíame un mensaje/rumor (mínimo 12 caracteres) sobre lluvias, vías o emergencias en Santo Domingo y lo contrasto con comunicados oficiales.',
  '',
  'En grupos usa: /verificar <mensaje>',
  'Para saber el id de este chat: /chatid'
].join('\n');

function textoVeredicto(resultado) {
  const veredicto = resultado.veredicto || 'dudoso';
  const lineas = [
    `🔎 RUTASEGURA SD`,
    `${ICONO_VEREDICTO[veredicto] || '⚠️'} Resultado: ${veredicto.toUpperCase()}`,
    '',
    resultado.explicacion || 'No hay evidencia suficiente.'
  ];
  const fuentes = Array.isArray(resultado.fuentes) ? resultado.fuentes : [];
  if (fuentes.length > 0) {
    lineas.push('', 'Fuentes oficiales:');
    for (const f of fuentes) lineas.push(`• ${f.titulo || f.nombre || 'Fuente'}: ${f.url}`);
  } else {
    lineas.push('', 'Consulta los portales oficiales: Gestión de Riesgos, INAMHI y ECU 911.');
  }
  lineas.push('', 'No compartas cadenas sin confirmar.');
  return lineas.join('\n');
}

async function procesarMensaje(mensaje) {
  const chat = mensaje?.chat;
  if (!chat) return;
  const crudo = String(mensaje.text || mensaje.caption || '').trim();
  if (!crudo) return;
  const esPrivado = chat.type === 'private';
  const comando = crudo.match(/^\/(\w+)(?:@\w+)?\s*([\s\S]*)$/);

  if (comando) {
    const nombre = comando[1].toLowerCase();
    if (nombre === 'start' || nombre === 'ayuda' || nombre === 'help') {
      return enviarMensaje(chat.id, AYUDA);
    }
    if (nombre === 'chatid') {
      return enviarMensaje(chat.id, `ID de este chat: ${chat.id}`);
    }
    if (nombre !== 'verificar') return;
  } else if (!esPrivado) {
    // En grupos solo se responde a /verificar para no contestar cada mensaje.
    return;
  }

  const texto = comando ? comando[2].trim() : crudo;
  if (texto.length < 12) {
    return enviarMensaje(chat.id, AYUDA, { reply_to_message_id: mensaje.message_id });
  }

  await llamar('sendChatAction', { chat_id: chat.id, action: 'typing' }).catch(() => {});
  let resultado;
  try {
    resultado = await verificarTexto(texto.slice(0, 3000), leerComunicados());
  } catch (error) {
    console.warn('Error verificando rumor de Telegram:', error.message);
    resultado = {
      veredicto: 'dudoso',
      explicacion: 'El servicio de verificación no está disponible. Comprueba el mensaje en los canales oficiales.',
      fuentes: []
    };
  }
  return enviarMensaje(chat.id, textoVeredicto(resultado), { reply_to_message_id: mensaje.message_id });
}

async function bucle() {
  while (activo) {
    try {
      const updates = await llamar(
        'getUpdates',
        { offset, timeout: 25, allowed_updates: ['message'] },
        35000
      );
      for (const update of updates) {
        offset = update.update_id + 1;
        procesarMensaje(update.message).catch((error) => {
          console.warn('No se pudo responder en Telegram:', error.message);
        });
      }
    } catch (error) {
      if (!activo) break;
      console.warn('Telegram getUpdates falló, reintentando en 5 s:', error.message);
      await new Promise((resolve) => setTimeout(resolve, 5000));
    }
  }
}

/** Inicia el bot. `obtenerComunicados` devuelve la lista de comunicados oficiales vigente. */
async function iniciarBot(obtenerComunicados) {
  if (!habilitado() || activo) return;
  if (typeof obtenerComunicados === 'function') leerComunicados = obtenerComunicados;
  try {
    // Un webhook previo (p. ej. de n8n) impide usar getUpdates.
    await llamar('deleteWebhook', { drop_pending_updates: false });
    const yo = await llamar('getMe');
    activo = true;
    console.log(`Bot de Telegram activo: @${yo.username}${CHAT_ID ? ` (alertas al chat ${CHAT_ID})` : ' (sin TELEGRAM_CHAT_ID: alertas desactivadas)'}`);
    bucle();
  } catch (error) {
    console.error('No se pudo iniciar el bot de Telegram:', error.message);
  }
}

function detenerBot() {
  activo = false;
}

module.exports = { iniciarBot, detenerBot, notificarReporte, textoAlerta, textoVeredicto, procesarMensaje };
