// Pruebas del bot de Telegram con la API simulada (sin red).
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.TELEGRAM_BOT_TOKEN = '123456789:AAtoken-de-prueba-valido-xyz';
process.env.TELEGRAM_CHAT_ID = '-100123';
process.env.FRONTEND_URL = 'https://ejemplo.vercel.app/';
process.env.IA_API_KEY = '';
process.env.IA_PROVEEDOR = '';
process.env.IA_API_URL = 'https://api.openai.com/v1/chat/completions';

const enviados = [];
global.fetch = async (url, opciones) => {
  const metodo = url.split('/').pop();
  enviados.push({ metodo, cuerpo: JSON.parse(opciones.body) });
  return { status: 200, json: async () => ({ ok: true, result: {} }) };
};

const telegram = require('../src/telegram');
const mensajes = () => enviados.filter((e) => e.metodo === 'sendMessage').map((e) => e.cuerpo);
const esperar = () => new Promise((r) => setTimeout(r, 20));

test('alerta de reporte con mapa, gravedad y enlace del frontend', async () => {
  enviados.length = 0;
  telegram.notificarReporte({ id: 7, tipo: 'inundacion', gravedad: 'alta', verificado: true, descripcion: 'Agua en la vía', lat: -0.25, lng: -79.17 });
  await esperar();
  const [m] = mensajes();
  assert.equal(m.chat_id, '-100123');
  assert.match(m.text, /INUNDACION/);
  assert.match(m.text, /ALTA/);
  assert.match(m.text, /google\.com\/maps\?q=-0\.25,-79\.17/);
  assert.match(m.text, /https:\/\/ejemplo\.vercel\.app\n/);
});

test('chat privado: verifica el rumor y responde citando el mensaje', async () => {
  enviados.length = 0;
  await telegram.procesarMensaje({ message_id: 5, chat: { id: 99, type: 'private' }, text: 'Dicen que evacuan toda la ciudad hoy' });
  const [m] = mensajes();
  assert.equal(m.chat_id, 99);
  assert.equal(m.reply_to_message_id, 5);
  assert.match(m.text, /Resultado: DUDOSO/);
});

test('grupo: ignora mensajes normales y responde a /verificar', async () => {
  enviados.length = 0;
  await telegram.procesarMensaje({ message_id: 1, chat: { id: -5, type: 'group' }, text: 'hola a todos, qué tal el clima' });
  assert.equal(mensajes().length, 0);
  await telegram.procesarMensaje({ message_id: 2, chat: { id: -5, type: 'group' }, text: '/verificar@RutaBot Se cayó el puente principal de la ciudad' });
  assert.match(mensajes()[0].text, /Resultado:/);
});

test('comandos /start, /chatid y texto corto', async () => {
  enviados.length = 0;
  await telegram.procesarMensaje({ message_id: 1, chat: { id: 3, type: 'private' }, text: '/start' });
  await telegram.procesarMensaje({ message_id: 2, chat: { id: -77, type: 'group' }, text: '/chatid' });
  await telegram.procesarMensaje({ message_id: 3, chat: { id: 3, type: 'private' }, text: 'corto' });
  const [a, b, c] = mensajes();
  assert.match(a.text, /bot verificador/);
  assert.equal(b.text, 'ID de este chat: -77');
  assert.match(c.text, /mínimo 12 caracteres/);
});
