import { Hono } from 'hono';
import { ESTACIONES, type AppEnv } from '../tipos';
import { falla } from '../errores';
import { booleano, decimal, enumeracion, leerCuerpo, lista, texto, uuid, uuidRuta, uuids, type Cuerpo } from '../entrada';
import type { Sql } from '../db';

export const platillos = new Hono<AppEnv>();

interface VarianteEntrada {
  nombre: string;
  precio: number;
}

interface FilaPlatillo {
  id: string;
  nombre: string;
  descripcion: string | null;
  imagen_url: string | null;
  precio: number | null;
  categoria_id: string;
  categoria_nombre: string;
  estacion: string;
  activo: boolean;
  modificador_ids: string[];
  variantes: { id: string; nombre: string; precio: number }[];
}

const aRespuesta = (p: FilaPlatillo) => ({
  id: p.id,
  nombre: p.nombre,
  descripcion: p.descripcion,
  imagenUrl: p.imagen_url,
  precio: p.precio,
  categoriaId: p.categoria_id,
  categoriaNombre: p.categoria_nombre,
  estacion: p.estacion,
  modificadorIds: p.modificador_ids,
  activo: p.activo,
  variantes: p.variantes,
});

// Una sola consulta para todo el menu: antes eran ~2 consultas por platillo.
function consultarPlatillos(sql: Sql, id: string | null) {
  return sql<FilaPlatillo[]>`
    select p.id, p.nombre, p.descripcion, p.imagen_url, p.precio, p.categoria_id, c.nombre as categoria_nombre,
           p.estacion, p.activo,
           coalesce((select json_agg(pm.modificador_id) from platillo_modificador pm where pm.platillo_id = p.id),
                    '[]'::json) as modificador_ids,
           coalesce((select json_agg(json_build_object('id', v.id, 'nombre', v.nombre, 'precio', v.precio)
                                     order by v.orden_index)
                       from variante v where v.platillo_id = p.id), '[]'::json) as variantes
      from platillo p
      join categoria c on c.id = p.categoria_id
     ${id === null ? sql`` : sql`where p.id = ${id}`}
     order by p.ctid`;
}

async function respuestaDe(sql: Sql, id: string) {
  const [platillo] = await consultarPlatillos(sql, id);
  return aRespuesta(platillo);
}

const normalizarImagenUrl = (url: string | null) => (url === null || url.trim() === '' ? null : url.trim());

function validarPrecio(precio: number) {
  if (precio <= 0) falla(400, 'precio debe ser positivo');
}

function leerVariantes(valor: unknown): VarianteEntrada[] | null {
  const elementos = lista(valor);
  if (elementos === null) return null;
  return elementos.map((e) => {
    const v = (e ?? {}) as Cuerpo;
    return { nombre: texto(v.nombre) as string, precio: decimal(v.precio) as number };
  });
}

function validarVariantes(variantes: VarianteEntrada[]) {
  if (variantes.length < 2) falla(400, 'se requieren al menos 2 variantes');
  const vistos = new Set<string>();
  for (const v of variantes) {
    if (v.nombre === null || v.nombre.trim() === '') falla(400, 'nombre de variante requerido');
    if (v.precio === null || v.precio <= 0) falla(400, 'precio de variante debe ser positivo');
    const clave = v.nombre.trim().toLowerCase();
    if (vistos.has(clave)) falla(400, 'nombres de variante duplicados');
    vistos.add(clave);
  }
}

async function validarModificadores(sql: Sql, ids: string[]) {
  if (ids.length === 0) return;
  const [{ total }] = await sql<{ total: number }[]>`select count(*)::int as total from modificador where id in ${sql(ids)}`;
  if (total !== ids.length) falla(400, 'modificador invalido');
}

async function validarCategoria(sql: Sql, id: string) {
  const [categoria] = await sql`select 1 from categoria where id = ${id}`;
  if (!categoria) falla(400, 'categoria invalida');
}

async function guardarModificadores(sql: Sql, platilloId: string, ids: string[]) {
  await sql`delete from platillo_modificador where platillo_id = ${platilloId}`;
  if (ids.length === 0) return;
  await sql`insert into platillo_modificador ${sql(ids.map((modificador_id) => ({ platillo_id: platilloId, modificador_id })))}`;
}

async function guardarVariantes(sql: Sql, platilloId: string, variantes: VarianteEntrada[]) {
  await sql`insert into variante ${sql(variantes.map((v, indice) => ({
    id: crypto.randomUUID(), platillo_id: platilloId, nombre: v.nombre, precio: v.precio, orden_index: indice,
  })))}`;
}

platillos.post('/', async (c) => {
  const cuerpo = await leerCuerpo(c);
  const nombre = texto(cuerpo.nombre);
  const descripcion = texto(cuerpo.descripcion);
  const imagenUrl = texto(cuerpo.imagenUrl);
  const precio = decimal(cuerpo.precio);
  const categoriaId = uuid(cuerpo.categoriaId);
  const estacion = enumeracion(cuerpo.estacion, ESTACIONES);
  const modificadorIds = uuids(cuerpo.modificadorIds) ?? [];
  const variantes = leerVariantes(cuerpo.variantes);

  if (nombre === null || nombre.trim() === '') falla(400, 'nombre requerido');
  if (estacion === null) falla(400, 'estacion requerida');
  if (categoriaId === null) falla(400, 'categoria requerida');
  const sql = c.get('sql');
  await validarCategoria(sql, categoriaId);

  const tieneVariantes = variantes !== null && variantes.length > 0;
  const tienePrecio = precio !== null;
  if (tieneVariantes && tienePrecio) falla(400, 'no se puede fijar precio y variantes de tamano a la vez');
  if (!tieneVariantes && !tienePrecio) falla(400, 'precio o variantes requerido');
  if (tienePrecio) validarPrecio(precio);
  if (tieneVariantes) validarVariantes(variantes);
  await validarModificadores(sql, modificadorIds);

  const id = crypto.randomUUID();
  await sql.begin(async (tx) => {
    await tx`
      insert into platillo (id, nombre, descripcion, imagen_url, precio, categoria_id, estacion, activo)
      values (${id}, ${nombre}, ${descripcion}, ${normalizarImagenUrl(imagenUrl)}, ${tieneVariantes ? null : precio},
              ${categoriaId}, ${estacion}, true)`;
    await guardarModificadores(tx as unknown as Sql, id, modificadorIds);
    if (tieneVariantes) await guardarVariantes(tx as unknown as Sql, id, variantes);
  });
  return c.json(await respuestaDe(sql, id), 201);
});

platillos.get('/', async (c) => {
  const filas = await consultarPlatillos(c.get('sql'), null);
  return c.json(filas.map(aRespuesta));
});

platillos.patch('/:id/activo', async (c) => {
  const id = uuidRuta(c);
  const activo = booleano((await leerCuerpo(c)).activo);
  if (activo === null) falla(400, 'activo es requerido');
  const sql = c.get('sql');
  const [actualizado] = await sql`update platillo set activo = ${activo} where id = ${id} returning id`;
  if (!actualizado) falla(404);
  return c.json(await respuestaDe(sql, id));
});

platillos.patch('/:id', async (c) => {
  const id = uuidRuta(c);
  const cuerpo = await leerCuerpo(c);
  const nombre = texto(cuerpo.nombre);
  const descripcion = texto(cuerpo.descripcion);
  const imagenUrl = texto(cuerpo.imagenUrl);
  const precio = decimal(cuerpo.precio);
  const categoriaId = uuid(cuerpo.categoriaId);
  const estacion = enumeracion(cuerpo.estacion, ESTACIONES);
  const modificadorIds = uuids(cuerpo.modificadorIds);
  const variantes = leerVariantes(cuerpo.variantes);
  const sql = c.get('sql');

  await sql.begin(async (transaccion) => {
    const tx = transaccion as unknown as Sql;
    const [platillo] = await tx<{ precio: number | null }[]>`select precio from platillo where id = ${id} for update`;
    if (!platillo) falla(404);
    let precioFinal = platillo.precio;
    const cambios: Record<string, string | number | null> = {};

    if (nombre !== null && nombre.trim() !== '') cambios.nombre = nombre;
    if (descripcion !== null) cambios.descripcion = descripcion;
    if (imagenUrl !== null) cambios.imagen_url = normalizarImagenUrl(imagenUrl);
    if (categoriaId !== null) {
      await validarCategoria(tx, categoriaId);
      cambios.categoria_id = categoriaId;
    }
    if (estacion !== null) cambios.estacion = estacion;
    if (modificadorIds !== null) {
      await validarModificadores(tx, modificadorIds);
      await guardarModificadores(tx, id, modificadorIds);
    }

    const variantesVacias = variantes !== null && variantes.length === 0;
    const variantesNuevas = variantes !== null && variantes.length > 0;
    if (precio !== null && variantesNuevas) falla(400, 'no se puede fijar precio y variantes de tamano a la vez');
    if (precio !== null) {
      const [conVariantes] = await tx`select 1 from variante where platillo_id = ${id} limit 1`;
      if (conVariantes && !variantesVacias) {
        falla(400, 'el platillo usa variantes; incluye variantes: [] para quitarlas antes de fijar un precio');
      }
      validarPrecio(precio);
      precioFinal = precio;
    }
    if (variantesVacias) {
      if (precio === null && precioFinal === null) falla(400, 'se requiere un precio al quitar las variantes');
      await tx`delete from variante where platillo_id = ${id}`;
    }
    if (variantesNuevas) {
      validarVariantes(variantes);
      precioFinal = null;
      await tx`delete from variante where platillo_id = ${id}`;
      await guardarVariantes(tx, id, variantes);
    }
    if (precioFinal !== platillo.precio) cambios.precio = precioFinal;
    if (Object.keys(cambios).length > 0) {
      await tx`update platillo set ${tx(cambios)} where id = ${id}`;
    }
  });
  return c.json(await respuestaDe(sql, id));
});
