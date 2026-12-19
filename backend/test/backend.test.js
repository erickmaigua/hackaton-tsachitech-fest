const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');

const port = 3101;
let server;

test.before(async () => {
  server = spawn(process.execPath, [path.resolve(__dirname, '../src/server.js')], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, PORT: String(port), NODE_ENV: 'test', CORS_ORIGINS: '' },
    stdio: 'ignore'
  });
  for (let i = 0; i < 30; i++) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health`);
      if (response.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('El servidor de prueba no inició.');
});

test.after(() => {
  if (server && !server.killed) server.kill('SIGTERM');
});

test('health y listado de reportes', async () => {
  const health = await fetch(`http://127.0.0.1:${port}/health`);
  assert.equal(health.status, 200);
  const reportes = await fetch(`http://127.0.0.1:${port}/api/reportes`);
  assert.equal(reportes.status, 200);
  assert.ok(Array.isArray(await reportes.json()));
});

test('crea y consulta un reporte', async () => {
  const created = await fetch(`http://127.0.0.1:${port}/api/reportes`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      tipo: 'otro',
      descripcion: 'Reporte automático de prueba',
      lat: -0.2537,
      lng: -79.1719
    })
  });
  assert.equal(created.status, 201);
  const report = await created.json();
  assert.ok(report.id);

  const fetched = await fetch(`http://127.0.0.1:${port}/api/reportes/${report.id}`);
  assert.equal(fetched.status, 200);
});

test('rechaza coordenadas inválidas', async () => {
  const response = await fetch(`http://127.0.0.1:${port}/api/reportes`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tipo: 'otro', lat: 91, lng: 0 })
  });
  assert.equal(response.status, 400);
});
