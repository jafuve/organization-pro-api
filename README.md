# Kronely API

API REST de Kronely. Usa Express, TypeScript, MySQL 8 y repositories SQL; no usa ORM ni Docker.

## Desarrollo local

1. Copia `.env.example` a `.env` y ajusta las credenciales de MySQL.
2. Crea la base de datos indicada en `DATABASE_NAME`.
3. Ejecuta `npm install`.
4. Ejecuta `npm run db:migrate:dev`.
5. Ejecuta `npm run bootstrap:admin`.
6. Ejecuta `npm run dev`.

La comprobación de salud queda disponible en `GET /api/v1/health`.
