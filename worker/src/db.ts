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

// bcrypt se calcula en Postgres (pgcrypto) y no en el Worker: cada hash cuesta decenas de ms de CPU,
// mas que los 10 ms por peticion del plan gratis de Workers. Genera hashes $2a$ compatibles con Spring.
export const coincideHash = (sql: Sql, valor: string | null, columna: 'pin_hash' | 'password_hash') =>
  sql`coalesce(${sql(columna)} = crypt(${valor}::text, ${sql(columna)}), false)`;

export const nuevoHash = (sql: Sql, valor: string) => sql`crypt(${valor}::text, gen_salt('bf', 10))`;
