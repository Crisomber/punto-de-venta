import { sign, verify } from 'hono/jwt';
import { ROLES, type Env, type Rol, type UsuarioAutenticado } from './tipos';
import { esUuid } from './entrada';

export async function generarToken(env: Env, usuario: UsuarioAutenticado): Promise<string> {
  const ahora = Math.floor(Date.now() / 1000);
  const minutos = Number(env.JWT_EXPIRATION_MINUTES || '480');
  return sign(
    { usuarioId: usuario.usuarioId, nombre: usuario.nombre, rol: usuario.rol, iat: ahora, exp: ahora + minutos * 60 },
    env.JWT_SECRET,
    'HS256',
  );
}

export async function leerUsuario(env: Env, header: string | undefined): Promise<UsuarioAutenticado | null> {
  if (!header || !header.startsWith('Bearer ')) return null;
  try {
    const claims = await verify(header.slice('Bearer '.length), env.JWT_SECRET, 'HS256');
    const { usuarioId, nombre, rol } = claims;
    if (typeof usuarioId !== 'string' || !esUuid(usuarioId)) return null;
    if (typeof rol !== 'string' || !ROLES.includes(rol as Rol)) return null;
    return { usuarioId: usuarioId.toLowerCase(), nombre: typeof nombre === 'string' ? nombre : '', rol: rol as Rol };
  } catch {
    return null;
  }
}

type Regla = 'publico' | 'autenticado' | readonly Rol[];

function bajo(path: string, prefijo: string): boolean {
  return path === prefijo || path.startsWith(prefijo + '/');
}

// Misma tabla, en el mismo orden, que SecurityConfig del backend Spring Boot.
export function reglaPara(metodo: string, path: string): Regla {
  const get = metodo === 'GET';
  if (path === '/actuator/health' || bajo(path, '/api/auth/login') || path === '/api/auth/staff') return 'publico';
  if (bajo(path, '/api/usuarios')) return ['DUENO'];
  if (bajo(path, '/api/mesas')) return get ? 'autenticado' : ['DUENO'];
  if (bajo(path, '/api/categorias') || bajo(path, '/api/modificadores')) return get ? 'autenticado' : ['DUENO'];
  if (bajo(path, '/api/platillos')) return get ? 'autenticado' : ['DUENO'];
  if (bajo(path, '/api/ordenes')) {
    if (get) return 'autenticado';
    return bajo(path, '/api/ordenes/items') ? ['CHEF'] : ['MESERO', 'CAJERO'];
  }
  if (get && path === '/api/tickets/propios') return ['CHEF'];
  if (get && bajo(path, '/api/tickets')) return 'autenticado';
  if (bajo(path, '/api/caja')) return ['CAJERO'];
  if (bajo(path, '/api/reportes')) return ['DUENO'];
  if (path === '/api/auth/password') return ['DUENO'];
  return 'autenticado';
}
