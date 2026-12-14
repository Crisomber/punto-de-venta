import { Hono } from 'hono';
import bcrypt from 'bcryptjs';
import { ESTACIONES, ROLES, type AppEnv } from '../tipos';
import { falla } from '../errores';
import { booleano, enumeracion, leerCuerpo, texto, uuidRuta } from '../entrada';
import type { Sql } from '../db';

export const usuarios = new Hono<AppEnv>();

const PIN_VALIDO = /^\d{4}$/;

interface FilaUsuario {
  id: string;
  nombre: string;
  rol: string;
  estacion: string | null;
  username: string | null;
  activo: boolean;
}

const aRespuesta = (u: FilaUsuario) => ({
  id: u.id, nombre: u.nombre, rol: u.rol, estacion: u.estacion, username: u.username, activo: u.activo,
});

async function buscar(sql: Sql, id: string) {
  const [usuario] = await sql<(FilaUsuario & { rol: string })[]>`
    select id, nombre, rol, estacion, username, activo from usuario where id = ${id}`;
  return usuario ?? falla(404);
}

usuarios.post('/', async (c) => {
  const cuerpo = await leerCuerpo(c);
  const nombre = texto(cuerpo.nombre);
  const rol = enumeracion(cuerpo.rol, ROLES);
  const estacion = enumeracion(cuerpo.estacion, ESTACIONES);
  const pin = texto(cuerpo.pin);
  if (rol === null || rol === 'DUENO') falla(400, 'rol invalido');
  const esChef = rol === 'CHEF';
  if (esChef && estacion === null) falla(400, 'estacion requerida para CHEF');
  if (!esChef && estacion !== null) falla(400, 'estacion solo aplica a CHEF');
  if (pin === null || !PIN_VALIDO.test(pin)) falla(400, 'pin debe ser de 4 digitos');

  const usuario: FilaUsuario = {
    id: crypto.randomUUID(), nombre: nombre as string, rol, estacion: esChef ? estacion : null, username: null, activo: true,
  };
  const pinHash = await bcrypt.hash(pin, 10);
  await c.get('sql')`
    insert into usuario (id, nombre, rol, estacion, pin_hash, activo)
    values (${usuario.id}, ${usuario.nombre}, ${usuario.rol}, ${usuario.estacion}, ${pinHash}, true)`;
  return c.json(aRespuesta(usuario), 201);
});

usuarios.get('/', async (c) => {
  const filas = await c.get('sql')<FilaUsuario[]>`
    select id, nombre, rol, estacion, username, activo from usuario order by ctid`;
  return c.json(filas.map(aRespuesta));
});

usuarios.patch('/:id/activo', async (c) => {
  const id = uuidRuta(c);
  const activo = booleano((await leerCuerpo(c)).activo);
  if (activo === null) falla(400, 'activo es requerido');
  const sql = c.get('sql');
  const usuario = await buscar(sql, id);
  await sql`update usuario set activo = ${activo} where id = ${id}`;
  return c.json(aRespuesta({ ...usuario, activo }));
});

usuarios.patch('/:id', async (c) => {
  const id = uuidRuta(c);
  const cuerpo = await leerCuerpo(c);
  const nombre = texto(cuerpo.nombre);
  const estacion = enumeracion(cuerpo.estacion, ESTACIONES);
  const pin = texto(cuerpo.pin);
  const sql = c.get('sql');
  const usuario = await buscar(sql, id);

  if (nombre !== null && nombre.trim() !== '') usuario.nombre = nombre;
  if (estacion !== null) {
    if (usuario.rol !== 'CHEF') falla(400, 'estacion solo aplica a CHEF');
    usuario.estacion = estacion;
  }
  let pinHash: string | null = null;
  if (pin !== null) {
    if (usuario.rol === 'DUENO') falla(400, 'dueno no usa PIN');
    if (!PIN_VALIDO.test(pin)) falla(400, 'pin debe ser de 4 digitos');
    pinHash = await bcrypt.hash(pin, 10);
  }
  await sql`
    update usuario
       set nombre = ${usuario.nombre}, estacion = ${usuario.estacion}, pin_hash = coalesce(${pinHash}, pin_hash)
     where id = ${id}`;
  return c.json(aRespuesta(usuario));
});
