const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

const port = 3101;
const base = `http://127.0.0.1:${port}`;
// Cada ejecución usa su propia base SQLite y carpeta de fotos: no toca los datos del desarrollador.
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rutasegura-test-'));
const uploadsDir = path.join(tmpDir, 'uploads');

// PNG válido de 1x1 píxel.
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64'
);

// Variables vacías bloquean los valores de los .env locales (dotenv no sobrescribe el proceso).
const testEnv = {
  ...process.env,
  PORT: String(port),
  NODE_ENV: 'test',
  CORS_ORIGINS: '',
  DATABASE_URL: '',
  SUPABASE_DB_URL: '',
  SUPABASE_URL: '',
  SUPABASE_SERVICE_ROLE_KEY: '',
  SQLITE_PATH: path.join(tmpDir, 'test.db'),
  UPLOADS_DIR: uploadsDir,
  IA_API_KEY: '',
  IA_PROVEEDOR: '',
  IA_API_URL: 'https://api.openai.com/v1/chat/completions',
  ORS_API_KEY: '',
  N8N_WEBHOOK_REPORTE: '',
  TELEGRAM_BOT_TOKEN: '',
  RATE_LIMIT_MAX: '1000',
  RATE_LIMIT_IA_MAX: '1000'
};

let server;

test.before(async () => {
  server = spawn(process.execPath, [path.resolve(__dirname, '../src/server.js')], {
    cwd: path.resolve(__dirname, '..'),
    env: testEnv,
    stdio: 'ignore'
  });
  for (let i = 0; i < 50; i++) {
    try {
      const response = await fetch(`${base}/health`);
      if (response.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('El servidor de prueba no inició.');
});

test.after(async () => {
  if (server && server.exitCode === null) {
    const salida = new Promise((resolve) => server.once('exit', resolve));
    server.kill('SIGTERM');
    await Promise.race([salida, new Promise((resolve) => setTimeout(resolve, 3000))]);
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function formulario(campos, foto) {
  const form = new FormData();
  for (const [clave, valor] of Object.entries(campos)) form.append(clave, String(valor));
  if (foto) form.append('foto', new Blob([foto.buffer], { type: foto.type }), foto.nombre);
  return form;
}

// ---------- Salud y reportes ----------

test('health indica la base de datos en uso', async () => {
  const response = await fetch(`${base}/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ok', database: { mode: 'sqlite' } });
});

test('lista reportes como arreglo', async () => {
  const response = await fetch(`${base}/api/reportes`);
  assert.equal(response.status, 200);
  assert.ok(Array.isArray(await response.json()));
});

test('crea y consulta un reporte con tipos normalizados', async () => {
  const created = await fetch(`${base}/api/reportes`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      tipo: 'INUNDACION',
      descripcion: 'Reporte automático de prueba',
      lat: -0.2537,
      lng: -79.1719
    })
  });
  assert.equal(created.status, 201);
  const report = await created.json();
  assert.equal(typeof report.id, 'number');
  assert.equal(report.tipo, 'inundacion');
  assert.equal(report.verificado, false);
  assert.equal(report.foto, null);
  assert.equal(report.analisis_ia, undefined);

  const fetched = await fetch(`${base}/api/reportes/${report.id}`);
  assert.equal(fetched.status, 200);
  assert.equal((await fetched.json()).id, report.id);

  const lista = await (await fetch(`${base}/api/reportes`)).json();
  assert.ok(lista.some((r) => r.id === report.id));
});

test('tipo desconocido se guarda como otro', async () => {
  const response = await fetch(`${base}/api/reportes`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tipo: 'tsunami', lat: -0.25, lng: -79.17 })
  });
  assert.equal(response.status, 201);
  assert.equal((await response.json()).tipo, 'otro');
});

test('rechaza coordenadas inválidas', async () => {
  for (const body of [{ lat: 91, lng: 0 }, { lat: 0, lng: 181 }, { lat: 'abc', lng: 0 }, {}]) {
    const response = await fetch(`${base}/api/reportes`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tipo: 'otro', ...body })
    });
    assert.equal(response.status, 400, JSON.stringify(body));
  }
});

test('rechaza descripciones demasiado largas', async () => {
  const response = await fetch(`${base}/api/reportes`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tipo: 'otro', lat: 0, lng: 0, descripcion: 'x'.repeat(1001) })
  });
  assert.equal(response.status, 400);
});

test('valida el identificador de reporte', async () => {
  assert.equal((await fetch(`${base}/api/reportes/12abc`)).status, 400);
  assert.equal((await fetch(`${base}/api/reportes/-1`)).status, 400);
  assert.equal((await fetch(`${base}/api/reportes/999999999`)).status, 404);
});

test('JSON mal formado devuelve 400', async () => {
  const response = await fetch(`${base}/api/reportes`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{"lat":'
  });
  assert.equal(response.status, 400);
});

// ---------- Fotos ----------

test('reporte con foto PNG la guarda y la sirve', async () => {
  const response = await fetch(`${base}/api/reportes`, {
    method: 'POST',
    body: formulario(
      { tipo: 'bloqueo', descripcion: 'Con foto', lat: -0.25, lng: -79.17 },
      { buffer: PNG_1X1, type: 'image/png', nombre: 'foto.png' }
    )
  });
  assert.equal(response.status, 201);
  const report = await response.json();
  assert.match(report.foto, /^\/uploads\/\d+-[0-9a-f]+\.png$/);
  // Sin IA configurada, el análisis queda pendiente pero el reporte se conserva.
  assert.equal(report.analisis_ia.coincide, false);
  assert.equal(report.verificado, false);

  const archivo = await fetch(`${base}${report.foto}`);
  assert.equal(archivo.status, 200);
  assert.deepEqual(Buffer.from(await archivo.arrayBuffer()), PNG_1X1);
});

test('rechaza archivos que no son imágenes aunque digan image/png', async () => {
  const response = await fetch(`${base}/api/reportes`, {
    method: 'POST',
    body: formulario(
      { tipo: 'otro', lat: 0, lng: 0 },
      { buffer: Buffer.from('<script>alert(1)</script> no es imagen'), type: 'image/png', nombre: 'x.png' }
    )
  });
  assert.equal(response.status, 400);
});

test('rechaza tipos MIME no permitidos', async () => {
  const response = await fetch(`${base}/api/reportes`, {
    method: 'POST',
    body: formulario(
      { tipo: 'otro', lat: 0, lng: 0 },
      { buffer: Buffer.from('GIF89a...........'), type: 'image/gif', nombre: 'x.gif' }
    )
  });
  assert.equal(response.status, 400);
});

test('/api/ia/foto analiza sin guardar la foto', async () => {
  const antes = fs.readdirSync(uploadsDir).length;
  const response = await fetch(`${base}/api/ia/foto`, {
    method: 'POST',
    body: formulario({ tipo: 'deslave' }, { buffer: PNG_1X1, type: 'image/png', nombre: 'f.png' })
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.tipo, 'deslave');
  assert.equal(body.foto, null);
  assert.equal(body.verificado, false);
  assert.match(body.explicacion, /pendiente/i);
  assert.equal(fs.readdirSync(uploadsDir).length, antes);
});

test('/api/ia/foto exige una foto válida', async () => {
  const sinFoto = await fetch(`${base}/api/ia/foto`, { method: 'POST', body: formulario({ tipo: 'otro' }) });
  assert.equal(sinFoto.status, 400);
  const falsa = await fetch(`${base}/api/ia/foto`, {
    method: 'POST',
    body: formulario({}, { buffer: Buffer.from('texto plano cualquiera'), type: 'image/jpeg', nombre: 'a.jpg' })
  });
  assert.equal(falsa.status, 400);
});

// ---------- Verificador ----------

test('verificador valida longitud del texto', async () => {
  const corto = await fetch(`${base}/api/verificar`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ texto: 'hola' })
  });
  assert.equal(corto.status, 400);
  const largo = await fetch(`${base}/api/verificar`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ texto: 'a'.repeat(3001) })
  });
  assert.equal(largo.status, 413);
});

test('verificador sin IA responde dudoso y nunca falso', async () => {
  const response = await fetch(`${base}/api/verificar`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ texto: 'Evacuación obligatoria de toda la ciudad por inundación' })
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.veredicto, 'dudoso');
  assert.ok(Array.isArray(body.fuentes));
  assert.ok(Array.isArray(body.fuentes_consulta));
});

// ---------- Simulador, puntos y rutas ----------

test('simulador devuelve zonas y valida la lluvia', async () => {
  const ok = await fetch(`${base}/api/simulador/zonas?lluvia_mm=200`);
  assert.equal(ok.status, 200);
  const geo = await ok.json();
  assert.equal(geo.type, 'FeatureCollection');
  assert.ok(geo.features.length > 0);
  assert.ok(geo.features.every((f) => ['alto', 'medio', 'bajo'].includes(f.properties.nivel)));

  assert.equal((await fetch(`${base}/api/simulador/zonas?lluvia_mm=-1`)).status, 400);
  assert.equal((await fetch(`${base}/api/simulador/zonas?lluvia_mm=abc`)).status, 400);
  assert.equal((await fetch(`${base}/api/simulador/zonas?lluvia_mm=5000`)).status, 400);
});

test('puntos seguros y críticos', async () => {
  const seguros = await (await fetch(`${base}/api/puntos-seguros`)).json();
  assert.ok(Array.isArray(seguros) && seguros.length > 0);
  assert.ok(seguros.every((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng)));
  const criticos = await fetch(`${base}/api/puntos-criticos`);
  assert.equal(criticos.status, 200);
});

test('ruta valida origen y destino', async () => {
  const post = (body) => fetch(`${base}/api/ruta`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
  assert.equal((await post({})).status, 400);
  assert.equal((await post({ origen: { lat: 100, lng: 0 } })).status, 400);
  assert.equal((await post({ origen: { lat: -0.25, lng: -79.17 }, destino: { lat: 'x', lng: 1 } })).status, 400);
  assert.equal((await post({ origen: { lat: -0.25, lng: -79.17 }, destinoId: 987654 })).status, 404);
});

// ---------- Seguridad ----------

test('CORS bloquea orígenes no autorizados', async () => {
  const bloqueado = await fetch(`${base}/api/reportes`, { headers: { Origin: 'https://sitio-malicioso.example' } });
  assert.equal(bloqueado.status, 403);
  const permitido = await fetch(`${base}/api/reportes`, { headers: { Origin: 'http://localhost:5173' } });
  assert.equal(permitido.status, 200);
  assert.equal(permitido.headers.get('access-control-allow-origin'), 'http://localhost:5173');
});
