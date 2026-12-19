// Configuración SSL común para PostgreSQL (servidor y migraciones).
// Supabase firma sus certificados con su propia CA: para validarlos entrega PGSSL_CA
// (contenido PEM, se aceptan saltos de línea como \n) o fuerza PGSSL_REJECT_UNAUTHORIZED=true.
function sslConfig() {
  if (process.env.PGSSLMODE === 'disable') return false;
  const ca = process.env.PGSSL_CA ? process.env.PGSSL_CA.replace(/\\n/g, '\n') : undefined;
  return {
    rejectUnauthorized: Boolean(ca) || process.env.PGSSL_REJECT_UNAUTHORIZED === 'true',
    ...(ca ? { ca } : {})
  };
}

module.exports = { sslConfig };
