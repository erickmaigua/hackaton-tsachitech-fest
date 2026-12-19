require('dotenv').config({ path: require('path').resolve(__dirname, '../../.env') });
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env'), override: true });
const { createClient } = require('@supabase/supabase-js');

async function main() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY son requeridos.');
  const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'rutasegura-reportes';
  const supabase = createClient(url, key, { auth: { persistSession: false } });
  const { data: buckets, error: listError } = await supabase.storage.listBuckets();
  if (listError) throw listError;
  if ((buckets || []).some((item) => item.name === bucket)) {
    console.log(`Bucket '${bucket}' ya existe.`);
    return;
  }
  const { error } = await supabase.storage.createBucket(bucket, {
    public: false,
    fileSizeLimit: 10 * 1024 * 1024,
    allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp']
  });
  if (error) throw error;
  console.log(`Bucket privado '${bucket}' creado.`);
}

main().catch((error) => {
  console.error('No se pudo preparar Supabase Storage:', error.message);
  process.exitCode = 1;
});
