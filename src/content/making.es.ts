import type { Making } from './making.en';

/**
 * Spanish copy of the making-of page (Spain, informal "tú"): written, not translated. Decimal comma; four-digit figures without separator.
 * Same blocks, in the same order, as making.en.ts. Pictures that show the interface use the Spanish captures (`-es`).
 */
export const makingEs: Making = {
  path: '/es/como-esta-hecho/', home: '/es/',
  title: 'Cómo está hecho — Villa Meridiana',
  description: 'Cómo está hecha Villa Meridiana: una casa que se visita del primer sol a la última lámpara, en el navegador. Un sol en directo, tres mapas horneados y nada dibujado a mano.',
  eyebrow: 'Villa Meridiana · Cómo está hecho',
  h1: 'Cómo se vende un día.',
  sub: 'Una casa, un sol y nada dibujado a mano.',
  nav: { home: 'Villa Meridiana, volver a la casa', lang: 'Idioma', see: 'Ver la casa' },
  film: {
    src: 'film-es', poster: 'poster-es', label: 'La película del sitio, 37 segundos, sin sonido',
    cap: '37 segundos, grabados en tiempo real del propio sitio. Sin sonido y sin granja de render: esto es lo que dibuja el navegador.',
  },
  facts: [
    { label: 'Modelo', value: '1,8 M', note: 'de triángulos, una casa' },
    { label: 'Luz', value: '3 + 1', note: 'mapas horneados y un sol en directo' },
    { label: 'Plano', value: '79', note: 'instantes de sol, trazados con rayos' },
    { label: 'Acabados', value: '9', note: 'ninguno horneado dos veces' },
    { label: 'Peso', value: '5,6 MB', note: 'en un móvil · 11,6 MB en un ordenador' },
  ],
  chapters: [
    {
      hour: '06:40', label: 'La idea',
      blocks: [
        { h2: 'Las webs de casas venden metros cuadrados. Nadie vive en un metro cuadrado.' },
        { lead: 'Se vive en la luz. Así que aquí se vende eso: un día, del primer sol a la última lámpara. La casa va incluida.' },
        { p: 'Villa Meridiana es un paseo guiado por una casa, un día entero metido en un scroll. Cada parada es una hora: las 07:12 en la puerta, las 13:00 en la piscina, las 22:30 en el dormitorio. Y la hora es el único mando que importa. Al pie de la pantalla hay un reloj de sol. Coges el sol con la mano y la casa entera cambia de luz, estés donde estés.' },
        { p: 'Es un proyecto conceptual, hecho para enseñar a promotoras y agencias cómo se vende una casa antes de poner el primer ladrillo.' },
        { fig: { src: 'hero-es', alt: 'La portada: un sol enorme sale detrás de una maqueta blanca de la villa, con la frase «Se vende un día. La casa va incluida».', cap: 'La portada. La casa empieza siendo una maqueta de arcilla al amanecer y va cogiendo sus materiales mientras bajas hacia ella.' } },
      ],
    },
    {
      hour: '13:00', label: 'Tres cosas que solo se hacen aquí',
      blocks: [
        { h2: 'El sol es un botón.' },
        { p: 'El reloj de sol es la navegación, el reloj y el interruptor, en un solo gesto. Y contesta a lo que pregunta de verdad quien compra: la banda ámbar de su horizonte son las horas de sol directo de la estancia en la que estás. Medidas, no prometidas.' },
        {
          pair: [
            { src: 'sun-a-es', alt: 'La piscina a las 14:56: cielo azul, sombras duras, agua turquesa.' },
            { src: 'sun-b-es', alt: 'La misma vista a las 20:11: atardecer rosa, las lámparas encendiéndose, la piscina iluminada.' },
          ],
          cap: 'El mismo sitio, el mismo punto del scroll. Las 14:56 y las 20:11. Cualquier minuto de en medio también existe.',
        },
        { h3: 'Un plano que se dibuja solo. Y no miente.' },
        { p: 'Entre dos paradas aparece un plano en la esquina, con el camino que queda en puntos y la sombra de la casa a la hora que marca el reloj. Lo abres y cada estancia dice cuántas horas de sol tiene.' },
        { p: 'No lo ha dibujado nadie. El plano es un corte de la escena 3D a 1,30 m, y las sombras son **79 instantes del día trazados con rayos contra la misma geometría que estás viendo**: un rayo por cada 5 cm de suelo; el vidrio deja pasar la luz y las hojas, la mitad.' },
        { say: '«Lo han calculado las sombras de la casa, no un comercial.»' },
        { fig: { src: 'plan-es', alt: 'El plano abierto en la terraza: la casa en líneas blancas, la sombra de un árbol sobre la piscina a las 16:30 y «10 h 20 de sol».', cap: 'El plano a las 16:30, llevado hasta ahí con el sol. Las barras de la derecha son las horas de sol directo de cada estancia.' } },
        { h3: 'Los acabados los pinta la luz.' },
        { p: 'Madera, piedra y suelo tienen tres acabados cada uno. No se eligen en un menú: el acabado nuevo llega por el lado del sol, como una lámina de luz que barre el suelo y baja por las paredes que le dan la cara. De noche se abre en círculo desde la baliza más cercana del jardín.' },
        { p: 'Luego el botón ofrece lo que toca: **verla pasar el día.** La madera quemada a las 07:12 y a las 21:40, con el mismo clic.' },
        { fig: { src: 'char-es', alt: 'La fachada a las 07:12, con las lamas de madera mitad naturales, mitad quemadas: el cambio las cruza desde la izquierda.', cap: 'A medio gesto: la madera de la fachada quemándose desde el lado por donde entra el sol. Un segundo, más o menos.' } },
        { fig: { src: 'walnut-es', alt: 'La cocina a las 10:30: el suelo de roble pasando a nogal a lo largo de una línea de luz.', cap: 'El suelo de la cocina, de roble a nogal. La línea es la luz que entra por el ventanal.' } },
        { p: 'La primera vez que aparece el botón, la casa hace el gesto una vez ella sola: la luz trae el acabado siguiente hasta medio camino y se lo lleva. No cambia nada. Ya has visto lo que hace el botón antes de tener que adivinarlo.' },
      ],
    },
    {
      hour: '17:45', label: 'Qué es verdad',
      blocks: [
        { h2: 'Aquí solo hay dos cosas inventadas.' },
        { lead: 'El nombre y el precio. Lo demás está medido.' },
        { p: 'Los metros salen del modelo: la parcela, de sus vallas; la isla, de su encimera; la piscina, de su agua. Las horas de sol salen de sus propias sombras. El amanecer y la puesta, del sol del sitio. Cuando una cifra del texto no cuadraba con el modelo, **cambió el texto, no el modelo.**' },
        {
          table: {
            caption: 'Lo que corrigió la cinta métrica', head: ['Cifra', 'Habíamos escrito', 'Medido', 'De dónde sale'],
            rows: [
              ['Parcela', '2400 m²', '2900 m²', 'las vallas: 50,6 × 57,3 m'],
              ['Superficie', '540 m²', '479 m²', 'las dos plantas: 288,4 + 190,2 m²'],
              ['Terraza', '120 m²', '95 m²', 'su suelo: 94,5 m²'],
              ['Zonas de luz', '12', '16', '67 lámparas, contadas'],
              ['Fondo de la piscina', '1,5 m', '2 m', 'su agua: de 1,8 a 2,2 m'],
            ],
          },
        },
        { p: 'El colofón del final de la visita lo dice en una línea. Una casa que no existe, por lo menos, que no mienta.' },
      ],
    },
    {
      hour: '19:20', label: 'Cómo funciona la luz',
      blocks: [
        { h2: 'El horneado conoce la luz. No el color.' },
        { p: 'La casa es un modelo de 1,8 millones de triángulos, rehecho en Blender. Su arquitectura lleva un segundo juego de UV y dos lightmaps 4K horneados en Cycles, el cielo y las lámparas, guardados como **irradiancia sin color**: la luz que llega a una superficie, no la superficie.' },
        { sum: [['píxel', '= material × ('], ['mapa del cielo', '× el cielo, ahora'], ['+ mapa de lámparas', '× las lámparas, ahora'], ['+ mapa de rebote', '× el sol, ahora'], ['+ sol en directo', '× su sombra )']] },
        { fig: { src: 'lm-sky', alt: 'Una franja del lightmap del cielo: manchas grises de paredes, suelos y escaleras desplegadas una junto a otra, con sombras suaves y sin color.', cap: 'Una franja del lightmap del cielo. Cada mancha es una pared o un suelo. Gris a propósito: el color se pone en el navegador.' } },
        { p: 'De esa decisión salen dos cosas.' },
        {
          list: [
            '**Existe cualquier hora.** No son ocho renders: el sol es una luz de verdad con una sombra de verdad y se mueve sin saltos. Su rebote es un tercer mapa horneado, cuatro posiciones del sol mezcladas según la hora.',
            '**Los materiales cambian sin volver a hornear nada.** Una textura nueva recibe exactamente la luz que recibía la anterior. Nueve acabados cuestan medio mega de imágenes, no una granja de render.',
          ],
        },
        { p: 'Los acabados son un parche en tres shaders: un segundo juego de texturas y un frente, que es un plano a lo largo de la luz o una esfera desde una lámpara. Por dónde pasa el frente se decide con lo que hay en pantalla: unos miles de puntos de la superficie, pesados por cuánto ocupa cada uno en la imagen. El barrido ocurre donde miras, no detrás de la isla de la cocina. El shader se compila tras el cargador, con todo lo demás. Al hacer clic no se compila nada.' },
        { fig: { src: 'night-es', alt: 'La villa de noche vista desde arriba: estancias encendidas, la piscina azul y las balizas del jardín.', cap: 'Las 21:40. Dieciséis zonas de luz, un solo mapa horneado. El sol libra.' } },
      ],
    },
    {
      hour: '21:40', label: 'La película',
      blocks: [
        { h2: 'El scroll no mueve la cámara. Se lo pide.' },
        { p: 'La posición que ves sigue al scroll como un muelle con amortiguación crítica, y cámara, luz y textos leen ese único valor. Nada salta y nada se descuadra.' },
        { p: 'El camino se rehízo tres veces para quitarle todos los giros en U. Cada umbral se cruza por el centro de la puerta, con el objetivo ya puesto en lo que hay detrás. Las puertas se abren al llegar. Las hojas se apartan del objetivo. Con una línea lenta, la película espera ante la puerta hasta que llegan los muebles: nunca entras en una habitación vacía.' },
      ],
    },
    {
      hour: '22:30', label: 'En un móvil',
      blocks: [
        { h2: 'Hecha para ir en un bolsillo.' },
        {
          phones: [
            { src: 'phone-0-es', alt: 'La parada de la piscina en un móvil: el texto en el centro, el reloj de sol y cuatro botones redondos al pie.' },
            { src: 'phone-1-es', alt: 'La parada de la terraza en un móvil.' },
            { src: 'phone-2-es', alt: 'La parada de la noche en un móvil.' },
          ],
          cap: 'El perfil de móvil: sin cadena de posprocesado, con el tono dentro del material y mapas de 1K. El mismo sol.',
        },
        {
          list: [
            '**La calidad la decide la GPU medida, no el nombre del aparato.** Una prueba de medio segundo elige uno de tres niveles. Los equipos flojos esperan un poco más bajo el cargador y luego van fluidos; si los fotogramas se alargan, un regulador quita los efectos más caros de uno en uno y los devuelve tras un rato tranquilo.',
            '**Primer pintado en menos de un segundo.** El titular es HTML puro. Medido sobre la versión de producción: un ordenador abre la visita en 6,2 s con 50 Mbps y en 9,5 s con 4 Mbps; un móvil medio emulado, en 7,3 s con 10 Mbps. Las estancias siguen llegando por detrás del paseo.',
            '**Geometría con Meshopt e imágenes en AVIF**, que pasan a BC7 o ASTC en la GPU según llegan, unos milisegundos por fotograma. Un fichero de Blender de 292 MB acaba en 5,6 MB en un móvil.',
            '**Cada cosa nueva se mide antes de darla por buena:** tiempos de fotograma en un móvil emulado (procesador cuatro veces más lento) y en un ordenador a 2560 × 1300. El gesto de los acabados: ningún fotograma por encima de 25 ms en ningún perfil.',
            '**Accesible desde el principio.** Botones de verdad y un deslizador de verdad, el sol se mueve con las flechas, se respeta el movimiento reducido, el contraste se comprueba contra la imagen 3D real que hay detrás de cada línea y la maqueta se revisa en 16 tamaños, de 320 px a 4K. Sin WebGL, la misma historia en fotos.',
          ],
        },
        { p: 'Sin framework: Vite, TypeScript, Three.js, GSAP con ScrollTrigger, Lenis y postprocessing. Una página por idioma, inglés y español.' },
      ],
    },
  ],
  end: { title: 'Esto era cómo está hecha. El día está en la puerta de al lado.', go: 'Entrar en la casa', by: 'Concepto, diseño y desarrollo: {author}.' },
};
