import type { Sql } from './db';

export interface ItemResponse {
  id: string;
  platilloId: string;
  platilloNombre: string;
  cantidad: number;
  precioUnitario: number;
  varianteNombre: string | null;
  estado: string;
  modificadorIds: string[];
  modificadorNombres: string[];
}

type Filtro = { porOrden: string[] } | { porTicket: string[] } | { porItem: string[] };

interface FilaItem {
  id: string;
  orden_id: string;
  ticket_id: string | null;
  platillo_id: string;
  platillo_nombre: string;
  cantidad: number;
  precio_unitario: number;
  variante_nombre: string | null;
  estado: string;
  modificadores: { id: string; nombre: string }[];
}

// `order by oi.ctid` reproduce el orden fisico que devolvia el findByOrden de JPA.
export async function cargarItems(sql: Sql, filtro: Filtro): Promise<FilaItem[]> {
  const [columna, ids] = 'porOrden' in filtro ? [sql`oi.orden_id`, filtro.porOrden]
    : 'porTicket' in filtro ? [sql`oi.ticket_id`, filtro.porTicket]
    : [sql`oi.id`, filtro.porItem];
  if (ids.length === 0) return [];
  return sql<FilaItem[]>`
    select oi.id, oi.orden_id, oi.ticket_id, oi.platillo_id, p.nombre as platillo_nombre, oi.cantidad,
           oi.precio_unitario, oi.variante_nombre, oi.estado,
           coalesce((select json_agg(json_build_object('id', m.id, 'nombre', m.nombre))
                       from orden_item_modificador oim
                       join modificador m on m.id = oim.modificador_id
                      where oim.orden_item_id = oi.id), '[]'::json) as modificadores
      from orden_item oi
      join platillo p on p.id = oi.platillo_id
     where ${columna} in ${sql(ids)}
     order by oi.ctid`;
}

export function aItemResponse(fila: FilaItem): ItemResponse {
  return {
    id: fila.id,
    platilloId: fila.platillo_id,
    platilloNombre: fila.platillo_nombre,
    cantidad: fila.cantidad,
    precioUnitario: fila.precio_unitario,
    varianteNombre: fila.variante_nombre,
    estado: fila.estado,
    modificadorIds: fila.modificadores.map((m) => m.id),
    modificadorNombres: fila.modificadores.map((m) => m.nombre),
  };
}

export function agrupar<T, K>(elementos: T[], clave: (e: T) => K): Map<K, T[]> {
  const grupos = new Map<K, T[]>();
  for (const e of elementos) {
    const k = clave(e);
    const grupo = grupos.get(k);
    if (grupo) grupo.push(e);
    else grupos.set(k, [e]);
  }
  return grupos;
}

export interface FilaOrden {
  id: string;
  mesa_id: string | null;
  mesa_numero: number | null;
  mesero_id: string;
  mesero_nombre: string;
  tipo: string;
  estado: string;
  fecha_apertura: Date;
  fecha_cierre: Date | null;
}

export const columnasOrden = (sql: Sql) => sql`
  o.id, o.mesa_id, m.numero as mesa_numero, o.mesero_id, u.nombre as mesero_nombre,
  o.tipo, o.estado, o.fecha_apertura, o.fecha_cierre`;

export const desdeOrden = (sql: Sql) => sql`
  orden o
  left join mesa m on m.id = o.mesa_id
  join usuario u on u.id = o.mesero_id`;

export async function respuestasDeOrdenes(sql: Sql, ordenes: FilaOrden[]) {
  const items = agrupar(await cargarItems(sql, { porOrden: ordenes.map((o) => o.id) }), (i) => i.orden_id);
  return ordenes.map((orden) => aOrdenResponse(orden, (items.get(orden.id) ?? []).map(aItemResponse)));
}

export function aOrdenResponse(orden: FilaOrden, items: ItemResponse[]) {
  return {
    id: orden.id,
    mesaNumero: orden.mesa_numero,
    meseroId: orden.mesero_id,
    meseroNombre: orden.mesero_nombre,
    tipo: orden.tipo,
    estado: orden.estado,
    fechaApertura: orden.fecha_apertura,
    fechaCierre: orden.fecha_cierre,
    items,
  };
}

export async function buscarOrden(sql: Sql, id: string): Promise<FilaOrden | undefined> {
  const [orden] = await sql<FilaOrden[]>`select ${columnasOrden(sql)} from ${desdeOrden(sql)} where o.id = ${id}`;
  return orden;
}
