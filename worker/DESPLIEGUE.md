# Backend en Cloudflare Workers

Esta carpeta es la misma API REST de `backend/` (Spring Boot) reescrita como un Cloudflare Worker en TypeScript.
El Worker también sirve el frontend (`backend/src/main/resources/static`), así que una sola URL reemplaza al servicio de Render.

**En producción:** https://punto-de-venta.crismainvalogonzma.workers.dev

- **Por qué:** un Worker no se "duerme" como el plan gratis de Render; responde al instante, sin pantalla de carga.
- **Base de datos:** la misma de Supabase. El Worker se conecta a través de **Hyperdrive**, que mantiene las conexiones abiertas cerca de la base.
- **Frontend:** no cambia nada. Rutas, permisos por rol, validaciones y mensajes de error son los mismos que en Spring Boot.
- **Plan gratis de Workers:** alcanza. Los PIN y contraseñas se verifican con bcrypt *dentro de Postgres* (extensión `pgcrypto`),
  así el Worker gasta pocos milisegundos de CPU por petición (el plan gratis da 10 ms). Los hashes son `$2a$`, compatibles con Spring.

| Archivo | Qué hace |
| --- | --- |
| `src/index.ts` | Arranque: seguridad por rol (igual que `SecurityConfig`), conexión a la base por petición, errores en el mismo JSON que Spring |
| `src/seguridad.ts` | JWT (HS256) y la tabla de permisos por ruta |
| `src/rutas/*.ts` | Un archivo por controlador de Spring (`auth`, `usuarios`, `catalogo`, `platillos`, `ordenes`, `tickets`, `caja`, `reportes`) |
| `src/estaticos.ts` | Sirve las páginas, estilos, scripts y fotos del frontend |
| `scripts/empaquetar-estaticos.mjs` | Mete el frontend dentro del Worker como módulos `.txt`/`.bin` en `src/estaticos/` más el índice `src/estaticos.generado.ts` (wrangler lo corre solo antes de `deploy` y `dev`) |
| `test/api.test.ts` | Pruebas de caja negra que se corren contra cualquiera de los dos backends |

## Cómo está configurado

| Pieza | Valor |
| --- | --- |
| Worker | `punto-de-venta` (cuenta de Cloudflare de Cris), plan gratis |
| Hyperdrive | `punto-de-venta-db`, id `88bc1de4262244349ef3dd3747549fd2`, **caché desactivada**, máximo 10 conexiones a Supabase |
| Conexión a Supabase | Session pooler `aws-1-us-east-1.pooler.supabase.com:5432`, usuario `pos_worker.dvxqlcwxxaevuteglymy` |
| Usuario `pos_worker` | Rol de Postgres solo para el Worker: lee y escribe las 13 tablas del POS y usa `crypt`/`gen_salt`; no es superusuario |
| RLS | Activado en todas las tablas (bloquea la Data API pública de Supabase). Cada tabla del POS tiene la política `pos_worker acceso total`; sin ella el Worker no ve ninguna fila |
| Secreto | `JWT_SECRET` (firma las sesiones; se guarda en Cloudflare, no en el repositorio) |

El frontend va empaquetado dentro del Worker en lugar de usar Workers Assets: la subida de Assets necesita un token
temporal que el proxy del entorno donde se publicó no deja pasar. Para que quepa holgado en el límite de 3 MB del plan
gratis, las fotos del menú están a 480 px de ancho (se muestran a ~240 px).

Límites del plan gratis que conviene tener en mente: 100,000 peticiones al día en Workers (un día normal del restaurante
usa una fracción) y, en Supabase gratis, la base se pausa sola si pasa una semana sin uso (se reactiva desde el panel de Supabase).

## Publicar cambios

```bash
cd worker
npm install
npx wrangler login     # la primera vez, abre el navegador para entrar a Cloudflare
npm run deploy
```

Se puede conectar el repositorio en Cloudflare → Workers → `punto-de-venta` → Settings → Builds
(carpeta raíz `worker`) para que se publique solo con cada merge a `main`, como hacía Render.

Las migraciones siguen en `backend/src/main/resources/db/migration` (Flyway). El Worker no las aplica:
si se agrega una, hay que correrla en Supabase (SQL Editor). Si una migración crea una tabla nueva,
hay que darle permisos a `pos_worker` y, como RLS está activado, también su política
(sin la política el Worker ve la tabla vacía: el login falla y la lista de perfiles sale en blanco):

```sql
grant select, insert, update, delete on <tabla_nueva> to pos_worker;
alter table <tabla_nueva> enable row level security;
create policy "pos_worker acceso total" on <tabla_nueva> for all to pos_worker using (true) with check (true);
```

### Cambiar la contraseña de `pos_worker`

```sql
alter role pos_worker password '<nueva>';   -- en el SQL Editor de Supabase
```

```bash
npx wrangler hyperdrive update 88bc1de4262244349ef3dd3747549fd2 \
  --connection-string="postgres://pos_worker.dvxqlcwxxaevuteglymy:<nueva>@aws-1-us-east-1.pooler.supabase.com:5432/postgres"
```

### Montarlo desde cero (otra cuenta u otra base)

1. `npx wrangler hyperdrive create punto-de-venta-db --caching-disabled --origin-connection-limit 10 --connection-string="postgres://..."`
   con la cadena del **Session pooler** de Supabase (puerto 5432, no el Transaction pooler 6543). Sin `--caching-disabled`
   las pantallas podrían mostrar órdenes con hasta un minuto de atraso.
2. Poner el id que imprime en `wrangler.jsonc`.
3. `npx wrangler secret put JWT_SECRET` con un texto largo al azar (por ejemplo `openssl rand -base64 48`).
4. `npm run deploy`.

**No corras `npm test` contra la URL de producción:** las pruebas crean usuarios, platillos y ventas de prueba.

## Desarrollo local

Necesita un Postgres con el esquema del proyecto. Lo más fácil es levantar uno con Docker y arrancar Spring Boot una vez
para que Flyway cree las tablas (incluida `pgcrypto`) y el usuario `admin` / `cambiame123`:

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
