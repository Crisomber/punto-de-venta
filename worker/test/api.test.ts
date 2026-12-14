// Pruebas de caja negra de la API HTTP. No importan codigo del Worker: se corren contra
// cualquier backend levantado (el Worker con `wrangler dev` o el Spring Boot anterior)
// para comprobar que ambos se comportan igual.
//
//   API_URL=http://127.0.0.1:8787 npm test
//   API_URL=http://127.0.0.1:8080 BACKEND=spring npm test
//
// Las pocas pruebas marcadas con `soloWorker` cubren casos en los que Spring Boot respondia 500
// y el Worker responde con un error claro.
//
// Crean sus propios datos con nombres unicos, asi que se pueden repetir sobre la misma base.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const BASE = process.env.API_URL ?? 'http://127.0.0.1:8787';
const DUENO = { username: 'admin', password: 'cambiame123' };
const sufijo = Math.random().toString(36).slice(2, 8);
const nombre = (base: string) => `${base} ${sufijo}`;
const soloWorker = it.skipIf(process.env.BACKEND === 'spring');

interface Respuesta {
  status: number;
  body: any;
}

async function api(metodo: string, path: string, opciones: { token?: string; body?: unknown } = {}): Promise<Respuesta> {
  const headers: Record<string, string> = {};
  if (opciones.token) headers.Authorization = 'Bearer ' + opciones.token;
  if (opciones.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + path, {
    method: metodo,
    headers,
    body: opciones.body === undefined ? undefined : JSON.stringify(opciones.body),
  });
  const texto = await res.text();
  return { status: res.status, body: texto ? JSON.parse(texto) : null };
}

function esperar(r: Respuesta, status: number, mensaje?: string) {
  expect({ status: r.status, message: r.body?.message }).toMatchObject(
    mensaje === undefined ? { status } : { status, message: mensaje },
  );
  return r.body;
}

let dueno: string;
const staff: Record<'mesero' | 'cajero' | 'chefP1' | 'chefP2', { id: string; token: string }> = {} as never;
let categoriaId: string;
let modificadorId: string;
let otroModificadorId: string;
let platilloP2: { id: string; precio: number };
let platilloP1: { id: string; precio: number };
let platilloConVariantes: { id: string; variantes: { id: string; nombre: string; precio: number }[] };
let mesaNumero = 0;

const hoy = new Date().toISOString().slice(0, 10);
const diaRelativo = (dias: number) => new Date(Date.now() + dias * 86_400_000).toISOString().slice(0, 10);

async function crearStaff(rol: string, estacion: string | null, pin: string) {
  const usuario = esperar(await api('POST', '/api/usuarios', {
    token: dueno, body: { nombre: nombre(rol + (estacion ?? '')), rol, estacion, pin },
  }), 201);
  const login = esperar(await api('POST', '/api/auth/login/pin', { body: { usuarioId: usuario.id, pin } }), 200);
  return { id: usuario.id as string, token: login.token as string };
}

async function crearMesa() {
  mesaNumero = 10_000 + Math.floor(Math.random() * 89_000);
  return esperar(await api('POST', '/api/mesas', { token: dueno, body: { numero: mesaNumero } }), 201);
}

async function abrirParaLlevar() {
  return esperar(await api('POST', '/api/ordenes', { token: staff.mesero.token, body: { tipo: 'PARA_LLEVAR' } }), 201);
}

async function agregar(ordenId: string, items: unknown[]) {
  return api('POST', `/api/ordenes/${ordenId}/items`, { token: staff.mesero.token, body: { items } });
}

beforeAll(async () => {
  dueno = esperar(await api('POST', '/api/auth/login/dueno', { body: DUENO }), 200).token;
  staff.mesero = await crearStaff('MESERO', null, '1111');
  staff.cajero = await crearStaff('CAJERO', null, '2222');
  staff.chefP1 = await crearStaff('CHEF', 'P1', '3333');
  staff.chefP2 = await crearStaff('CHEF', 'P2', '4444');

  categoriaId = esperar(await api('POST', '/api/categorias', { token: dueno, body: { nombre: nombre('Cat') } }), 201).id;
  modificadorId = esperar(await api('POST', '/api/modificadores', { token: dueno, body: { nombre: nombre('Sin cebolla') } }), 201).id;
  otroModificadorId = esperar(await api('POST', '/api/modificadores', { token: dueno, body: { nombre: nombre('Extra queso') } }), 201).id;

  platilloP2 = esperar(await api('POST', '/api/platillos', {
    token: dueno,
    body: { nombre: nombre('Tacos'), precio: 45.5, categoriaId, estacion: 'P2', modificadorIds: [modificadorId] },
  }), 201);
  platilloP1 = esperar(await api('POST', '/api/platillos', {
    token: dueno, body: { nombre: nombre('Refresco'), precio: 25, categoriaId, estacion: 'P1' },
  }), 201);
  platilloConVariantes = esperar(await api('POST', '/api/platillos', {
    token: dueno,
    body: {
      nombre: nombre('Alitas'), categoriaId, estacion: 'P2',
      variantes: [{ nombre: '6 piezas', precio: 95 }, { nombre: '12 piezas', precio: 159.9 }],
    },
  }), 201);
});

afterAll(async () => {
  // Deja a los usuarios de prueba inactivos para que no aparezcan en la pantalla de PIN.
  for (const u of Object.values(staff)) {
    await api('PATCH', `/api/usuarios/${u.id}/activo`, { token: dueno, body: { activo: false } });
  }
});

describe('autenticacion', () => {
  it('el dueno entra con usuario y contrasena', async () => {
    const r = esperar(await api('POST', '/api/auth/login/dueno', { body: DUENO }), 200);
    expect(r).toMatchObject({ rol: 'DUENO' });
    expect(typeof r.token).toBe('string');
  });

  it('credenciales incorrectas o incompletas dan 401', async () => {
    esperar(await api('POST', '/api/auth/login/dueno', { body: { username: 'admin', password: 'x' } }), 401, 'credenciales invalidas');
    esperar(await api('POST', '/api/auth/login/dueno', { body: { username: 'nadie', password: 'x' } }), 401, 'credenciales invalidas');
  });

  soloWorker('credenciales vacias dan 401 y no 500', async () => {
    esperar(await api('POST', '/api/auth/login/dueno', { body: {} }), 401, 'credenciales invalidas');
    esperar(await api('POST', '/api/auth/login/pin', { body: {} }), 401, 'credenciales invalidas');
  });

  it('/me devuelve al usuario del token', async () => {
    expect(esperar(await api('GET', '/api/auth/me', { token: staff.mesero.token }), 200))
      .toEqual({ usuarioId: staff.mesero.id, nombre: nombre('MESERO'), rol: 'MESERO' });
  });

  it('sin token o con token invalido es 401', async () => {
    esperar(await api('GET', '/api/auth/me'), 401);
    esperar(await api('GET', '/api/mesas', { token: 'no.es.jwt' }), 401);
    esperar(await api('GET', '/api/ordenes', { token: dueno.slice(0, -2) + 'xx' }), 401);
  });

  it('rol equivocado es 403', async () => {
    esperar(await api('GET', '/api/usuarios', { token: staff.mesero.token }), 403);
    esperar(await api('GET', '/api/reportes/ventas?desde=' + hoy + '&hasta=' + hoy, { token: staff.cajero.token }), 403);
    esperar(await api('POST', '/api/ordenes', { token: staff.chefP2.token, body: { tipo: 'PARA_LLEVAR' } }), 403);
    esperar(await api('GET', '/api/tickets/propios', { token: staff.mesero.token }), 403);
  });

  it('el personal activo aparece en /staff y el login por PIN valida', async () => {
    const lista = esperar(await api('GET', '/api/auth/staff'), 200);
    expect(lista).toContainEqual({ id: staff.mesero.id, nombre: nombre('MESERO'), rol: 'MESERO' });
    expect(lista.some((u: any) => u.rol === 'DUENO')).toBe(false);
    esperar(await api('POST', '/api/auth/login/pin', { body: { usuarioId: staff.mesero.id, pin: '9999' } }), 401, 'credenciales invalidas');
  });

  it('un usuario inactivo no puede entrar con PIN', async () => {
    const u = await crearStaff('MESERO', null, '5555');
    esperar(await api('PATCH', `/api/usuarios/${u.id}/activo`, { token: dueno, body: { activo: false } }), 200);
    esperar(await api('POST', '/api/auth/login/pin', { body: { usuarioId: u.id, pin: '5555' } }), 401);
    expect(esperar(await api('GET', '/api/auth/staff'), 200).some((s: any) => s.id === u.id)).toBe(false);
  });

  it('cambiar la contrasena del dueno valida la actual', async () => {
    esperar(await api('PATCH', '/api/auth/password', {
      token: dueno, body: { passwordActual: 'mala', passwordNueva: 'otra123' },
    }), 401, 'contrasena actual incorrecta');
    esperar(await api('PATCH', '/api/auth/password', {
      token: dueno, body: { passwordActual: DUENO.password, passwordNueva: '  ' },
    }), 400, 'contrasena nueva requerida');
    esperar(await api('PATCH', '/api/auth/password', {
      token: staff.mesero.token, body: { passwordActual: 'x', passwordNueva: 'y' },
    }), 403);
  });

  it('la contrasena nueva funciona y se puede regresar a la original', async () => {
    const nueva = 'temporal-' + sufijo;
    try {
      esperar(await api('PATCH', '/api/auth/password', {
        token: dueno, body: { passwordActual: DUENO.password, passwordNueva: nueva },
      }), 204);
      esperar(await api('POST', '/api/auth/login/dueno', { body: DUENO }), 401);
      esperar(await api('POST', '/api/auth/login/dueno', { body: { username: 'admin', password: nueva } }), 200);
    } finally {
      await api('PATCH', '/api/auth/password', { token: dueno, body: { passwordActual: nueva, passwordNueva: DUENO.password } });
    }
    esperar(await api('POST', '/api/auth/login/dueno', { body: DUENO }), 200);
  });
});

describe('usuarios', () => {
  it('valida rol, estacion y PIN al crear', async () => {
    const crear = (body: unknown) => api('POST', '/api/usuarios', { token: dueno, body });
    esperar(await crear({ nombre: 'x', rol: 'DUENO', pin: '1234' }), 400, 'rol invalido');
    esperar(await crear({ nombre: 'x', pin: '1234' }), 400, 'rol invalido');
    esperar(await crear({ nombre: 'x', rol: 'CHEF', pin: '1234' }), 400, 'estacion requerida para CHEF');
    esperar(await crear({ nombre: 'x', rol: 'MESERO', estacion: 'P1', pin: '1234' }), 400, 'estacion solo aplica a CHEF');
    esperar(await crear({ nombre: 'x', rol: 'MESERO', pin: '12a4' }), 400, 'pin debe ser de 4 digitos');
    esperar(await crear({ nombre: 'x', rol: 'NINGUNO', pin: '1234' }), 400);
  });

  it('lista usuarios sin exponer hashes', async () => {
    const lista = esperar(await api('GET', '/api/usuarios', { token: dueno }), 200);
    const chef = lista.find((u: any) => u.id === staff.chefP2.id);
    expect(chef).toMatchObject({ rol: 'CHEF', estacion: 'P2', activo: true });
    expect(JSON.stringify(lista)).not.toMatch(/hash|\$2[aby]\$/);
  });

  it('activar/desactivar valida el cuerpo y el id', async () => {
    esperar(await api('PATCH', `/api/usuarios/${staff.mesero.id}/activo`, { token: dueno, body: {} }), 400, 'activo es requerido');
    esperar(await api('PATCH', `/api/usuarios/${crypto.randomUUID()}/activo`, { token: dueno, body: { activo: true } }), 404);
  });

  it('editar usuario valida campos', async () => {
    const editar = (id: string, body: unknown) => api('PATCH', `/api/usuarios/${id}`, { token: dueno, body });
    expect(esperar(await editar(staff.mesero.id, { nombre: ' ' }), 200).nombre).toBe(nombre('MESERO'));
    esperar(await editar(staff.mesero.id, { estacion: 'P1' }), 400, 'estacion solo aplica a CHEF');
    esperar(await editar(staff.mesero.id, { pin: '12' }), 400, 'pin debe ser de 4 digitos');
    const me = esperar(await api('GET', '/api/auth/me', { token: dueno }), 200);
    esperar(await editar(me.usuarioId, { pin: '1234' }), 400, 'dueno no usa PIN');
    esperar(await editar(crypto.randomUUID(), { nombre: 'x' }), 404);
  });

  it('editar el PIN permite entrar con el nuevo', async () => {
    const u = await crearStaff('CAJERO', null, '6666');
    const editado = esperar(await api('PATCH', `/api/usuarios/${u.id}`, { token: dueno, body: { nombre: nombre('Caja 2'), pin: '7777' } }), 200);
    expect(editado).toMatchObject({ id: u.id, nombre: nombre('Caja 2'), rol: 'CAJERO' });
    esperar(await api('POST', '/api/auth/login/pin', { body: { usuarioId: u.id, pin: '6666' } }), 401);
    esperar(await api('POST', '/api/auth/login/pin', { body: { usuarioId: u.id, pin: '7777' } }), 200);
    await api('PATCH', `/api/usuarios/${u.id}/activo`, { token: dueno, body: { activo: false } });
  });
});

describe('mesas, categorias y modificadores', () => {
  it('crea, lista y elimina mesas', async () => {
    const mesa = await crearMesa();
    expect(mesa).toMatchObject({ numero: mesaNumero, estado: 'LIBRE' });
    esperar(await api('POST', '/api/mesas', { token: dueno, body: { numero: mesaNumero } }), 409, 'ya existe una mesa con ese numero');
    esperar(await api('POST', '/api/mesas', { token: dueno, body: { numero: 0 } }), 400, 'numero invalido');
    esperar(await api('POST', '/api/mesas', { token: staff.mesero.token, body: { numero: 1 } }), 403);
    expect(esperar(await api('GET', '/api/mesas', { token: staff.mesero.token }), 200)).toContainEqual(mesa);
    esperar(await api('DELETE', `/api/mesas/${mesa.id}`, { token: dueno }), 204);
    esperar(await api('DELETE', `/api/mesas/${mesa.id}`, { token: dueno }), 404);
  });

  soloWorker('no se puede eliminar una mesa con ordenes', async () => {
    const mesa = await crearMesa();
    const orden = esperar(await api('POST', '/api/ordenes', {
      token: staff.mesero.token, body: { tipo: 'CONSUMO_LOCAL', mesaId: mesa.id },
    }), 201);
    await agregar(orden.id, [{ platilloId: platilloP2.id, cantidad: 1 }]);
    await api('POST', `/api/ordenes/${orden.id}/enviar`, { token: staff.mesero.token });
    esperar(await api('DELETE', `/api/mesas/${mesa.id}`, { token: dueno }), 409,
      'no se puede eliminar una mesa que ya tiene ordenes registradas');
  });

  it('categorias y modificadores requieren nombre', async () => {
    esperar(await api('POST', '/api/categorias', { token: dueno, body: { nombre: ' ' } }), 400, 'nombre requerido');
    esperar(await api('POST', '/api/modificadores', { token: dueno, body: {} }), 400, 'nombre requerido');
    expect(esperar(await api('GET', '/api/categorias', { token: staff.cajero.token }), 200))
      .toContainEqual({ id: categoriaId, nombre: nombre('Cat') });
    expect(esperar(await api('GET', '/api/modificadores', { token: staff.chefP1.token }), 200))
      .toContainEqual({ id: modificadorId, nombre: nombre('Sin cebolla') });
  });
});

describe('platillos', () => {
  const crear = (body: Record<string, unknown>) =>
    api('POST', '/api/platillos', { token: dueno, body: { nombre: nombre('P'), categoriaId, estacion: 'P2', ...body } });

  it('devuelve el platillo creado con su categoria y modificadores', async () => {
    const lista = esperar(await api('GET', '/api/platillos', { token: staff.mesero.token }), 200);
    expect(lista.find((p: any) => p.id === platilloP2.id)).toMatchObject({
      nombre: nombre('Tacos'), precio: 45.5, categoriaId, categoriaNombre: nombre('Cat'),
      estacion: 'P2', modificadorIds: [modificadorId], activo: true, variantes: [],
    });
    expect(lista.find((p: any) => p.id === platilloConVariantes.id)).toMatchObject({
      precio: null,
      variantes: [{ nombre: '6 piezas', precio: 95 }, { nombre: '12 piezas', precio: 159.9 }],
    });
  });

  it('valida precio, variantes, categoria y modificadores', async () => {
    esperar(await crear({ nombre: ' ' , precio: 1 }), 400, 'nombre requerido');
    esperar(await crear({ estacion: null, precio: 1 }), 400, 'estacion requerida');
    esperar(await crear({ categoriaId: null, precio: 1 }), 400, 'categoria requerida');
    esperar(await crear({ categoriaId: crypto.randomUUID(), precio: 1 }), 400, 'categoria invalida');
    esperar(await crear({}), 400, 'precio o variantes requerido');
    esperar(await crear({ precio: 0 }), 400, 'precio debe ser positivo');
    esperar(await crear({ precio: 10, variantes: [{ nombre: 'a', precio: 1 }, { nombre: 'b', precio: 2 }] }), 400,
      'no se puede fijar precio y variantes de tamano a la vez');
    esperar(await crear({ variantes: [{ nombre: 'a', precio: 1 }] }), 400, 'se requieren al menos 2 variantes');
    esperar(await crear({ variantes: [{ nombre: 'a', precio: 1 }, { nombre: 'A', precio: 2 }] }), 400, 'nombres de variante duplicados');
    esperar(await crear({ variantes: [{ nombre: 'a', precio: 1 }, { nombre: 'b', precio: -2 }] }), 400, 'precio de variante debe ser positivo');
    esperar(await crear({ precio: 1, modificadorIds: [crypto.randomUUID()] }), 400, 'modificador invalido');
  });

  it('desactivar y reactivar', async () => {
    const p = esperar(await crear({ precio: 10 }), 201);
    expect(esperar(await api('PATCH', `/api/platillos/${p.id}/activo`, { token: dueno, body: { activo: false } }), 200))
      .toMatchObject({ id: p.id, activo: false });
    esperar(await api('PATCH', `/api/platillos/${crypto.randomUUID()}/activo`, { token: dueno, body: { activo: true } }), 404);
    esperar(await api('PATCH', `/api/platillos/${p.id}/activo`, { token: staff.mesero.token, body: { activo: true } }), 403);
  });

  it('editar cambia de precio fijo a variantes y de regreso', async () => {
    const p = esperar(await crear({ precio: 10, modificadorIds: [modificadorId] }), 201);
    const editar = (body: unknown) => api('PATCH', `/api/platillos/${p.id}`, { token: dueno, body });

    const conVariantes = esperar(await editar({ variantes: [{ nombre: 'Chico', precio: 20 }, { nombre: 'Grande', precio: 30 }] }), 200);
    expect(conVariantes).toMatchObject({ precio: null, variantes: [{ nombre: 'Chico' }, { nombre: 'Grande' }] });

    esperar(await editar({ precio: 15 }), 400, 'el platillo usa variantes; incluye variantes: [] para quitarlas antes de fijar un precio');
    esperar(await editar({ variantes: [] }), 400, 'se requiere un precio al quitar las variantes');

    const otraVez = esperar(await editar({ precio: 15, variantes: [], modificadorIds: [], nombre: nombre('Editado') }), 200);
    expect(otraVez).toMatchObject({ precio: 15, variantes: [], modificadorIds: [], nombre: nombre('Editado') });

    expect(esperar(await editar({ descripcion: 'nueva' }), 200)).toMatchObject({ precio: 15, descripcion: 'nueva' });
    esperar(await api('PATCH', `/api/platillos/${crypto.randomUUID()}`, { token: dueno, body: { nombre: 'x' } }), 404);
  });
});

describe('ordenes', () => {
  it('abrir valida el tipo y la mesa', async () => {
    const abrir = (body: unknown) => api('POST', '/api/ordenes', { token: staff.mesero.token, body });
    esperar(await abrir({}), 400, 'tipo requerido');
    esperar(await abrir({ tipo: 'DELIVERY' }), 400);
    esperar(await abrir({ tipo: 'CONSUMO_LOCAL' }), 400, 'mesa requerida para consumo local');
    esperar(await abrir({ tipo: 'CONSUMO_LOCAL', mesaId: crypto.randomUUID() }), 400, 'mesa invalida');
    const mesa = await crearMesa();
    esperar(await abrir({ tipo: 'PARA_LLEVAR', mesaId: mesa.id }), 400, 'para llevar no debe especificar mesa');

    const orden = esperar(await abrir({ tipo: 'CONSUMO_LOCAL', mesaId: mesa.id }), 201);
    expect(orden).toMatchObject({
      mesaNumero: mesa.numero, meseroId: staff.mesero.id, meseroNombre: nombre('MESERO'),
      tipo: 'CONSUMO_LOCAL', estado: 'ABIERTA', fechaCierre: null, items: [],
    });
    expect(Date.parse(orden.fechaApertura)).toBeGreaterThan(Date.now() - 60_000);
    esperar(await abrir({ tipo: 'CONSUMO_LOCAL', mesaId: mesa.id }), 409, 'la mesa ya esta ocupada');

    const mesas = esperar(await api('GET', '/api/mesas', { token: staff.mesero.token }), 200);
    expect(mesas.find((m: any) => m.id === mesa.id).estado).toBe('OCUPADA');
    esperar(await api('DELETE', `/api/ordenes/${orden.id}`, { token: staff.mesero.token }), 204);
  });

  it('agregar items valida cantidad, platillo, variante y modificadores', async () => {
    const orden = await abrirParaLlevar();
    const inactivo = esperar(await api('POST', '/api/platillos', {
      token: dueno, body: { nombre: nombre('Inactivo'), precio: 5, categoriaId, estacion: 'P2' },
    }), 201);
    await api('PATCH', `/api/platillos/${inactivo.id}/activo`, { token: dueno, body: { activo: false } });

    esperar(await agregar(orden.id, []), 400, 'items requeridos');
    esperar(await api('POST', `/api/ordenes/${orden.id}/items`, { token: staff.mesero.token, body: {} }), 400, 'items requeridos');
    esperar(await agregar(orden.id, [{ platilloId: platilloP2.id, cantidad: 0 }]), 400, 'cantidad invalida');
    esperar(await agregar(orden.id, [{ platilloId: crypto.randomUUID(), cantidad: 1 }]), 400, 'platillo invalido');
    esperar(await agregar(orden.id, [{ platilloId: inactivo.id, cantidad: 1 }]), 400, 'platillo no disponible');
    esperar(await agregar(orden.id, [{ platilloId: platilloP2.id, cantidad: 1, modificadorIds: [otroModificadorId] }]), 400,
      'modificador no disponible para este platillo');
    esperar(await agregar(orden.id, [{ platilloId: platilloConVariantes.id, cantidad: 1 }]), 400, 'variante requerida para este platillo');
    esperar(await agregar(orden.id, [{ platilloId: platilloConVariantes.id, cantidad: 1, varianteId: crypto.randomUUID() }]), 400,
      'variante invalida');
    esperar(await agregar(orden.id, [{ platilloId: platilloP2.id, cantidad: 1, varianteId: platilloConVariantes.variantes[0].id }]), 400,
      'este platillo no tiene variantes');
    esperar(await api('POST', `/api/ordenes/${crypto.randomUUID()}/items`, {
      token: staff.mesero.token, body: { items: [{ platilloId: platilloP2.id, cantidad: 1 }] },
    }), 404);

    // Un error a la mitad no deja items a medias.
    esperar(await agregar(orden.id, [{ platilloId: platilloP2.id, cantidad: 1 }, { platilloId: platilloP2.id, cantidad: -1 }]), 400);
    expect(esperar(await api('GET', `/api/ordenes/${orden.id}`, { token: staff.mesero.token }), 200).items).toEqual([]);

    const conItems = esperar(await agregar(orden.id, [
      { platilloId: platilloP2.id, cantidad: 2, modificadorIds: [modificadorId] },
      { platilloId: platilloConVariantes.id, cantidad: 1, varianteId: platilloConVariantes.variantes[1].id },
    ]), 200);
    expect(conItems.items).toMatchObject([
      { platilloId: platilloP2.id, platilloNombre: nombre('Tacos'), cantidad: 2, precioUnitario: 45.5, varianteNombre: null,
        estado: 'PENDIENTE', modificadorIds: [modificadorId], modificadorNombres: [nombre('Sin cebolla')] },
      { platilloId: platilloConVariantes.id, cantidad: 1, precioUnitario: 159.9, varianteNombre: '12 piezas',
        modificadorIds: [], modificadorNombres: [] },
    ]);
    esperar(await api('DELETE', `/api/ordenes/${orden.id}`, { token: staff.mesero.token }), 204);
  });

  it('enviar genera un ticket por estacion y despues solo se envian los nuevos', async () => {
    const orden = await abrirParaLlevar();
    esperar(await api('POST', `/api/ordenes/${orden.id}/enviar`, { token: staff.mesero.token }), 400, 'no hay platillos para enviar');
    await agregar(orden.id, [
      { platilloId: platilloP2.id, cantidad: 1 },
      { platilloId: platilloP1.id, cantidad: 2 },
      { platilloId: platilloP2.id, cantidad: 3 },
    ]);
    const enviada = esperar(await api('POST', `/api/ordenes/${orden.id}/enviar`, { token: staff.mesero.token }), 200);
    expect(enviada.estado).toBe('ENVIADA');
    esperar(await api('POST', `/api/ordenes/${orden.id}/enviar`, { token: staff.mesero.token }), 409, 'la orden ya fue enviada o no esta abierta');

    const deLaOrden = async () => (esperar(await api('GET', '/api/tickets', { token: staff.chefP1.token }), 200) as any[])
      .filter((t) => t.ordenId === orden.id);
    let tickets = await deLaOrden();
    expect(tickets.map((t) => [t.estacion, t.estado, t.items.map((i: any) => i.cantidad)])).toEqual([
      ['P2', 'PENDIENTE', [1, 3]],
      ['P1', 'PENDIENTE', [2]],
    ]);
    expect(tickets[0]).toMatchObject({ ordenId: orden.id, mesaNumero: null });

    await agregar(orden.id, [{ platilloId: platilloP2.id, cantidad: 5 }]);
    tickets = await deLaOrden();
    expect(tickets.map((t) => [t.estacion, t.items.map((i: any) => i.cantidad)])).toEqual([
      ['P2', [1, 3]], ['P1', [2]], ['P2', [5]],
    ]);

    const propios = esperar(await api('GET', '/api/tickets/propios', { token: staff.chefP1.token }), 200);
    expect(propios.every((t: any) => t.estacion === 'P1')).toBe(true);
    expect(propios.filter((t: any) => t.ordenId === orden.id)).toHaveLength(1);
  });

  it('cerrar solo funciona en ordenes enviadas y bloquea nuevos items', async () => {
    const orden = await abrirParaLlevar();
    await agregar(orden.id, [{ platilloId: platilloP2.id, cantidad: 1 }]);
    esperar(await api('POST', `/api/ordenes/${orden.id}/cerrar`, { token: staff.mesero.token }), 409, 'solo se puede cerrar una orden enviada');
    await api('POST', `/api/ordenes/${orden.id}/enviar`, { token: staff.mesero.token });
    const cerrada = esperar(await api('POST', `/api/ordenes/${orden.id}/cerrar`, { token: staff.mesero.token }), 200);
    expect(cerrada.estado).toBe('CERRADA');
    expect(Date.parse(cerrada.fechaCierre)).toBeGreaterThan(Date.now() - 60_000);
    esperar(await agregar(orden.id, [{ platilloId: platilloP2.id, cantidad: 1 }]), 409, 'la orden no acepta mas platillos en su estado actual');
    esperar(await api('POST', `/api/ordenes/${crypto.randomUUID()}/cerrar`, { token: staff.mesero.token }), 404);
  });

  it('cancelar borra una orden abierta y libera la mesa', async () => {
    const mesa = await crearMesa();
    const orden = esperar(await api('POST', '/api/ordenes', {
      token: staff.mesero.token, body: { tipo: 'CONSUMO_LOCAL', mesaId: mesa.id },
    }), 201);
    await agregar(orden.id, [{ platilloId: platilloP2.id, cantidad: 1, modificadorIds: [modificadorId] }]);
    esperar(await api('DELETE', `/api/ordenes/${orden.id}`, { token: staff.chefP2.token }), 403);
    esperar(await api('DELETE', `/api/ordenes/${orden.id}`, { token: staff.mesero.token }), 204);
    esperar(await api('GET', `/api/ordenes/${orden.id}`, { token: staff.mesero.token }), 404);
    const mesas = esperar(await api('GET', '/api/mesas', { token: staff.mesero.token }), 200);
    expect(mesas.find((m: any) => m.id === mesa.id).estado).toBe('LIBRE');
    esperar(await api('DELETE', `/api/ordenes/${orden.id}`, { token: staff.mesero.token }), 404);

    const enviada = await abrirParaLlevar();
    await agregar(enviada.id, [{ platilloId: platilloP2.id, cantidad: 1 }]);
    await api('POST', `/api/ordenes/${enviada.id}/enviar`, { token: staff.mesero.token });
    esperar(await api('DELETE', `/api/ordenes/${enviada.id}`, { token: staff.mesero.token }), 409,
      'solo se puede cancelar una orden que aun no se envia a cocina');
  });

  it('lista por estado con parametro repetido o separado por comas', async () => {
    const abierta = await abrirParaLlevar();
    const enviada = await abrirParaLlevar();
    await agregar(enviada.id, [{ platilloId: platilloP1.id, cantidad: 1 }]);
    await api('POST', `/api/ordenes/${enviada.id}/enviar`, { token: staff.mesero.token });

    const ids = async (query: string) =>
      (esperar(await api('GET', '/api/ordenes' + query, { token: staff.mesero.token }), 200) as any[]).map((o) => o.id);
    expect(await ids('?estado=ABIERTA')).toContain(abierta.id);
    expect(await ids('?estado=ABIERTA')).not.toContain(enviada.id);
    for (const q of ['?estado=ABIERTA,ENVIADA', '?estado=ABIERTA&estado=ENVIADA', '']) {
      const todas = await ids(q);
      expect(todas).toContain(abierta.id);
      expect(todas).toContain(enviada.id);
    }
    expect(await ids('?estado=PAGADA')).not.toContain(abierta.id);
    esperar(await api('GET', '/api/ordenes?estado=OTRO', { token: staff.mesero.token }), 400);
    const lista = esperar(await api('GET', '/api/ordenes?estado=ENVIADA', { token: staff.mesero.token }), 200);
    expect(lista.find((o: any) => o.id === enviada.id).items).toHaveLength(1);
    await api('DELETE', `/api/ordenes/${abierta.id}`, { token: staff.mesero.token });
  });

  it('cocina: solo P2 confirma estado y solo de su estacion', async () => {
    const orden = await abrirParaLlevar();
    const conItems = esperar(await agregar(orden.id, [
      { platilloId: platilloP2.id, cantidad: 1 },
      { platilloId: platilloP1.id, cantidad: 1 },
    ]), 200);
    const [itemP2, itemP1] = conItems.items;
    const cambiar = (id: string, token: string, estado: unknown) =>
      api('PATCH', `/api/ordenes/items/${id}/estado`, { token, body: { estado } });

    esperar(await cambiar(itemP2.id, staff.chefP2.token, 'LISTO'), 409, 'el platillo aun no ha sido enviado a cocina');
    await api('POST', `/api/ordenes/${orden.id}/enviar`, { token: staff.mesero.token });

    esperar(await cambiar(itemP2.id, staff.mesero.token, 'LISTO'), 403);
    esperar(await cambiar(itemP2.id, staff.chefP2.token, 'PENDIENTE'), 400, 'estado invalido');
    esperar(await cambiar(itemP2.id, staff.chefP2.token, null), 400, 'estado invalido');
    esperar(await cambiar(crypto.randomUUID(), staff.chefP2.token, 'LISTO'), 404);
    esperar(await cambiar(itemP1.id, staff.chefP1.token, 'LISTO'), 403, 'esta estacion no usa confirmacion de estado');
    esperar(await cambiar(itemP1.id, staff.chefP2.token, 'LISTO'), 403, 'no puedes modificar platillos de otra estacion');

    expect(esperar(await cambiar(itemP2.id, staff.chefP2.token, 'EN_PREPARACION'), 200))
      .toMatchObject({ id: itemP2.id, estado: 'EN_PREPARACION', platilloNombre: nombre('Tacos') });
    esperar(await cambiar(itemP2.id, staff.chefP2.token, 'LISTO'), 200);
    const actual = esperar(await api('GET', `/api/ordenes/${orden.id}`, { token: staff.cajero.token }), 200);
    const estado = (id: string) => actual.items.find((i: any) => i.id === id).estado;
    expect([estado(itemP2.id), estado(itemP1.id)]).toEqual(['LISTO', 'PENDIENTE']);
  });
});

describe('caja y reportes', () => {
  async function ordenCerrada(items: unknown[], mesaId?: string) {
    const orden = esperar(await api('POST', '/api/ordenes', {
      token: staff.mesero.token, body: mesaId ? { tipo: 'CONSUMO_LOCAL', mesaId } : { tipo: 'PARA_LLEVAR' },
    }), 201);
    await agregar(orden.id, items);
    await api('POST', `/api/ordenes/${orden.id}/enviar`, { token: staff.mesero.token });
    esperar(await api('POST', `/api/ordenes/${orden.id}/cerrar`, { token: staff.mesero.token }), 200);
    return orden;
  }

  const reporte = async (tipo: string, desde = hoy, hasta = hoy) =>
    esperar(await api('GET', `/api/reportes/${tipo}?desde=${desde}&hasta=${hasta}`, { token: dueno }), 200);

  it('cobrar valida metodo, existencia y estado', async () => {
    const abierta = await abrirParaLlevar();
    esperar(await api('POST', `/api/caja/${abierta.id}/pagar`, { token: staff.cajero.token, body: {} }), 400, 'metodo requerido');
    esperar(await api('POST', `/api/caja/${crypto.randomUUID()}/pagar`, { token: staff.cajero.token, body: {} }), 400, 'metodo requerido');
    esperar(await api('POST', `/api/caja/${abierta.id}/pagar`, { token: staff.cajero.token, body: { metodo: 'CHEQUE' } }), 400);
    esperar(await api('POST', `/api/caja/${crypto.randomUUID()}/pagar`, { token: staff.cajero.token, body: { metodo: 'EFECTIVO' } }), 404);
    esperar(await api('POST', `/api/caja/${abierta.id}/pagar`, { token: staff.cajero.token, body: { metodo: 'EFECTIVO' } }), 409,
      'la orden no esta cerrada o ya fue pagada');
    esperar(await api('POST', `/api/caja/${abierta.id}/pagar`, { token: staff.mesero.token, body: { metodo: 'EFECTIVO' } }), 403);
    esperar(await api('GET', '/api/caja/pendientes', { token: staff.mesero.token }), 403);
    await api('DELETE', `/api/ordenes/${abierta.id}`, { token: staff.mesero.token });
  });

  it('cobrar genera el recibo, libera la mesa y alimenta los reportes', async () => {
    const ventasAntes = await reporte('ventas');
    const porDiaAntes = await reporte('ventas-por-dia', diaRelativo(-1), diaRelativo(1));
    const mesa = await crearMesa();

    // 3 x 45.50 + 159.90 = 296.40 ; 0.1 + 0.2 no debe dar 0.30000000000000004
    const orden = await ordenCerrada([
      { platilloId: platilloP2.id, cantidad: 3, modificadorIds: [modificadorId] },
      { platilloId: platilloConVariantes.id, cantidad: 1, varianteId: platilloConVariantes.variantes[1].id },
    ], mesa.id);

    const pendientes = esperar(await api('GET', '/api/caja/pendientes', { token: staff.cajero.token }), 200);
    const pendiente = pendientes.find((o: any) => o.id === orden.id);
    expect(pendiente).toMatchObject({ estado: 'CERRADA', mesaNumero: mesa.numero });
    expect(pendiente.items).toHaveLength(2);
    expect(pendientes.every((o: any) => o.estado === 'CERRADA')).toBe(true);

    const recibo = esperar(await api('POST', `/api/caja/${orden.id}/pagar`, {
      token: staff.cajero.token, body: { metodo: 'TARJETA' },
    }), 200);
    expect(recibo).toMatchObject({
      ordenId: orden.id, mesaNumero: mesa.numero, cajeroId: staff.cajero.id, cajeroNombre: nombre('CAJERO'),
      metodo: 'TARJETA', monto: 296.4,
    });
    expect(recibo.items.map((i: any) => i.cantidad)).toEqual([3, 1]);
    expect(Date.parse(recibo.fecha)).toBeGreaterThan(Date.now() - 60_000);

    esperar(await api('POST', `/api/caja/${orden.id}/pagar`, { token: staff.cajero.token, body: { metodo: 'TARJETA' } }), 409);
    expect(esperar(await api('GET', `/api/ordenes/${orden.id}`, { token: staff.cajero.token }), 200).estado).toBe('PAGADA');
    const mesas = esperar(await api('GET', '/api/mesas', { token: dueno }), 200);
    expect(mesas.find((m: any) => m.id === mesa.id).estado).toBe('LIBRE');

    const otra = await ordenCerrada([{ platilloId: platilloP1.id, cantidad: 4 }]);
    esperar(await api('POST', `/api/caja/${otra.id}/pagar`, { token: staff.cajero.token, body: { metodo: 'EFECTIVO' } }), 200);

    const ventas = await reporte('ventas');
    const centavos = (n: number) => Math.round(n * 100);
    expect(centavos(ventas.totalVendido - ventasAntes.totalVendido)).toBe(centavos(396.4));
    expect(centavos(ventas.totalTarjeta - ventasAntes.totalTarjeta)).toBe(centavos(296.4));
    expect(centavos(ventas.totalEfectivo - ventasAntes.totalEfectivo)).toBe(centavos(100));
    expect(ventas.cantidadCuentas - ventasAntes.cantidadCuentas).toBe(2);
    expect(ventas.ticketPromedio).toBe(Math.round((ventas.totalVendido / ventas.cantidadCuentas) * 100) / 100);

    const masVendidos = await reporte('platillos-mas-vendidos');
    expect(masVendidos.find((p: any) => p.platilloId === platilloP1.id)).toEqual({
      platilloId: platilloP1.id, platilloNombre: nombre('Refresco'), cantidadVendida: 4,
    });
    const cantidades = masVendidos.map((p: any) => p.cantidadVendida);
    expect(cantidades).toEqual([...cantidades].sort((a, b) => b - a));

    const tickets = await reporte('tickets');
    expect(tickets[0]).toMatchObject({ ordenId: otra.id, metodo: 'EFECTIVO', monto: 100, mesaNumero: null,
      meseroNombre: nombre('MESERO'), cajeroNombre: nombre('CAJERO') });
    expect(tickets[1]).toMatchObject({ ordenId: orden.id, metodo: 'TARJETA', monto: 296.4, mesaNumero: mesa.numero });
    expect(tickets[1].items).toHaveLength(2);

    const porDia = await reporte('ventas-por-dia', diaRelativo(-1), diaRelativo(1));
    expect(porDia.map((d: any) => d.fecha)).toEqual([diaRelativo(-1), hoy, diaRelativo(1)]);
    expect(centavos(porDia[1].total - porDiaAntes[1].total)).toBe(centavos(396.4));
  });

  it('los reportes validan el rango de fechas', async () => {
    esperar(await api('GET', `/api/reportes/ventas?desde=${diaRelativo(1)}&hasta=${hoy}`, { token: dueno }), 400,
      'desde no puede ser posterior a hasta');
    esperar(await api('GET', `/api/reportes/tickets?desde=${hoy}`, { token: dueno }), 400);
    esperar(await api('GET', `/api/reportes/ventas?desde=2026-13-01&hasta=${hoy}`, { token: dueno }), 400);
    const vacio = await reporte('ventas', '2001-01-01', '2001-01-02');
    expect(vacio).toEqual({ totalVendido: 0, totalEfectivo: 0, totalTarjeta: 0, ticketPromedio: 0, cantidadCuentas: 0 });
    expect(await reporte('platillos-mas-vendidos', '2001-01-01', '2001-01-01')).toEqual([]);
    expect(await reporte('ventas-por-dia', '2001-01-01', '2001-01-01')).toEqual([{ fecha: '2001-01-01', total: 0 }]);
  });
});

describe('servidor', () => {
  it('health y pagina principal', async () => {
    expect(esperar(await api('GET', '/actuator/health'), 200)).toMatchObject({ status: 'UP' });
    const inicio = await fetch(BASE + '/');
    expect(inicio.status).toBe(200);
    expect(await inicio.text()).toContain('<html');
    expect((await fetch(BASE + '/mesero.html')).status).toBe(200);
  });

  it('ruta de API inexistente', async () => {
    esperar(await api('GET', '/api/no-existe'), 401);
    esperar(await api('GET', '/api/no-existe', { token: dueno }), 404);
  });
});
