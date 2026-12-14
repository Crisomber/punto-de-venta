import { Hono } from 'hono';
import { ESTADOS_ITEM, ESTADOS_ORDEN, TIPOS_ORDEN, type AppEnv, type EstadoOrden } from '../tipos';
import { falla } from '../errores';
import { entero, enumeracion, leerCuerpo, lista, uuid, uuidRuta, uuids, type Cuerpo } from '../entrada';
import type { Sql } from '../db';
import {
  aItemResponse, buscarOrden, cargarItems, columnasOrden, desdeOrden, respuestasDeOrdenes,
  type FilaOrden,
} from '../respuestas';

export const ordenes = new Hono<AppEnv>();

async function respuestaDeOrden(sql: Sql, id: string) {
  const orden = await buscarOrden(sql, id);
  if (!orden) return falla(404);
  const [respuesta] = await respuestasDeOrdenes(sql, [orden]);
  return respuesta;
}

async function bloquearOrden(tx: Sql, id: string) {
  const [orden] = await tx<{ id: string; estado: EstadoOrden; mesa_id: string | null }[]>`
    select id, estado, mesa_id from orden where id = ${id} for update`;
  return orden ?? falla(404);
}

// Un ticket por estacion con los platillos recien enviados.
async function generarTickets(tx: Sql, ordenId: string, itemIds: string[]) {
  const items = await tx<{ id: string; estacion: string }[]>`
    select oi.id, p.estacion from orden_item oi join platillo p on p.id = oi.platillo_id
     where oi.id in ${tx(itemIds)} order by oi.ctid`;
  const ticketPorEstacion = new Map<string, string>();
  for (const item of items) {
    if (!ticketPorEstacion.has(item.estacion)) {
      const ticketId = crypto.randomUUID();
      ticketPorEstacion.set(item.estacion, ticketId);
      await tx`insert into ticket (id, orden_id, estacion, fecha_generado, estado)
               values (${ticketId}, ${ordenId}, ${item.estacion}, now(), 'PENDIENTE')`;
    }
    await tx`update orden_item set ticket_id = ${ticketPorEstacion.get(item.estacion)!} where id = ${item.id}`;
  }
}

ordenes.post('/', async (c) => {
  const cuerpo = await leerCuerpo(c);
  const tipo = enumeracion(cuerpo.tipo, TIPOS_ORDEN);
  const mesaId = uuid(cuerpo.mesaId);
  if (tipo === null) falla(400, 'tipo requerido');
  const esLocal = tipo === 'CONSUMO_LOCAL';
  const sql = c.get('sql');

  const id = crypto.randomUUID();
  await sql.begin(async (transaccion) => {
    const tx = transaccion as unknown as Sql;
    if (esLocal) {
      if (mesaId === null) falla(400, 'mesa requerida para consumo local');
      const [mesa] = await tx<{ estado: string }[]>`select estado from mesa where id = ${mesaId} for update`;
      if (!mesa) falla(400, 'mesa invalida');
      if (mesa.estado === 'OCUPADA') falla(409, 'la mesa ya esta ocupada');
    } else if (mesaId !== null) {
      falla(400, 'para llevar no debe especificar mesa');
    }
    const [mesero] = await tx`select 1 from usuario where id = ${c.get('usuario')!.usuarioId}`;
    if (!mesero) falla(401);

    await tx`insert into orden (id, mesa_id, mesero_id, tipo, estado, fecha_apertura)
             values (${id}, ${esLocal ? mesaId : null}, ${c.get('usuario')!.usuarioId}, ${tipo}, 'ABIERTA', now())`;
    if (esLocal) await tx`update mesa set estado = 'OCUPADA' where id = ${mesaId}`;
  });
  return c.json(await respuestaDeOrden(sql, id), 201);
});

interface ItemEntrada {
  platilloId: string | null;
  cantidad: number | null;
  modificadorIds: string[];
  varianteId: string | null;
}

function leerItems(valor: unknown): ItemEntrada[] | null {
  const elementos = lista(valor);
  if (elementos === null) return null;
  return elementos.map((e) => {
    const item = (e ?? {}) as Cuerpo;
    return {
      platilloId: uuid(item.platilloId),
      cantidad: entero(item.cantidad),
      modificadorIds: uuids(item.modificadorIds) ?? [],
      varianteId: uuid(item.varianteId),
    };
  });
}

async function crearItem(tx: Sql, ordenId: string, item: ItemEntrada): Promise<string> {
  if (item.cantidad === null || item.cantidad <= 0) falla(400, 'cantidad invalida');
  const [platillo] = item.platilloId === null ? [] : await tx<{ id: string; precio: number | null; activo: boolean }[]>`
    select id, precio, activo from platillo where id = ${item.platilloId}`;
  if (!platillo) falla(400, 'platillo invalido');
  if (!platillo.activo) falla(400, 'platillo no disponible');

  const permitidos = new Set((await tx<{ modificador_id: string }[]>`
    select modificador_id from platillo_modificador where platillo_id = ${platillo.id}`).map((m) => m.modificador_id));
  if (!item.modificadorIds.every((id) => permitidos.has(id))) falla(400, 'modificador no disponible para este platillo');

  const variantes = await tx<{ id: string; nombre: string; precio: number }[]>`
    select id, nombre, precio from variante where platillo_id = ${platillo.id} order by orden_index`;
  let precioUnitario = platillo.precio;
  let varianteNombre: string | null = null;
  if (variantes.length > 0) {
    if (item.varianteId === null) falla(400, 'variante requerida para este platillo');
    const variante = variantes.find((v) => v.id === item.varianteId) ?? falla(400, 'variante invalida');
    precioUnitario = variante.precio;
    varianteNombre = variante.nombre;
  } else if (item.varianteId !== null) {
    falla(400, 'este platillo no tiene variantes');
  }

  const id = crypto.randomUUID();
  await tx`insert into orden_item (id, orden_id, platillo_id, cantidad, precio_unitario, variante_nombre, estado)
           values (${id}, ${ordenId}, ${platillo.id}, ${item.cantidad}, ${precioUnitario}, ${varianteNombre}, 'PENDIENTE')`;
  if (item.modificadorIds.length > 0) {
    await tx`insert into orden_item_modificador ${tx(item.modificadorIds.map((modificador_id) => ({
      orden_item_id: id, modificador_id,
    })))}`;
  }
  return id;
}

ordenes.post('/:id/items', async (c) => {
  const id = uuidRuta(c);
  const items = leerItems((await leerCuerpo(c)).items);
  const sql = c.get('sql');
  await sql.begin(async (transaccion) => {
    const tx = transaccion as unknown as Sql;
    const orden = await bloquearOrden(tx, id);
    if (orden.estado !== 'ABIERTA' && orden.estado !== 'ENVIADA') {
      falla(409, 'la orden no acepta mas platillos en su estado actual');
    }
    if (items === null || items.length === 0) falla(400, 'items requeridos');
    const nuevos: string[] = [];
    for (const item of items) nuevos.push(await crearItem(tx, id, item));
    if (orden.estado === 'ENVIADA') await generarTickets(tx, id, nuevos);
  });
  return c.json(await respuestaDeOrden(sql, id));
});

ordenes.post('/:id/enviar', async (c) => {
  const id = uuidRuta(c);
  const sql = c.get('sql');
  await sql.begin(async (transaccion) => {
    const tx = transaccion as unknown as Sql;
    const orden = await bloquearOrden(tx, id);
    if (orden.estado !== 'ABIERTA') falla(409, 'la orden ya fue enviada o no esta abierta');
    const pendientes = await tx<{ id: string }[]>`
      select id from orden_item where orden_id = ${id} and ticket_id is null order by ctid`;
    if (pendientes.length === 0) falla(400, 'no hay platillos para enviar');
    await generarTickets(tx, id, pendientes.map((p) => p.id));
    await tx`update orden set estado = 'ENVIADA' where id = ${id}`;
  });
  return c.json(await respuestaDeOrden(sql, id));
});

ordenes.get('/', async (c) => {
  const estados = c.req.queries('estado')?.flatMap((v) => v.split(',')).filter((v) => v !== '')
    .map((v) => enumeracion(v, ESTADOS_ORDEN) as EstadoOrden) ?? [];
  const sql = c.get('sql');
  const filas = await sql<FilaOrden[]>`
    select ${columnasOrden(sql)} from ${desdeOrden(sql)}
    ${estados.length > 0 ? sql`where o.estado in ${sql(estados)}` : sql``}
    order by o.ctid`;
  return c.json(await respuestasDeOrdenes(sql, filas));
});

ordenes.get('/:id', async (c) => c.json(await respuestaDeOrden(c.get('sql'), uuidRuta(c))));

ordenes.post('/:id/cerrar', async (c) => {
  const id = uuidRuta(c);
  const sql = c.get('sql');
  await sql.begin(async (transaccion) => {
    const tx = transaccion as unknown as Sql;
    const orden = await bloquearOrden(tx, id);
    if (orden.estado !== 'ENVIADA') falla(409, 'solo se puede cerrar una orden enviada');
    await tx`update orden set estado = 'CERRADA', fecha_cierre = now() where id = ${id}`;
  });
  return c.json(await respuestaDeOrden(sql, id));
});

ordenes.delete('/:id', async (c) => {
  const id = uuidRuta(c);
  await c.get('sql').begin(async (transaccion) => {
    const tx = transaccion as unknown as Sql;
    const orden = await bloquearOrden(tx, id);
    if (orden.estado !== 'ABIERTA') falla(409, 'solo se puede cancelar una orden que aun no se envia a cocina');
    await tx`delete from orden_item_modificador
              where orden_item_id in (select id from orden_item where orden_id = ${id})`;
    await tx`delete from orden_item where orden_id = ${id}`;
    if (orden.mesa_id !== null) await tx`update mesa set estado = 'LIBRE' where id = ${orden.mesa_id}`;
    await tx`delete from orden where id = ${id}`;
  });
  return c.body(null, 204);
});

ordenes.patch('/items/:id/estado', async (c) => {
  const estado = enumeracion((await leerCuerpo(c)).estado, ESTADOS_ITEM);
  if (estado !== 'EN_PREPARACION' && estado !== 'LISTO') falla(400, 'estado invalido');
  const id = uuidRuta(c);
  const sql = c.get('sql');
  const [item] = await sql<{ ticket_estacion: string | null; ticket_id: string | null }[]>`
    select oi.ticket_id, t.estacion as ticket_estacion
      from orden_item oi left join ticket t on t.id = oi.ticket_id where oi.id = ${id}`;
  if (!item) falla(404);
  if (item.ticket_id === null) falla(409, 'el platillo aun no ha sido enviado a cocina');
  const [chef] = await sql<{ estacion: string | null }[]>`select estacion from usuario where id = ${c.get('usuario')!.usuarioId}`;
  if (!chef) falla(401);
  if (chef.estacion !== 'P2') falla(403, 'esta estacion no usa confirmacion de estado');
  if (item.ticket_estacion !== chef.estacion) falla(403, 'no puedes modificar platillos de otra estacion');

  await sql`update orden_item set estado = ${estado} where id = ${id}`;
  const [actualizado] = await cargarItems(sql, { porItem: [id] });
  return c.json(aItemResponse(actualizado));
});
