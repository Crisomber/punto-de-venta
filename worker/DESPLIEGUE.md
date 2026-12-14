# Backend en Cloudflare Workers

Esta carpeta es la misma API REST de `backend/` (Spring Boot) reescrita como un Cloudflare Worker en TypeScript.
El Worker sirve también el frontend (`backend/src/main/resources/static`), así que una sola URL reemplaza al servicio de Render.

- **Por qué:** un Worker no se "duerme" como el plan gratis de Render; responde al instante, sin pantalla de carga.
- **Base de datos:** sigue siendo la misma de Supabase. El Worker se conecta a través de **Hyperdrive**, que mantiene las conexiones abiertas cerca de la base.
- **Frontend:** no cambia nada. Rutas, permisos por rol, validaciones y mensajes de error son los mismos que en Spring Boot.

| Archivo | Qué hace |
| --- | --- |
| `src/index.ts` | Arranque: seguridad por rol (igual que `SecurityConfig`), conexión a la base por petición, errores en el mismo JSON que Spring |
| `src/seguridad.ts` | JWT (HS256) y la tabla de permisos por ruta |
| `src/rutas/*.ts` | Un archivo por controlador de Spring (`auth`, `usuarios`, `catalogo`, `platillos`, `ordenes`, `tickets`, `caja`, `reportes`) |
| `test/api.test.ts` | Pruebas de caja negra que se corren contra cualquiera de los dos backends |

## Publicarlo (una sola vez)

Necesitas una cuenta de Cloudflare con el plan **Workers Paid (5 USD al mes)**. El plan gratis solo da 10 ms de CPU por petición,
y comprobar un PIN o una contraseña con bcrypt (como los guarda el sistema) tarda más que eso.

1. Instalar dependencias e iniciar sesión en Cloudflare:

   ```bash
   cd worker
   npm install
   npx wrangler login
   ```

2. En Supabase: **Connect → Session pooler**, copia la cadena de conexión (puerto 5432) y pon tu contraseña de la base en ella.
   No uses la de "Transaction pooler" (puerto 6543).

3. Crear el Hyperdrive **con la caché desactivada** (si no, las pantallas podrían mostrar órdenes con hasta un minuto de atraso):

   ```bash
   npx wrangler hyperdrive create punto-de-venta-db --caching-disabled \
     --connection-string="postgres://postgres.<proyecto>:<contraseña>@<host-del-pooler>:5432/postgres"
   ```

   Copia el `id` que imprime y reemplaza el `00000000000000000000000000000000` de `wrangler.jsonc`.

4. Guardar el secreto para firmar las sesiones (un texto largo al azar, por ejemplo el resultado de `openssl rand -base64 48`):

   ```bash
   npx wrangler secret put JWT_SECRET
   ```

5. Publicar:

   ```bash
   npm run deploy
   ```

   Wrangler imprime la URL (`https://punto-de-venta.<tu-subdominio>.workers.dev`). Ábrela y entra como siempre.

Al cambiar de Render a Cloudflare todos tienen que volver a iniciar sesión una vez (las sesiones de Render no sirven en el Worker).
Conviene dejar Render encendido unos días como respaldo; ambos usan la misma base, así que se pueden usar a la vez.

**No corras `npm test` contra la URL de producción:** las pruebas crean usuarios, platillos y ventas de prueba.

## Actualizarlo

Cada cambio se publica con `npm run deploy` desde esta carpeta (o se puede conectar el repositorio en
Cloudflare → Workers → Settings → Builds, con carpeta raíz `worker`, para que se publique solo al hacer merge a `main`).

Las migraciones de la base siguen en `backend/src/main/resources/db/migration` (Flyway). El Worker no las aplica:
si se agrega una, hay que correrla en Supabase (SQL Editor) o arrancar el backend de Spring una vez contra Supabase.

## Desarrollo local

Necesita un Postgres con el esquema del proyecto. Lo más fácil es levantar uno con Docker y arrancar Spring Boot una vez
para que Flyway cree las tablas y el usuario `admin` / `cambiame123`:

```bash
docker run -d --name pos-pg -e POSTGRES_USER=pos -e POSTGRES_PASSWORD=pos -e POSTGRES_DB=pos -p 5434:5432 postgres:17-alpine
cd backend && SUPABASE_DB_URL=jdbc:postgresql://localhost:5434/pos SUPABASE_DB_USERNAME=pos SUPABASE_DB_PASSWORD=pos \
  JWT_SECRET=dev-secret-dev-secret-dev-secret-dev-secret-1234 PORT=8097 mvn spring-boot:run
```

Después, en otra terminal:

```bash
cd worker
echo 'JWT_SECRET=dev-secret-dev-secret-dev-secret-dev-secret-1234' > .dev.vars
CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE=postgres://pos:pos@localhost:5434/pos npm run dev
```

El Worker queda en `http://127.0.0.1:8787`.

## Pruebas

```bash
npm run typecheck
API_URL=http://127.0.0.1:8787 npm test                  # contra el Worker
API_URL=http://127.0.0.1:8097 BACKEND=spring npm test   # las mismas pruebas contra Spring Boot
```

Dos pruebas solo corren contra el Worker porque Spring Boot respondía 500 en esos casos y el Worker da un error claro:
iniciar sesión con el cuerpo vacío (401) y borrar una mesa que ya tiene órdenes (409).
