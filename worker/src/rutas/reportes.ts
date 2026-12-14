import { Hono, type Context } from 'hono';
import type { AppEnv } from '../tipos';
import { falla } from '../errores';
import { fechaParametro } from '../entrada';
import { aItemResponse, agrupar, cargarItems } from '../respuestas';

export const reportes = new Hono<AppEnv>();

const DIA_MS = 24 * 60 * 60 * 1000;

// Igual que el backend anterior: los dias se cuentan en UTC y `hasta` es inclusivo.
function rango(c: Context<AppEnv>) {
  const desde = fechaParametro(c, 'desde');
  const hasta = fechaParametro(c, 'hasta');
  if (desde > hasta) falla(400, 'desde no puede ser posterior a hasta');
  const inicio = new Date(desde + 'T00:00:00Z');
  const fin = new Date(Date.parse(hasta + 'T00:00:00Z') + DIA_MS);
  return { desde, hasta, inicio, fin };
}

reportes.get('/ventas', async (c) => {
  const { inicio, fin } = rango(c);
  const [r] = await c.get('sql')<{
    total_vendido: number; total_efectivo: number; total_tarjeta: number; ticket_promedio: number; cantidad: number;
  }[]>`
    select coalesce(sum(monto), 0) as total_vendido,
           coalesce(sum(monto) filter (where metodo = 'EFECTIVO'), 0) as total_efectivo,
           coalesce(sum(monto) filter (where metodo = 'TARJETA'), 0) as total_tarjeta,
           coalesce(round(sum(monto) / nullif(count(*), 0), 2), 0) as ticket_promedio,
           count(*)::int as cantidad
      from pago where fecha >= ${inicio} and fecha < ${fin}`;
  return c.json({
    totalVendido: r.total_vendido,
    totalEfectivo: r.total_efectivo,
    totalTarjeta: r.total_tarjeta,
    ticketPromedio: r.ticket_promedio,
    cantidadCuentas: r.cantidad,
  });
});

reportes.get('/platillos-mas-vendidos', async (c) => {
  const { inicio, fin } = rango(c);
  const filas = await c.get('sql')<{ platillo_id: string; platillo_nombre: string; cantidad: number }[]>`
    select p.id as platillo_id, p.nombre as platillo_nombre, sum(oi.cantidad)::int as cantidad
      from pago pg
      join orden_item oi on oi.orden_id = pg.orden_id
      join platillo p on p.id = oi.platillo_id
     where pg.fecha >= ${inicio} and pg.fecha < ${fin}
     group by p.id, p.nombre
     order by cantidad desc, p.nombre`;
  return c.json(filas.map((f) => ({
    platilloId: f.platillo_id, platilloNombre: f.platillo_nombre, cantidadVendida: f.cantidad,
  })));
});

reportes.get('/tickets', async (c) => {
  const { inicio, fin } = rango(c);
  const sql = c.get('sql');
  const pagos = await sql<{
    orden_id: string; mesa_numero: number | null; mesero_nombre: string; cajero_nombre: string;
    metodo: string; monto: number; fecha: Date;
  }[]>`
    select pg.orden_id, m.numero as mesa_numero, mesero.nombre as mesero_nombre, cajero.nombre as cajero_nombre,
           pg.metodo, pg.monto, pg.fecha
      from pago pg
      join orden o on o.id = pg.orden_id
      left join mesa m on m.id = o.mesa_id
      join usuario mesero on mesero.id = o.mesero_id
      join usuario cajero on cajero.id = pg.cajero_id
     where pg.fecha >= ${inicio} and pg.fecha < ${fin}
     order by pg.fecha desc`;
  const items = agrupar(await cargarItems(sql, { porOrden: pagos.map((p) => p.orden_id) }), (i) => i.orden_id);
  return c.json(pagos.map((p) => ({
    ordenId: p.orden_id,
    mesaNumero: p.mesa_numero,
    meseroNombre: p.mesero_nombre,
    cajeroNombre: p.cajero_nombre,
    metodo: p.metodo,
    monto: p.monto,
    fecha: p.fecha,
    items: (items.get(p.orden_id) ?? []).map(aItemResponse),
  })));
});

reportes.get('/ventas-por-dia', async (c) => {
  const { inicio, fin } = rango(c);
  const filas = await c.get('sql')<{ dia: string; total: number }[]>`
    select to_char(fecha at time zone 'UTC', 'YYYY-MM-DD') as dia, sum(monto) as total
      from pago where fecha >= ${inicio} and fecha < ${fin}
     group by 1`;
  const totales = new Map(filas.map((f) => [f.dia, f.total]));
  const dias = [];
  for (let t = inicio.getTime(); t < fin.getTime(); t += DIA_MS) {
    const fecha = new Date(t).toISOString().slice(0, 10);
    dias.push({ fecha, total: totales.get(fecha) ?? 0 });
  }
  return c.json(dias);
});
