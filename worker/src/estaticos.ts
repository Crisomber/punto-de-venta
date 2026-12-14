import type { Context } from 'hono';
import { ESTATICOS } from './estaticos.generado';

// Las fotos casi no cambian: se guardan una semana en el navegador. Las paginas, estilos y scripts
// se revalidan siempre (con ETag la respuesta es un 304 vacio si no cambiaron).
export function servirEstatico(c: Context): Response | null {
  const path = c.req.path === '/' ? '/index.html' : c.req.path;
  const archivo = ESTATICOS[path];
  if (!archivo) return null;
  const headers = new Headers({
    'Content-Type': archivo.tipo,
    ETag: archivo.etag,
    'Cache-Control': archivo.tipo.startsWith('image/') ? 'public, max-age=604800' : 'no-cache',
  });
  if (c.req.header('If-None-Match') === archivo.etag) return new Response(null, { status: 304, headers });
  return new Response(c.req.method === 'HEAD' ? null : archivo.cuerpo, { headers });
}
