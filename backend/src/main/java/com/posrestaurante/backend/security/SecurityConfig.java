package com.posrestaurante.backend.security;

import jakarta.servlet.http.HttpServletResponse;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;

@Configuration
public class SecurityConfig {

    @Bean
    SecurityFilterChain securityFilterChain(HttpSecurity http, JwtAuthenticationFilter jwtFilter) throws Exception {
        http.csrf(csrf -> csrf.disable())
                .sessionManagement(sm -> sm.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(auth -> auth
                        // "/error" debe ser permitAll: un ResponseStatusException (404/409/400/etc.) hace que el
                        // contenedor reenvie la peticion a /error como un segundo dispatch; si esa ruta exige
                        // autenticacion, SecurityConfig la bloquea con 401 y pisa el status code original. MockMvc
                        // no reproduce este segundo dispatch, asi que ninguna prueba de integracion lo detecta —
                        // solo aparece contra un servidor real.
                        .requestMatchers("/actuator/health", "/api/auth/login/**", "/api/auth/staff",
                                "/", "/*.html", "/css/**", "/js/**", "/img/**", "/error").permitAll()
                        .requestMatchers("/api/usuarios/**").hasRole("DUENO")
                        .requestMatchers(HttpMethod.GET, "/api/mesas/**").authenticated()
                        .requestMatchers("/api/mesas/**").hasRole("DUENO")
                        .requestMatchers(HttpMethod.GET, "/api/categorias/**", "/api/modificadores/**").authenticated()
                        .requestMatchers("/api/categorias/**", "/api/modificadores/**").hasRole("DUENO")
                        .requestMatchers(HttpMethod.GET, "/api/platillos/**").authenticated()
                        .requestMatchers("/api/platillos/**").hasRole("DUENO")
                        .requestMatchers(HttpMethod.GET, "/api/ordenes/**").authenticated()
                        .requestMatchers("/api/ordenes/items/**").hasRole("CHEF")
                        .requestMatchers("/api/ordenes/**").hasAnyRole("MESERO", "CAJERO")
                        .requestMatchers(HttpMethod.GET, "/api/tickets/propios").hasRole("CHEF")
                        .requestMatchers(HttpMethod.GET, "/api/tickets/**").authenticated()
                        .requestMatchers("/api/caja/**").hasRole("CAJERO")
                        .requestMatchers("/api/reportes/**").hasRole("DUENO")
                        .requestMatchers("/api/auth/password").hasRole("DUENO")
                        .anyRequest().authenticated())
                .exceptionHandling(e -> e.authenticationEntryPoint(
                        (req, res, ex) -> res.sendError(HttpServletResponse.SC_UNAUTHORIZED)))
                .addFilterBefore(jwtFilter, UsernamePasswordAuthenticationFilter.class);
        return http.build();
    }

}
