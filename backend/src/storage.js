require('./env');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const UPLOADS_DIR = path.resolve(process.env.UPLOADS_DIR || path.resolve(__dirname, '../uploads'));
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const MIME_EXTENSIONS = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp'
};

const SUPABASE_PREFIX = 'supabase://';
const SIGNED_URL_TTL_S = 60 * 60;
// Se renueva la URL firmada antes de que caduque.
const SIGNED_URL_CACHE_MS = (SIGNED_URL_TTL_S - 5 * 60) * 1000;

let supabaseClient;
let bucketListo = null;
const cacheUrlsFirmadas = new Map();

function getBucket() {
  return process.env.SUPABASE_STORAGE_BUCKET || 'rutasegura-reportes';
}

function getSupabaseClient() {
  if (supabaseClient !== undefined) return supabaseClient;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    supabaseClient = null;
    return null;
  }
  const { createClient } = require('@supabase/supabase-js');
  supabaseClient = createClient(url, key, { auth: { persistSession: false } });
  return supabaseClient;
}

/** Detecta el tipo real de imagen por sus bytes iniciales (no confía en el MIME del cliente). */
function detectarMimeImagen(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'image/png';
  }
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

async function ensureBucket(supabase) {
  const bucket = getBucket();
  const { data: buckets, error: listError } = await supabase.storage.listBuckets();
  if (listError) throw listError;
  if ((buckets || []).some((item) => item.name === bucket)) return bucket;
  const { error } = await supabase.storage.createBucket(bucket, {
    public: false,
    fileSizeLimit: 10 * 1024 * 1024,
    allowedMimeTypes: Object.keys(MIME_EXTENSIONS)
  });
  if (error) throw error;
  return bucket;
}

// Comprueba el bucket una sola vez por proceso (antes se listaban los buckets en cada subida).
function prepararBucket(supabase) {
  if (!bucketListo) {
    bucketListo = ensureBucket(supabase).catch((error) => {
      bucketListo = null;
      throw error;
    });
  }
  return bucketListo;
}

/**
 * Guarda la foto y devuelve una REFERENCIA estable para la base de datos:
 *  - Supabase: supabase://<bucket>/<ruta>  (se firma al leer, nunca caduca en la BD)
 *  - Local:    /uploads/<archivo>
 */
async function savePhoto(file) {
  if (!file) return null;
  const mime = detectarMimeImagen(file.buffer);
  if (!mime) {
    throw Object.assign(new Error('El archivo no es una imagen JPG, PNG o WEBP válida.'), { status: 400 });
  }

  const nombre = `${Date.now()}-${crypto.randomBytes(12).toString('hex')}${MIME_EXTENSIONS[mime]}`;
  const supabase = getSupabaseClient();

  if (supabase) {
    let bucket;
    try {
      bucket = await prepararBucket(supabase);
    } catch (ensureError) {
      throw Object.assign(new Error(`No se pudo preparar el bucket: ${ensureError.message}`), { status: 502 });
    }
    const objectPath = `reportes/${nombre}`;
    const { error } = await supabase.storage.from(bucket).upload(objectPath, file.buffer, {
      contentType: mime,
      upsert: false
    });
    if (error) {
      throw Object.assign(new Error(`No se pudo subir la fotografía: ${error.message}`), { status: 502 });
    }
    return `${SUPABASE_PREFIX}${bucket}/${objectPath}`;
  }

  await fs.promises.writeFile(path.join(UPLOADS_DIR, nombre), file.buffer);
  return `/uploads/${nombre}`;
}

// Extrae bucket y ruta de una referencia nueva o de una URL firmada antigua guardada en la BD.
function parsearReferencia(ref) {
  if (typeof ref !== 'string' || !ref) return null;
  if (ref.startsWith(SUPABASE_PREFIX)) {
    const resto = ref.slice(SUPABASE_PREFIX.length);
    const corte = resto.indexOf('/');
    if (corte <= 0) return null;
    return { bucket: resto.slice(0, corte), objectPath: resto.slice(corte + 1) };
  }
  const match = ref.match(/\/storage\/v1\/object\/(?:sign|public)\/([^/]+)\/([^?]+)/);
  if (match) return { bucket: match[1], objectPath: decodeURIComponent(match[2]) };
  return null;
}

/** Convierte la referencia guardada en una URL utilizable por el navegador. */
async function resolvePhotoUrl(ref) {
  if (!ref) return null;
  const parsed = parsearReferencia(ref);
  if (!parsed) return ref; // ruta local /uploads/... u otra URL
  const supabase = getSupabaseClient();
  if (!supabase) return null;

  const clave = `${parsed.bucket}/${parsed.objectPath}`;
  const enCache = cacheUrlsFirmadas.get(clave);
  if (enCache && enCache.expira > Date.now()) return enCache.url;

  try {
    const { data, error } = await supabase.storage
      .from(parsed.bucket)
      .createSignedUrl(parsed.objectPath, SIGNED_URL_TTL_S);
    if (error) throw error;
    const url = data?.signedUrl || null;
    if (url) {
      if (cacheUrlsFirmadas.size > 2000) cacheUrlsFirmadas.clear();
      cacheUrlsFirmadas.set(clave, { url, expira: Date.now() + SIGNED_URL_CACHE_MS });
    }
    return url;
  } catch (error) {
    console.warn('No se pudo firmar la URL de la foto:', error.message);
    return null;
  }
}

module.exports = {
  savePhoto,
  resolvePhotoUrl,
  ensureBucket,
  detectarMimeImagen,
  parsearReferencia,
  MIME_EXTENSIONS,
  UPLOADS_DIR
};
