import { Hono } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { AppEnv } from './tipos';
import { crearSql } from './db';
import { HttpError, cuerpoError } from './errores';
import { leerUsuario, reglaPara } from './seguridad';
import { auth } from './rutas/auth';
import { usuarios } from './rutas/usuarios';
import { categorias, mesas, modificadores } from './rutas/catalogo';
import { platillos } from './rutas/platillos';
import { ordenes } from './rutas/ordenes';
import { tickets } from './rutas/tickets';
import { caja } from './rutas/caja';
import { reportes } from './rutas/reportes';

const app = new Hono<AppEnv>();

app.use('*', async (c, next) => {
  const path = c.req.path;
  if (!path.startsWith('/api/') && !path.startsWith('/actuator/')) return next();

  const usuario = await leerUsuario(c.env, c.req.header('Authorization'));
  const regla = reglaPara(c.req.method, path);
  if (regla !== 'publico') {
    if (!usuario) throw new HttpError(401);
    if (regla !== 'autenticado' && !regla.includes(usuario.rol)) throw new HttpError(403);
  }
  c.set('usuario', usuario);

  const sql = crearSql(c.env);
  c.set('sql', sql);
  try {
    await next();
  } finally {
    c.executionCtx.waitUntil(sql.end({ timeout: 5 }));
  }
});

app.get('/actuator/health', async (c) => {
  try {
    await c.get('sql')`select 1`;
    return c.json({ status: 'UP' });
  } catch {
    return c.json({ status: 'DOWN' }, 503);
  }
});

app.route('/api/auth', auth);
app.route('/api/usuarios', usuarios);
app.route('/api/mesas', mesas);
app.route('/api/categorias', categorias);
app.route('/api/modificadores', modificadores);
app.route('/api/platillos', platillos);
app.route('/api/ordenes', ordenes);
app.route('/api/tickets', tickets);
app.route('/api/caja', caja);
app.route('/api/reportes', reportes);

// Los .html, .css, .js e imagenes los sirve Workers Assets sin pasar por aqui; solo falta la raiz.
app.get('/', (c) => c.env.ASSETS.fetch(new URL('/index.html', c.req.url)));

app.notFound((c) => c.json(cuerpoError(404, '', c.req.path), 404));

app.onError((error, c) => {
  if (error instanceof HttpError) {
    return c.json(cuerpoError(error.status, error.message, c.req.path), error.status as ContentfulStatusCode);
  }
  console.error(c.req.method, c.req.path, error);
  return c.json(cuerpoError(500, '', c.req.path), 500);
});

export default app;
