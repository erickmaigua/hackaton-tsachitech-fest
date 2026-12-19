const fs = require('fs');
const path = require('path');

const UPLOADS_DIR = path.resolve(__dirname, '../uploads');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const MIME_EXTENSIONS = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp'
};

function getSupabaseClient() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  const { createClient } = require('@supabase/supabase-js');
  return createClient(url, key, { auth: { persistSession: false } });
}

async function ensureBucket(supabase) {
  const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'rutasegura-reportes';
  const { data: buckets, error: listError } = await supabase.storage.listBuckets();
  if (listError) throw listError;
  if ((buckets || []).some((item) => item.name === bucket)) return bucket;
  const { error } = await supabase.storage.createBucket(bucket, {
    public: false,
    fileSizeLimit: 10 * 1024 * 1024,
    allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp']
  });
  if (error) throw error;
  return bucket;
}

async function recoverUrl(supabase, bucket, objectPath) {
  const { data, error } = await supabase.storage
    .from(bucket)
    .createSignedUrl(objectPath, 60 * 60);
  if (error) throw error;
  return data?.signedUrl || null;
}

async function savePhoto(file) {
  if (!file) return null;
  if (!MIME_EXTENSIONS[file.mimetype]) {
    const error = new Error('Tipo de archivo no permitido.');
    error.status = 400;
    throw error;
  }

  const ext = MIME_EXTENSIONS[file.mimetype];
  const objectPath = `reportes/${Date.now()}-${cryptoRandom()}${ext}`;
  const supabase = getSupabaseClient();

  if (supabase) {
    const bucket = await ensureBucket(supabase).catch((ensureError) => {
      const error = new Error(`No se pudo preparar el bucket: ${ensureError.message}`);
      error.status = 502;
      throw error;
    });
    const { error } = await supabase.storage.from(bucket).upload(objectPath, file.buffer, {
      contentType: file.mimetype,
      upsert: false
    });
    if (error) {
      const uploadError = new Error(`No se pudo subir la fotografía: ${error.message}`);
      uploadError.status = 502;
      throw uploadError;
    }
    return recoverUrl(supabase, bucket, objectPath);
  }

  const filename = `${objectPath.replace('reportes/', '')}`;
  fs.writeFileSync(path.join(UPLOADS_DIR, filename), file.buffer);
  return `/uploads/${filename}`;
}

async function deletePhoto(photoUrl) {
  if (!photoUrl || !photoUrl.includes('/storage/v1/object/')) return false;
  const supabase = getSupabaseClient();
  if (!supabase) return false;
  const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'rutasegura-reportes';
  const marker = `/object/sign/${bucket}/`;
  const publicMarker = `/object/public/${bucket}/`;
  let objectPath = photoUrl.includes(marker)
    ? photoUrl.split(marker)[1]?.split('?')[0]
    : photoUrl.includes(publicMarker)
      ? photoUrl.split(publicMarker)[1]?.split('?')[0]
      : null;
  if (!objectPath) return false;
  const { error } = await supabase.storage.from(bucket).remove([objectPath]);
  if (error) throw error;
  return true;
}

function cryptoRandom() {
  return require('crypto').randomBytes(12).toString('hex');
}

module.exports = { savePhoto, deletePhoto, ensureBucket, MIME_EXTENSIONS, UPLOADS_DIR };
