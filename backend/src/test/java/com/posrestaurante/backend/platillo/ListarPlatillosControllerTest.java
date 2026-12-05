package com.posrestaurante.backend.platillo;

import com.posrestaurante.backend.categoria.Categoria;
import com.posrestaurante.backend.categoria.CategoriaRepository;
import com.posrestaurante.backend.security.JwtService;
import com.posrestaurante.backend.testsupport.AbstractIntegrationTest;
import com.posrestaurante.backend.usuario.Estacion;
import com.posrestaurante.backend.usuario.Rol;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import java.math.BigDecimal;
import java.util.UUID;

import static org.hamcrest.Matchers.hasSize;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class ListarPlatillosControllerTest extends AbstractIntegrationTest {

    @Autowired
    PlatilloRepository platilloRepository;

    @Autowired
    CategoriaRepository categoriaRepository;

    @Autowired
    VarianteRepository varianteRepository;

    @Autowired
    JwtService jwtService;

    private String tokenFor(Rol rol) {
        return jwtService.generateToken(UUID.randomUUID(), "Alguien", rol);
    }

    @Test
    void anyAuthenticatedRoleCanListPlatillosIncludingInactive() throws Exception {
        Categoria categoria = new Categoria();
        categoria.setNombre("Entradas");
        categoriaRepository.save(categoria);

        Platillo activo = new Platillo();
        activo.setNombre("Tacos");
        activo.setPrecio(new BigDecimal("85.00"));
        activo.setCategoria(categoria);
        activo.setEstacion(Estacion.P2);
        activo.setActivo(true);
        platilloRepository.save(activo);

        Platillo inactivo = new Platillo();
        inactivo.setNombre("Descontinuado");
        inactivo.setPrecio(new BigDecimal("50.00"));
        inactivo.setCategoria(categoria);
        inactivo.setEstacion(Estacion.P1);
        inactivo.setActivo(false);
        platilloRepository.save(inactivo);

        mockMvc.perform(get("/api/platillos").header("Authorization", "Bearer " + tokenFor(Rol.MESERO)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[?(@.nombre == 'Tacos')]").exists())
                .andExpect(jsonPath("$[?(@.nombre == 'Descontinuado' && @.activo == false)]").exists());
    }

    @Test
    void eachPlatilloListsOnlyItsOwnVariantesInOrder() throws Exception {
        Categoria categoria = new Categoria();
        categoria.setNombre("Alitas prueba");
        categoriaRepository.save(categoria);

        Platillo alitas = conVariantes("Alitas de prueba", categoria);
        Platillo boneless = conVariantes("Boneless de prueba", categoria);
        unaVariante(alitas, "12 piezas", "160.00", 1);
        unaVariante(boneless, "Media orden", "80.00", 0);
        unaVariante(alitas, "6 piezas", "90.00", 0);

        mockMvc.perform(get("/api/platillos").header("Authorization", "Bearer " + tokenFor(Rol.MESERO)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[?(@.nombre == 'Alitas de prueba')].variantes[0].nombre").value("6 piezas"))
                .andExpect(jsonPath("$[?(@.nombre == 'Alitas de prueba')].variantes[1].nombre").value("12 piezas"))
                .andExpect(jsonPath("$[?(@.nombre == 'Alitas de prueba')].variantes[*]", hasSize(2)))
                .andExpect(jsonPath("$[?(@.nombre == 'Boneless de prueba')].variantes[*]", hasSize(1)));
    }

    private Platillo conVariantes(String nombre, Categoria categoria) {
        Platillo platillo = new Platillo();
        platillo.setNombre(nombre);
        platillo.setCategoria(categoria);
        platillo.setEstacion(Estacion.P2);
        platillo.setActivo(true);
        return platilloRepository.save(platillo);
    }

    private void unaVariante(Platillo platillo, String nombre, String precio, int ordenIndex) {
        Variante variante = new Variante();
        variante.setPlatillo(platillo);
        variante.setNombre(nombre);
        variante.setPrecio(new BigDecimal(precio));
        variante.setOrdenIndex(ordenIndex);
        varianteRepository.save(variante);
    }

    @Test
    void unauthenticatedCannotListPlatillos() throws Exception {
        mockMvc.perform(get("/api/platillos")).andExpect(status().isUnauthorized());
    }

}
