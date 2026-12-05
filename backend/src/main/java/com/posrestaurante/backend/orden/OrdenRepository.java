package com.posrestaurante.backend.orden;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.UUID;

public interface OrdenRepository extends JpaRepository<Orden, UUID> {

    List<Orden> findByEstado(EstadoOrden estado);

    List<Orden> findByEstadoIn(List<EstadoOrden> estados);

}
