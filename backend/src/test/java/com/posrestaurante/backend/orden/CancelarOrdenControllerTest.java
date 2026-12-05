package com.posrestaurante.backend.orden;

import com.posrestaurante.backend.categoria.Categoria;
import com.posrestaurante.backend.categoria.CategoriaRepository;
import com.posrestaurante.backend.mesa.EstadoMesa;
import com.posrestaurante.backend.mesa.Mesa;
import com.posrestaurante.backend.mesa.MesaRepository;
import com.posrestaurante.backend.modificador.Modificador;
import com.posrestaurante.backend.modificador.ModificadorRepository;
import com.posrestaurante.backend.platillo.Platillo;
import com.posrestaurante.backend.platillo.PlatilloRepository;
import com.posrestaurante.backend.security.JwtService;
import com.posrestaurante.backend.testsupport.AbstractIntegrationTest;
import com.posrestaurante.backend.testsupport.TestUsuarios;
import com.posrestaurante.backend.usuario.Estacion;
import com.posrestaurante.backend.usuario.Rol;
import com.posrestaurante.backend.usuario.Usuario;
import com.posrestaurante.backend.usuario.UsuarioRepository;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class CancelarOrdenControllerTest extends AbstractIntegrationTest {

    @Autowired
    OrdenRepository ordenRepository;

    @Autowired
    OrdenItemRepository ordenItemRepository;

    @Autowired
    MesaRepository mesaRepository;

    @Autowired
    PlatilloRepository platilloRepository;

    @Autowired
    CategoriaRepository categoriaRepository;

    @Autowired
    ModificadorRepository modificadorRepository;

    @Autowired
    UsuarioRepository usuarioRepository;

    @Autowired
    JwtService jwtService;

    @Autowired
    EntityManager entityManager;

    private String tokenFor(Rol rol) {
        return jwtService.generateToken(UUID.randomUUID(), "Alguien", rol);
    }

    private Orden unaOrden(EstadoOrden estado, Mesa mesa) {
        Usuario mesero = TestUsuarios.staff("Luis", Rol.MESERO, "hash", true);
        usuarioRepository.save(mesero);
        Orden orden = new Orden();
        orden.setMesero(mesero);
        orden.setMesa(mesa);
        orden.setTipo(mesa == null ? TipoOrden.PARA_LLEVAR : TipoOrden.CONSUMO_LOCAL);
        orden.setEstado(estado);
        orden.setFechaApertura(Instant.now());
        return ordenRepository.save(orden);
    }

    private OrdenItem unItemConModificador(Orden orden) {
        Categoria categoria = new Categoria();
        categoria.setNombre("Alitas");
        categoriaRepository.save(categoria);
        Modificador modificador = new Modificador();
        modificador.setNombre("Salsa BBQ");
        modificadorRepository.save(modificador);
        Platillo platillo = new Platillo();
        platillo.setNombre("Alitas");
        platillo.setPrecio(new BigDecimal("90.00"));
        platillo.setCategoria(categoria);
        platillo.setEstacion(Estacion.P2);
        platillo.setModificadores(new HashSet<>(Set.of(modificador)));
        platillo.setActivo(true);
        platilloRepository.save(platillo);

        OrdenItem item = new OrdenItem();
        item.setOrden(orden);
        item.setPlatillo(platillo);
        item.setCantidad(2);
        item.setPrecioUnitario(platillo.getPrecio());
        item.setEstado(EstadoOrdenItem.PENDIENTE);
        item.setModificadores(new HashSet<>(Set.of(modificador)));
        return ordenItemRepository.save(item);
    }

    @Test
    void cancelingOpenOrderDeletesItWithItsItems() throws Exception {
        Orden orden = unaOrden(EstadoOrden.ABIERTA, null);
        OrdenItem item = unItemConModificador(orden);

        mockMvc.perform(delete("/api/ordenes/" + orden.getId())
                        .header("Authorization", "Bearer " + tokenFor(Rol.MESERO)))
                .andExpect(status().isNoContent());
        entityManager.flush();
        entityManager.clear();

        assertThat(ordenRepository.findById(orden.getId())).isEmpty();
        assertThat(ordenItemRepository.findById(item.getId())).isEmpty();
    }

    @Test
    void cancelingOpenTableOrderFreesTheMesa() throws Exception {
        Mesa mesa = new Mesa();
        mesa.setNumero(7);
        mesa.setEstado(EstadoMesa.OCUPADA);
        mesaRepository.save(mesa);
        Orden orden = unaOrden(EstadoOrden.ABIERTA, mesa);

        mockMvc.perform(delete("/api/ordenes/" + orden.getId())
                        .header("Authorization", "Bearer " + tokenFor(Rol.MESERO)))
                .andExpect(status().isNoContent());

        assertThat(mesaRepository.findById(mesa.getId())).get()
                .extracting(Mesa::getEstado).isEqualTo(EstadoMesa.LIBRE);
    }

    @Test
    void cancelingOrderAlreadySentToCocinaFails() throws Exception {
        Orden orden = unaOrden(EstadoOrden.ENVIADA, null);

        mockMvc.perform(delete("/api/ordenes/" + orden.getId())
                        .header("Authorization", "Bearer " + tokenFor(Rol.MESERO)))
                .andExpect(status().isConflict());

        assertThat(ordenRepository.findById(orden.getId())).isPresent();
    }

    @Test
    void unknownOrdenIdReturns404() throws Exception {
        mockMvc.perform(delete("/api/ordenes/" + UUID.randomUUID())
                        .header("Authorization", "Bearer " + tokenFor(Rol.MESERO)))
                .andExpect(status().isNotFound());
    }

    @Test
    void chefCannotCancelOrders() throws Exception {
        Orden orden = unaOrden(EstadoOrden.ABIERTA, null);

        mockMvc.perform(delete("/api/ordenes/" + orden.getId())
                        .header("Authorization", "Bearer " + tokenFor(Rol.CHEF)))
                .andExpect(status().isForbidden());
    }

}
