import postgres from 'postgres';
import type { Env } from './tipos';

const NUMERIC_OID = 1700;

export function crearSql(env: Env) {
  return postgres(env.HYPERDRIVE.connectionString, {
    // Hyperdrive ya mantiene el pool real cerca de la base; aqui basta con pocas conexiones por peticion.
    max: 5,
    fetch_types: false,
    types: {
      numeric: {
        to: NUMERIC_OID,
        from: [NUMERIC_OID],
        serialize: (valor: number) => String(valor),
        parse: (valor: string) => Number(valor),
      },
    },
  });
}

export type Sql = ReturnType<typeof crearSql>;
