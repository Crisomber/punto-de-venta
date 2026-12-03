package com.posrestaurante.backend.platillo.dto;

import com.posrestaurante.backend.usuario.Estacion;

import java.math.BigDecimal;
import java.util.List;
import java.util.Set;
import java.util.UUID;

public record PlatilloResponse(UUID id, String nombre, String descripcion, String imagenUrl, BigDecimal precio,
                                UUID categoriaId, String categoriaNombre, Estacion estacion,
                                Set<UUID> modificadorIds, boolean activo, List<VarianteResponse> variantes) {
}
