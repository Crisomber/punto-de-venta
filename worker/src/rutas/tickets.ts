import { Hono } from 'hono';
import type { AppEnv } from '../tipos';
import { falla } from '../errores';
import type { Sql } from '../db';
import { aItemResponse, agrupar, cargarItems } from '../respuestas';

export const tickets = new Hono<AppEnv>();

interface FilaTicket {
  id: string;
  estacion: string;
  fecha_generado: Date;
  estado: string;
  orden_id: string;
  mesa_numero: number | null;
}

async function respuestasDeTickets(sql: Sql, estacion: string | null) {
  const filas = await sql<FilaTicket[]>`
    select t.id, t.estacion, t.fecha_generado, t.estado, t.orden_id, m.numero as mesa_numero
      from ticket t
      join orden o on o.id = t.orden_id
      left join mesa m on m.id = o.mesa_id
     ${estacion === null ? sql`` : sql`where t.estacion = ${estacion}`}
     order by t.ctid`;
  const items = agrupar(await cargarItems(sql, { porTicket: filas.map((t) => t.id) }), (i) => i.ticket_id);
  return filas.map((t) => ({
    id: t.id,
    estacion: t.estacion,
    fechaGenerado: t.fecha_generado,
    estado: t.estado,
    ordenId: t.orden_id,
    mesaNumero: t.mesa_numero,
    items: (items.get(t.id) ?? []).map(aItemResponse),
  }));
}

tickets.get('/', async (c) => c.json(await respuestasDeTickets(c.get('sql'), null)));

tickets.get('/propios', async (c) => {
  const sql = c.get('sql');
  const [chef] = await sql<{ estacion: string | null }[]>`
    select estacion from usuario where id = ${c.get('usuario')!.usuarioId}`;
  if (!chef) falla(401);
  if (chef.estacion === null) return c.json([]);
  return c.json(await respuestasDeTickets(sql, chef.estacion));
});
