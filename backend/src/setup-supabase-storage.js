require('./env');
const { createClient } = require('@supabase/supabase-js');
const { ensureBucket } = require('./storage');

async function main() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY son requeridos.');
  const supabase = createClient(url, key, { auth: { persistSession: false } });
  const bucket = await ensureBucket(supabase);
  console.log(`Bucket privado '${bucket}' listo.`);
}

main().catch((error) => {
  console.error('No se pudo preparar Supabase Storage:', error.message);
  process.exitCode = 1;
});
