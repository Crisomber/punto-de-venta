// Mete el frontend (backend/src/main/resources/static) dentro del Worker: copia cada archivo a
// src/estaticos/ como modulo .txt (texto) o .bin (binario), que workerd carga sin interpretarlos como
// JavaScript, y genera src/estaticos.generado.ts con el indice.
//
// Workers Assets seria lo normal, pero su subida necesita un token temporal propio que algunos entornos
// (como un proxy que inyecta el token de API) no dejan pasar. Empaquetado asi, `wrangler deploy` sube un
// solo archivo. Lo corre wrangler antes de cada `deploy`/`dev` (ver "build" en wrangler.jsonc).
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = fileURLToPath(new URL('../../backend/src/main/resources/static/', import.meta.url));
const destino = fileURLToPath(new URL('../src/estaticos.generado.ts', import.meta.url));
const carpeta = fileURLToPath(new URL('../src/estaticos/', import.meta.url));
rmSync(carpeta, { recursive: true, force: true });
mkdirSync(carpeta);

const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};
const ES_TEXTO = new Set(['.html', '.css', '.js', '.json', '.svg']);

function archivos(dir) {
  return readdirSync(dir).flatMap((nombre) => {
    const ruta = join(dir, nombre);
    return statSync(ruta).isDirectory() ? archivos(ruta) : [ruta];
  });
}

const importaciones = [];
const entradas = archivos(raiz)
  .filter((ruta) => TIPOS[extname(ruta).toLowerCase()])
  .sort()
  .map((ruta, i) => {
    const ext = extname(ruta).toLowerCase();
    const bytes = readFileSync(ruta);
    const path = '/' + relative(raiz, ruta).split(sep).join('/');
    const etag = '"' + createHash('sha256').update(bytes).digest('base64url').slice(0, 16) + '"';
    const modulo = `${i}${ES_TEXTO.has(ext) ? '.txt' : '.bin'}`;
    writeFileSync(join(carpeta, modulo), bytes);
    importaciones.push(`import m${i} from './estaticos/${modulo}';`);
    return `  ${JSON.stringify(path)}: { tipo: ${JSON.stringify(TIPOS[ext])}, etag: ${JSON.stringify(etag)}, cuerpo: m${i} },`;
  });

writeFileSync(destino, `// Generado por scripts/empaquetar-estaticos.mjs: no editar a mano.
${importaciones.join('\n')}

export interface Estatico {
  tipo: string;
  etag: string;
  cuerpo: string | ArrayBuffer;
}

export const ESTATICOS: Record<string, Estatico> = {
${entradas.join('\n')}
};
`);
console.log(`empaquetar-estaticos: ${entradas.length} archivos -> ${relative(process.cwd(), destino)}`);
