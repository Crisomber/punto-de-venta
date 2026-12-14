let sesion = null;
let categorias = [];
let platillos = [];
let nombreModificadorPorId = {};
let categoriaActiva = null;
let ordenActualId = null;
let pendiente = [];

// --- Modal de personalizacion: mientras esta abierto, el platillo todavia
// no es una linea real. Solo se crea (o se actualiza, si se abrio para
// editar una linea existente) al tocar "Agregar" dentro del modal. ---
let modalEstado = null;
let modalLineaEditando = null;

async function iniciar() {
    sesion = requerirSesion('MESERO');
    if (!sesion) {
        return;
    }
    // Pantalla de carga de Bear Wings mientras llegan los primeros datos
    BearLoader.show();
    document.getElementById('nombre-usuario').textContent = sesion.nombre;
    document.getElementById('btn-salir').addEventListener('click', cerrarSesion);
    document.getElementById('btn-volver').addEventListener('click', mostrarVistaMesas);
    document.getElementById('btn-nueva-para-llevar').addEventListener('click', () =>
        conBotonCargando(document.getElementById('btn-nueva-para-llevar'), crearOrdenParaLlevar));
    document.getElementById('orden-buscar').addEventListener('input', renderGridPlatillosOrden);
    document.getElementById('btn-agregar-a-orden').addEventListener('click', () =>
        conBotonCargando(document.getElementById('btn-agregar-a-orden'), agregarPendienteAOrden));
    document.getElementById('btn-enviar').addEventListener('click', () =>
        conBotonCargando(document.getElementById('btn-enviar'), enviarOrden));
    document.getElementById('btn-cerrar').addEventListener('click', () =>
        conBotonCargando(document.getElementById('btn-cerrar'), cerrarCuenta));
    document.getElementById('btn-cancelar-orden').addEventListener('click', () =>
        conBotonCargando(document.getElementById('btn-cancelar-orden'), cancelarOrden));

    document.getElementById('modal-platillo-cerrar').addEventListener('click', cerrarModal);
    document.getElementById('modal-platillo').addEventListener('click', (evento) => {
        if (evento.target.id === 'modal-platillo') {
            cerrarModal();
        }
    });
    document.getElementById('modal-cantidad-menos').addEventListener('click', () => cambiarCantidadModal(-1));
    document.getElementById('modal-cantidad-mas').addEventListener('click', () => cambiarCantidadModal(1));
    document.getElementById('modal-platillo-agregar').addEventListener('click', confirmarModal);

    try {
        const [listaCategorias, listaPlatillos, listaModificadores] = await Promise.all([
            apiGet('/api/categorias'),
            apiGet('/api/platillos'),
            apiGet('/api/modificadores'),
        ]);
        categorias = listaCategorias;
        platillos = listaPlatillos.filter((p) => p.activo);
        nombreModificadorPorId = Object.fromEntries(listaModificadores.map((m) => [m.id, m.nombre]));
        categoriaActiva = categorias.length ? categorias[0].id : null;
        renderTabsCategoriasOrden();
        await mostrarVistaMesas();
    } finally {
        BearLoader.hide();
    }
}

// --- Navegacion del menu para agregar platillos (misma idea que la "Nueva
// venta" de caja: buscador + tabs de categoria + tarjetas) ---
function renderTabsCategoriasOrden() {
    const contenedor = document.getElementById('orden-tabs-categorias');
    contenedor.innerHTML = '';
    for (const categoria of categorias) {
        const boton = document.createElement('button');
        boton.type = 'button';
        boton.className = categoria.id === categoriaActiva ? 'activa' : '';
        boton.textContent = categoria.nombre;
        boton.addEventListener('click', () => {
            categoriaActiva = categoria.id;
            renderTabsCategoriasOrden();
            renderGridPlatillosOrden();
        });
        contenedor.appendChild(boton);
    }
}

function renderGridPlatillosOrden() {
    const grid = document.getElementById('orden-grid-platillos');
    grid.innerHTML = '';
    const busqueda = document.getElementById('orden-buscar').value.trim().toLowerCase();
    const visibles = platillos.filter((p) => {
        if (busqueda) {
            return p.nombre.toLowerCase().includes(busqueda);
        }
        return p.categoriaId === categoriaActiva;
    });

    for (const platillo of visibles) {
        const tieneVariantes = platillo.variantes.length > 0;
        const tarjeta = document.createElement('button');
        tarjeta.type = 'button';
        tarjeta.className = 'tarjeta-platillo';
        tarjeta.addEventListener('click', () => abrirModal(platillo));

        if (platillo.imagenUrl) {
            const imagen = document.createElement('img');
            imagen.className = 'tarjeta-platillo-imagen';
            imagen.src = platillo.imagenUrl;
            imagen.alt = '';
            imagen.loading = 'lazy';
            tarjeta.appendChild(imagen);
        }

        const nombre = document.createElement('p');
        nombre.className = 'nombre';
        nombre.textContent = platillo.nombre;
        tarjeta.appendChild(nombre);

        const precio = document.createElement('p');
        precio.className = 'precio';
        precio.textContent = tieneVariantes ? 'Ver opciones' : '$' + platillo.precio;
        tarjeta.appendChild(precio);

        grid.appendChild(tarjeta);
    }
    if (visibles.length === 0) {
        grid.innerHTML = '<p class="vacio">No hay platillos en esta categoría.</p>';
    }
}

// --- Modal de personalizacion: se abre al tocar un platillo (o una linea
// ya puesta en "Por agregar", para editarla) y es el unico lugar donde se
// elige variante/modificadores/cantidad. Nada se agrega hasta "Agregar". ---
function abrirModal(platillo, lineaExistente = null) {
    modalLineaEditando = lineaExistente;
    modalEstado = {
        platillo,
        varianteId: lineaExistente ? lineaExistente.varianteId : (platillo.variantes[0]?.id ?? null),
        modificadoresSeleccionados: lineaExistente
            ? new Set(lineaExistente.modificadoresSeleccionados)
            : new Set(),
        cantidad: lineaExistente ? lineaExistente.cantidad : 1,
    };
    document.getElementById('modal-platillo-error').textContent = '';
    document.getElementById('modal-platillo-nombre').textContent = platillo.nombre;

    const imagen = document.getElementById('modal-platillo-imagen');
    if (platillo.imagenUrl) {
        imagen.src = platillo.imagenUrl;
        imagen.classList.remove('oculto');
    } else {
        imagen.classList.add('oculto');
    }

    renderModalVariantes();
    renderModalModificadores();
    renderModalCantidad();

    document.getElementById('modal-platillo').classList.remove('oculto');
}

function cerrarModal() {
    document.getElementById('modal-platillo').classList.add('oculto');
    modalEstado = null;
    modalLineaEditando = null;
}

function renderModalVariantes() {
    const seccion = document.getElementById('modal-seccion-variantes');
    const contenedor = document.getElementById('modal-variantes-pills');
    contenedor.innerHTML = '';
    const variantes = modalEstado.platillo.variantes;
    seccion.classList.toggle('oculto', variantes.length === 0);
    for (const variante of variantes) {
        const boton = document.createElement('button');
        boton.type = 'button';
        boton.textContent = variante.nombre + ' $' + variante.precio;
        boton.className = variante.id === modalEstado.varianteId ? 'seleccionada' : '';
        boton.addEventListener('click', () => {
            modalEstado.varianteId = variante.id;
            renderModalVariantes();
        });
        contenedor.appendChild(boton);
    }
}

function renderModalModificadores() {
    const seccion = document.getElementById('modal-seccion-modificadores');
    const contenedor = document.getElementById('modal-modificadores-chips');
    contenedor.innerHTML = '';
    const modificadorIds = modalEstado.platillo.modificadorIds;
    seccion.classList.toggle('oculto', modificadorIds.length === 0);
    for (const modificadorId of modificadorIds) {
        const chip = document.createElement('button');
        chip.type = 'button';
        const activa = modalEstado.modificadoresSeleccionados.has(modificadorId);
        chip.className = 'chip-modificador' + (activa ? ' activa' : '');
        chip.textContent = nombreModificadorPorId[modificadorId] || '?';
        chip.addEventListener('click', () => {
            if (modalEstado.modificadoresSeleccionados.has(modificadorId)) {
                modalEstado.modificadoresSeleccionados.delete(modificadorId);
            } else {
                modalEstado.modificadoresSeleccionados.add(modificadorId);
            }
            renderModalModificadores();
        });
        contenedor.appendChild(chip);
    }
}

function renderModalCantidad() {
    document.getElementById('modal-cantidad-valor').textContent = modalEstado.cantidad;
}

function cambiarCantidadModal(delta) {
    modalEstado.cantidad = Math.max(1, modalEstado.cantidad + delta);
    renderModalCantidad();
}

function confirmarModal() {
    const error = document.getElementById('modal-platillo-error');
    const platillo = modalEstado.platillo;
    if (platillo.variantes.length > 0 && !modalEstado.varianteId) {
        error.textContent = 'Elige una variante.';
        return;
    }
    const variante = platillo.variantes.find((v) => v.id === modalEstado.varianteId) || null;

    const linea = {
        platilloId: platillo.id,
        nombre: platillo.nombre,
        varianteId: modalEstado.varianteId,
        varianteNombre: variante ? variante.nombre : null,
        modificadorIds: platillo.modificadorIds,
        modificadoresSeleccionados: new Set(modalEstado.modificadoresSeleccionados),
        cantidad: modalEstado.cantidad,
    };

    if (modalLineaEditando) {
        const indice = pendiente.indexOf(modalLineaEditando);
        pendiente[indice] = linea;
    } else {
        pendiente.push(linea);
    }
    renderPendiente();
    cerrarModal();
}

// --- Pedido pendiente: lo que el mesero fue configurando en el modal y
// todavia no se manda a la orden real (se confirma con "Agregar a la
// orden"). Aqui solo se ve el resumen; para cambiar algo se reabre el
// modal con "Editar". ---
function quitarDePendiente(linea) {
    pendiente = pendiente.filter((l) => l !== linea);
    renderPendiente();
}

function renderPendiente() {
    const lista = document.getElementById('lista-pendiente');
    lista.innerHTML = '';
    for (const linea of pendiente) {
        const li = document.createElement('li');
        li.className = 'item-fila';

        const info = document.createElement('div');
        const nombre = document.createElement('span');
        nombre.textContent = linea.cantidad + 'x ' + linea.nombre +
            (linea.varianteNombre ? ' (' + linea.varianteNombre + ')' : '');
        info.appendChild(nombre);

        const nombresMods = [...linea.modificadoresSeleccionados].map((id) => nombreModificadorPorId[id] || '?');
        if (nombresMods.length) {
            const chips = document.createElement('div');
            chips.className = 'modificadores-chips';
            for (const nombreMod of nombresMods) {
                const chip = document.createElement('span');
                chip.className = 'chip-modificador activa';
                chip.textContent = nombreMod;
                chips.appendChild(chip);
            }
            info.appendChild(chips);
        }

        const acciones = document.createElement('div');
        acciones.className = 'item-acciones';

        const btnEditar = document.createElement('button');
        btnEditar.type = 'button';
        btnEditar.className = 'boton-mini';
        btnEditar.textContent = 'Editar';
        btnEditar.addEventListener('click', () => abrirModal(buscarPlatillo(linea.platilloId), linea));

        const btnQuitar = document.createElement('button');
        btnQuitar.type = 'button';
        btnQuitar.className = 'boton-mini';
        btnQuitar.textContent = 'Quitar';
        btnQuitar.addEventListener('click', () => quitarDePendiente(linea));

        acciones.appendChild(btnEditar);
        acciones.appendChild(btnQuitar);
        li.appendChild(info);
        li.appendChild(acciones);
        lista.appendChild(li);
    }
    document.getElementById('pendiente-vacio').classList.toggle('oculto', pendiente.length > 0);
    document.getElementById('btn-agregar-a-orden').disabled = pendiente.length === 0;
}

function buscarPlatillo(platilloId) {
    return platillos.find((p) => p.id === platilloId);
}

async function agregarPendienteAOrden() {
    const error = document.getElementById('error-agregar');
    error.textContent = '';
    const items = pendiente.map((linea) => {
        const item = {
            platilloId: linea.platilloId,
            cantidad: linea.cantidad,
            modificadorIds: [...linea.modificadoresSeleccionados],
        };
        if (linea.varianteId) {
            item.varianteId = linea.varianteId;
        }
        return item;
    });
    try {
        await apiPostAuth('/api/ordenes/' + ordenActualId + '/items', { items });
        pendiente = [];
        renderPendiente();
        await refrescarOrden();
    } catch (e) {
        error.textContent = e.message;
    }
}

async function mostrarVistaMesas() {
    ordenActualId = null;
    document.getElementById('vista-orden').classList.add('oculto');
    document.getElementById('vista-mesas').classList.remove('oculto');
    document.getElementById('error-mesas').textContent = '';

    const [mesas, ordenes] = await Promise.all([
        apiGet('/api/mesas'),
        apiGet('/api/ordenes?estado=ABIERTA&estado=ENVIADA'),
    ]);
    renderMesas(mesas, ordenes);
    renderParaLlevar(ordenes);
}

function renderMesas(mesas, ordenes) {
    const grid = document.getElementById('grid-mesas');
    grid.innerHTML = '';
    const ordenadas = [...mesas].sort((a, b) => a.numero - b.numero);
    for (const mesa of ordenadas) {
        const boton = document.createElement('button');
        boton.type = 'button';
        boton.className = 'boton-mesa ' + (mesa.estado === 'OCUPADA' ? 'ocupada' : 'libre');
        boton.textContent = 'Mesa ' + mesa.numero;
        boton.addEventListener('click', () => conBotonCargando(boton, () => clickMesa(mesa, ordenes)));
        grid.appendChild(boton);
    }
    if (ordenadas.length === 0) {
        grid.innerHTML = '<p class="vacio">No hay mesas registradas.</p>';
    }
}

function renderParaLlevar(ordenes) {
    const lista = document.getElementById('lista-para-llevar');
    lista.innerHTML = '';
    const abiertas = ordenes.filter((o) => o.mesaNumero == null && (o.estado === 'ABIERTA' || o.estado === 'ENVIADA'));
    for (const orden of abiertas) {
        const li = document.createElement('li');
        li.className = 'fila-lista';
        const texto = document.createElement('span');
        texto.textContent = 'Orden para llevar — ' + orden.items.length + ' platillo(s) — ' + orden.estado;
        const boton = document.createElement('button');
        boton.textContent = 'Abrir';
        boton.addEventListener('click', () => conBotonCargando(boton, () => mostrarOrden(orden.id)));
        li.appendChild(texto);
        li.appendChild(boton);
        lista.appendChild(li);
    }
    if (abiertas.length === 0) {
        lista.innerHTML = '<p class="vacio">No hay órdenes para llevar abiertas.</p>';
    }
}

async function clickMesa(mesa, ordenes) {
    const error = document.getElementById('error-mesas');
    error.textContent = '';
    if (mesa.estado === 'LIBRE') {
        try {
            const orden = await apiPostAuth('/api/ordenes', { tipo: 'CONSUMO_LOCAL', mesaId: mesa.id });
            await mostrarOrden(orden.id);
        } catch (e) {
            error.textContent = e.message;
        }
        return;
    }
    const orden = ordenes.find((o) => o.mesaNumero === mesa.numero && (o.estado === 'ABIERTA' || o.estado === 'ENVIADA'));
    if (orden) {
        await mostrarOrden(orden.id);
    } else {
        error.textContent = 'No se encontró una orden abierta para esa mesa.';
    }
}

async function crearOrdenParaLlevar() {
    const error = document.getElementById('error-mesas');
    error.textContent = '';
    try {
        const orden = await apiPostAuth('/api/ordenes', { tipo: 'PARA_LLEVAR' });
        await mostrarOrden(orden.id);
    } catch (e) {
        error.textContent = e.message;
    }
}

async function mostrarOrden(id) {
    ordenActualId = id;
    pendiente = [];
    document.getElementById('orden-buscar').value = '';
    categoriaActiva = categorias.length ? categorias[0].id : categoriaActiva;
    renderTabsCategoriasOrden();
    renderGridPlatillosOrden();
    renderPendiente();
    document.getElementById('vista-mesas').classList.add('oculto');
    document.getElementById('vista-orden').classList.remove('oculto');
    document.getElementById('error-orden').textContent = '';
    document.getElementById('error-agregar').textContent = '';
    await refrescarOrden();
}

async function refrescarOrden() {
    const orden = await apiGet('/api/ordenes/' + ordenActualId);
    renderOrden(orden);
}

function renderOrden(orden) {
    const lugar = orden.mesaNumero != null ? 'Mesa ' + orden.mesaNumero : 'Para llevar';
    document.getElementById('titulo-orden').textContent = lugar + ' — ' + orden.estado;

    const lista = document.getElementById('lista-items');
    lista.innerHTML = '';
    for (const item of orden.items) {
        const li = document.createElement('li');
        li.className = 'fila-lista';
        const variante = item.varianteNombre ? ' (' + item.varianteNombre + ')' : '';
        const mods = item.modificadorNombres.length ? ' (' + item.modificadorNombres.join(', ') + ')' : '';
        li.innerHTML = '<span>' + item.cantidad + 'x ' + item.platilloNombre + variante + mods +
            '</span><span class="estado-pill">' + item.estado + '</span>';
        lista.appendChild(li);
    }
    if (orden.items.length === 0) {
        lista.innerHTML = '<p class="vacio">Sin platillos todavía.</p>';
    }

    const puedeAgregar = orden.estado === 'ABIERTA' || orden.estado === 'ENVIADA';
    document.getElementById('panel-agregar-platillos').classList.toggle('oculto', !puedeAgregar);
    document.getElementById('bloque-pendiente').classList.toggle('oculto', !puedeAgregar);
    document.getElementById('btn-enviar').classList.toggle('oculto', orden.estado !== 'ABIERTA');
    document.getElementById('btn-cerrar').classList.toggle('oculto', orden.estado !== 'ENVIADA');
    document.getElementById('btn-cancelar-orden').classList.toggle('oculto', orden.estado !== 'ABIERTA');
}

async function enviarOrden() {
    const error = document.getElementById('error-orden');
    error.textContent = '';
    try {
        await apiPostAuth('/api/ordenes/' + ordenActualId + '/enviar');
        await refrescarOrden();
    } catch (e) {
        error.textContent = e.message;
    }
}

async function cerrarCuenta() {
    const error = document.getElementById('error-orden');
    error.textContent = '';
    try {
        await apiPostAuth('/api/ordenes/' + ordenActualId + '/cerrar');
        await mostrarVistaMesas();
    } catch (e) {
        error.textContent = e.message;
    }
}

async function cancelarOrden() {
    if (!confirm('¿Cancelar esta orden? Se borrará junto con sus platillos y no se puede deshacer.')) {
        return;
    }
    const error = document.getElementById('error-orden');
    error.textContent = '';
    try {
        await apiDeleteAuth('/api/ordenes/' + ordenActualId);
        await mostrarVistaMesas();
    } catch (e) {
        error.textContent = e.message;
    }
}

iniciar();
