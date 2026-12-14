import { Hono } from 'hono';
import type { AppEnv } from '../tipos';
import { falla } from '../errores';
import { entero, leerCuerpo, texto, uuidRuta } from '../entrada';

export const mesas = new Hono<AppEnv>();

mesas.post('/', async (c) => {
  const numero = entero((await leerCuerpo(c)).numero);
  if (numero === null || numero <= 0) falla(400, 'numero invalido');
  const sql = c.get('sql');
  const [existente] = await sql`select 1 from mesa where numero = ${numero}`;
  if (existente) falla(409, 'ya existe una mesa con ese numero');
  const mesa = { id: crypto.randomUUID(), numero, estado: 'LIBRE' };
  await sql`insert into mesa (id, numero, estado) values (${mesa.id}, ${mesa.numero}, ${mesa.estado})`;
  return c.json(mesa, 201);
});

mesas.get('/', async (c) => {
  const filas = await c.get('sql')`select id, numero, estado from mesa order by ctid`;
  return c.json(filas.map((m) => ({ id: m.id, numero: m.numero, estado: m.estado })));
});

mesas.delete('/:id', async (c) => {
  const id = uuidRuta(c);
  const sql = c.get('sql');
  const [mesa] = await sql`select 1 from mesa where id = ${id}`;
  if (!mesa) falla(404);
  const [conOrdenes] = await sql`select 1 from orden where mesa_id = ${id} limit 1`;
  if (conOrdenes) falla(409, 'no se puede eliminar una mesa que ya tiene ordenes registradas');
  await sql`delete from mesa where id = ${id}`;
  return c.body(null, 204);
});

function catalogoSimple(tabla: 'categoria' | 'modificador') {
  const rutas = new Hono<AppEnv>();

  rutas.post('/', async (c) => {
    const nombre = texto((await leerCuerpo(c)).nombre);
    if (nombre === null || nombre.trim() === '') falla(400, 'nombre requerido');
    const fila = { id: crypto.randomUUID(), nombre };
    const sql = c.get('sql');
    await sql`insert into ${sql(tabla)} (id, nombre) values (${fila.id}, ${fila.nombre})`;
    return c.json(fila, 201);
  });

  rutas.get('/', async (c) => {
    const sql = c.get('sql');
    const filas = await sql`select id, nombre from ${sql(tabla)} order by ctid`;
    return c.json(filas.map((f) => ({ id: f.id, nombre: f.nombre })));
  });

  return rutas;
}

export const categorias = catalogoSimple('categoria');
export const modificadores = catalogoSimple('modificador');
