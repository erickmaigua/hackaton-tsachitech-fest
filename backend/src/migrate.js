require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

async function main() {
  const connectionString = process.env.DATABASE_URL || process.env.SUPABASE_DB_URL;
  if (!connectionString) throw new Error('DATABASE_URL o SUPABASE_DB_URL es requerido.');

  const migrationPath = path.resolve(__dirname, '../migrations/001_create_reportes.sql');
  const sql = fs.readFileSync(migrationPath, 'utf8');
  const client = new Client({
    connectionString,
    ssl: process.env.PGSSLMODE === 'disable' ? false : { rejectUnauthorized: process.env.PGSSL_REJECT_UNAUTHORIZED !== 'false' }
  });
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query(sql);
    const sqlitePath = path.resolve(__dirname, '../data/rutasegura.db');
    if (fs.existsSync(sqlitePath)) {
      const Database = require('better-sqlite3');
      const sqlite = new Database(sqlitePath, { readonly: true });
      const hasReportsTable = sqlite.prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='reportes'"
      ).get();
      if (hasReportsTable) {
        const existing = await client.query('SELECT COUNT(*)::int AS count FROM reportes');
        if (existing.rows[0].count === 0) {
          const reports = sqlite.prepare(
            'SELECT id,tipo,descripcion,lat,lng,foto,gravedad,verificado,fecha FROM reportes'
          ).all();
          for (const report of reports) {
            await client.query(
              `INSERT INTO reportes (id,tipo,descripcion,lat,lng,foto,gravedad,verificado,fecha)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
               ON CONFLICT (id) DO NOTHING`,
              [report.id, report.tipo, report.descripcion, report.lat, report.lng,
               report.foto, report.gravedad, Boolean(report.verificado), report.fecha]
            );
          }
          await client.query(
            "SELECT setval(pg_get_serial_sequence('reportes','id'), GREATEST((SELECT COALESCE(MAX(id),0) FROM reportes),1), (SELECT EXISTS(SELECT 1 FROM reportes)))"
          );
        }
      }
      sqlite.close();
    }
    await client.query('COMMIT');
    console.log('Migración aplicada: 001_create_reportes.sql');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error('Migración fallida:', error.message);
  process.exitCode = 1;
});
