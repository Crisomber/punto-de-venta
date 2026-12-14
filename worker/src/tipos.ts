import type { Sql } from './db';

export const ROLES = ['DUENO', 'MESERO', 'CAJERO', 'CHEF'] as const;
export type Rol = (typeof ROLES)[number];

export const ESTACIONES = ['P1', 'P2'] as const;
export type Estacion = (typeof ESTACIONES)[number];

export const TIPOS_ORDEN = ['CONSUMO_LOCAL', 'PARA_LLEVAR'] as const;
export const ESTADOS_ORDEN = ['ABIERTA', 'ENVIADA', 'CERRADA', 'PAGADA'] as const;
export type EstadoOrden = (typeof ESTADOS_ORDEN)[number];
export const ESTADOS_ITEM = ['PENDIENTE', 'EN_PREPARACION', 'LISTO'] as const;
export const METODOS_PAGO = ['EFECTIVO', 'TARJETA'] as const;

export interface Env {
  HYPERDRIVE: Hyperdrive;
  ASSETS: Fetcher;
  JWT_SECRET: string;
  JWT_EXPIRATION_MINUTES: string;
}

export interface UsuarioAutenticado {
  usuarioId: string;
  nombre: string;
  rol: Rol;
}

export type AppEnv = {
  Bindings: Env;
  Variables: {
    sql: Sql;
    usuario: UsuarioAutenticado | null;
  };
};
