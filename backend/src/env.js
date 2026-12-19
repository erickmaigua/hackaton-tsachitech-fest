// Carga única de variables de entorno.
// Precedencia: variables del proceso (Render, tests) > backend/.env > .env de la raíz.
const path = require('path');
const dotenv = require('dotenv');

if (!process.env.__RUTASEGURA_ENV_LOADED) {
  dotenv.config({ path: path.resolve(__dirname, '../.env') });
  dotenv.config({ path: path.resolve(__dirname, '../../.env') });
  process.env.__RUTASEGURA_ENV_LOADED = '1';
}

// Algunas redes anuncian IPv6 pero no lo enrutan: priorizar IPv4 evita timeouts al llamar a la IA y a los mapas.
require('dns').setDefaultResultOrder('ipv4first');

module.exports = process.env;
