import { Hono } from 'hono';
import { METODOS_PAGO, type AppEnv } from '../tipos';
import { falla } from '../errores';
import { enumeracion, leerCuerpo, uuidRuta } from '../entrada';
import type { Sql } from '../db';
import { aItemResponse, cargarItems, columnasOrden, desdeOrden, respuestasDeOrdenes, type FilaOrden } from '../respuestas';

export const caja = new Hono<AppEnv>();

caja.get('/pendientes', async (c) => {
  const sql = c.get('sql');
  const filas = await sql<FilaOrden[]>`
    select ${columnasOrden(sql)} from ${desdeOrden(sql)} where o.estado = 'CERRADA' order by o.ctid`;
  return c.json(await respuestasDeOrdenes(sql, filas));
});

caja.post('/:ordenId/pagar', async (c) => {
  const metodo = enumeracion((await leerCuerpo(c)).metodo, METODOS_PAGO);
  const ordenId = uuidRuta(c, 'ordenId');
  if (metodo === null) falla(400, 'metodo requerido');
  const sql = c.get('sql');

  const pago = await sql.begin(async (transaccion) => {
    const tx = transaccion as unknown as Sql;
    const [orden] = await tx<{ estado: string; mesa_id: string | null }[]>`
      select estado, mesa_id from orden where id = ${ordenId} for update`;
    if (!orden) falla(404);
    if (orden.estado !== 'CERRADA') falla(409, 'la orden no esta cerrada o ya fue pagada');
    const [cajero] = await tx<{ id: string; nombre: string }[]>`
      select id, nombre from usuario where id = ${c.get('usuario')!.usuarioId}`;
    if (!cajero) falla(401);

    // La suma se hace en la base para conservar la aritmetica exacta de NUMERIC.
    const [registro] = await tx<{ monto: number; fecha: Date }[]>`
      insert into pago (id, orden_id, cajero_id, metodo, monto, fecha)
      select ${crypto.randomUUID()}::uuid, ${ordenId}::uuid, ${cajero.id}::uuid, ${metodo}::varchar,
             coalesce(sum(precio_unitario * cantidad), 0), now()
        from orden_item where orden_id = ${ordenId}
      returning monto, fecha`;
    await tx`update orden set estado = 'PAGADA' where id = ${ordenId}`;
    const [mesa] = orden.mesa_id === null ? [] : await tx<{ numero: number }[]>`
      update mesa set estado = 'LIBRE' where id = ${orden.mesa_id} returning numero`;
    return { cajero, monto: registro.monto, fecha: registro.fecha, mesaNumero: mesa?.numero ?? null };
  });

  const items = await cargarItems(sql, { porOrden: [ordenId] });
  return c.json({
    ordenId,
    mesaNumero: pago.mesaNumero,
    cajeroId: pago.cajero.id,
    cajeroNombre: pago.cajero.nombre,
    metodo,
    monto: pago.monto,
    fecha: pago.fecha,
    items: items.map(aItemResponse),
  });
});
