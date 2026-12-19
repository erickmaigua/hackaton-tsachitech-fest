require('./env');
const path = require('path');
const fs = require('fs');
const { Client } = require('pg');
const { sslConfig } = require('./pg-ssl');

async function main() {
  const connectionString = process.env.DATABASE_URL || process.env.SUPABASE_DB_URL;
  if (!connectionString) throw new Error('DATABASE_URL o SUPABASE_DB_URL es requerido.');

  const migrationPath = path.resolve(__dirname, '../migrations/001_create_reportes.sql');
  const sql = fs.readFileSync(migrationPath, 'utf8');
  const client = new Client({
    connectionString,
    ssl: sslConfig()
  });
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query(sql);
    const sqlitePath = path.resolve(process.env.SQLITE_PATH || path.resolve(__dirname, '../data/rutasegura.db'));
    let sqliteReportCount = 0;
    const postgresReportCountBefore = Number((await client.query('SELECT COUNT(*)::int AS count FROM reportes')).rows[0].count);
    if (fs.existsSync(sqlitePath)) {
      const Database = require('better-sqlite3');
      const sqlite = new Database(sqlitePath, { readonly: true });
      const hasReportsTable = sqlite.prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='reportes'"
      ).get();
      if (hasReportsTable) {
        const sqliteColumns = new Set(
          sqlite.prepare('PRAGMA table_info(reportes)').all().map((column) => column.name)
        );
        const iaColumns = ['ia_coincide', 'ia_explicacion', 'ia_resultado']
          .map((name) => (sqliteColumns.has(name) ? name : `NULL AS ${name}`));
        const reports = sqlite.prepare(
          `SELECT id,tipo,descripcion,lat,lng,foto,gravedad,verificado,fecha,${iaColumns.join(',')} FROM reportes`
        ).all();
        sqliteReportCount = reports.length;
        for (const report of reports) {
          let iaResultado = null;
          if (report.ia_resultado) {
            try {
              iaResultado = JSON.stringify(JSON.parse(report.ia_resultado));
            } catch {
              iaResultado = null;
            }
          }
          await client.query(
            `INSERT INTO reportes (id,tipo,descripcion,lat,lng,foto,gravedad,verificado,fecha,ia_coincide,ia_explicacion,ia_resultado)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
             ON CONFLICT (id) DO NOTHING`,
            [report.id, report.tipo, report.descripcion || '', report.lat, report.lng,
             report.foto, report.gravedad, Boolean(report.verificado), report.fecha,
             report.ia_coincide === null || report.ia_coincide === undefined ? null : Boolean(report.ia_coincide),
             report.ia_explicacion || null, iaResultado]
          );
        }
        if (reports.length > 0) {
          await client.query(
            "SELECT setval(pg_get_serial_sequence('reportes','id'), GREATEST((SELECT COALESCE(MAX(id),0) FROM reportes),1), (SELECT EXISTS(SELECT 1 FROM reportes)))"
          );
        }
      }
      sqlite.close();
    }

    const segurosPath = path.resolve(__dirname, '../data/puntos-seguros.json');
    const criticosPath = path.resolve(__dirname, '../data/puntos-criticos.json');
    const seguros = JSON.parse(fs.readFileSync(segurosPath, 'utf8'));
    for (const punto of seguros) {
      await client.query(
        `INSERT INTO puntos_seguros (id,nombre,tipo,sector,lat,lng)
         VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO UPDATE SET
         nombre=EXCLUDED.nombre,tipo=EXCLUDED.tipo,sector=EXCLUDED.sector,lat=EXCLUDED.lat,lng=EXCLUDED.lng`,
        [String(punto.id), punto.nombre, punto.tipo || null, punto.sector || null, punto.lat, punto.lng]
      );
    }
    const criticos = JSON.parse(fs.readFileSync(criticosPath, 'utf8'));
    for (const punto of criticos) {
      await client.query(
        `INSERT INTO puntos_criticos (id,tipo,nombre,sector,gravedad,fecha_registro,descripcion,fuente,url,lat,lng)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         ON CONFLICT (id) DO UPDATE SET tipo=EXCLUDED.tipo,nombre=EXCLUDED.nombre,sector=EXCLUDED.sector,
         gravedad=EXCLUDED.gravedad,fecha_registro=EXCLUDED.fecha_registro,descripcion=EXCLUDED.descripcion,
         fuente=EXCLUDED.fuente,url=EXCLUDED.url,lat=EXCLUDED.lat,lng=EXCLUDED.lng`,
        [String(punto.id), punto.tipo || null, punto.nombre, punto.sector || null, punto.gravedad || null,
         punto.fecha_registro || null, punto.descripcion || null, punto.fuente || null, punto.url || null,
         punto.lat, punto.lng]
      );
    }
    await client.query('COMMIT');
    const postgresReportCountAfter = Number((await client.query('SELECT COUNT(*)::int AS count FROM reportes')).rows[0].count);
    console.log(JSON.stringify({
      migration: '001_create_reportes.sql',
      sqliteReports: sqliteReportCount,
      postgresReportsBefore: postgresReportCountBefore,
      postgresReportsAfter: postgresReportCountAfter,
      safePoints: seguros.length,
      criticalPoints: criticos.length
    }));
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
