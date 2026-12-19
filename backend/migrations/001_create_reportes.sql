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
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS reportes_fecha_idx ON reportes (fecha DESC);
