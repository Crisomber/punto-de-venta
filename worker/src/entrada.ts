import type { Context } from 'hono';
import { falla } from './errores';

// Imitan la conversión de Jackson: null/ausente pasa como null, un tipo inválido es 400.

const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RE_FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;

export type Cuerpo = Record<string, unknown>;

export async function leerCuerpo(c: Context): Promise<Cuerpo> {
  let datos: unknown;
  try {
    datos = await c.req.json();
  } catch {
    falla(400, 'cuerpo JSON invalido');
  }
  if (datos === null || typeof datos !== 'object' || Array.isArray(datos)) {
    falla(400, 'cuerpo JSON invalido');
  }
  return datos as Cuerpo;
}

export function texto(valor: unknown): string | null {
  if (valor == null) return null;
  if (typeof valor === 'string') return valor;
  if (typeof valor === 'number' || typeof valor === 'boolean') return String(valor);
  return falla(400, 'texto invalido');
}

export function enumeracion<T extends string>(valor: unknown, valores: readonly T[]): T | null {
  if (valor == null) return null;
  if (typeof valor !== 'string' || !valores.includes(valor as T)) {
    return falla(400, 'valor invalido: ' + String(valor));
  }
  return valor as T;
}

export function esUuid(valor: string): boolean {
  return RE_UUID.test(valor);
}

export function uuid(valor: unknown): string | null {
  if (valor == null) return null;
  if (typeof valor !== 'string' || !RE_UUID.test(valor)) return falla(400, 'identificador invalido');
  return valor.toLowerCase();
}

export function uuidRuta(c: Context, nombre = 'id'): string {
  const valor = c.req.param(nombre) ?? '';
  if (!RE_UUID.test(valor)) falla(400, 'identificador invalido');
  return valor.toLowerCase();
}

export function uuids(valor: unknown): string[] | null {
  const elementos = lista(valor);
  if (elementos === null) return null;
  return [...new Set(elementos.map((e) => uuid(e) ?? falla(400, 'identificador invalido')))];
}

function numero(valor: unknown): number | null {
  if (valor == null) return null;
  const n = typeof valor === 'number' ? valor
    : typeof valor === 'string' && valor.trim() !== '' ? Number(valor) : NaN;
  if (!Number.isFinite(n)) return falla(400, 'numero invalido');
  return n;
}

export function entero(valor: unknown): number | null {
  const n = numero(valor);
  return n === null ? null : Math.trunc(n);
}

export function decimal(valor: unknown): number | null {
  return numero(valor);
}

export function booleano(valor: unknown): boolean | null {
  if (valor == null) return null;
  if (typeof valor === 'boolean') return valor;
  if (valor === 'true') return true;
  if (valor === 'false') return false;
  return falla(400, 'booleano invalido');
}

export function lista(valor: unknown): unknown[] | null {
  if (valor == null) return null;
  if (!Array.isArray(valor)) return falla(400, 'lista invalida');
  return valor;
}

export function fechaParametro(c: Context, nombre: string): string {
  const valor = c.req.query(nombre);
  if (valor == null) falla(400, "falta el parametro '" + nombre + "'");
  const partes = RE_FECHA.exec(valor);
  const fecha = partes ? new Date(Date.UTC(+partes[1], +partes[2] - 1, +partes[3])) : null;
  if (!fecha || fecha.toISOString().slice(0, 10) !== valor) falla(400, "fecha invalida en '" + nombre + "'");
  return valor;
}
