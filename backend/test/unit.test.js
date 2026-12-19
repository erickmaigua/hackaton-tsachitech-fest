// Pruebas unitarias de funciones puras (sin servidor ni red).
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.SUPABASE_URL = '';
process.env.SUPABASE_SERVICE_ROLE_KEY = '';

const { detectarMimeImagen, parsearReferencia, resolvePhotoUrl } = require('../src/storage');
const { sslConfig } = require('../src/pg-ssl');

test('detecta imágenes por sus bytes', () => {
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
  const jpg = Buffer.from('ffd8ffe000104a4649460001', 'hex');
  const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 ')]);
  assert.equal(detectarMimeImagen(png), 'image/png');
  assert.equal(detectarMimeImagen(jpg), 'image/jpeg');
  assert.equal(detectarMimeImagen(webp), 'image/webp');
  assert.equal(detectarMimeImagen(Buffer.from('<html><body>hola</body></html>')), null);
  assert.equal(detectarMimeImagen(Buffer.alloc(3)), null);
  assert.equal(detectarMimeImagen(null), null);
});

test('interpreta referencias nuevas y URLs firmadas antiguas', () => {
  assert.deepEqual(parsearReferencia('supabase://rutasegura-reportes/reportes/1-a.png'), {
    bucket: 'rutasegura-reportes',
    objectPath: 'reportes/1-a.png'
  });
  assert.deepEqual(
    parsearReferencia('https://x.supabase.co/storage/v1/object/sign/rutasegura-reportes/reportes/1-a.png?token=abc'),
    { bucket: 'rutasegura-reportes', objectPath: 'reportes/1-a.png' }
  );
  assert.equal(parsearReferencia('/uploads/1-a.png'), null);
  assert.equal(parsearReferencia('supabase://sin-ruta'), null);
  assert.equal(parsearReferencia(null), null);
});

test('resuelve fotos locales tal cual y Supabase sin credenciales como null', async () => {
  assert.equal(await resolvePhotoUrl('/uploads/1-a.png'), '/uploads/1-a.png');
  assert.equal(await resolvePhotoUrl(null), null);
  assert.equal(await resolvePhotoUrl('supabase://b/reportes/x.png'), null);
});

test('configuración SSL de PostgreSQL', () => {
  const previo = { ...process.env };
  try {
    process.env.PGSSLMODE = 'disable';
    assert.equal(sslConfig(), false);
    process.env.PGSSLMODE = 'require';
    process.env.PGSSL_CA = '';
    process.env.PGSSL_REJECT_UNAUTHORIZED = '';
    assert.deepEqual(sslConfig(), { rejectUnauthorized: false });
    process.env.PGSSL_CA = '-----BEGIN CERTIFICATE-----\\nABC\\n-----END CERTIFICATE-----';
    assert.deepEqual(sslConfig(), {
      rejectUnauthorized: true,
      ca: '-----BEGIN CERTIFICATE-----\nABC\n-----END CERTIFICATE-----'
    });
  } finally {
    process.env = previo;
  }
});

test('normaliza filas de PostgreSQL y SQLite al mismo formato', () => {
  process.env.DATABASE_URL = '';
  process.env.SUPABASE_DB_URL = '';
  process.env.SQLITE_PATH = require('node:path').join(require('node:os').tmpdir(), `rs-unit-${process.pid}.db`);
  const db = require('../src/db');
  const pg = db.normalizarReporte({
    id: '42', tipo: 'otro', descripcion: null, lat: '-0.25', lng: '-79.1',
    foto: null, gravedad: null, verificado: true, fecha: new Date('2026-12-19T10:00:00Z'),
    ia_coincide: false, ia_explicacion: null, ia_resultado: { verificado: true }
  });
  const sqlite = db.normalizarReporte({
    id: 42, tipo: 'otro', descripcion: '', lat: -0.25, lng: -79.1,
    foto: null, gravedad: null, verificado: 1, fecha: '2026-12-19T10:00:00.000Z',
    ia_coincide: 0, ia_explicacion: null, ia_resultado: '{"verificado":true}'
  });
  assert.deepEqual(pg, sqlite);
  assert.equal(db.normalizarReporte({ id: 1, verificado: 0, ia_resultado: 'no-json' }).ia_resultado, null);
  return db.close().then(() => {
    for (const s of ['', '-shm', '-wal']) require('node:fs').rmSync(process.env.SQLITE_PATH + s, { force: true });
  });
});
