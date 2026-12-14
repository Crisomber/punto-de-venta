import { Hono } from 'hono';
import type { AppEnv, Rol } from '../tipos';
import { falla } from '../errores';
import { leerCuerpo, texto, uuid } from '../entrada';
import { generarToken } from '../seguridad';
import { coincideHash, nuevoHash } from '../db';

export const auth = new Hono<AppEnv>();

const credencialesInvalidas = () => falla(401, 'credenciales invalidas');

auth.post('/login/dueno', async (c) => {
  const cuerpo = await leerCuerpo(c);
  const username = texto(cuerpo.username);
  const password = texto(cuerpo.password);
  const sql = c.get('sql');
  const [usuario] = username === null || password === null ? [] : await sql<{ id: string; nombre: string; rol: Rol; ok: boolean }[]>`
    select id, nombre, rol, ${coincideHash(sql, password, 'password_hash')} as ok
      from usuario where username = ${username} and activo`;
  if (!usuario || !usuario.ok) credencialesInvalidas();
  const token = await generarToken(c.env, { usuarioId: usuario.id, nombre: usuario.nombre, rol: usuario.rol });
  return c.json({ token, nombre: usuario.nombre, rol: usuario.rol });
});

auth.get('/staff', async (c) => {
  const sql = c.get('sql');
  const usuarios = await sql`select id, nombre, rol from usuario where activo and rol <> 'DUENO' order by ctid`;
  return c.json(usuarios.map((u) => ({ id: u.id, nombre: u.nombre, rol: u.rol })));
});

auth.post('/login/pin', async (c) => {
  const cuerpo = await leerCuerpo(c);
  const usuarioId = uuid(cuerpo.usuarioId);
  const pin = texto(cuerpo.pin);
  const sql = c.get('sql');
  const [usuario] = usuarioId === null || pin === null ? [] : await sql<{ id: string; nombre: string; rol: Rol; ok: boolean }[]>`
    select id, nombre, rol, ${coincideHash(sql, pin, 'pin_hash')} as ok
      from usuario where id = ${usuarioId} and activo`;
  if (!usuario || !usuario.ok) credencialesInvalidas();
  await sql`insert into registro_asistencia (id, usuario_id, fecha_hora, tipo)
            values (${crypto.randomUUID()}, ${usuario.id}, now(), 'ENTRADA')`;
  const token = await generarToken(c.env, { usuarioId: usuario.id, nombre: usuario.nombre, rol: usuario.rol });
  return c.json({ token, nombre: usuario.nombre, rol: usuario.rol });
});

auth.get('/me', (c) => {
  const usuario = c.get('usuario')!;
  return c.json({ usuarioId: usuario.usuarioId, nombre: usuario.nombre, rol: usuario.rol });
});

auth.patch('/password', async (c) => {
  const cuerpo = await leerCuerpo(c);
  const passwordActual = texto(cuerpo.passwordActual);
  const passwordNueva = texto(cuerpo.passwordNueva);
  const sql = c.get('sql');
  const [usuario] = await sql<{ ok: boolean }[]>`
    select ${coincideHash(sql, passwordActual, 'password_hash')} as ok from usuario where id = ${c.get('usuario')!.usuarioId}`;
  if (!usuario) falla(401);
  if (!usuario.ok) falla(401, 'contrasena actual incorrecta');
  if (passwordNueva === null || passwordNueva.trim() === '') falla(400, 'contrasena nueva requerida');
  await sql`update usuario set password_hash = ${nuevoHash(sql, passwordNueva)} where id = ${c.get('usuario')!.usuarioId}`;
  return c.body(null, 204);
});
