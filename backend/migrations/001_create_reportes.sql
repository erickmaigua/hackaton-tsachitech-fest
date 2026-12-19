CREATE TABLE IF NOT EXISTS reportes (
  id BIGSERIAL PRIMARY KEY,
  tipo TEXT NOT NULL CHECK (tipo IN ('inundacion','socavon','bloqueo','deslave','otro')),
  descripcion TEXT NOT NULL DEFAULT '',
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  foto TEXT,
  gravedad TEXT CHECK (gravedad IS NULL OR gravedad IN ('baja','media','alta')),
  verificado BOOLEAN NOT NULL DEFAULT FALSE,
  fecha TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ia_coincide BOOLEAN,
  ia_explicacion TEXT,
  ia_resultado JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Tablas creadas con versiones anteriores pueden no tener las columnas de IA.
ALTER TABLE reportes ADD COLUMN IF NOT EXISTS ia_coincide BOOLEAN;
ALTER TABLE reportes ADD COLUMN IF NOT EXISTS ia_explicacion TEXT;
ALTER TABLE reportes ADD COLUMN IF NOT EXISTS ia_resultado JSONB;

CREATE INDEX IF NOT EXISTS reportes_fecha_idx ON reportes (fecha DESC);

CREATE TABLE IF NOT EXISTS puntos_seguros (
  id TEXT PRIMARY KEY,
  nombre TEXT NOT NULL,
  tipo TEXT,
  sector TEXT,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL
);

CREATE TABLE IF NOT EXISTS puntos_criticos (
  id TEXT PRIMARY KEY,
  tipo TEXT,
  nombre TEXT NOT NULL,
  sector TEXT,
  gravedad TEXT,
  fecha_registro DATE,
  descripcion TEXT,
  fuente TEXT,
  url TEXT,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL
);
