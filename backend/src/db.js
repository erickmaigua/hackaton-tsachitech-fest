const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });
require('dotenv').config({ path: path.resolve(__dirname, '../.env'), override: true });

const postgresUrl = process.env.DATABASE_URL || process.env.SUPABASE_DB_URL;
let mode;
let pool;
let sqlite;

function createSqlite() {
  const Database = require('better-sqlite3');
  const dataDir = path.resolve(__dirname, '../data');
  fs.mkdirSync(dataDir, { recursive: true });
  const db = new Database(path.join(dataDir, 'rutasegura.db'));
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
  return db;
}

if (postgresUrl) {
  mode = 'postgres';
  const { Pool } = require('pg');
  pool = new Pool({
    connectionString: postgresUrl,
    ssl: process.env.PGSSLMODE === 'disable'
      ? false
      : { rejectUnauthorized: process.env.PGSSL_REJECT_UNAUTHORIZED === 'true' },
    max: Number(process.env.PG_POOL_MAX || 10),
    idleTimeoutMillis: Number(process.env.PG_IDLE_TIMEOUT_MS || 30000),
    connectionTimeoutMillis: Number(process.env.PG_CONNECTION_TIMEOUT_MS || 10000)
  });
} else {
  mode = 'sqlite';
  sqlite = createSqlite();
}

const listColumns = `id, tipo, descripcion, lat, lng, foto, gravedad, verificado, fecha, ia_coincide, ia_explicacion, ia_resultado`;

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
      `SELECT ${listColumns} FROM reportes WHERE fecha >= $1 ORDER BY fecha DESC`,
      [hace24h]
    );
    return result.rows;
  }
  return sqlite.prepare(
    `SELECT ${listColumns} FROM reportes WHERE fecha >= ? ORDER BY fecha DESC`
  ).all(hace24h);
}

async function obtenerReporte(id) {
  if (mode === 'postgres') {
    const result = await pool.query(
      `SELECT ${listColumns} FROM reportes WHERE id = $1`,
      [id]
    );
    return result.rows[0] || null;
  }
  return sqlite.prepare(`SELECT ${listColumns} FROM reportes WHERE id = ?`).get(id) || null;
}

async function crearReporte({ tipo, descripcion, lat, lng, foto, gravedad = null, verificado = 0, fecha }) {
  if (mode === 'postgres') {
    const result = await pool.query(
      `INSERT INTO reportes (tipo, descripcion, lat, lng, foto, gravedad, verificado, fecha)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING ${listColumns}`,
      [tipo, descripcion, lat, lng, foto, gravedad, verificado, fecha]
    );
    return result.rows[0];
  }
  const result = sqlite.prepare(
    `INSERT INTO reportes (tipo, descripcion, lat, lng, foto, gravedad, verificado, fecha)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(tipo, descripcion, lat, lng, foto, gravedad, verificado, fecha);
  return sqlite.prepare(`SELECT ${listColumns} FROM reportes WHERE id = ?`).get(Number(result.lastInsertRowid));
}

async function actualizarAnalisis(id, { verificado, gravedad, coincide = null, explicacion = null, resultado = null }) {
  if (mode === 'postgres') {
    const result = await pool.query(
      `UPDATE reportes SET verificado=$1, gravedad=$2, ia_coincide=$3, ia_explicacion=$4, ia_resultado=$5
       WHERE id=$6 RETURNING ${listColumns}`,
      [verificado ? true : false, gravedad, coincide, explicacion,
       resultado ? JSON.stringify(resultado) : null, id]
    );
    return result.rows[0] || null;
  }
  sqlite.prepare(
    `UPDATE reportes SET verificado=?, gravedad=?, ia_coincide=?, ia_explicacion=?, ia_resultado=? WHERE id=?`
  ).run(
    verificado ? 1 : 0,
    gravedad,
    coincide === null ? null : (coincide ? 1 : 0),
    explicacion,
    resultado ? JSON.stringify(resultado) : null,
    id
  );
  return obtenerReporte(id);
}

async function close() {
  if (mode === 'postgres') await pool.end();
  else sqlite.close();
}

module.exports = {
  mode,
  healthcheck,
  listarReportes24h,
  obtenerReporte,
  crearReporte,
  actualizarAnalisis,
  close
};
