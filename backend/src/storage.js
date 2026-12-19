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

function publicSupabaseUrl(objectPath) {
  const url = process.env.SUPABASE_URL?.replace(/\/$/, '');
  const bucket = process.env.SUPABASE_STORAGE_BUCKET;
  return url && bucket ? `${url}/storage/v1/object/public/${bucket}/${objectPath}` : null;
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
    const bucket = process.env.SUPABASE_STORAGE_BUCKET;
    if (!bucket) {
      const error = new Error('SUPABASE_STORAGE_BUCKET no está configurado.');
      error.status = 500;
      throw error;
    }
    const { error } = await supabase.storage.from(bucket).upload(objectPath, file.buffer, {
      contentType: file.mimetype,
      upsert: false
    });
    if (error) {
      const uploadError = new Error(`No se pudo subir la fotografía: ${error.message}`);
      uploadError.status = 502;
      throw uploadError;
    }
    return publicSupabaseUrl(objectPath);
  }

  const filename = `${objectPath.replace('reportes/', '')}`;
  fs.writeFileSync(path.join(UPLOADS_DIR, filename), file.buffer);
  return `/uploads/${filename}`;
}

function cryptoRandom() {
  return require('crypto').randomBytes(12).toString('hex');
}

module.exports = { savePhoto, MIME_EXTENSIONS, UPLOADS_DIR };
