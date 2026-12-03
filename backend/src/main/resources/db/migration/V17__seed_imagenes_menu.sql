-- Fotos de referencia para el menu, servidas localmente desde
-- /img/platillos (licencia libre, ver CREDITS.md en esa carpeta).
-- Se asigna una foto por categoria y, donde el platillo es visualmente muy
-- distinto al resto de su categoria (ej. papas, nachos, hot-dogs), una foto
-- especifica. El dueno puede reemplazar cualquier imagen desde su panel.

UPDATE platillo SET imagen_url = '/img/platillos/alitas.jpg'
WHERE categoria_id = (SELECT id FROM categoria WHERE nombre = 'Alitas');

UPDATE platillo SET imagen_url = '/img/platillos/boneless.jpg'
WHERE categoria_id = (SELECT id FROM categoria WHERE nombre = 'Boneless');

UPDATE platillo SET imagen_url = '/img/platillos/hamburguesas.jpg'
WHERE categoria_id = (SELECT id FROM categoria WHERE nombre = 'Hamburguesas');

UPDATE platillo SET imagen_url = '/img/platillos/pizzas.jpg'
WHERE categoria_id = (SELECT id FROM categoria WHERE nombre = 'Pizzas');

UPDATE platillo SET imagen_url = '/img/platillos/tacos.jpg'
WHERE categoria_id = (SELECT id FROM categoria WHERE nombre = 'Tacos');

UPDATE platillo SET imagen_url = '/img/platillos/platillos.jpg'
WHERE categoria_id = (SELECT id FROM categoria WHERE nombre = 'Platillos');

UPDATE platillo SET imagen_url = '/img/platillos/alambres.jpg'
WHERE categoria_id = (SELECT id FROM categoria WHERE nombre = 'Alambres');

UPDATE platillo SET imagen_url = '/img/platillos/tortas.jpg'
WHERE categoria_id = (SELECT id FROM categoria WHERE nombre = 'Tortas');

UPDATE platillo SET imagen_url = '/img/platillos/compartir.jpg'
WHERE categoria_id = (SELECT id FROM categoria WHERE nombre = 'Pá compartir');

UPDATE platillo SET imagen_url = '/img/platillos/gringas.jpg'
WHERE categoria_id = (SELECT id FROM categoria WHERE nombre = 'Gringas');

-- Hotdogs y mas: foto por defecto de hot-dog, con overrides para los
-- platillos de la misma categoria que son visualmente muy distintos.
UPDATE platillo SET imagen_url = '/img/platillos/hotdog.jpg'
WHERE categoria_id = (SELECT id FROM categoria WHERE nombre = 'Hotdogs y más');

UPDATE platillo SET imagen_url = '/img/platillos/papas.jpg'
WHERE nombre IN ('Papas a la Francesa', 'Papas c/ Queso', 'Papas en Gajos');

UPDATE platillo SET imagen_url = '/img/platillos/aros.jpg'
WHERE nombre = 'Aros de Cebolla';

UPDATE platillo SET imagen_url = '/img/platillos/club.jpg'
WHERE nombre = 'Club Sandwich';

UPDATE platillo SET imagen_url = '/img/platillos/dedos.jpg'
WHERE nombre = 'Dedos de Queso';

UPDATE platillo SET imagen_url = '/img/platillos/nachos.jpg'
WHERE nombre IN ('Nachos Sencillo', 'Nachos c/ Longaniza', 'Nachos c/ Cecina', 'Nachos Mixtos');

-- Combos: se reutiliza la foto del platillo principal que incluyen.
UPDATE platillo SET imagen_url = '/img/platillos/alitas.jpg'
WHERE nombre IN ('Combo Pareja', 'Combo Individual');

UPDATE platillo SET imagen_url = '/img/platillos/hotdog.jpg'
WHERE nombre = 'Combo Jocho';

UPDATE platillo SET imagen_url = '/img/platillos/tacos.jpg'
WHERE nombre = 'Combo Pastor';

UPDATE platillo SET imagen_url = '/img/platillos/hamburguesas.jpg'
WHERE nombre = 'Combo Bear';
