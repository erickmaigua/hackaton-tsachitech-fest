# Backend RutaSegura SD

## Ejecución local

```bash
npm install
cp .env.example .env
npm run dev
```

Sin `DATABASE_URL`/`SUPABASE_DB_URL`, el backend usa SQLite como fallback local. Cuando exista una URL PostgreSQL, el backend utiliza PostgreSQL.

## PostgreSQL/Supabase

1. Cree un proyecto Supabase.
2. Obtenga la cadena PostgreSQL (preferiblemente pooler) y configure `DATABASE_URL` o `SUPABASE_DB_URL`.
3. Configure `PGSSLMODE=require`.
4. Ejecute:
   ```bash
   npm run migrate
   ```
   La migración aplica `migrations/001_create_reportes.sql` y copia los registros SQLite existentes si PostgreSQL todavía está vacío.
5. SQLite permanece como fallback local; no elimine `backend/data/rutasegura.db` hasta validar PostgreSQL.

No use la clave `service_role` como variable pública del frontend.

## Supabase Storage

1. Cree el bucket privado o público indicado por `SUPABASE_STORAGE_BUCKET`.
2. Configure `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` y `SUPABASE_STORAGE_BUCKET=rutasegura-reportes`.
3. Cree el bucket privado mediante:
   ```bash
   npm run setup:supabase-storage
   ```
   El procedimiento usa exclusivamente la API administrativa del backend y configura MIME permitidos y límite de 10 MB.
4. Las URLs devueltas son URLs firmadas temporales. No haga público el bucket.

Sin configuración Supabase, las fotografías usan el almacenamiento local de desarrollo.

## Variables importantes

- `CORS_ORIGINS`: lista separada por comas de orígenes autorizados.
- `DATABASE_URL` o `SUPABASE_DB_URL`: PostgreSQL.
- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET`: Storage.
- `IA_API_KEY`, `IA_API_URL`, `IA_MODELO`: proveedor IA del servidor.
- `ORS_API_KEY`: rutas reales.
- `N8N_WEBHOOK_REPORTE`: webhook opcional.
- `PORT`, `JSON_LIMIT`, `RATE_LIMIT_MAX`.

## Endpoints

Los contratos existentes se mantienen. `/health` devuelve estado del servidor y base de datos.
