require('./env');
const { sslConfig } = require('./pg-ssl');
const fs = require('fs');
const path = require('path');

const postgresUrl = process.env.DATABASE_URL || process.env.SUPABASE_DB_URL;
const SQLITE_PATH = path.resolve(
  process.env.SQLITE_PATH || path.resolve(__dirname, '../data/rutasegura.db')
);

let mode;
let pool;
let sqlite;

function createSqlite() {
  const Database = require('better-sqlite3');
  fs.mkdirSync(path.dirname(SQLITE_PATH), { recursive: true });
  const db = new Database(SQLITE_PATH);
  db.pragma('journal_mode = WAL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS reportes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tipo TEXT NOT NULL,
      descripcion TEXT DEFAULT '',
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      foto TEXT,
      gravedad TEXT,
      verificado INTEGER NOT NULL DEFAULT 0,
      fecha TEXT NOT NULL
    )
  `);
  const columns = db.prepare('PRAGMA table_info(reportes)').all().map((column) => column.name);
  if (!columns.includes('ia_coincide')) db.exec('ALTER TABLE reportes ADD COLUMN ia_coincide INTEGER');
  if (!columns.includes('ia_explicacion')) db.exec('ALTER TABLE reportes ADD COLUMN ia_explicacion TEXT');
  if (!columns.includes('ia_resultado')) db.exec('ALTER TABLE reportes ADD COLUMN ia_resultado TEXT');
  db.exec('CREATE INDEX IF NOT EXISTS reportes_fecha_idx ON reportes (fecha DESC)');
  return db;
}

if (postgresUrl) {
  mode = 'postgres';
  const { Pool } = require('pg');
  pool = new Pool({
    connectionString: postgresUrl,
    ssl: sslConfig(),
    max: Number(process.env.PG_POOL_MAX || 10),
    idleTimeoutMillis: Number(process.env.PG_IDLE_TIMEOUT_MS || 30000),
    connectionTimeoutMillis: Number(process.env.PG_CONNECTION_TIMEOUT_MS || 10000)
  });
  // Un cliente inactivo que se cae no debe tumbar el proceso.
  pool.on('error', (error) => console.error('Error en conexión inactiva de PostgreSQL:', error.message));
} else {
  mode = 'sqlite';
  sqlite = createSqlite();
}

const listColumns = 'id, tipo, descripcion, lat, lng, foto, gravedad, verificado, fecha, ia_coincide, ia_explicacion, ia_resultado';

function aBooleano(valor) {
  if (valor === null || valor === undefined) return null;
  return valor === true || valor === 1 || valor === '1' || valor === 't' || valor === 'true';
}

// Mismo formato de salida con SQLite y PostgreSQL.
function normalizarReporte(row) {
  if (!row) return null;
  let iaResultado = row.ia_resultado ?? null;
  if (typeof iaResultado === 'string') {
    try {
      iaResultado = JSON.parse(iaResultado);
    } catch {
      iaResultado = null;
    }
  }
  return {
    id: Number(row.id),
    tipo: row.tipo,
    descripcion: row.descripcion || '',
    lat: Number(row.lat),
    lng: Number(row.lng),
    foto: row.foto || null,
    gravedad: row.gravedad || null,
    verificado: aBooleano(row.verificado) === true,
    fecha: row.fecha instanceof Date ? row.fecha.toISOString() : row.fecha,
    ia_coincide: aBooleano(row.ia_coincide),
    ia_explicacion: row.ia_explicacion || null,
    ia_resultado: iaResultado
  };
}

async function healthcheck() {
  if (mode === 'postgres') {
    await pool.query('SELECT 1');
  } else {
    sqlite.prepare('SELECT 1').get();
  }
  return { mode };
}

async function listarReportes24h() {
  const hace24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  if (mode === 'postgres') {
    const result = await pool.query(
      `SELECT ${listColumns} FROM reportes WHERE fecha >= $1 ORDER BY fecha DESC LIMIT 500`,
      [hace24h]
    );
    return result.rows.map(normalizarReporte);
  }
  return sqlite
    .prepare(`SELECT ${listColumns} FROM reportes WHERE fecha >= ? ORDER BY fecha DESC LIMIT 500`)
    .all(hace24h)
    .map(normalizarReporte);
}

async function obtenerReporte(id) {
  if (mode === 'postgres') {
    const result = await pool.query(`SELECT ${listColumns} FROM reportes WHERE id = $1`, [id]);
    return normalizarReporte(result.rows[0]);
  }
  return normalizarReporte(sqlite.prepare(`SELECT ${listColumns} FROM reportes WHERE id = ?`).get(id));
}

async function crearReporte({ tipo, descripcion, lat, lng, foto, gravedad = null, verificado = false, fecha }) {
  if (mode === 'postgres') {
    const result = await pool.query(
      `INSERT INTO reportes (tipo, descripcion, lat, lng, foto, gravedad, verificado, fecha)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING ${listColumns}`,
      [tipo, descripcion, lat, lng, foto, gravedad, Boolean(verificado), fecha]
    );
    return normalizarReporte(result.rows[0]);
  }
  const result = sqlite.prepare(
    `INSERT INTO reportes (tipo, descripcion, lat, lng, foto, gravedad, verificado, fecha)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(tipo, descripcion, lat, lng, foto, gravedad, verificado ? 1 : 0, fecha);
  return obtenerReporte(Number(result.lastInsertRowid));
}

async function actualizarAnalisis(id, { verificado, gravedad, coincide = null, explicacion = null, resultado = null }) {
  const coincideBool = coincide === null || coincide === undefined ? null : Boolean(coincide);
  const resultadoJson = resultado ? JSON.stringify(resultado) : null;
  if (mode === 'postgres') {
    const result = await pool.query(
      `UPDATE reportes SET verificado=$1, gravedad=$2, ia_coincide=$3, ia_explicacion=$4, ia_resultado=$5
       WHERE id=$6 RETURNING ${listColumns}`,
      [Boolean(verificado), gravedad, coincideBool, explicacion, resultadoJson, id]
    );
    return normalizarReporte(result.rows[0]);
  }
  sqlite.prepare(
    'UPDATE reportes SET verificado=?, gravedad=?, ia_coincide=?, ia_explicacion=?, ia_resultado=? WHERE id=?'
  ).run(
    verificado ? 1 : 0,
    gravedad,
    coincideBool === null ? null : (coincideBool ? 1 : 0),
    explicacion,
    resultadoJson,
    id
  );
  return obtenerReporte(id);
}

async function close() {
  if (mode === 'postgres') await pool.end();
  else if (sqlite.open) sqlite.close();
}

module.exports = {
  mode,
  SQLITE_PATH,
  normalizarReporte,
  healthcheck,
  listarReportes24h,
  obtenerReporte,
  crearReporte,
  actualizarAnalisis,
  close
};
