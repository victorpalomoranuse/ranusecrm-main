// Piezas «Estilo Ranuse»: lo que se repite en las fotos de referencia de Víctor (muros curvos, arcos con luz, techos, plantas grandes, mostradores…).
// Medidas en metros dentro de cada constructor: x a lo ancho, y hacia arriba desde 0, z hacia el frente (la pared queda en -d/2).
import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { matAcabado, uvMetros, ACABADOS } from './acabadosRanuse3d.js';
import { fusionaSegura } from '../utils/fusionSegura.js';
import { LOGO_RANUSE } from './logoRanuse.js';
import { FRASE_RANUSE } from './fraseRanuse.js';

const LUZ = '#ffcf8f';
const N = (k, n, def, min, max, st = 1) => ({ k, n, def, min, max, st });
const LED = { k: 'led', n: 'Luz escondida', def: true, si: true };
const FRASE = [{ k: 'txt', n: 'Palabra grande', def: 'DISCIPLINA', texto: 30, frase: true }, { k: 'txt2', n: 'Resto de la frase', def: 'ES CUMPLIRTE|AUNQUE NADIE TE MIRE.', texto: 90, frase: true }];
const G = { arq: 'Muros, arcos y celosías', techo: 'Techos', marca: 'Marca en la pared', luz: 'Espejos y lámparas', mob: 'Mobiliario', verde: 'Plantas y jardín', agua: 'Agua', deco: 'Decoración' };
export const GRUPOS_RANUSE = Object.values(G);

// n: nombre · g: grupo · m: ancho, fondo y alto (cm) · c/c2: colores · a: acabado · z: altura de colocación (cm, o 'techo') · op: ajustes · como: cómo se ejecuta
export const PIEZAS_RANUSE = {
  muro_curvo: { n: 'Muro con canto curvo y luz', g: G.arq, m: [300, 60, 260], c: '#cbbba4', a: 'microcemento', op: [N('radio', 'Radio del canto (cm)', 30, 0, 150), LED], como: 'Tabique de placa curvable sobre perfilería. Deja 3 cm de rehundido abajo y arriba para la tira. Lo hacen el pladurista y el aplicador de microcemento. Pide el radio redondo (30, 40 o 50 cm).' },
  muro_ondulado: { n: 'Muro ondulado', g: G.arq, m: [420, 90, 260], c: '#bfa88d', a: 'mortero', op: [N('ondas', 'Ondas', 1, 1, 5), N('grosor', 'Grosor (cm)', 15, 8, 40), LED], como: 'Doble placa curvable de 6 mm sobre canal flexible. Marca la curva en el suelo con plantilla antes de montar. Más fácil: curvas de radio mayor de 60 cm.' },
  volumen_flotante: { n: 'Volumen que parece flotar', g: G.arq, m: [240, 60, 240], c: '#33343a', a: 'nogal', op: [N('radio', 'Radio de las esquinas (cm)', 3, 0, 60), LED], como: 'Mueble o cajón de obra con zócalo retranqueado 6–8 cm y perfil LED detrás. Lo hace el carpintero. Ojo: deja un registro para la fuente de alimentación.' },
  columna_redonda: { n: 'Columna con luz al pie', g: G.arq, m: [60, 60, 280], c: '#e8dfd0', a: 'microcemento', op: [LED], como: 'Forro de placa curvable o media caña alrededor del pilar. Zócalo retranqueado 3 cm con perfil LED flexible e IP65 si se friega el suelo.' },
  arcada_banco: { n: 'Arcos en fila con banco', g: G.arq, m: [480, 60, 260], c: '#cbbba4', c2: '#e4dccf', a: 'microcemento', op: [N('n', 'Número de arcos', 3, 1, 10), { k: 'banco', n: 'Banco corrido', def: true, si: true }, LED], como: 'Trasdosado de 12–15 cm con arcos de placa cortada y canto curvable. El banco lo hace el carpintero y la espuma, el tapicero. La luz va escondida tras el respaldo.' },
  hornacina_luz: { n: 'Hornacina con baldas y luz', g: G.arq, m: [120, 35, 240], c: '#cbbba4', c2: '#6b4630', a: 'microcemento', op: [{ k: 'forma', n: 'Forma', def: 'arco', ops: [['arco', 'Arco'], ['recta', 'Recta']] }, N('baldas', 'Baldas', 3, 0, 8), LED], como: 'Hueco dentro del trasdosado, no un mueble añadido. Refuerza con tablero donde apoyan las baldas. Perfil LED fresado bajo cada una.' },
  arco_luz: { n: 'Forma con luz detrás', g: G.arq, m: [260, 6, 230], c: '#cbbba4', a: 'microcemento', op: [{ k: 'forma', n: 'Forma', def: 'arco', ops: [['arco', 'Arco'], ['semicirculo', 'Semicírculo'], ['circulo', 'Círculo u óvalo']] }, LED], como: 'Tablero cortado por CNC, separado 4–5 cm de la pared con rastreles y tira LED por detrás. Se remata igual que la pared.' },
  celosia_ladrillo: { n: 'Celosía de ladrillo girado', g: G.arq, m: [300, 14, 260], c: '#a5563a', op: [N('giro', 'Giro del ladrillo (°)', 38, 0, 60), LED], como: 'Ladrillo macizo con varilla en las llagas. La hace un albañil con plantilla de giro. Necesita anclaje a techo o laterales. Más fácil: plaqueta girada sobre panel.' },
  celosia_ceramica: { n: 'Celosía de piezas huecas', g: G.arq, m: [240, 12, 240], c: '#5a1f2a', op: [N('pieza', 'Tamaño de pieza (cm)', 20, 10, 60), { k: 'forma', n: 'Hueco', def: 'circulo', ops: [['circulo', 'Círculo'], ['rombo', 'Rombo'], ['cuadrado', 'Cuadrado']] }, LED], como: 'Pieza cerámica o de hormigón de catálogo, con mortero y varilla. Ajusta el ancho a un número entero de piezas para no cortar.' },
  malla_pared: { n: 'Malla de barras para colgar', g: G.arq, m: [240, 8, 210], c: '#8a4b33', op: [N('paso', 'Separación de barras (cm)', 20, 8, 60)], como: 'Varilla o tubo de 12–16 mm soldado y lacado al horno. Lo hace un cerrajero. Fíjala a refuerzo de tablero o a obra si va a colgar peso.' },
  costillas_luz: { n: 'Costillas de pared a techo con luz', g: G.arq, m: [400, 120, 280], c: '#33343a', op: [N('n', 'Número de costillas', 7, 2, 24), N('radio', 'Radio de la curva (cm)', 60, 10, 200), LED], como: 'Costillas de MDF cortadas por CNC en dos tramos y unidas en la curva. Tira LED en el canto trasero. Repártelas a distancias iguales.' },
  esquina_curva: { n: 'Esquina interior en curva', g: G.arq, m: [80, 80, 280], c: '#cbbba4', a: 'microcemento', op: [], como: 'Placa curvable de 6 mm, doble, sobre canal flexible, unida a las dos paredes. Radio redondo: 60, 80 o 100 cm. Lo hace el pladurista. Las dos medidas de planta son el radio. Gírala de 90 en 90 grados para cada esquina.' },
  hornacinas_rejilla: { n: 'Pared de hornacinas en arco', g: G.arq, m: [360, 32, 250], c: '#e0cfb8', a: 'microcemento', op: [N('n', 'Hornacinas por fila', 6, 1, 14), N('filas', 'Filas', 3, 1, 6), LED], como: 'Trasdosado de 30 cm con cajones de placa y frente cortado con plantilla. Tira LED vertical en un lateral de cada hueco. Lleva mucha mano de obra: menos huecos y más grandes sale mejor.' },
  panel_circulos: { n: 'Panel de círculos con luz', g: G.arq, m: [360, 10, 240], c: '#8f8a82', c2: '#a8825f', a: 'hormigon', op: [N('paso', 'Tamaño del módulo (cm)', 60, 25, 120), N('hueco', 'Diámetro del círculo (%)', 66, 20, 90), LED], como: 'Tablero de 60 × 60 con círculo cortado por CNC y fondo de madera a 6 cm. Tira LED horizontal escondida sobre cada fila. Ajusta el ancho a módulos enteros.' },
  mampara_estriada: { n: 'Mampara de vidrio estriado', g: G.arq, m: [300, 6, 250], c: '#17171a', c2: '#dfe5e2', op: [N('hoja', 'Ancho de cada vidrio (cm)', 100, 40, 200), N('estria', 'Ancho de la estría (cm)', 2, 1, 6, 0.5)], como: 'Vidrio estriado templado o laminado con perfil de aluminio negro. Lo monta un cristalero. El nombre va encima en vinilo mate negro o en letra corpórea de 5 mm.' },
  caja_cristal: { n: 'Sala de cristal con perfil negro', g: G.arq, m: [400, 300, 250], c: '#17171a', op: [N('hoja', 'Ancho de cada vidrio (cm)', 100, 50, 200), { k: 'techo', n: 'Marco de techo', def: true, si: true }], como: 'Vidrio laminado de seguridad con perfil de aluminio negro. Lo monta un cristalero. Pide vidrio 6+6 y vinilo a la altura de los ojos.' },

  techo_lamas: { n: 'Techo de lamas con luz perimetral', g: G.techo, m: [400, 300, 12], c: '#6b4630', a: 'nogal', z: 'techo', op: [N('paso', 'Separación de lamas (cm)', 8, 4, 30), LED], como: 'Lamas de MDF rechapado o aluminio imitación madera sobre rastrel negro. Pide clase de reacción al fuego si es un local. Deja registro para máquinas.' },
  techo_rejilla: { n: 'Techo de rejilla', g: G.techo, m: [400, 300, 10], c: '#3a2c22', z: 'techo', op: [N('paso', 'Hueco de la rejilla (cm)', 15, 5, 60)], como: 'Rejilla de aluminio o madera de catálogo, colgada con varilla. Lo de encima se pinta de negro mate. Deja pasar los conductos y es registrable.' },
  techo_vigas: { n: 'Vigas con luz', g: G.techo, m: [400, 300, 18], c: '#6b4630', a: 'nogal', z: 'techo', op: [N('n', 'Número de vigas', 6, 2, 20), LED], como: 'Vigas huecas de tablero rechapado, atornilladas a rastrel. Pesan poco y la tira LED va en el canto superior.' },
  techo_bovedas: { n: 'Bóvedas con luz', g: G.techo, m: [480, 400, 60], c: '#a5563a', c2: '#17171a', a: 'ladrillo', z: 'techo', op: [N('n', 'Número de bóvedas', 3, 1, 8), LED], como: 'Placa curvable con plaqueta de ladrillo de 1–2 cm. Comprueba el peso con el instalador del techo. Necesita unos 50 cm de altura libre.' },
  techo_ondulado: { n: 'Techo bajado de borde ondulado', g: G.techo, m: [500, 260, 12], c: '#e8dfd0', z: 'techo', op: [N('ondas', 'Ondas', 1, 1, 5), LED], como: 'Falso techo de placa con frente de placa curvable de 6 mm y foseado de 10 cm. Lo hace el pladurista con plantilla en el suelo.' },
  plafon_luz: { n: 'Lucernario de luz', g: G.techo, m: [240, 90, 8], c: '#17171a', z: 'techo', op: [], como: 'Tela tensada retroiluminada con marco de aluminio. La instala una empresa de techo tensado. Pide LED regulable y de 3000–4000 K.' },
  marco_luz: { n: 'Marco de luz colgado', g: G.techo, m: [240, 180, 6], c: '#17171a', z: 'techo', op: [N('radio', 'Radio de las esquinas (cm)', 0, 0, 200)], como: 'Perfil de aluminio con difusor, colgado con cable de acero. Úsalo sobre un rack o una zona concreta, no por todo el techo.' },

  pared_numero: { n: 'Pared con número gigante', g: G.marca, m: [300, 10, 260], c: '#17171a', c2: '#f1ede4', op: [{ k: 'txt', n: 'Número o palabra grande', def: '01', texto: 12 }, { k: 'txt2', n: 'Palabra pequeña', def: 'studio', texto: 24 }], como: 'Pintura mate y vinilo de corte o plantilla. Es lo más barato y fácil de cambiar. Pide el vinilo en mate para que no brille.' },
  relieve_logo: { n: 'Logo gigante en relieve', g: G.marca, m: [500, 4, 300], c: '#b9a58c', a: 'microcemento', op: [N('escala', 'Tamaño del logo (%)', 170, 40, 500), N('dx', 'Mover a los lados (cm)', 60, -500, 500), N('dy', 'Mover en altura (cm)', 40, -500, 500)], como: 'PVC espumado o poliuretano denso cortado por CNC, pegado y atornillado. Malla en juntas y el mismo microcemento. Canto redondeado de 5 mm. Pide una muestra de 50 × 50 cm.' },
  letras_vaciadas: { n: 'Nombre o frase vaciada en la pared', g: G.marca, m: [400, 6, 280], c: '#cbbba4', c2: '#b5694a', a: 'mortero', op: [{ k: 'txt', n: 'Texto', def: 'RANUSE', texto: 80, letra: true }, N('alto', 'Alto del conjunto (cm)', 70, 5, 400), N('dx', 'Mover a los lados (cm)', 0, -500, 500), N('dy', 'Mover en altura (cm)', 20, -300, 300), LED], como: 'Trasdosado de 5–6 cm: tablero cortado por CNC con las letras, y detrás el fondo del color elegido. Se remata con el mismo mortero. Los huecos de la O o la A van pegados al fondo. Trazo mínimo: 3 cm. La barra | cambia de línea.' },
  frase_dos: { n: 'Frase: palabra grande y resto al lado', g: G.marca, m: [360, 2, 44], c: '#4c3021', z: 290, op: [...FRASE, { k: 'disp', n: 'Colocación', def: 'lado', ops: [['lado', 'Al lado, cuadrada'], ['pila', 'Debajo, mismo ancho'], ['linea', 'Todo en una línea']] }], como: 'Letras de PVC espumado de 1–2 cm cortadas y pintadas en el color del tapizado, pegadas con plantilla. Más barato: vinilo mate. Las hace el rotulista. La barra | cambia de línea; las líneas pequeñas salen siempre del mismo ancho.' },
  espejo_frase: { n: 'Espejo con la frase encima', g: G.marca, m: [355, 6, 300], c: '#4c3021', z: 40, op: [...FRASE, N('sep', 'Separación hasta el espejo (cm)', 17, 5, 100), LED], como: 'La frase mide justo lo mismo que el espejo. Espejo de 5–6 mm con lámina de seguridad, en 2 o 3 paños y sobre bastidor de 4 cm para la tira. Letras de PVC pintado. Necesita toma de corriente detrás. Para dos espejos gemelos, coloca otro «Espejo con luz detrás» recto a la misma altura.' },
  bloque_color: { n: 'Bloque de color con borde en diagonal o curva', g: G.marca, m: [540, 2, 360], c: '#4c3021', a: 'microcemento', op: [{ k: 'borde', n: 'Borde', def: 'diagonal', ops: [['diagonal', 'Diagonal'], ['curva', 'Curva'], ['recto', 'Recto']] }, { k: 'lado', n: 'Lado del borde', def: 'der', ops: [['der', 'Derecha'], ['izq', 'Izquierda']] }, N('ancho', 'Cuánto entra el borde (cm)', 120, 0, 500), N('baja', 'Hasta qué altura baja (cm)', 212, 0, 600), N('hw', 'Hueco de ventana: ancho (cm)', 0, 0, 1000), N('hh', 'Hueco: alto (cm)', 210, 0, 600), N('hx', 'Hueco: distancia al otro extremo (cm)', 0, 0, 1000), N('hy', 'Hueco: altura desde el suelo (cm)', 0, 0, 400), { ...LED, n: 'Baño de luz desde arriba', def: false }], como: 'Pintura mate o microcemento del color del tapizado. El borde se marca con láser y cinta (diagonal) o con plantilla (curva de radio redondo). Pon la altura del borde a ras del dintel para que no tape la puerta. Lo hace el pintor; pide una muestra de color con la luz puesta.' },
  carteles: { n: 'Tres carteles tipográficos', g: G.marca, m: [270, 4, 110], c: '#a8432f', c2: '#e6dcc6', z: 110, op: [{ k: 'txt', n: 'Cartel 1', def: 'UNA|MÁS', texto: 40 }, { k: 'txt2', n: 'Cartel 2', def: 'HOY|TAM|BIÉN', texto: 40 }, { k: 'txt3', n: 'Cartel 3', def: 'SIGUE', texto: 40 }], como: 'Impresión en papel mate con marco negro fino. Alinea los tres por abajo y deja la misma separación. La barra | cambia de línea.' },

  espejo_luz: { n: 'Espejo con luz detrás', g: G.luz, m: [180, 6, 180], c: '#cbbba4', z: 50, op: [{ k: 'forma', n: 'Forma', def: 'circulo', ops: [['circulo', 'Círculo u óvalo'], ['arco', 'Arco'], ['pildora', 'Píldora'], ['organico', 'Orgánico'], ['recto', 'Recto']] }, LED], como: 'Espejo de 5–6 mm con lámina de seguridad sobre bastidor separado 4 cm. En zona de peso, súbelo 40–50 cm del suelo.' },
  lampara_globos: { n: 'Lámpara de globos', g: G.luz, m: [90, 60, 130], c: '#f6ead6', c2: '#a8834f', z: 'techo', op: [N('n', 'Número de globos', 4, 1, 9)], como: 'Lámpara de catálogo. Prevé punto de luz y refuerzo en el falso techo si pasa de 5 kg.' },
  lampara_fibra: { n: 'Lámpara de fibra', g: G.luz, m: [60, 60, 120], c: '#b08c64', z: 'techo', op: [], como: 'Lámpara de catálogo de fibra natural. Solo en zona de estar o recepción, lejos de barras y de humedad.' },
  lampara_flecos: { n: 'Lámpara de flecos', g: G.luz, m: [110, 110, 110], c: '#b89a72', z: 'techo', op: [N('pisos', 'Aros', 2, 1, 4)], como: 'Aro metálico con cordón de algodón o yute. De artesano o de catálogo. En un local, pide el tejido ignífugo. Solo en recepción o estar.' },
  lampara_nube: { n: 'Lámpara de volumen blando', g: G.luz, m: [90, 70, 130], c: '#ece5d8', a: 'mortero', z: 'techo', op: [], como: 'Pantalla de papel maché, fibra o espuma con acabado rugoso, de catálogo. Quedan mejor en grupo de tres o cinco a alturas distintas.' },
  lampara_plisada: { n: 'Lámpara plisada', g: G.luz, m: [110, 110, 120], c: '#f1e2cc', z: 'techo', op: [], como: 'Pantalla de seda o lino plisado, de catálogo. Una por mesa o una serie en fila sobre el mostrador.' },
  aplique_doble: { n: 'Aplique arriba y abajo', g: G.luz, m: [12, 10, 26], c: '#17171a', z: 170, op: [], como: 'Aplique de catálogo con haz arriba y abajo. Queda mejor sobre una pared con textura. Deja el cable previsto antes de rematar.' },

  mostrador_curvo: { n: 'Mostrador curvo', g: G.mob, m: [240, 100, 108], c: '#cbbba4', c2: '#cbbba4', a: 'microcemento', op: [LED], como: 'Estructura de tablero con frente de MDF curvable y microcemento. Tapa de piedra o del mismo acabado. Reserva un tramo a 75–85 cm para accesibilidad.' },
  mostrador_piedra: { n: 'Mostrador de piedra', g: G.mob, m: [280, 75, 108], c: '#8b857c', a: 'piedra', op: [LED], como: 'Porcelánico de gran formato ingletado sobre estructura de tablero. Lo hace un marmolista. Zócalo retranqueado con luz.' },
  sofa_curvo: { n: 'Sofá curvo', g: G.mob, m: [260, 120, 75], c: '#e4dccf', a: 'bucle', op: [], como: 'De catálogo o de tapicero. En un negocio pide tela de uso intensivo y funda desmontable.' },
  banco_ovalado: { n: 'Banco ovalado con luz', g: G.mob, m: [200, 70, 45], c: '#cbbba4', a: 'microcemento', op: [LED], como: 'Bloque hidrófugo curvo con microcemento, o tablero forrado. Base retranqueada 8 cm para la luz y para meter los pies.' },
  mesa_organica: { n: 'Mesa de piedra de forma libre', g: G.mob, m: [110, 80, 36], c: '#e8dfd0', a: 'piedra', op: [], como: 'De catálogo, o tablero cortado por CNC con microcemento. Canto redondeado: queda a la altura de la espinilla.' },
  mancuernero_mueble: { n: 'Mancuernero como mueble', g: G.mob, m: [240, 60, 85], c: '#6b4630', c2: '#b9b9bd', a: 'nogal', op: [N('n', 'Mancuernas por balda', 9, 3, 20)], como: 'Estructura de acero por dentro y madera solo de forro. La hace un cerrajero con un carpintero. Calcula el peso total de las mancuernas antes de diseñar.' },
  taquillas_numeradas: { n: 'Taquillas con número y banco', g: G.mob, m: [320, 60, 250], c: '#a8825f', c2: '#17171a', a: 'roble', op: [N('ini', 'Primer número', 101, 0, 900), { k: 'banco', n: 'Banco con zapatero', def: true, si: true }], como: 'Puertas de compacto fenólico imitación madera, que aguanta la humedad. Números en metacrilato negro de 3 mm pegados. Prevé ventilación y cerradura.' },
  tornos: { n: 'Tornos de entrada', g: G.mob, m: [260, 120, 100], c: '#eceae5', op: [N('n', 'Pasos', 2, 1, 6)], como: 'De proveedor de control de accesos. Un paso debe medir al menos 90 cm. Lleva corriente y datos por el suelo, y se abre solo en emergencia.' },

  olivo: { n: 'Olivo grande', g: G.verde, m: [220, 220, 290], c: '#cbbba4', c2: '#66744f', a: 'microcemento', op: [N('dens', 'Densidad de hoja (%)', 100, 30, 160)], como: 'En interior con poca luz, mejor preservado o artificial de calidad. Natural solo junto a un gran ventanal. Jardinera con bandeja y desagüe.' },
  platanera: { n: 'Platanera (strelitzia) en macetón', g: G.verde, m: [130, 130, 220], c: '#a8654a', c2: '#3f6b3a', a: 'mortero', op: [N('n', 'Hojas', 13, 5, 26)], como: 'Strelitzia nicolai natural con luz, o artificial. Macetón de unos 45–50 cm. Una grande vale más que cinco pequeñas.' },
  strelitzia_media: { n: 'Strelitzia mediana 1,80 m', g: G.verde, m: [85, 85, 180], c: '#2b2a29', c2: '#3f6b3a', a: 'mortero', op: [N('n', 'Hojas', 10, 5, 20)], como: 'Strelitzia nicolai de 1,80 m, natural con luz o artificial de calidad. Copa de unos 85 cm: déjala en esquina, nunca donde se cargan discos ni junto a la multipower.' },
  monstera: { n: 'Monstera en maceta', g: G.verde, m: [90, 90, 95], c: '#2b2a29', c2: '#2f5a33', a: 'mortero', op: [N('n', 'Hojas', 15, 6, 30)], como: 'Monstera deliciosa de unos 80–95 cm. Aguanta luz media. Maceta mate de 35 cm. Riego semanal si es natural.' },
  gramineas: { n: 'Gramíneas', g: G.verde, m: [120, 45, 90], c: '#7a6a5c', c2: '#8d9a5b', op: [N('dens', 'Densidad (%)', 100, 30, 200)], como: 'Artificial en interior; natural en exterior (stipa o pennisetum). Jardinera metálica de cerrajero o de catálogo.' },
  jardinera_curva: { n: 'Jardinera curva con luz', g: G.verde, m: [300, 80, 170], c: '#b08c64', c2: '#3f6b3a', a: 'roble', op: [N('dens', 'Cantidad de plantas (%)', 100, 30, 200), LED], como: 'MDF curvable hidrófugo con cubeta interior. Base retranqueada para la luz. Mezcla tres alturas de planta.' },
  jardin_seco: { n: 'Jardín seco con rocas', g: G.verde, m: [300, 100, 160], c: '#3b3a38', c2: '#4e6b43', op: [N('rocas', 'Rocas grandes', 3, 0, 12), { k: 'plantas', n: 'Plantas', def: true, si: true }], como: 'Geotextil, grava de 2–4 cm y rocas de un almacén de piedra. Un perfil metálico contiene el borde. Comprueba el peso si no es planta baja.' },
  rama_jarron: { n: 'Rama grande en jarrón', g: G.verde, m: [90, 70, 130], c: '#2b2723', c2: '#6f7a4c', a: 'mortero', op: [], como: 'Rama natural o artificial en jarrón pesado. Echa arena dentro para que no vuelque.' },
  musgo_circular: { n: 'Musgo en forma de aro', g: G.verde, m: [240, 10, 240], c: '#5f7a35', op: [N('hueco', 'Hueco interior (%)', 62, 0, 90), LED], como: 'Musgo preservado sobre tablero cortado por CNC. No se riega. Necesita humedad normal y nada de sol directo.' },

  pileta_obra: { n: 'Pileta de obra redondeada', g: G.agua, m: [300, 200, 90], c: '#8b857c', a: 'microcemento', op: [N('radio', 'Radio de las esquinas (cm)', 40, 0, 150), N('muro', 'Grosor del borde (cm)', 25, 12, 60), LED], como: 'Vaso de hormigón o panel de poliestireno, impermeabilizado y con prueba de agua antes de rematar. El acabado se decide por proyecto: mosaico o mortero apto para inmersión.' },
  banera_madera: { n: 'Bañera de madera', g: G.agua, m: [170, 85, 75], c: '#a8825f', a: 'roble', op: [], como: 'De fabricante. Llena pesa más de 700 kg: comprueba el forjado. Deja previstos el desagüe, la toma y el equipo de frío.' },

  jarrones: { n: 'Grupo de cerámicas', g: G.deco, m: [60, 28, 42], c: '#c7b299', c2: '#4b3c32', a: 'mortero', op: [N('n', 'Piezas', 3, 1, 5)], como: 'Cerámica mate de artesano o de catálogo. Dos o tres piezas de alturas distintas y del tono de la pared.' },
  libros_pieza: { n: 'Libros con pieza encima', g: G.deco, m: [36, 27, 18], c: '#e8dfd0', c2: '#33343a', op: [], como: 'Dos o tres libros grandes tumbados y una pieza encima. Solo en recepción o en zona de estar.' },
  cuadro_figura: { n: 'Cuadro grande con figura', g: G.deco, m: [140, 5, 190], c: '#d8c6ab', c2: '#5a1f2a', z: 50, op: [], como: 'Lienzo o impresión de gran formato con marco fino. Una sola obra. Compra la licencia o encárgala a un artista.' },
};
export const esPiezaRanuse = k => Object.prototype.hasOwnProperty.call(PIEZAS_RANUSE, k);
export const MEDIDAS_RANUSE = Object.fromEntries(Object.entries(PIEZAS_RANUSE).map(([k, p]) => [k, p.m]));
export const NOMBRES_RANUSE = Object.fromEntries(Object.entries(PIEZAS_RANUSE).map(([k, p]) => [k, p.n]));
// lo que se guarda en el objeto al colocar la pieza
export const decoInicial = (k) => { const p = PIEZAS_RANUSE[k]; return { kind: k, ...(p.c2 ? { color2: p.c2 } : {}), ...(p.a ? { acabado: p.a } : {}), ...Object.fromEntries(p.op.map(q => [q.k, q.def])) }; };

/* ── ayudas de dibujo ── */
const V2 = p => new THREE.Vector2(p[0], p[1]);
const azar = (sem) => { let s = sem >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const semilla = id => { let s = 7; for (const ch of String(id || 'x')) s = (Math.imul(s, 31) + ch.charCodeAt(0)) >>> 0; return s; };
// contornos cerrados (sentido antihorario), centrados
function redondeado(w, h, r, k = 14) {
  const q = Math.max(0, Math.min(r, w / 2, h / 2)); if (q < 0.001) return [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
  const out = [];
  [[w / 2 - q, -h / 2 + q, -1], [w / 2 - q, h / 2 - q, 0], [-w / 2 + q, h / 2 - q, 1], [-w / 2 + q, -h / 2 + q, 2]].forEach(([cx, cy, c]) => { for (let i = 0; i <= k; i++) { const a = (c + i / k) * Math.PI / 2; const p = [cx + q * Math.cos(a), cy + q * Math.sin(a)], u = out[out.length - 1]; if (!u || Math.hypot(u[0] - p[0], u[1] - p[1]) > 1e-5) out.push(p); } });
  if (Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) < 1e-5) out.pop();
  return out;
}
const ovalo = (w, h, k = 72) => Array.from({ length: k }, (_, i) => [w / 2 * Math.cos(i / k * 2 * Math.PI), h / 2 * Math.sin(i / k * 2 * Math.PI)]);
// formas de pared con la base en y = 0
function formaPared(tipo, w, h) {
  const k = 40;
  if (tipo === 'circulo') return ovalo(w, h).map(p => [p[0], p[1] + h / 2]);
  if (tipo === 'semicirculo') return Array.from({ length: k + 1 }, (_, i) => [w / 2 * Math.cos(i / k * Math.PI), h * Math.sin(i / k * Math.PI)]);
  if (tipo === 'pildora') return redondeado(w, h, Math.min(w, h) / 2, 20).map(p => [p[0], p[1] + h / 2]);
  if (tipo === 'organico') return Array.from({ length: 96 }, (_, i) => { const a = i / 96 * 2 * Math.PI, f = 0.9 + 0.055 * Math.sin(2 * a + 0.7) + 0.045 * Math.sin(3 * a + 2); return [w / 2 * f * Math.cos(a), h / 2 + h / 2 * f * Math.sin(a)]; });
  if (tipo === 'arco') { const r = Math.min(w / 2, h), y = h - r; return [[-w / 2, 0], [w / 2, 0], ...Array.from({ length: k + 1 }, (_, i) => [w / 2 * Math.cos(i / k * Math.PI), y + r * Math.sin(i / k * Math.PI)]).filter((p, i) => !(y < 1e-4 && (i === 0 || i === k)))]; }
  return [[-w / 2, 0], [w / 2, 0], [w / 2, h], [-w / 2, h]];
}
// desplaza un contorno hacia fuera (d > 0) siguiendo sus normales
function desplaza(pts, d, cerrado = true) {
  const n = pts.length, area = cerrado ? pts.reduce((s, p, i) => { const q = pts[(i + 1) % n]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) : 1, s = area < 0 ? -1 : 1;
  return pts.map((p, i) => {
    const a = pts[cerrado ? (i + n - 1) % n : Math.max(0, i - 1)], b = pts[cerrado ? (i + 1) % n : Math.min(n - 1, i + 1)], u = [p[0] - a[0], p[1] - a[1]], v = [b[0] - p[0], b[1] - p[1]], lu = Math.hypot(...u) || 1, lv = Math.hypot(...v) || 1;
    let nx = 0, ny = 0; if (lu > 1e-6 && (cerrado || i > 0)) { nx += u[1] / lu; ny -= u[0] / lu; } if (lv > 1e-6 && (cerrado || i < n - 1)) { nx += v[1] / lv; ny -= v[0] / lv; }
    const l = Math.hypot(nx, ny) || 1, c = Math.max(0.45, l / (cerrado || (i > 0 && i < n - 1) ? 2 : 1)); return [p[0] + s * d * nx / l / c, p[1] + s * d * ny / l / c];
  });
}
// recorta un contorno al rectángulo dado (Sutherland–Hodgman)
function recorta(pts, x0, y0, x1, y1) {
  let out = pts;
  for (const [e, lim, sg] of [[0, x0, 1], [0, x1, -1], [1, y0, 1], [1, y1, -1]]) {
    const ent = out; out = []; const dentro = p => (p[e] - lim) * sg >= 0;
    ent.forEach((p, i) => { const q = ent[(i + 1) % ent.length], a = dentro(p), b = dentro(q); if (a) out.push(p); if (a !== b) { const t = (lim - p[e]) / (q[e] - p[e]); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); } });
    if (!out.length) return [];
  }
  return out;
}
const formaDe = (pts, huecos = []) => { const s = new THREE.Shape(pts.map(V2)); huecos.forEach(h => s.holes.push(new THREE.Path(h.map(V2)))); return s; };
// prisma: contorno en pared (x, y) con fondo z, o en planta (x, z) con altura y
const enPared = (pts, fondo, huecos) => toCreasedNormals(new THREE.ExtrudeGeometry(formaDe(pts, huecos), { depth: fondo, bevelEnabled: false }), 0.6);
const enPlanta = (pts, alto, huecos) => { const g = new THREE.ExtrudeGeometry(formaDe(pts.map(p => [p[0], -p[1]]), (huecos || []).map(h => h.map(p => [p[0], -p[1]]))), { depth: alto, bevelEnabled: false }); g.rotateX(-Math.PI / 2); return toCreasedNormals(g, 0.6); };

const luzBase = (extra) => { const m = new THREE.MeshBasicMaterial({ toneMapped: false, ...extra }); m.userData.ledFaceBase = m.color.clone(); return m; };

function taller(o, iluminado) {
  const P = PIEZAS_RANUSE[o.deco.kind], g = new THREE.Group(), D = Object.fromEntries(P.op.map(q => [q.k, o.deco[q.k] ?? q.def]));
  P.op.forEach(q => { if (q.min !== undefined) { const v = Number(D[q.k]); D[q.k] = Number.isFinite(v) ? Math.max(q.min, Math.min(q.max, v)) : q.def; } });
  const hex = (v, d) => (/^#[0-9a-fA-F]{6}/.test(v || '') ? String(v).slice(0, 7) : d);
  const c1 = hex(o.color, P.c), c2 = hex(o.deco.color2, P.c2 || '#33343a'), aca = ACABADOS[o.deco.acabado] ? o.deco.acabado : P.a || 'liso', on = iluminado && D.led !== false;
  const T = {
    g, D, c1, c2, on, r: azar(semilla(o.id)),
    m1: matAcabado(aca, c1), m2: matAcabado('liso', c2), liso: (c, rough = 0.85, met = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: met }),
    aca: (id, c) => matAcabado(id, c),
    pon(geo, mat, x = 0, y = 0, z = 0) { const m = new THREE.Mesh(mat.map ? uvMetros(geo) : geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; g.add(m); return m; },
    caja(w, h, d, x, y, z, mat, r = 0) { return T.pon(r ? new RoundedBoxGeometry(w, h, d, 4, Math.min(r, w / 2.1, h / 2.1, d / 2.1)) : new THREE.BoxGeometry(w, h, d), mat, x, y + h / 2, z); },
    // muchas cajas iguales de material en una sola malla: [ancho, alto, fondo, x, y centro, z, giro Y]
    lote(cajas, mat) { const gs = cajas.map(([w, h, d, x, y, z, ry]) => { const b = new THREE.BoxGeometry(w, h, d); if (ry) b.rotateY(ry); b.translate(x, y, z); return mat.map ? uvMetros(b) : b; }); const u = fusionaSegura(gs); return u ? T.pon(u, { ...mat, map: null }.map === undefined ? mat : mat) : null; },
    // tira LED siguiendo un camino de puntos 3D
    tira(pts, cerrado = true, gr = 0.005) {
      if (!on || pts.length < 2) return; const c = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)), cerrado, 'catmullrom', 0);
      const m = new THREE.Mesh(new THREE.TubeGeometry(c, Math.min(400, pts.length * 3), gr, 5, cerrado), luzBase({ color: '#fff0d2' })); m.raycast = () => {}; g.add(m);
    },
    // resplandor que se apaga al alejarse del contorno. plano: 'pared' (x, y) o 'suelo' (x, z); mira: hacia dónde da la cara
    brillo(pts, ancho, plano, cota, cerrado = true, fuerza = 0.5, dentro = 0) {
      if (!on) return; const a = desplaza(pts, -dentro, cerrado), pasos = [[0, 1], [0.18, 0.55], [0.45, 0.2], [1, 0]], filas = pasos.map(([t]) => (t || dentro ? desplaza(pts, -dentro + t * (ancho + dentro), cerrado) : a));
      const n = pts.length, pos = [], col = [], idx = [], c = new THREE.Color(LUZ);
      filas.forEach((f, j) => f.forEach(p => { if (plano === 'pared') pos.push(p[0], p[1], cota); else pos.push(p[0], cota, p[1]); const k = pasos[j][1] * fuerza; col.push(c.r * k, c.g * k, c.b * k); }));
      for (let j = 0; j < filas.length - 1; j++) for (let i = 0; i < (cerrado ? n : n - 1); i++) { const q = (i + 1) % n, A = j * n + i, B = j * n + q, C = (j + 1) * n + q, E = (j + 1) * n + i; idx.push(A, B, C, A, C, E); }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.setIndex(idx);
      const m = new THREE.Mesh(geo, luzBase({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })); m.userData.ledPerim = true; m.raycast = () => {}; m.renderOrder = 2; g.add(m);
    },
    // baño de luz rectangular sobre una pared: fuerte en y0 y se apaga hacia y1
    bano(x0, x1, y0, y1, z, fuerza = 0.5) {
      if (!on) return; const c = new THREE.Color(LUZ), pasos = [[0, 1], [0.2, 0.5], [0.5, 0.16], [1, 0]], pos = [], col = [], idx = [];
      pasos.forEach(([t, k]) => [x0, x1].forEach(x => { pos.push(x, y0 + (y1 - y0) * t, z); col.push(c.r * k * fuerza, c.g * k * fuerza, c.b * k * fuerza); }));
      for (let j = 0; j < 3; j++) { const a = j * 2; idx.push(a, a + 1, a + 3, a, a + 3, a + 2); }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.setIndex(idx);
      const m = new THREE.Mesh(geo, luzBase({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })); m.userData.ledPerim = true; m.raycast = () => {}; m.renderOrder = 2; g.add(m);
    },
    // luz real para el modo Render (la pone el visor): centro, dirección, ancho × alto y metros de tira que representa
    luz(x, y, z, dir, w, h, metros) { if (!on) return; const q = new THREE.Object3D(); q.position.set(x, y, z); q.userData.luzPieza = { dir, w, h, metros: metros ?? Math.max(w, h), col: LUZ }; g.add(q); },
    varios(geo, mat, lista) { // copias de una misma geometría: { p, q | r, s, c }
      const im = new THREE.InstancedMesh(geo, mat, Math.max(1, lista.length)), M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3(); im.count = lista.length;
      lista.forEach((l, i) => { p.set(...l.p); if (l.q) q.copy(l.q); else q.setFromEuler(e.set(...(l.r || [0, 0, 0]), 'YXZ')); Array.isArray(l.s) ? s.set(...l.s) : s.setScalar(l.s ?? 1); im.setMatrixAt(i, M.compose(p, q, s)); if (l.c) im.setColorAt(i, l.c); });
      im.castShadow = im.receiveShadow = true; im.frustumCulled = false; g.add(im); return im;
    },
    tubo(pts, r0, mat, seg = 16) { return T.pon(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p))), seg, r0, 8, false), mat); },
    texto(w, h, pinta) { // plano con un dibujo de lienzo
      if (typeof document === 'undefined') return T.liso(c2); const cv = document.createElement('canvas'), k = Math.min(420, 1536 / Math.max(w, h)); cv.width = Math.max(8, Math.round(w * k)); cv.height = Math.max(8, Math.round(h * k)); pinta(cv.getContext('2d'), cv.width, cv.height);
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return new THREE.MeshStandardMaterial({ map: t, roughness: 0.9 });
    },
    lamina(w, h, x, y, z, mat) { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); m.position.set(x, y, z); m.receiveShadow = true; g.add(m); return m; },
  };
  return T;
}
const pts3 = (pts, y) => pts.map(p => [p[0], y, p[1]]);

/* ── plantas ── */
// hoja larga con nervio: sale del origen hacia +z y cae; largo 1
let hojaFina = null, brizna = null;
function geoHoja(anchoMax, cae, filas = 9, punta = 0.62, pliegue = 0.32) {
  const pos = [], idx = [];
  for (let i = 0; i <= filas; i++) {
    const t = i / filas, w = anchoMax * Math.pow(Math.sin(Math.PI * Math.pow(t, punta)), 0.8), y = t * 0.55 - cae * t * t, z = t * (1 - 0.18 * t);
    [-1, -0.5, 0, 0.5, 1].forEach(s => pos.push(s * w, y + Math.abs(s) * w * pliegue, z));
  }
  for (let i = 0; i < filas; i++) for (let k = 0; k < 4; k++) { const a = i * 5 + k; idx.push(a, a + 5, a + 1, a + 1, a + 5, a + 6); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals(); return geo;
}
const matHoja = (rough = 0.55) => new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: rough, side: THREE.DoubleSide });
const tono = (T, base, v = 0.1) => new THREE.Color(base).offsetHSL((T.r() - 0.5) * 0.03, (T.r() - 0.5) * 0.12, (T.r() - 0.5) * v);
// lámina de hoja con textura: el contorno, los nervios, las rajas y los agujeros van dibujados (con transparencia); aquí solo se curva
function geoLamina(ancho, { filas = 14, cols = 8, sube = 0.55, cae = 0.6, pliegue = 0.3, onda = 0.02, z0 = 0 } = {}) {
  const pos = [], uv = [], idx = [], n = cols + 1;
  for (let i = 0; i <= filas; i++) for (let k = 0; k <= cols; k++) {
    const t = i / filas, u = k / cols * 2 - 1, q = Math.max(0, t - z0), a = Math.abs(u);
    pos.push(u * ancho, q * sube - cae * q * q + a * ancho * pliegue * (1 - 0.55 * a) + onda * a * Math.sin(t * 17 + (u > 0 ? 1.3 : 0)), (t - z0) * (1 - 0.18 * t)); uv.push((u + 1) / 2, t);
  }
  for (let i = 0; i < filas; i++) for (let k = 0; k < cols; k++) { const a = i * n + k; idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals(); return geo;
}
const HOJAS = {
  // pala larga con nervio claro, nervios laterales y rajas en el borde
  strelitzia(x, W, H, r) {
    const an = t => Math.pow(Math.sin(Math.PI * Math.pow(t, 0.72)), 0.62) * 0.485, Y = t => H * (1 - t), con = () => { x.beginPath(); for (let i = 0; i <= 60; i++) { const t = i / 60; x.lineTo(W * (0.5 - an(t)), Y(t)); } for (let i = 60; i >= 0; i--) { const t = i / 60; x.lineTo(W * (0.5 + an(t)), Y(t)); } x.closePath(); };
    con(); x.fillStyle = '#c9d2bf'; x.fill(); x.save(); con(); x.clip();
    for (let i = 0; i < 150; i++) { const t = i / 150, y = Y(t); for (const sg of [-1, 1]) { x.strokeStyle = i % 2 ? 'rgba(255,255,240,.20)' : 'rgba(20,45,20,.20)'; x.lineWidth = 1 + r() * 1.6; x.beginPath(); x.moveTo(W / 2, y); x.quadraticCurveTo(W * (0.5 + sg * 0.25), y - H * 0.022, W * (0.5 + sg * 0.5), y - H * 0.062); x.stroke(); } }
    const g = x.createLinearGradient(0, 0, W, 0); g.addColorStop(0, 'rgba(15,40,15,.28)'); g.addColorStop(0.42, 'rgba(255,255,235,.10)'); g.addColorStop(0.58, 'rgba(255,255,235,.10)'); g.addColorStop(1, 'rgba(15,40,15,.28)'); x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.fillStyle = 'rgba(250,250,205,.85)'; x.beginPath(); x.moveTo(W * 0.482, H); x.lineTo(W * 0.518, H); x.lineTo(W * 0.502, 0); x.closePath(); x.fill(); x.restore();
    x.globalCompositeOperation = 'destination-out'; x.fillStyle = '#000'; for (let i = 0; i < 9; i++) { const t = 0.16 + 0.74 * r(), sg = i % 2 ? 1 : -1, l = 0.1 + 0.27 * r(), y = Y(t), b = 0.5 + sg * 0.5, a = 0.5 + sg * Math.max(0.05, an(t) - l); x.beginPath(); x.moveTo(W * b, y - H * 0.07); x.lineTo(W * a, y - H * 0.02); x.lineTo(W * b, y - H * (0.052 - 0.012 * r())); x.closePath(); x.fill(); }
    x.globalCompositeOperation = 'source-over';
  },
  // corazón con entrantes entre los nervios y agujeros junto al central
  monstera(x, W, H, r) {
    const P = (a, b) => [W * (0.5 + a), H * (1 - b)]; x.beginPath(); x.moveTo(...P(0, 0.24));
    x.bezierCurveTo(...P(0.05, 0.02), ...P(0.3, 0), ...P(0.42, 0.18)); x.bezierCurveTo(...P(0.55, 0.42), ...P(0.36, 0.78), ...P(0, 1)); x.bezierCurveTo(...P(-0.36, 0.78), ...P(-0.55, 0.42), ...P(-0.42, 0.18)); x.bezierCurveTo(...P(-0.3, 0), ...P(-0.05, 0.02), ...P(0, 0.24)); x.closePath();
    x.fillStyle = '#c6d0bd'; x.fill(); x.globalCompositeOperation = 'source-atop';
    const g = x.createRadialGradient(W / 2, H * 0.62, W * 0.05, W / 2, H * 0.55, W * 0.62); g.addColorStop(0, 'rgba(255,255,230,.22)'); g.addColorStop(1, 'rgba(10,35,15,.32)'); x.fillStyle = g; x.fillRect(0, 0, W, H);
    const nv = [0.2, 0.31, 0.42, 0.53, 0.64, 0.75, 0.85]; x.strokeStyle = 'rgba(248,250,205,.7)'; x.lineCap = 'round'; nv.forEach((b, i) => [-1, 1].forEach(sg => { x.lineWidth = W * 0.007; x.beginPath(); x.moveTo(...P(0, b + 0.03)); x.quadraticCurveTo(...P(sg * 0.2, b + 0.05), ...P(sg * 0.48, b + (i - 2) * 0.045)); x.stroke(); }));
    x.lineWidth = W * 0.016; x.beginPath(); x.moveTo(...P(0, 0.22)); x.lineTo(...P(0, 0.98)); x.stroke();
    x.globalCompositeOperation = 'destination-out'; x.fillStyle = '#000'; nv.slice(0, -1).forEach((b, i) => [-1, 1].forEach(sg => {
      const m = b + 0.06, k = (i - 1.5) * 0.045, w = 0.03 + 0.008 * r(), hondo = 0.15 + 0.05 * r(); x.beginPath(); x.moveTo(...P(sg * 0.56, m + k * 1.15 - w * 1.5)); x.quadraticCurveTo(...P(sg * (hondo - 0.03), m + k * 0.3 + 0.01), ...P(sg * 0.56, m + k * 1.15 + w * 1.5)); x.closePath(); x.fill();
      if (i > 0 && i < 5) { const [cx, cy] = P(sg * (0.085 + 0.02 * r()), m + 0.018); x.beginPath(); x.ellipse(cx, cy, W * 0.034, H * 0.012, -sg * 0.25, 0, 7); x.fill(); }
    })); x.globalCompositeOperation = 'source-over';
  },
};
const matHojas = new Map();
function matHojaDibujada(tipo, v, rough) {
  if (typeof document === 'undefined') return matHoja(rough); const k = tipo + v; if (!matHojas.has(k)) {
    const cv = document.createElement('canvas'); cv.width = tipo === 'monstera' ? 512 : 384; cv.height = tipo === 'monstera' ? 512 : 1024; const x = cv.getContext('2d'); HOJAS[tipo](x, cv.width, cv.height, azar(101 + v * 57)); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; matHojas.set(k, t);
  }
  const m = matHoja(rough); m.map = matHojas.get(k); m.alphaTest = 0.45; return m;
}
let hojasStr = null, hojasMon = null;
// mata de strelitzia: pecíolos largos que salen juntos de la base, casi derechos en el centro y abiertos fuera, con una pala grande en cada punta
function platanera(T, x, y, z, alto, radio, n, verde) {
  hojasStr = hojasStr || [geoLamina(0.21, { cae: 0.42, sube: 0.5 }), geoLamina(0.23, { cae: 0.75, sube: 0.62, pliegue: 0.22 }), geoLamina(0.19, { cae: 0.25, sube: 0.35, pliegue: 0.5 })];
  const tallos = [], hojas = [[], [], []];
  for (let i = 0; i < n; i++) {
    const f = (i + 0.5) / n, a = i * 2.4 + T.r() * 0.5, h = alto * (0.66 - 0.36 * f + 0.1 * T.r()), ab = radio * (0.05 + 0.36 * f), sx = Math.sin(a), cz = Math.cos(a), px = x + sx * ab, pz = z + cz * ab, L = Math.min(alto * 0.47, radio * 1.3) * (0.85 + T.r() * 0.3), b = radio * 0.05;
    const c = new THREE.QuadraticBezierCurve3(new THREE.Vector3(x + sx * b, y, z + cz * b), new THREE.Vector3(x + sx * ab * 0.35, y + h * 0.62, z + cz * ab * 0.35), new THREE.Vector3(px, y + h, pz)), gr = Math.max(0.006, alto * 0.0075), tg = new THREE.TubeGeometry(c, 10, gr, 7), tp = tg.attributes.position, v = new THREE.Vector3();
    for (let q = 0; q <= 10; q++) { const ce = c.getPoint(q / 10), k = 1.5 - 0.95 * q / 10; for (let e = 0; e <= 7; e++) { const id = q * 8 + e; v.fromBufferAttribute(tp, id).sub(ce).multiplyScalar(k).add(ce); tp.setXYZ(id, v.x, v.y, v.z); } } // más grueso abajo
    tallos.push(tg); hojas[i % 3].push({ p: [px, y + h, pz], r: [-1.02 + f * 0.8 + (T.r() - 0.5) * 0.22, a + (T.r() - 0.5) * 0.5, (T.r() - 0.5) * 0.5], s: [L, L, L], c: tono(T, new THREE.Color(verde).offsetHSL(0, 0, 0.05 + 0.05 * (1 - f)), 0.07) });
  }
  const u = fusionaSegura(tallos); if (u) T.pon(u, T.liso(new THREE.Color(verde).offsetHSL(-0.03, -0.04, 0), 0.6)); hojas.forEach((l, v) => { if (l.length) T.varios(hojasStr[v], matHojaDibujada('strelitzia', v, 0.38), l); });
}
function monstera(T, x, y, z, alto, radio, n, verde) {
  hojasMon = hojasMon || [geoLamina(0.46, { filas: 10, cae: 0.5, sube: 0.1, pliegue: 0.14, onda: 0.03, z0: 0.22 }), geoLamina(0.46, { filas: 10, cae: 0.8, sube: 0.25, pliegue: 0.2, onda: 0.02, z0: 0.22 })];
  const tallos = [], hojas = [[], []];
  for (let i = 0; i < n; i++) {
    const f = (i + 0.5) / n, a = i * 2.4 + T.r() * 0.4, h = alto * (0.86 - 0.62 * f + 0.1 * T.r()), ab = radio * (0.1 + 0.6 * Math.sqrt(f)), px = x + Math.sin(a) * ab, pz = z + Math.cos(a) * ab, L = Math.min(radio * 0.72, alto * 0.42) * (0.78 + T.r() * 0.35);
    tallos.push(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new THREE.Vector3(x + Math.sin(a) * radio * 0.06, y, z + Math.cos(a) * radio * 0.06), new THREE.Vector3(x + Math.sin(a) * ab * 0.45, y + h * 0.95, z + Math.cos(a) * ab * 0.45), new THREE.Vector3(px, y + h, pz)), 10, 0.0055, 6));
    hojas[i % 2].push({ p: [px, y + h, pz], r: [0.5 + f * 0.45 + (T.r() - 0.5) * 0.3, a + (T.r() - 0.5) * 0.4, (T.r() - 0.5) * 0.4], s: [L, L, L], c: tono(T, new THREE.Color(verde).offsetHSL(0, 0, 0.06), 0.06) });
  }
  const u = fusionaSegura(tallos); if (u) T.pon(u, T.liso(new THREE.Color(verde).offsetHSL(-0.03, 0, 0.02), 0.6)); hojas.forEach((l, v) => { if (l.length) T.varios(hojasMon[v], matHojaDibujada('monstera', v, 0.35), l); });
}
function maceta(T, mh, mr) { T.pon(vasija([[0, 0], [0.74, 0], [0.8, 0.03], [0.97, 0.94], [1, 0.97], [1, 1], [0.93, 1], [0.91, 0.92], [0, 0.92]], mh, mr), T.m1); T.pon(new THREE.CylinderGeometry(mr * 0.91, mr * 0.91, 0.01, 28), T.liso('#2c211a', 1), 0, mh * 0.94, 0); }
function matas(T, x0, x1, z0, z1, y, alto, n, verde, ancho = 0.02) {
  brizna = brizna || geoHoja(0.5, 0.42, 7, 0.4, 0); const l = [];
  for (let i = 0; i < n; i++) { const a = T.r() * 6.283, h = alto * (0.65 + T.r() * 0.5); l.push({ p: [x0 + T.r() * (x1 - x0), y, z0 + T.r() * (z1 - z0)], r: [-0.95 + T.r() * 0.5, a, 0], s: [ancho * (0.6 + T.r() * 0.7), h * 1.15, h * 0.8], c: tono(T, verde, 0.16) }); }
  T.varios(brizna, matHoja(0.8), l);
}
function roca(T, x, y, z, w, h, d, mat) {
  const geo = new THREE.IcosahedronGeometry(0.5, 3), p = geo.attributes.position, f = [T.r() * 9, T.r() * 9, T.r() * 9], v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const k = 1 + 0.13 * Math.sin(v.x * 7 + f[0]) * Math.cos(v.y * 6 + f[1]) + 0.09 * Math.sin(v.z * 11 + f[2] + v.x * 5) + 0.03 * Math.sin(v.y * 27 + v.z * 23); v.multiplyScalar(k); if (v.y < -0.3) v.y = -0.3; p.setXYZ(i, v.x * w, (v.y + 0.3) * h * 1.25, v.z * d); }
  geo.computeVertexNormals(); const m = T.pon(geo, mat, x, y, z); m.rotation.y = T.r() * 6; return m;
}
const vasija = (perfil, h, r) => new THREE.LatheGeometry(perfil.map(([a, b]) => new THREE.Vector2(a * r, b * h)), 40);
const JARRONES = [[[0, 0], [0.5, 0], [0.95, 0.28], [1, 0.5], [0.7, 0.78], [0.32, 0.88], [0.36, 1], [0.28, 1], [0.24, 0.88]], [[0, 0], [0.55, 0], [0.62, 0.3], [0.5, 0.65], [0.26, 0.8], [0.3, 1], [0.22, 1], [0.18, 0.8]], [[0, 0], [0.6, 0.02], [1, 0.4], [0.92, 0.7], [0.5, 0.95], [0.4, 1], [0.34, 0.95]]];

/* ── constructores: (T, w, d, h) ── */
const linea = (x0, x1, y, z, k = 12) => Array.from({ length: k + 1 }, (_, i) => [x0 + (x1 - x0) * i / k, y, z]);
// cuerpo con zócalo retranqueado y luz al pie (y arriba si se pide)
function cuerpoConLuz(T, pts, h, mat, { arriba = false, zoc = 0.05, ret = 0.05, tapa = null } = {}) {
  const top = arriba ? 0.04 : 0; T.pon(enPlanta(desplaza(pts, -ret), h - top), T.liso('#1c1a18', 0.95)); T.pon(enPlanta(pts, h - zoc - top - (tapa ? 0.03 : 0)), mat, 0, zoc, 0);
  if (tapa) T.pon(enPlanta(desplaza(pts, 0.012), 0.03), tapa, 0, h - 0.03, 0);
  const pie = desplaza(pts, -ret * 0.45); T.tira(pts3(pie, zoc * 0.75)); T.brillo(pts, 0.4, 'suelo', 0.004, true, 0.55, ret);
  if (arriba) { T.tira(pts3(pie, h - top * 0.5)); T.brillo(pts, 0.45, 'suelo', h - 0.003, true, 0.55, ret); }
}
const ondaZ = (x, w, n) => Math.sin((x / w + 0.5) * Math.PI * 2 * n);
const areaDe = p => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2);
// dibujo de un logo o de un texto: contornos con huecos. Sin nada elegido, el logo de Ranuse
let ranuse = null;
function dibujoDe(o) {
  let F = Array.isArray(o.deco.formas) && o.deco.formas.length ? o.deco.formas : null;
  if (!F) {
    if (!ranuse) {
      const en = (p, q) => { let r = false; for (let i = 0, j = q.length - 1; i < q.length; j = i++) if ((q[i][1] > p[1]) !== (q[j][1] > p[1]) && p[0] < (q[j][0] - q[i][0]) * (p[1] - q[i][1]) / (q[j][1] - q[i][1]) + q[i][0]) r = !r; return r; };
      const P = LOGO_RANUSE.map(l => l.p), niv = P.map((p, i) => P.filter((q, j) => j !== i && areaDe(q) > areaDe(p) && en(p[0], q)).length);
      ranuse = P.map((p, i) => ({ p, i })).filter(q => niv[q.i] % 2 === 0).map(q => ({ pts: q.p, holes: P.filter((r, j) => niv[j] === niv[q.i] + 1 && areaDe(r) < areaDe(q.p) && en(r[0], q.p)) }));
    }
    F = ranuse;
  }
  const tod = F.flatMap(f => f.pts), xs = tod.map(p => p[0]), ys = tod.map(p => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), W = Math.max(1e-6, x1 - x0), H = Math.max(1e-6, y1 - y0);
  // lado mayor (o alto, si se da) en metros y centro en (dx, dy)
  return { F, W, H, trans: (lado, alto, dx, dy) => { const k = alto ? alto / H : lado / Math.max(W, H); return p => [(p[0] - (x0 + x1) / 2) * k + dx, (p[1] - (y0 + y1) / 2) * k + dy]; } };
}
// espejo con contorno f separado de la pared y tira escondida detrás
function espejoConLuz(T, f, w, d, h) {
  const z0 = -d / 2, sep = d - 0.008, e = T.pon(enPared(f, 0.006), new THREE.MeshStandardMaterial({ color: '#dfe6ea', roughness: 0.04, metalness: 1, envMapIntensity: 1.6 }), 0, 0, z0 + sep); e.userData.espejoDeco = true;
  T.pon(enPared(desplaza(f, -0.05), sep - 0.004), T.liso('#2a2826', 0.9), 0, 0, z0); T.tira(desplaza(f, -0.035).map(p => [p[0], p[1], z0 + sep * 0.55])); T.brillo(f, 0.38, 'pared', z0 + 0.003, true, 1, 0.04); T.luz(0, h, z0 + 0.03, [0, 1, 0], w * 0.6, 0.04, w);
}
// frase en varias líneas: la primera manda y el resto se cuadra con ella. Devuelve los contornos ya colocados con la esquina inferior izquierda en (0, 0)
function componeFrase(o, D, W, H) {
  const L = Array.isArray(o.deco.lineas) && o.deco.lineas.length ? o.deco.lineas : FRASE_RANUSE, m = L.map(F => dibujoDe({ deco: { formas: F } })), r = m.map(q => q.W / q.H), n = m.length, sitio = [];
  const pon = (i, x, y, alto) => { const t = m[i].trans(0, alto, x + alto * r[i] / 2, y + alto / 2); m[i].F.forEach(f => sitio.push({ pts: f.pts.map(t), holes: (f.holes || []).map(q => q.map(t)) })); };
  let w = W, h = H;
  if (n > 1 && D === 'lado') {
    const g = 0.125, inv = r.slice(1).reduce((s, v) => s + 1 / v, 0), b = Math.max(0.1, 1 - (n - 2) * g) / inv; h = Math.min(H, W / (r[0] + 0.33 + b)); w = h * (r[0] + 0.33 + b); pon(0, 0, 0, h);
    let y = h; for (let i = 1; i < n; i++) { const a = b * h / r[i]; y -= a; pon(i, h * (r[0] + 0.33), Math.max(0, y), a); y -= g * h; }
  } else if (n > 1 && D === 'linea') { const k = r.reduce((s, v) => s + v, 0) + 0.95 * (n - 1); h = Math.min(H, W / k); w = h * k; let x = 0; r.forEach((v, i) => { pon(i, x, 0, h); x += h * (v + 0.95); }); }
  else { const k = r.reduce((s, v) => s + 1 / v, 0) + 0.045 * (n - 1); w = Math.min(W, H / k); h = w * k; let y = h; r.forEach((v, i) => { y -= w / v; pon(i, 0, y, w / v); y -= w * 0.045; }); }
  return { sitio, w, h };
}
function ponFrase(T, f, x, y, z, grueso, mat) {
  const u = fusionaSegura(f.sitio.filter(q => q.pts.length > 2 && areaDe(q.pts) > 1e-7).map(q => enPared(q.pts, grueso, q.holes.filter(a => a.length > 2)))); if (u) T.pon(u, mat, x, y, z);
}
const HACE = {
  frase_dos(T, w, d, h, o) { const f = componeFrase(o, T.D.disp, w, h); ponFrase(T, f, -f.w / 2, (h - f.h) / 2, -d / 2, d, T.m1); },
  espejo_frase(T, w, d, h, o) {
    const f = componeFrase(o, 'lado', w, h * 0.45), sep = Math.min(h * 0.2, T.D.sep / 100), eh = Math.max(0.1, h - f.h - sep), g = Math.min(0.015, d * 0.4); ponFrase(T, f, -f.w / 2, h - f.h, -d / 2, g, T.m1); espejoConLuz(T, formaPared('recto', w, eh), w, d, eh);
  },
  bloque_color(T, w, d, h) {
    const b = Math.min(w * 0.95, T.D.ancho / 100), y = Math.min(h * 0.98, T.D.baja / 100), x1 = w / 2, x0 = x1 - b, k = 28, R = Math.min(b, h - y); let borde = [[x1, h]];
    if (T.D.borde === 'recto' || b < 0.01) borde = [[x1, 0], [x1, h]];
    else if (T.D.borde === 'curva') borde = [[x0, 0], ...(b - R > 0.001 ? [[x0, y], [x1 - R, y]] : []), ...Array.from({ length: k + 1 }, (_, i) => { const a = -Math.PI / 2 + i / k * Math.PI / 2; return [x1 - R + R * Math.cos(a), y + R + R * Math.sin(a)]; }), [x1, h]];
    else borde = [[x0, 0], [x0, y], [x1, h]];
    let c = [[-w / 2, 0], ...borde, [-w / 2, h]].filter((p, i, l) => { const q = l[(i + 1) % l.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-4; }), hs = [];
    const hw = T.D.hw / 100, hh = T.D.hh / 100; if (hw > 0.01 && hh > 0.01) { const e = 0.004, a0 = Math.max(-w / 2 + e, -w / 2 + T.D.hx / 100), a1 = Math.min(x0 - e, a0 + hw), b0 = Math.max(e, T.D.hy / 100), b1 = Math.min(h - e, b0 + hh); if (a1 - a0 > 0.02 && b1 - b0 > 0.02 && T.D.hx < 1) { // pegado al extremo: se recorta del contorno, sin dejar un filo
      const suelo = T.D.hy < 1; c = [...(suelo ? [[a1, 0]] : [[-w / 2, 0]]), ...c.slice(1), [-w / 2, b1], [a1, b1], ...(suelo ? [] : [[a1, b0], [-w / 2, b0]])];
    } else if (a1 - a0 > 0.02 && b1 - b0 > 0.02) hs = [[[a0, b0], [a0, b1], [a1, b1], [a1, b0]]]; }
    if (T.D.lado === 'izq') { const m = l => l.map(p => [-p[0], p[1]]).reverse(); c = m(c); hs = hs.map(m); }
    T.pon(enPared(c, d, hs), T.m1, 0, 0, -d / 2); if (T.on) { T.bano(-w / 2, w / 2, h, h - Math.min(1.1, h * 0.5), d / 2 + 0.003, 0.22); T.luz(0, h - 0.01, d / 2 + 0.08, [0, -1, 0], w * 0.95, 0.05, w); }
  },
  esquina_curva(T, w, d, h) { const k = 40; T.pon(enPlanta([[-w / 2, -d / 2], [w / 2, -d / 2], ...Array.from({ length: k + 1 }, (_, i) => { const a = -Math.PI / 2 - i / k * Math.PI / 2; return [w / 2 + w * Math.cos(a) * 0.9999, d / 2 + d * Math.sin(a) * 0.9999]; }), [-w / 2, d / 2]], h), T.m1); },
  hornacinas_rejilla(T, w, d, h) {
    const n = Math.round(T.D.n), fl = Math.round(T.D.filas), zoc = Math.min(0.2, h * 0.08), a = w / n, b = (h - zoc) / fl, m = Math.min(a, b) * 0.09, aw = a - 2 * m, ah = b - 2 * m, z0 = -d / 2, f = formaPared('arco', aw, ah), hs = [];
    for (let j = 0; j < fl; j++) for (let i = 0; i < n; i++) { const cx = -w / 2 + a * (i + 0.5), y = zoc + b * j + m; hs.push(f.map(p => [p[0] + cx, p[1] + y])); const x = cx - aw / 2 + 0.012; T.tira([[x, y + 0.02, z0 + 0.035], [x, y + Math.max(0.05, ah - aw / 2), z0 + 0.035]], false, 0.004); T.brillo([[x, y + 0.004], [x, y + Math.max(0.05, ah - aw / 2)]], aw * 0.95, 'pared', z0 + 0.024, false, 0.45); }
    T.pon(enPared([[-w / 2, 0], [w / 2, 0], [w / 2, h], [-w / 2, h]], d - 0.02, hs), T.m1, 0, 0, z0 + 0.02); T.caja(w, h, 0.02, 0, 0, z0 + 0.01, T.m1); T.luz(0, h / 2, z0 + 0.05, [0, 0, 1], w * 0.9, h * 0.8, w);
  },
  panel_circulos(T, w, d, h) {
    const p = T.D.paso / 100, nx = Math.max(1, Math.round(w / p)), ny = Math.max(1, Math.round(h / p)), a = w / nx, b = h / ny, R = Math.min(a, b) * T.D.hueco / 200, z0 = -d / 2, gr = 0.02, c = ovalo(2 * R, 2 * R, 48), geo = [];
    T.caja(w, h, 0.012, 0, 0, z0 + 0.006, T.aca('roble', T.c2)); for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const x = -w / 2 + a * (i + 0.5), y = b * (j + 0.5), g1 = enPared(redondeado(a - 0.008, b - 0.008, 0), gr, [c.slice().reverse()]); g1.translate(x, y, d / 2 - gr); geo.push(g1); T.bano(x - R * 0.98, x + R * 0.98, y + R, y - R * 0.9, z0 + 0.014, 0.5); }
    T.pon(fusionaSegura(geo), T.m1); T.lote([[w, 0.01, d - 0.012, 0, 0.005, 0.006], [w, 0.01, d - 0.012, 0, h - 0.005, 0.006], [0.01, h, d - 0.012, -w / 2 + 0.005, h / 2, 0.006], [0.01, h, d - 0.012, w / 2 - 0.005, h / 2, 0.006]], T.m1); T.luz(0, h / 2, d / 2 + 0.01, [0, 0, 1], w * 0.9, h * 0.8, w * 0.6);
  },
  mampara_estriada(T, w, d, h) {
    const p = Math.min(0.05, d), neg = T.liso(T.c1, 0.5, 0.4), n = Math.max(1, Math.round(w / (T.D.hoja / 100))), l = [[w, p, d, 0, p / 2, 0], [w, p, d, 0, h - p / 2, 0]]; for (let i = 0; i <= n; i++) l.push([p, h, d, -w / 2 + p / 2 + (w - p) * i / n, h / 2, 0]); T.lote(l, neg);
    const e = T.D.estria / 100, ne = Math.min(400, Math.max(2, Math.round((w - 2 * p) / e))), s = (w - 2 * p) / ne, k = 6, pos = [], idx = []; for (let i = 0; i <= ne * k; i++) { const x = -w / 2 + p + s * i / k, z = Math.min(0.006, s * 0.3) * Math.abs(Math.sin(i / k * Math.PI)); pos.push(x, p, z, x, h - p, z); if (i) { const q = i * 2; idx.push(q - 2, q, q - 1, q - 1, q, q + 1); } }
    const g1 = new THREE.BufferGeometry(); g1.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g1.setIndex(idx); g1.computeVertexNormals(); const v = new THREE.Mesh(g1, new THREE.MeshPhysicalMaterial({ color: T.c2, roughness: 0.18, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.6 })); T.g.add(v);
  },
  letras_vaciadas(T, w, d, h, o) {
    const { F, W, H, trans } = dibujoDe(o), e = 0.01, alto = Math.min(T.D.alto / 100, h - 2 * e, w * 0.88 * H / W), tr = trans(0, alto, T.D.dx / 100, h / 2 + T.D.dy / 100), z0 = -d / 2, fo = Math.min(0.012, d * 0.3), hs = [], islas = [];
    F.forEach(f => { const a = recorta(f.pts.map(tr), -w / 2 + e, e, w / 2 - e, h - e); if (a.length < 3 || areaDe(a) < 1e-5) return; hs.push(a); (f.holes || []).forEach(q => { const b = recorta(q.map(tr), -w / 2 + e, e, w / 2 - e, h - e); if (b.length > 2 && areaDe(b) > 1e-5) islas.push(enPared(b, d - fo)); }); });
    T.caja(w, h, fo, 0, 0, z0 + fo / 2, matAcabado('liso', T.c2)); const g1 = enPared([[-w / 2, 0], [w / 2, 0], [w / 2, h], [-w / 2, h]], d - fo, hs), u = fusionaSegura([g1, ...islas]); T.pon(u || g1, T.m1, 0, 0, z0 + fo);
    if (T.on) { const y = h; T.bano(-w / 2, w / 2, y, y - Math.min(1.1, h * 0.5), d / 2 + 0.003, 0.22); T.luz(0, h - 0.01, d / 2 + 0.08, [0, -1, 0], w * 0.95, 0.05, w); }
  },
  lampara_flecos(T, w, d, h) {
    const n = Math.round(T.D.pisos), cu = h * 0.45, th = h - cu, l = [], m = T.liso(T.c1, 1); T.pon(new THREE.CylinderGeometry(0.004, 0.004, cu, 6), T.liso('#1a1a1a'), 0, h - cu / 2, 0);
    for (let j = 0; j < n; j++) { const q = 1 - j * 0.24, y1 = th * (1 - j * 0.16), L = th * 0.72, c = Math.round(150 * q); T.tubo(Array.from({ length: 33 }, (_, i) => [Math.cos(i / 32 * 6.2832) * (w / 2 - 0.012) * q, y1 - 0.012, Math.sin(i / 32 * 6.2832) * (d / 2 - 0.012) * q]), 0.011, m, 64); for (let i = 0; i < c; i++) { const a = i / c * 6.2832, La = Math.min(y1, L * (0.93 + 0.07 * T.r())); l.push({ p: [Math.cos(a) * (w / 2 - 0.012) * q, y1 - La / 2, Math.sin(a) * (d / 2 - 0.012) * q], s: [1, La, 1], c: tono(T, T.c1, 0.1) }); } }
    T.varios(new THREE.CylinderGeometry(0.007, 0.009, 1, 5), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1 }), l); const b = new THREE.Mesh(new THREE.SphereGeometry(Math.min(0.07, w * 0.1), 16, 12), luzBase({ color: '#ffe3b4' })); b.position.y = th * 0.5; T.g.add(b); T.luz(0, 0.02, 0, [0, -1, 0], w * 0.5, d * 0.5, 1);
  },
  lampara_nube(T, w, d, h) {
    const ph = Math.min(h * 0.55, w * 0.62), geo = new THREE.SphereGeometry(0.5, 48, 28, 0, Math.PI * 2, 0, Math.PI * 0.7), p = geo.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(z, x), k = 1 - 0.06 * (1 + Math.sin(2 * a + 1)); p.setXYZ(i, x * w * k, (y + 0.294) / 0.794 * ph + (y < 0 ? ph * 0.1 * (1 + Math.sin(a)) * -y : 0), z * d * k); } geo.computeVertexNormals();
    T.m1.side = THREE.DoubleSide; T.pon(geo, T.m1); T.pon(new THREE.CylinderGeometry(0.003, 0.003, h - ph + 0.02, 6), T.liso('#1a1a1a'), 0, (h + ph) / 2 - 0.01, 0); if (T.on) { const b = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.33, w * 0.33, 0.004, 32), luzBase({ color: '#ffe9c4', side: THREE.DoubleSide })); b.position.y = ph * 0.16; b.scale.z = d / w; T.g.add(b); } T.luz(0, 0.01, 0, [0, -1, 0], w * 0.5, d * 0.5, 1);
  },
  lampara_plisada(T, w, d, h) {
    const ph = Math.min(h * 0.4, w * 0.26), k = 180, f = [[0.16, 0], [0.7, 0.22], [1, 0.72], [0.86, 0.9], [0.1, 1]], pos = [], idx = []; f.forEach(([r, y], j) => { for (let i = 0; i <= k; i++) { const a = i / k * 6.28319, q = r * (1 - (i % 2 ? 0.022 : 0)); pos.push(Math.cos(a) * w / 2 * q, y * ph, Math.sin(a) * d / 2 * q); if (j && i < k) { const c = j * (k + 1) + i, e = c - k - 1; idx.push(e, c, e + 1, e + 1, c, c + 1); } } });
    const g1 = new THREE.BufferGeometry(); g1.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g1.setIndex(idx); g1.computeVertexNormals(); T.pon(g1, new THREE.MeshStandardMaterial({ color: T.c1, roughness: 0.9, side: THREE.DoubleSide, emissive: '#ffbf78', emissiveIntensity: T.on ? 0.55 : 0 })); T.pon(new THREE.CylinderGeometry(0.003, 0.003, h - ph, 6), T.liso('#1a1a1a'), 0, (h + ph) / 2, 0); T.pon(new THREE.CylinderGeometry(w * 0.07, w * 0.07, 0.012, 24), T.liso('#2a211b', 0.5, 0.4), 0, 0.006, 0); T.luz(0, 0, 0, [0, -1, 0], w * 0.6, d * 0.6, 1);
  },
  muro_curvo(T, w, d, h) { cuerpoConLuz(T, redondeado(w, d, T.D.radio / 100, 22), h, T.m1, { arriba: true }); T.luz(0, 0.04, d / 2 + 0.03, [0, 0, 1], w * 0.9, 0.04, w); T.luz(0, h - 0.04, d / 2 + 0.03, [0, 0, 1], w * 0.9, 0.04, w); },
  muro_ondulado(T, w, d, h) {
    const gr = Math.min(T.D.grosor / 100, d * 0.8), A = (d - gr) / 2, k = 40 * T.D.ondas + 24, L = w - gr, eje = Array.from({ length: k + 1 }, (_, i) => { const x = -L / 2 + L * i / k; return [x, A * ondaZ(x, L, T.D.ondas)]; });
    const a = desplaza(eje, gr / 2, false), b = desplaza(eje, -gr / 2, false), fin = (c, sg) => { const [p, q] = sg > 0 ? [eje[k], eje[k - 1]] : [eje[0], eje[1]], an = Math.atan2(p[1] - q[1], p[0] - q[0]); return Array.from({ length: 9 }, (_, i) => { const t = an - Math.PI / 2 + Math.PI * (i + 1) / 10; return [c[0] + gr / 2 * Math.cos(t), c[1] + gr / 2 * Math.sin(t)]; }); };
    cuerpoConLuz(T, [...a, ...fin(eje[k], 1), ...b.reverse(), ...fin(eje[0], -1)], h, T.m1, { arriba: true, ret: Math.min(0.04, gr / 4) }); T.luz(0, 0.05, d / 2, [0, 0, 1], w * 0.9, 0.04, w);
  },
  volumen_flotante(T, w, d, h) { cuerpoConLuz(T, redondeado(w, d, T.D.radio / 100), h, T.m1, { arriba: true, zoc: 0.09, ret: 0.08 }); T.luz(0, 0.05, d / 2 + 0.02, [0, 0, 1], w * 0.9, 0.05, w); },
  columna_redonda(T, w, d, h) { cuerpoConLuz(T, ovalo(w, d), h, T.m1, { zoc: 0.04, ret: 0.03 }); },
  arcada_banco(T, w, d, h) {
    const n = Math.round(T.D.n), paso = w / n, pil = Math.min(0.16, paso * 0.12), aw = paso - pil, gr = T.D.banco ? Math.min(0.16, d * 0.35) : d * 0.75, zF = -d / 2, ah = h * 0.9, bancoH = 0.45, resp = 0.85;
    const arco = formaPared('arco', aw, ah), huecos = Array.from({ length: n }, (_, i) => arco.map(p => [p[0] - w / 2 + paso * (i + 0.5), p[1] + 0.004]));
    T.pon(enPared([[-w / 2, 0], [w / 2, 0], [w / 2, h], [-w / 2, h]], gr, huecos), T.m1, 0, 0, zF + 0.02); T.caja(w, h, 0.02, 0, 0, zF + 0.01, T.m1);
    if (T.D.banco) {
      const b = T.aca('bucle', T.c2), nog = T.aca('roble', '#8f6f4f'), fz = d - 0.08;
      T.caja(w - 0.02, bancoH - 0.16, fz - 0.06, 0, 0, zF + 0.04 + (fz - 0.06) / 2, nog); T.caja(w - 0.02, resp - bancoH, 0.06, 0, bancoH, zF + gr + 0.05, nog);
      const c = Math.max(1, Math.round(w / 0.9)), cw = w / c; for (let i = 0; i < c; i++) { T.caja(cw - 0.01, 0.16, fz - gr, -w / 2 + cw * (i + 0.5), bancoH - 0.16, zF + gr + 0.04 + (fz - gr) / 2, b, 0.05); T.caja(cw - 0.01, 0.3, 0.1, -w / 2 + cw * (i + 0.5), bancoH + 0.02, zF + gr + 0.13, b, 0.045); }
    }
    for (let i = 0; i < n; i++) { const x = -w / 2 + paso * (i + 0.5), y = T.D.banco ? resp : 0.02; T.tira(linea(x - aw / 2 + 0.02, x + aw / 2 - 0.02, y, zF + 0.05), false); T.bano(x - aw / 2 + 0.005, x + aw / 2 - 0.005, y, Math.min(y + 0.8, h * 0.62), zF + 0.024, 0.4); }
    T.luz(0, T.D.banco ? resp + 0.02 : 0.05, zF + gr * 0.6, [0, 1, 0], w * 0.95, 0.05, w);
  },
  hornacina_luz(T, w, d, h) {
    const m = 0.1, iw = w - 2 * m, ih = h - m - 0.08, recta = T.D.forma === 'recta', f = formaPared(recta ? 'recto' : 'arco', iw, ih).map(p => [p[0], p[1] + 0.08]), z0 = -d / 2;
    T.pon(enPared([[-w / 2, 0], [w / 2, 0], [w / 2, h], [-w / 2, h]], d - 0.02, [f]), T.m1, 0, 0, z0 + 0.02); T.caja(w, h, 0.02, 0, 0, z0 + 0.01, T.m1);
    const n = Math.round(T.D.baldas), util = recta ? ih : ih - iw / 2 * 0.55, nog = T.aca('nogal', T.c2);
    for (let i = 0; i <= n; i++) { const y = 0.08 + util * (i + 1) / (n + 1); if (i < n) T.caja(iw - 0.004, 0.03, d - 0.06, 0, y - 0.03, 0, nog); if (i < n || recta) { T.tira(linea(-iw / 2 + 0.03, iw / 2 - 0.03, y - 0.034, z0 + 0.035), false, 0.004); T.bano(-iw / 2 + 0.004, iw / 2 - 0.004, y - 0.034, y - 0.034 - Math.min(0.5, util / (n + 1) * 0.9), z0 + 0.024, 0.45); } }
    if (!recta) T.brillo(f.slice(2), -0.3, 'pared', z0 + 0.024, false, 0.4);
    T.luz(0, h * 0.6, z0 + 0.05, [0, 0, 1], iw * 0.9, 0.05, iw * (n + 1));
  },
  arco_luz(T, w, d, h) {
    const f = formaPared(T.D.forma, w, h), z0 = -d / 2, sep = Math.min(0.045, d * 0.6), abierto = T.D.forma === 'circulo' ? f : T.D.forma === 'arco' ? f.slice(1).concat([f[0]]) : f, cerr = T.D.forma === 'circulo';
    T.pon(enPared(f, d - sep), T.m1, 0, 0, z0 + sep); const lib = desplaza(abierto, -0.03, cerr); T.tira(lib.map(p => [p[0], p[1], z0 + sep * 0.6]), cerr); T.brillo(abierto, 0.42, 'pared', z0 + 0.003, cerr, 0.85, 0.03);
    T.luz(0, h * 0.98, z0 + 0.03, [0, 1, 0], w * 0.5, 0.04, w);
  },
  celosia_ladrillo(T, w, d, h) {
    const L = 0.24, H = 0.07, nx = Math.max(1, Math.round(w / (L * 0.96))), ny = Math.max(1, Math.round(h / H)), dx = w / nx, dy = h / ny, l = [], gi = T.D.giro * Math.PI / 180;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) l.push({ p: [-w / 2 + dx * (i + 0.5) + (j % 2 && i < nx - 1 ? dx / 2 : 0), dy * (j + 0.5), 0], r: [0, (j % 2 ? 1 : -1) * gi, 0], s: [Math.min(L, dx) * 0.9, dy * 0.88, Math.min(0.115, d)], c: tono(T, T.c1, 0.1) });
    T.varios(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.95 }), l);
    T.tira(linea(-w / 2, w / 2, 0.01, d / 2 + 0.03), false); T.bano(-w / 2, w / 2, 0, h * 0.6, d / 2 + 0.004, 0.1); T.luz(0, 0.03, d / 2 + 0.06, [0, 1, 0], w * 0.95, 0.05, w);
  },
  celosia_ceramica(T, w, d, h) {
    const p = T.D.pieza / 100, nx = Math.max(1, Math.round(w / p)), ny = Math.max(1, Math.round(h / p)), a = w / nx, b = h / ny, esq = 0.09, tipo = T.D.forma;
    const hueco = tipo === 'cuadrado' ? redondeado(a * (1 - 2 * esq), b * (1 - 2 * esq), Math.min(a, b) * 0.06, 4) : tipo === 'rombo' ? [[a * 0.42, 0], [0, b * 0.42], [-a * 0.42, 0], [0, -b * 0.42]] : ovalo(a * 0.82, b * 0.82, 28);
    const geo = enPared(redondeado(a * 0.985, b * 0.985, 0.004, 2), d, [hueco.slice().reverse()]), l = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) l.push({ p: [-w / 2 + a * (i + 0.5), b * (j + 0.5), -d / 2], c: tono(T, T.c1, 0.05) });
    T.varios(geo, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.6 }), l); T.tira(linea(-w / 2, w / 2, 0.01, -d / 2 - 0.04), false); T.luz(0, h / 2, -d / 2 - 0.06, [0, 0, 1], w * 0.9, 0.3, w);
  },
  malla_pared(T, w, d, h) {
    const p = T.D.paso / 100, nx = Math.max(1, Math.round(w / p)), ny = Math.max(1, Math.round(h / p)), r = 0.007, m = T.liso(T.c1, 0.45, 0.55), z = d / 2 - r, l = [];
    for (let i = 0; i <= nx; i++) l.push({ p: [-w / 2 + r + (w - 2 * r) * i / nx, h / 2, z], s: [1, h, 1] }); for (let j = 0; j <= ny; j++) l.push({ p: [0, r + (h - 2 * r) * j / ny, z - 0.012], r: [0, 0, Math.PI / 2], s: [1, w, 1] });
    for (const x of [-1, 1]) for (const y of [0.12, 0.88]) l.push({ p: [x * (w / 2 - 0.05), h * y, 0], r: [Math.PI / 2, 0, 0], s: [1.2, d, 1.2] }); T.varios(new THREE.CylinderGeometry(r, r, 1, 10), m, l);
  },
  costillas_luz(T, w, d, h) {
    const n = Math.round(T.D.n), gr = 0.14, R = Math.min(T.D.radio / 100, d - gr, h - gr), k = 16, zP = -d / 2; // en el plano lateral: a = fondo, y = alto
    const fuera = [[0, 0], [0, h - R - gr], ...Array.from({ length: k }, (_, i) => { const t = Math.PI - (i + 1) / k * Math.PI / 2; return [R + gr + (R + gr) * Math.cos(t), h - R - gr + (R + gr) * Math.sin(t)]; }), [d, h]], dentro = [[d, h - gr], ...Array.from({ length: k + 1 }, (_, i) => { const t = Math.PI / 2 + i / k * Math.PI / 2; return [R + gr + R * Math.cos(t), h - R - gr + R * Math.sin(t)]; }), [gr, 0]];
    const esp = 0.05, geo = enPared([...fuera, ...dentro], esp); geo.translate(0, 0, -esp / 2); geo.rotateY(-Math.PI / 2); const gu = T.m1.map ? uvMetros(geo) : geo;
    const canto = dentro.slice().reverse();
    for (let i = 0; i < n; i++) { const x = n === 1 ? 0 : -w / 2 + esp / 2 + (w - esp) * i / (n - 1); T.pon(gu, T.m1, x, 0, zP); T.tira(canto.map(p => [x + esp / 2 + 0.004, p[1], zP + p[0] - 0.02]), false, 0.004); }
    T.bano(-w / 2, w / 2, 0, h, zP + 0.004, 0.16); T.luz(0, h - gr - 0.03, 0, [0, -1, 0], w * 0.9, 0.1, w * 0.6);
  },
  caja_cristal(T, w, d, h) {
    const neg = T.liso(T.c1, 0.5, 0.4), p = 0.04, l = [], vid = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.03, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false });
    [[w, 0, d / 2, 0], [w, 0, -d / 2, 0], [d, w / 2, 0, 1], [d, -w / 2, 0, 1]].forEach(([L, x, z, g]) => {
      const n = Math.max(1, Math.round(L / (T.D.hoja / 100))); for (let i = 0; i <= n; i++) { const q = -L / 2 + L * i / n; l.push([p, h, p, g ? x : q, h / 2, g ? q : z]); }
      for (const y of T.D.techo ? [p / 2, h - p / 2] : [p / 2]) l.push(g ? [p, p, L, x, y, z] : [L, p, p, x, y, z]);
      const v = new THREE.Mesh(new THREE.PlaneGeometry(L, h), vid); v.position.set(x, h / 2, z); v.rotation.y = g ? Math.PI / 2 : 0; T.g.add(v);
    }); T.lote(l, neg);
  },
  techo_lamas(T, w, d, h) {
    const m = 0.12, iw = w - 2 * m, id = d - 2 * m, n = Math.max(2, Math.round(id / (T.D.paso / 100))), a = id / n; T.caja(iw, 0.015, id, 0, h - 0.015, 0, T.liso('#1b1816', 0.95));
    T.lote(Array.from({ length: n }, (_, i) => [iw, Math.max(0.03, h - 0.02), a * 0.5, 0, (h - 0.02) / 2, -id / 2 + a * (i + 0.5)]), T.m1);
    const c = redondeado(iw, id, 0); const marco = redondeado(w, d, 0); T.pon(enPlanta(marco, 0.02, [desplaza(c, 0.07).reverse()]), T.liso('#e8dfd0'), 0, h - 0.02, 0);
    T.tira([...linea(-iw / 2, iw / 2, h - 0.03, id / 2 + 0.03, 2), ...linea(iw / 2, -iw / 2, h - 0.03, -id / 2 - 0.03, 2)]); T.brillo(c, 0.3, 'suelo', h - 0.022, true, 0.9); T.luz(0, h - 0.03, id / 2 + 0.04, [0, -1, 0], iw, 0.05, iw); T.luz(0, h - 0.03, -id / 2 - 0.04, [0, -1, 0], iw, 0.05, iw);
  },
  techo_rejilla(T, w, d, h) {
    const p = T.D.paso / 100, nx = Math.max(1, Math.round(w / p)), nz = Math.max(1, Math.round(d / p)), e = 0.012, l = [];
    for (let i = 0; i <= nx; i++) l.push([e, h, d, -w / 2 + w * i / nx, h / 2, 0]); for (let j = 0; j <= nz; j++) l.push([w, h * 0.98, e, 0, h / 2, -d / 2 + d * j / nz]); T.lote(l, T.m1);
  },
  techo_vigas(T, w, d, h) {
    const n = Math.round(T.D.n), a = Math.min(0.14, w / n * 0.4), l = [];
    for (let i = 0; i < n; i++) { const x = -w / 2 + a / 2 + (w - a) * i / Math.max(1, n - 1); l.push([a, h - 0.025, d, x, (h - 0.025) / 2, 0]); for (const s of [-1, 1]) { const q = x + s * (a / 2 - 0.012); T.tira([[q, h - 0.012, -d / 2 + 0.02], [q, h - 0.012, d / 2 - 0.02]], false, 0.004); } T.brillo(redondeado(a, d, 0).map(p => [p[0] + x, p[1]]), 0.28, 'suelo', h - 0.003, true, 0.6, 0.01); }
    T.lote(l, T.m1); T.luz(0, h - 0.02, 0, [0, -1, 0], w * 0.8, d * 0.6, n * d * 0.5);
  },
  techo_bovedas(T, w, d, h) {
    const n = Math.round(T.D.n), a = w / n, v = Math.min(0.14, a * 0.14), iw = a - v, vh = Math.min(0.2, h * 0.35), f = h - vh, k = 28, neg = T.liso(T.c2, 0.9);
    const curva = Array.from({ length: k + 1 }, (_, i) => { const t = Math.PI - i / k * Math.PI; return [iw / 2 * Math.cos(t), f * Math.sin(t) * 0.94]; });
    for (let i = 0; i <= n; i++) T.caja(v, vh, d, Math.max(-w / 2 + v / 2, Math.min(w / 2 - v / 2, -w / 2 + a * i)), 0, 0, neg);
    let s = 0; const pos = [], uv = [], idx = []; curva.forEach((p, i) => { if (i) s += Math.hypot(p[0] - curva[i - 1][0], p[1] - curva[i - 1][1]); for (const z of [-d / 2, d / 2]) { pos.push(p[0], p[1], z); uv.push(z, s); } if (i) { const q = i * 2; idx.push(q - 2, q, q - 1, q - 1, q, q + 1); } });
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals(); const m = T.m1; m.side = THREE.DoubleSide;
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + a * (i + 0.5), b = new THREE.Mesh(geo, m); b.position.set(x, vh, 0); b.receiveShadow = true; T.g.add(b); for (const z of [-1, 1]) { const t = T.pon(enPared([...curva, ].reverse(), 0.02), T.liso('#d8c6ab'), x, vh, z * (d / 2 - 0.01) - 0.01); t.castShadow = false; }
      for (const sx of [-1, 1]) { const q = x + sx * (iw / 2 - 0.02); T.tira([[q, vh + 0.01, -d / 2 + 0.03], [q, vh + 0.01, d / 2 - 0.03]], false); }
      T.luz(x, vh + 0.03, 0, [0, 1, 0], iw * 0.8, d * 0.8, d);
    }
  },
  techo_ondulado(T, w, d, h) {
    const A = Math.min(d * 0.22, 0.6), k = 40 * T.D.ondas + 24, borde = Array.from({ length: k + 1 }, (_, i) => { const x = w / 2 - w * i / k; return [x, d / 2 - A + A * ondaZ(x, w, T.D.ondas)]; });
    const pts = [[-w / 2, -d / 2], [w / 2, -d / 2], ...borde]; T.pon(enPlanta(pts, h * 0.55), T.m1); T.pon(enPlanta([[-w / 2, -d / 2], [w / 2, -d / 2], ...borde.map(p => [p[0], p[1] - 0.12])], h * 0.45), T.liso('#cfc4b2'), 0, h * 0.55, 0);
    T.tira(borde.map(p => [p[0], h * 0.62, p[1] - 0.09]), false); const f = borde.slice().reverse(); T.brillo(f.map(p => [p[0], p[1] - 0.1]), -0.8, 'suelo', h - 0.003, false, 0.8); T.luz(0, h * 0.7, d / 2 - A, [0, 0, 1], w * 0.9, 0.05, w);
  },
  plafon_luz(T, w, d, h) { T.pon(enPlanta(redondeado(w, d, 0), h, [redondeado(w - 0.06, d - 0.06, 0).reverse()]), T.liso(T.c1, 0.6)); const m = T.lamina(w - 0.05, d - 0.05, 0, 0.012, 0, luzBase({ color: '#fdf6ea', side: THREE.DoubleSide })); m.rotation.x = Math.PI / 2; T.luz(0, 0, 0, [0, -1, 0], w * 0.95, d * 0.95, w * 3); },
  marco_luz(T, w, d, h) { const e = 0.05, a = redondeado(w, d, T.D.radio / 100, 20), b = desplaza(a, -e); T.pon(enPlanta(a, h, [b.slice().reverse()]), T.liso(T.c1, 0.5, 0.3), 0, 0, 0); const c = enPlanta(desplaza(a, -0.008), 0.004, [desplaza(a, -e + 0.008).reverse()]); const m = new THREE.Mesh(c, luzBase({ color: '#fff4de' })); m.position.y = -0.004; T.g.add(m); T.luz(0, -0.01, d / 2, [0, -1, 0], w, 0.05, w); T.luz(0, -0.01, -d / 2, [0, -1, 0], w, 0.05, w); },

  pared_numero(T, w, d, h) {
    T.caja(w, h, d, 0, 0, 0, T.m1); const t1 = String(T.D.txt || ''), t2 = String(T.D.txt2 || '');
    const mt = T.texto(w, h, (x, W, H) => { x.fillStyle = T.c1; x.fillRect(0, 0, W, H); x.fillStyle = T.c2; x.textBaseline = 'alphabetic'; let p = H * 0.5; const F = s => '700 ' + s + 'px "Helvetica Neue", Arial, sans-serif'; x.font = F(p); const an = x.measureText(t1).width; if (an > W * 0.66) p *= W * 0.66 / an; x.font = F(p); x.textAlign = 'right'; const an2 = x.measureText(t1).width; x.fillText(t1, W * 0.88, H * 0.74); x.font = F(p * 0.24); x.fillText(t2, Math.max(W * 0.06 + x.measureText(t2).width, W * 0.88 - an2 * 0.96), H * 0.74 - p * 0.8); });
    T.lamina(w, h, 0, h / 2, d / 2 + 0.002, mt);
  },
  relieve_logo(T, w, d, h, o) {
    const k0 = Math.min(w, h) * T.D.escala / 100, dx = T.D.dx / 100, dy = T.D.dy / 100 + h / 2, e = 0.0005, area = p => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2);
    const { F, trans } = dibujoDe(o), k1 = trans(k0, 0, dx, dy), tr = k1, gs = [];
    F.forEach(f => { const a = recorta(f.pts.map(tr), -w / 2, 0, w / 2, h); if (a.length < 3 || area(a) < 1e-4) return; const hs = (f.holes || []).map(q => recorta(q.map(tr), -w / 2 + e, e, w / 2 - e, h - e)).filter(q => q.length > 2 && area(q) > 1e-4); gs.push(enPared(a, d, hs)); });
    const u = fusionaSegura(gs); if (u) { u.translate(0, 0, -d / 2); T.pon(u, T.m1); }
  },
  carteles(T, w, d, h) {
    const n = 3, s = w * 0.05, a = (w - s * 2) / n, est = [[T.c2, '#17171a'], [T.c1, '#17171a'], ['#17171a', T.c2]];
    [T.D.txt, T.D.txt2, T.D.txt3].forEach((t, i) => {
      const x = -w / 2 + a / 2 + (a + s) * i, l = String(t || '').split('|'); T.caja(a, h, d, x, 0, 0, T.liso('#121214', 0.5));
      T.lamina(a - 0.03, h - 0.03, x, h / 2, d / 2 + 0.002, T.texto(a - 0.03, h - 0.03, (c, W, H) => { c.fillStyle = est[i][0]; c.fillRect(0, 0, W, H); c.fillStyle = est[i][1]; if (i === 0) { c.beginPath(); c.arc(W * 0.5, H * 0.62, W * 0.36, 0, 7); c.fill(); } if (i === 2) for (let q = 0; q < 4; q++) { c.beginPath(); const y = H * (0.42 + q * 0.13); c.moveTo(W * 0.1, y); c.lineTo(W * 0.62, y); c.lineTo(W * 0.5, y - H * 0.045); c.lineTo(W * 0.62, y - H * 0.045); c.lineTo(W * 0.9, y + H * 0.02); c.lineTo(W * 0.62, y + H * 0.085); c.lineTo(W * 0.5, y + H * 0.085); c.lineTo(W * 0.62, y + H * 0.04); c.lineTo(W * 0.1, y + H * 0.04); c.fill(); }
        let p = W * 0.42; const F = z => '900 ' + z + 'px "Archivo Black", "Helvetica Neue", Arial, sans-serif'; c.font = F(p); const an = Math.max(1, ...l.map(q => c.measureText(q).width)); p = Math.min(p, p * W * 0.84 / an); c.font = F(p); c.textBaseline = 'top'; l.forEach((q, j) => c.fillText(q, W * 0.08, H * 0.06 + j * p * 0.92)); }));
    });
  },

  espejo_luz(T, w, d, h) {
    espejoConLuz(T, formaPared(T.D.forma, w, h), w, d, h);
  },
  lampara_globos(T, w, d, h) {
    const n = Math.round(T.D.n), lat = T.liso(T.c2, 0.35, 0.9), gl = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.05, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }); T.pon(new THREE.CylinderGeometry(Math.min(w, d) * 0.22, Math.min(w, d) * 0.22, 0.025, 32), lat, 0, h - 0.0125, 0);
    for (let i = 0; i < n; i++) { const a = i * 2.4, q = n === 1 ? 0 : Math.sqrt((i + 0.5) / n), r = Math.min(w, d) * (n < 3 ? 0.2 : 0.17), x = Math.cos(a) * q * (w / 2 - r), z = Math.sin(a) * q * (d / 2 - r), y = r + (h * 0.55) * ((i * 5) % n) / n; T.pon(new THREE.CylinderGeometry(0.003, 0.003, h - y, 6), T.liso('#1a1a1a'), x, (h + y) / 2, z); const s = T.pon(new THREE.SphereGeometry(r, 28, 20), gl, x, y, z); s.scale.y = 0.8; s.castShadow = false; T.pon(new THREE.CylinderGeometry(r * 0.38, r * 0.38, 0.04, 24), lat, x, y + 0.02, z); const b = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.33, r * 0.36, 0.025, 24), luzBase({ color: '#fff0d2' })); b.position.set(x, y - 0.014, z); T.g.add(b); }
    T.luz(0, h * 0.3, 0, [0, -1, 0], w * 0.6, d * 0.6, 1);
  },
  lampara_fibra(T, w, d, h) {
    const ph = Math.min(h * 0.6, w * 0.9), r = w / 2, m = T.liso(T.c1, 0.95), perfil = t => r * (0.3 + 0.7 * Math.pow(Math.sin(Math.min(1, t * 1.15) * Math.PI / 2), 0.7)), gs = []; T.pon(new THREE.CylinderGeometry(0.003, 0.003, h - ph, 6), T.liso('#1a1a1a'), 0, (h + ph) / 2, 0);
    for (let j = 0; j <= 15; j++) { const t = j / 15, a = new THREE.TorusGeometry(perfil(t) - 0.005, 0.0055, 6, 48); a.rotateX(Math.PI / 2); a.translate(0, ph * (1 - t), 0); gs.push(a); }
    for (let i = 0; i < 30; i++) { const a = i / 30 * 6.283; gs.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 7 }, (_, j) => { const t = j / 6, q = perfil(t) - 0.005; return new THREE.Vector3(Math.cos(a + t * 0.5) * q, ph * (1 - t), Math.sin(a + t * 0.5) * q); })), 10, 0.0035, 4)); }
    T.pon(fusionaSegura(gs), m); const b = new THREE.Mesh(new THREE.SphereGeometry(Math.min(0.06, r * 0.3), 16, 12), luzBase({ color: '#ffe3b4' })); b.position.y = ph * 0.45; T.g.add(b); T.luz(0, 0.02, 0, [0, -1, 0], w * 0.5, w * 0.5, 1);
  },
  aplique_doble(T, w, d, h) {
    T.caja(w, h, d, 0, 0, 0, T.liso(T.c1, 0.5, 0.3), 0.004); const z = -d / 2 + 0.003; if (!T.on) return;
    for (const s of [1, -1]) { const y0 = s > 0 ? h : 0, L = 0.95, k = 10, pos = [0, y0 - s * 0.02, z], col = [0.95, 0.72, 0.42], idx = []; for (let i = 0; i <= k; i++) { const a = -0.42 + 0.84 * i / k; pos.push(Math.sin(a) * L, y0 + s * Math.cos(a) * L, z); col.push(0, 0, 0); if (i) idx.push(0, i, i + 1); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); const m = new THREE.Mesh(g, luzBase({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })); m.userData.ledPerim = true; m.raycast = () => {}; T.g.add(m); T.luz(0, s > 0 ? h + 0.01 : -0.01, 0, [0, s, 0], 0.06, 0.06, 0.5); }
  },

  mostrador_curvo(T, w, d, h) {
    const e = Math.min(0.45, d * 0.45), k = 48, fuera = Array.from({ length: k + 1 }, (_, i) => { const a = Math.PI - i / k * Math.PI; return [w / 2 * Math.cos(a), -d / 2 + d * Math.sin(a)]; }), dentro = Array.from({ length: k + 1 }, (_, i) => { const a = i / k * Math.PI; return [(w / 2 - e) * Math.cos(a), -d / 2 + (d - e) * Math.sin(a)]; }), pts = [...fuera, ...dentro];
    T.pon(enPlanta(pts, h - 0.09), T.m1, 0, 0.05, 0); const frente = desplaza(fuera, -0.05, false); T.pon(enPlanta([...frente.map((p, i) => (i === 0 || i === k ? [p[0] * 0.98, -d / 2 + 0.01] : p)), ...dentro], 0.05), T.liso('#1c1a18')); T.pon(enPlanta(pts, 0.04), matAcabado('piedra', T.c2), 0, h - 0.04, 0);
    T.tira(desplaza(fuera, 0.02, false).map((p, i) => [fuera[i][0] * 0.97, 0.035, -d / 2 + (fuera[i][1] + d / 2) * 0.97]), false); T.brillo(fuera.slice().reverse(), 0.4, 'suelo', 0.004, false, 0.6); T.brillo(fuera, 0.4, 'suelo', 0.004, false, 0.6); T.luz(0, 0.03, d / 2 + 0.02, [0, 0, 1], w * 0.6, 0.04, w);
  },
  mostrador_piedra(T, w, d, h) { cuerpoConLuz(T, redondeado(w, d, 0.01, 3), h, T.m1, { zoc: 0.08, ret: 0.07 }); T.luz(0, 0.05, d / 2 + 0.02, [0, 0, 1], w * 0.95, 0.05, w); },
  sofa_curvo(T, w, d, h) {
    const k = 44, f = d * 0.62, comba = d - f, eje = x => -d / 2 + f / 2 + comba * (1 - Math.cos((x / w) * Math.PI)) * 0.5 * (1.6), pts = [], att = [];
    for (let i = 0; i <= k; i++) { const x = -w / 2 + f / 2 + (w - f) * i / k; att.push([x, Math.min(d / 2 - f / 2, eje(x) + comba * 0.0)]); }
    const cont = (g, ini = 0, fin = k) => { const e = att.slice(ini, fin + 1), a = desplaza(e, g / 2, false), b = desplaza(e, -g / 2, false), tapa = (c, an) => Array.from({ length: 11 }, (_, i) => { const t = an - Math.PI / 2 + Math.PI * (i + 1) / 12; return [c[0] + g / 2 * Math.cos(t), c[1] + g / 2 * Math.sin(t)]; }); const n = e.length - 1; return [...a, ...tapa(e[n], Math.atan2(e[n][1] - e[n - 1][1], e[n][0] - e[n - 1][0])), ...b.reverse(), ...tapa(e[0], Math.atan2(e[0][1] - e[1][1], e[0][0] - e[1][0]))]; };
    const blando = (c, alto, y, bis) => { const g = new THREE.ExtrudeGeometry(formaDe(c.map(p => [p[0], -p[1]])), { depth: Math.max(0.01, alto - 2 * bis), bevelEnabled: true, bevelThickness: bis, bevelSize: bis, bevelOffset: -bis, bevelSegments: 5 }); g.rotateX(-Math.PI / 2); g.translate(0, y + bis, 0); return toCreasedNormals(g, 1); };
    T.pon(enPlanta(desplaza(cont(f), -0.06), 0.05), T.liso('#2a211b')); T.pon(blando(cont(f), h * 0.56 - 0.05, 0.05, 0.06), T.m1); pts.push(0);
    const res = att.map(p => p); const g0 = f * 0.3; att.splice(0, att.length, ...desplaza(res, f / 2 - g0 / 2, false)); T.pon(blando(cont(g0, 5, k - 5), h * 0.48, h * 0.52, 0.07), T.m1);
  },
  banco_ovalado(T, w, d, h) { cuerpoConLuz(T, redondeado(w, d, Math.min(w, d) / 2, 24), h, T.m1, { zoc: 0.09, ret: 0.08 }); T.luz(0, 0.05, d / 2, [0, 0, 1], w * 0.8, 0.05, w); },
  mesa_organica(T, w, d, h) { const f = Array.from({ length: 72 }, (_, i) => { const a = i / 72 * 2 * Math.PI, q = 0.88 + 0.07 * Math.sin(2 * a + 0.4) + 0.05 * Math.sin(3 * a + 1.5); return [w / 2 * q * Math.cos(a), d / 2 * q * Math.sin(a)]; }); const g = new THREE.ExtrudeGeometry(formaDe(f), { depth: 0.03, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelOffset: -0.02, bevelSegments: 5 }); g.rotateX(-Math.PI / 2); T.pon(toCreasedNormals(g, 1), T.m1, 0, h - 0.05, 0); for (const [x, z, r] of [[-w * 0.18, d * 0.02, 0.2], [w * 0.2, -d * 0.04, 0.15]]) T.pon(new THREE.CylinderGeometry(w * r * 0.8, w * r * 0.7, h - 0.06, 40), T.m1, x, (h - 0.06) / 2, z); },
  mancuernero_mueble(T, w, d, h) {
    const n = Math.round(T.D.n), met = T.liso(T.c2, 0.28, 0.95), neg = T.liso('#17171a', 0.6, 0.2), a = w / n; T.caja(w * 0.92, 0.06, d * 0.7, 0, 0, 0, neg); T.caja(w, h * 0.42, d * 0.8, 0, 0.06, -d * 0.06, T.m1); const cab = [], bar = [];
    [[h * 0.42 + 0.06, d * 0.16], [h * 0.78, -d * 0.2]].forEach(([y, z], j) => { const e = T.caja(w, 0.035, d * 0.5, 0, y, z, T.m1); e.rotation.x = 0.16; if (j) T.caja(w * 0.9, h * 0.36, 0.05, 0, h * 0.42, z - 0.05, T.m1); for (let i = 0; i < n; i++) { const r = Math.min(0.085, a * 0.36) * (0.62 + 0.38 * (i + 1) / n), x = -w / 2 + a * (i + 0.5), yy = y + 0.035 + r; for (const s of [-1, 1]) cab.push({ p: [x, yy + s * -0.013, z + s * 0.085], r: [Math.PI / 2 + 0.16, 0, 0], s: [r, 0.07, r] }); bar.push({ p: [x, yy, z], r: [Math.PI / 2 + 0.16, 0, 0], s: [0.015, 0.14, 0.015] }); } });
    T.varios(new THREE.CylinderGeometry(1, 1, 1, 28), met, cab); T.varios(new THREE.CylinderGeometry(1, 1, 1, 12), neg, bar);
  },
  taquillas_numeradas(T, w, d, h) {
    const b = T.D.banco ? 0.45 : 0.08, db = T.D.banco ? d * 0.72 : d, zT = -d / 2 + (T.D.banco ? d * 0.42 : d / 2), n = Math.max(1, Math.round(w / 0.4)), a = w / n, neg = T.liso(T.c2, 0.6), ah = h - b, puertas = [], cierre = [], fz = T.D.banco ? -d / 2 + d * 0.84 : d / 2; T.caja(w, ah, fz + d / 2 - 0.02, 0, b, (fz - d / 2) / 2 - 0.01, T.liso('#241d18')); void db; void zT;
    for (let f = 0; f < 2; f++) for (let i = 0; i < n; i++) { const x = -w / 2 + a * (i + 0.5), y = b + ah / 2 * f; puertas.push([a - 0.004, ah / 2 - 0.004, 0.018, x, y + ah / 4, fz - 0.009]); cierre.push([0.035, 0.06, 0.012, x + a * 0.32, y + ah / 4 - ah * 0.04, fz + 0.006]); }
    T.lote(puertas, T.m1); T.lote(cierre, neg);
    if (T.D.banco) { T.caja(w, 0.03, d, 0, b - 0.03, 0, T.m1); T.caja(w, b - 0.03, 0.02, 0, 0, -d / 2 + 0.2, neg); T.lote(Array.from({ length: n + 1 }, (_, i) => [0.018, b - 0.03, d * 0.6, Math.max(-w / 2 + 0.009, Math.min(w / 2 - 0.009, -w / 2 + a * i)), (b - 0.03) / 2, d * 0.19]), T.m1); T.lote([[w, 0.018, d * 0.6, 0, 0.21, d * 0.19], [w, 0.018, d * 0.6, 0, 0.02, d * 0.19]], T.m1); }
    if (typeof document === 'undefined') return; for (let f = 0; f < 2; f++) { const m = T.texto(w, 0.12, (x, W, H) => { x.clearRect(0, 0, W, H); x.fillStyle = T.c2; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = '700 ' + Math.min(H * 0.95, W / n * 0.34) + 'px "Helvetica Neue", Arial, sans-serif'; for (let i = 0; i < n; i++) x.fillText(String(Math.round(T.D.ini) + i * 2 + (f ? 0 : 1)), W / n * (i + 0.44), H / 2); }); m.transparent = true; m.alphaTest = 0.05; T.lamina(w, 0.12, 0, b + ah / 2 * (f + 1) - 0.14, fz + 0.003, m); }
  },
  tornos(T, w, d, h) { const n = Math.round(T.D.n), a = 0.16, p = (w - a) / n, v = new THREE.MeshPhysicalMaterial({ color: '#dfeef0', roughness: 0.05, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false }); for (let i = 0; i <= n; i++) { const x = -w / 2 + a / 2 + p * i; T.pon(enPared(redondeado(d, h, 0.05).map(q => [q[0], q[1] + h / 2]), a, [redondeado(d * 0.55, h * 0.5, 0.04).map(q => [q[0], q[1] + h * 0.44]).reverse()]), T.m1, x - a / 2, 0, 0).rotation.y = Math.PI / 2; T.caja(a * 0.6, 0.006, d * 0.2, x, h, d * 0.3, T.liso('#17171a', 0.2)); for (const s of i === 0 ? [1] : i === n ? [-1] : [-1, 1]) { const L = p / 2 - a / 2 - 0.02, m = T.pon(new THREE.BoxGeometry(L, h * 0.6, 0.012), v, x + s * (a / 2 + L / 2), h * 0.55, 0); m.castShadow = false; } } },

  olivo(T, w, d, h) {
    const mh = Math.min(0.5, h * 0.2), mr = Math.min(w, d) * 0.28; T.pon(vasija([[0, 0], [0.86, 0], [0.97, 0.12], [1, 0.9], [0.98, 1], [0.9, 1], [0.88, 0.88], [0, 0.88]], mh, mr), T.m1); T.pon(new THREE.CylinderGeometry(mr * 0.88, mr * 0.88, 0.01, 32), T.liso('#2c211a', 1), 0, mh * 0.93, 0);
    const cor = T.liso('#6f6152', 1), base = mh * 0.9, ry = (h - base) * 0.33, cy = h - ry, ramas = [], puntas = [];
    ramas.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0, base, 0], [0.05, base + (cy - base) * 0.35, 0.03], [-0.04, base + (cy - base) * 0.7, -0.02], [0.02, cy - ry * 0.35, 0]].map(p => new THREE.Vector3(...p))), 18, Math.max(0.04, w * 0.032), 9));
    for (let i = 0; i < 11; i++) { const a = i * 2.4, q = 0.45 + 0.4 * T.r(), e = [Math.cos(a) * w * 0.5 * q, cy + ry * (-0.35 + 0.95 * T.r()), Math.sin(a) * d * 0.5 * q], b0 = base + (cy - base) * (0.55 + 0.3 * T.r()); ramas.push(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, b0, 0), new THREE.Vector3(e[0] * 0.35, (b0 + e[1]) / 2 + 0.08, e[2] * 0.35), new THREE.Vector3(...e)), 9, w * 0.011, 6)); puntas.push(e); } T.pon(fusionaSegura(ramas), cor);
    hojaFina = hojaFina || geoHoja(0.12, 0.25, 4, 0.9); const l = [], cum = Math.round(150 * T.D.dens / 100), ax = w / 2 * 0.86, az = d / 2 * 0.86;
    for (let i = 0; i < cum; i++) { const u = T.r() * 2 - 1, a = T.r() * 6.283, q = Math.cbrt(0.25 + 0.75 * T.r()), s = Math.sqrt(1 - u * u), bulto = 0.88 + 0.12 * Math.sin(a * 3 + u * 4), cx = Math.cos(a) * s * q * ax * bulto, cyy = cy + u * q * ry * 0.9, cz = Math.sin(a) * s * q * az * bulto, luzA = (u * q + 1) / 2; for (let k = 0; k < 26; k++) l.push({ p: [cx + (T.r() - 0.5) * 0.34, cyy + (T.r() - 0.5) * 0.24, cz + (T.r() - 0.5) * 0.34], r: [T.r() * 2.4 - 1.2, T.r() * 6.283, T.r() * 3], s: 0.085 + T.r() * 0.05, c: tono(T, T.c2, 0.12).offsetHSL(0, 0, -0.07 + luzA * 0.1) }); }
    T.varios(hojaFina, matHoja(0.7), l);
  },
  platanera(T, w, d, h) { const mh = Math.min(0.62, h * 0.29), mr = Math.min(w, d) * 0.19; T.pon(vasija([[0, 0], [0.66, 0], [0.86, 0.4], [1, 0.92], [1, 1], [0.92, 1], [0.9, 0.9], [0, 0.9]], mh, mr), T.m1); T.pon(new THREE.CylinderGeometry(mr * 0.9, mr * 0.9, 0.01, 28), T.liso('#2c211a', 1), 0, mh * 0.93, 0); platanera(T, 0, mh * 0.92, 0, (h - mh) * 1.12, Math.min(w, d) * 0.62, Math.round(T.D.n), T.c2); },
  strelitzia_media(T, w, d, h) { const mh = Math.min(0.42, h * 0.22), mr = Math.min(0.2, Math.min(w, d) * 0.23); maceta(T, mh, mr); platanera(T, 0, mh * 0.94, 0, (h - mh) * 1.1, Math.min(w, d) * 0.66, Math.round(T.D.n), T.c2); },
  monstera(T, w, d, h) { const mh = Math.min(0.36, h * 0.36), mr = Math.min(0.19, Math.min(w, d) * 0.21); maceta(T, mh, mr); monstera(T, 0, mh * 0.94, 0, h - mh, Math.min(w, d) * 0.52, Math.round(T.D.n), T.c2); },
  gramineas(T, w, d, h) { const mh = h * 0.32; T.caja(w, mh, d, 0, 0, 0, T.m1, 0.01); T.caja(w - 0.03, 0.01, d - 0.03, 0, mh - 0.004, 0, T.liso('#2c211a', 1)); matas(T, -w / 2 + 0.05, w / 2 - 0.05, -d / 2 + 0.05, d / 2 - 0.05, mh, h - mh, Math.round(620 * w * T.D.dens / 100), T.c2, 0.012); },
  jardinera_curva(T, w, d, h) {
    const mh = Math.min(0.45, h * 0.32), c = redondeado(w, d, Math.min(w, d) / 2, 22); cuerpoConLuz(T, c, mh, T.m1, { zoc: 0.05, ret: 0.05 }); T.pon(enPlanta(desplaza(c, -0.03), 0.012), T.liso('#2c211a', 1), 0, mh - 0.004, 0); const n = Math.max(1, Math.round(w / 0.75 * T.D.dens / 100)), L = w - d * 0.8;
    for (let i = 0; i < n; i++) platanera(T, -L / 2 + L * (n === 1 ? 0.5 : i / (n - 1)), mh, (T.r() - 0.5) * d * 0.25, (h - mh) * (0.62 + 0.45 * ((i * 2) % 3) / 2), Math.min(d * 0.62, 0.55), 8, T.c2); matas(T, -L / 2, L / 2, -d * 0.35, d * 0.35, mh, (h - mh) * 0.42, Math.round(110 * w * T.D.dens / 100), new THREE.Color(T.c2).offsetHSL(0.02, 0.05, 0.06), 0.035); T.luz(0, 0.03, d / 2, [0, 0, 1], w * 0.8, 0.04, w);
  },
  jardin_seco(T, w, d, h) {
    T.pon(enPlanta(redondeado(w, d, 0), 0.06, [redondeado(w - 0.02, d - 0.02, 0).reverse()]), T.liso('#17171a', 0.6)); T.caja(w - 0.02, 0.035, d - 0.02, 0, 0, 0, T.liso(T.c1, 1)); const l = [], n = Math.min(3500, Math.round(w * d * 750)); for (let i = 0; i < n; i++) l.push({ p: [(T.r() - 0.5) * (w - 0.06), 0.036 + T.r() * 0.014, (T.r() - 0.5) * (d - 0.06)], r: [T.r() * 3, T.r() * 6, T.r() * 3], s: [0.018 + T.r() * 0.018, 0.012 + T.r() * 0.01, 0.018 + T.r() * 0.016], c: tono(T, T.c1, 0.14) }); T.varios(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.95, flatShading: true }), l);
    const m = matAcabado('piedra', '#9a9184'), R = Math.round(T.D.rocas); for (let i = 0; i < R; i++) { const t = Math.min(d * 0.62, w / Math.max(2, R) * 0.62) * (0.65 + 0.5 * T.r()); roca(T, (i + 0.5) / R * w * 0.86 - w * 0.43, 0.03, (T.r() - 0.5) * (d - t) * 0.6, t * 1.2, t * 0.75, t, m); }
    if (T.D.plantas) { platanera(T, -w * 0.36, 0.04, -d * 0.2, h, Math.min(d * 0.6, 0.6), 9, T.c2); if (w > 1.8) platanera(T, w * 0.3, 0.04, -d * 0.22, h * 0.72, Math.min(d * 0.55, 0.5), 8, T.c2); matas(T, w * 0.02, w * 0.16, -d * 0.1, d * 0.2, 0.04, h * 0.32, 90, '#8d9a5b', 0.01); }
  },
  rama_jarron(T, w, d, h) {
    const jh = h * 0.3, jr = Math.min(w, d) * 0.17; T.pon(vasija(JARRONES[0], jh, jr), T.m1); hojaFina = hojaFina || geoHoja(0.12, 0.25, 4, 0.9); const gs = [], l = [], cor = T.liso('#4a3a2c', 1);
    for (let i = 0; i < 5; i++) { const a = -0.9 + i * 0.5 + T.r() * 0.3, al = h * (0.7 + 0.28 * T.r()), sx = Math.sin(a) * w * 0.44, sz = (T.r() - 0.5) * d * 0.7, c = new THREE.CatmullRomCurve3([[0, jh * 0.8, 0], [sx * 0.25, jh + (al - jh) * 0.35, sz * 0.2], [sx * 0.6, jh + (al - jh) * 0.7, sz * 0.7], [sx, al, sz]].map(p => new THREE.Vector3(...p))); gs.push(new THREE.TubeGeometry(c, 16, 0.0045, 5)); for (let k = 0; k < 40; k++) { const t = 0.35 + 0.65 * T.r(), p = c.getPoint(t); l.push({ p: [p.x + (T.r() - 0.5) * 0.1, p.y + (T.r() - 0.5) * 0.08, p.z + (T.r() - 0.5) * 0.1], r: [T.r() * 2 - 1, T.r() * 6.283, T.r() * 2], s: [0.075, 0.05, 0.05], c: tono(T, T.c2, 0.12) }); } }
    T.pon(fusionaSegura(gs), cor); T.varios(hojaFina, matHoja(0.75), l);
  },
  musgo_circular(T, w, d, h) {
    const hu = T.D.hueco / 100, a = ovalo(w, h, 80).map(p => [p[0], p[1] + h / 2]), b = hu > 0.02 ? ovalo(w * hu, h * hu, 64).map(p => [p[0], p[1] + h / 2]) : null; T.pon(enPared(a, d * 0.4, b ? [b.slice().reverse()] : []), T.liso(new THREE.Color(T.c1).offsetHSL(0, 0, -0.1), 1), 0, 0, -d / 2); const l = [], n = Math.min(2600, Math.round(w * h * 420 * (1 - hu * hu))); for (let i = 0; i < n; i++) { const q = Math.sqrt(hu * hu + (1 - hu * hu) * T.r()) * 0.98, t = T.r() * 6.283; l.push({ p: [w / 2 * q * Math.cos(t), h / 2 + h / 2 * q * Math.sin(t), -d / 2 + d * 0.42], r: [T.r() * 3, T.r() * 3, T.r() * 3], s: [0.03 + T.r() * 0.035, 0.03 + T.r() * 0.03, Math.min(d * 0.5, 0.02 + T.r() * 0.03)], c: tono(T, T.c1, 0.16) }); }
    T.varios(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, flatShading: true }), l); T.brillo(a, 0.35, 'pared', -d / 2 + 0.003, true, 0.7, 0.02); if (b) { T.tira(desplaza(b, 0.01).map(p => [p[0], p[1], -d / 2 + 0.02])); T.brillo(b, -0.3, 'pared', -d / 2 + 0.003, true, 0.7); }
  },

  pileta_obra(T, w, d, h) {
    const a = redondeado(w, d, T.D.radio / 100, 20), e = Math.min(T.D.muro / 100, Math.min(w, d) * 0.35), b = desplaza(a, -e), z = 0.05; T.pon(enPlanta(desplaza(a, -0.05), z), T.liso('#1c1a18')); T.pon(enPlanta(a, h - z, [b.slice().reverse()]), T.m1, 0, z, 0); T.pon(enPlanta(desplaza(b, 0.002), 0.03), T.m1, 0, 0.12, 0);
    const ag = T.pon(enPlanta(desplaza(b, 0.001), 0.004), new THREE.MeshPhysicalMaterial({ color: '#2f6f78', roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.72, envMapIntensity: 1.5 }), 0, h - 0.12, 0); ag.castShadow = false; T.tira(pts3(desplaza(a, -0.025), z * 0.7)); T.brillo(a, 0.4, 'suelo', 0.004, true, 0.55, 0.05); T.tira(pts3(desplaza(b, -0.008), h - 0.09), true, 0.004); T.luz(0, h - 0.1, 0, [0, 1, 0], w * 0.6, d * 0.5, w);
  },
  banera_madera(T, w, d, h) {
    const k = 56, pos = [], uv = [], idx = [], ring = [[0.86, 0], [0.92, 0.25], [1, 1], [0.95, 1], [0.86, 0.3], [0.8, 0.16]]; ring.forEach(([s, y], j) => { for (let i = 0; i <= k; i++) { const a = i / k * 6.2832, p = Math.abs(Math.cos(a)) > 0.7 ? 1.08 : 1; pos.push(Math.cos(a) * w / 2 * s, y * h * (y === 1 ? 0.93 * p : 1), Math.sin(a) * d / 2 * s); uv.push(i / k * 4.2, j * 0.3); if (j && i < k) { const q = j * (k + 1) + i, r = q - k - 1; idx.push(r, q, r + 1, r + 1, q, q + 1); } } });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); const mt = T.m1; mt.side = THREE.DoubleSide; const m = new THREE.Mesh(g, mt); m.castShadow = m.receiveShadow = true; T.g.add(m);
    const ag = T.pon(new THREE.CylinderGeometry(1, 1, 0.004, 48), new THREE.MeshPhysicalMaterial({ color: '#4b7f86', roughness: 0.04, transparent: true, opacity: 0.8, envMapIntensity: 1.5 }), 0, h * 0.78, 0); ag.scale.set(w / 2 * 0.92, 1, d / 2 * 0.92); ag.castShadow = false;
  },

  jarrones(T, w, d, h) { const n = Math.round(T.D.n), a = w / n, m3 = T.aca('mortero', T.c2), al = [1, 0.62, 0.8, 0.5, 0.7]; for (let i = 0; i < n; i++) { const jh = h * al[i], r = Math.min(a * 0.48, d / 2) * (i % 2 ? 1 : 0.92); T.pon(vasija(JARRONES[(i * 2) % 3], jh, r), i % 3 === 1 ? m3 : T.m1, -w / 2 + a * (i + 0.5), 0, (i % 2 ? 1 : -1) * Math.max(0, d / 2 - r) * 0.6).material.side = THREE.DoubleSide; } },
  libros_pieza(T, w, d, h) { const e = Math.min(0.04, h * 0.2), cs = [T.c2, T.c1, '#8a6b52']; cs.forEach((c, i) => { const s = 1 - i * 0.07, q = T.caja(w * s, e * 0.94, d * s, 0, e * i, 0, T.liso(c, 0.8), 0.003); q.rotation.y = (i - 1) * 0.07; T.caja(w * s * 0.985, e * 0.7, d * s * 0.99, 0.004, e * (i + 0.12), 0.003, T.liso('#efe8da', 1)).rotation.y = (i - 1) * 0.07; }); const R = Math.max(0.02, (h - e * 3) / 2), t = T.pon(new THREE.TorusGeometry(R * 0.68, R * 0.32, 18, 40), matAcabado('mortero', '#d8cbb6'), 0, e * 3 + R, 0); t.rotation.y = 0.5; },
  cuadro_figura(T, w, d, h) {
    const f = 0.02; T.caja(w, h, d, 0, 0, 0, T.liso('#17171a', 0.5)); T.lamina(w - 2 * f, h - 2 * f, 0, h / 2, d / 2 + 0.002, T.texto(w - 2 * f, h - 2 * f, (x, W, H) => {
      x.fillStyle = T.c1; x.fillRect(0, 0, W, H); x.save(); x.scale(W, H); const b = (c, p) => { x.fillStyle = c; x.beginPath(); x.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 6) x.bezierCurveTo(...p.slice(i, i + 6)); x.closePath(); x.fill(); };
      b('#b98d6a', [0, 0.72, 0.2, 0.6, 0.45, 0.78, 1, 0.62, 1, 0.8, 1, 0.9, 1, 1, 0.6, 1, 0.3, 1, 0, 1]); b(T.c2, [0.1, 1, 0.12, 0.76, 0.28, 0.7, 0.42, 0.67, 0.5, 0.7, 0.62, 0.7, 0.68, 0.68, 0.84, 0.72, 0.92, 0.82, 0.93, 1]); // hombros
      b('#c99b7a', [0.42, 0.7, 0.45, 0.62, 0.44, 0.56, 0.43, 0.5, 0.52, 0.5, 0.6, 0.5, 0.64, 0.55, 0.62, 0.6, 0.63, 0.64, 0.66, 0.69, 0.58, 0.74, 0.5, 0.74, 0.42, 0.7]); // cuello
      b('#d9b090', [0.36, 0.36, 0.34, 0.2, 0.46, 0.14, 0.56, 0.14, 0.72, 0.14, 0.74, 0.28, 0.72, 0.4, 0.7, 0.52, 0.62, 0.59, 0.55, 0.59, 0.45, 0.59, 0.37, 0.5, 0.36, 0.36]); b('#a86f52', [0.56, 0.14, 0.72, 0.14, 0.74, 0.28, 0.72, 0.4, 0.7, 0.52, 0.62, 0.59, 0.55, 0.59, 0.53, 0.5, 0.6, 0.45, 0.545, 0.42, 0.57, 0.34, 0.54, 0.24, 0.56, 0.14]); // rostro en dos planos
      b('#241d1b', [0.33, 0.36, 0.28, 0.16, 0.42, 0.07, 0.58, 0.08, 0.78, 0.09, 0.8, 0.3, 0.73, 0.4, 0.74, 0.28, 0.66, 0.24, 0.56, 0.22, 0.46, 0.2, 0.38, 0.26, 0.33, 0.36]); x.fillStyle = '#241d1b'; x.fillRect(0.41, 0.345, 0.1, 0.007); x.fillRect(0.59, 0.345, 0.09, 0.007); b('#7d2f2f', [0.49, 0.5, 0.53, 0.485, 0.58, 0.485, 0.62, 0.5, 0.58, 0.52, 0.53, 0.52, 0.49, 0.5]); x.restore();
      for (let i = 0; i < 2600; i++) { x.fillStyle = i % 2 ? 'rgba(255,245,230,.05)' : 'rgba(30,15,8,.05)'; const q = T.r; x.fillRect(q() * W, q() * H, 2 + q() * W * 0.05, 1.5); }
    }));
  },
};
export function construirPiezaRanuse(o, iluminado = true) {
  const T = taller(o, iluminado), M = PIEZAS_RANUSE[o.deco.kind].m, medida = [o.w || M[0], o.alto || M[2], o.d || M[1]].map(v => v / 100);
  HACE[o.deco.kind](T, Math.max(0.05, (o.w || M[0]) / 100), Math.max(0.02, (o.d || M[1]) / 100), Math.max(0.03, (o.alto || M[2]) / 100), o);
  if (PIEZAS_RANUSE[o.deco.kind].g === G.verde) ajustaFollaje(T.g, medida);
  return T.g;
}
// las hojas crecen al azar: si la planta se sale de su medida se encogen las posiciones hacia el centro, sin deformar macetas
function ajustaFollaje(g, [w, h, d]) {
  const M = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  g.traverse(m => {
    if (!m.isInstancedMesh || !m.count) return;
    m.geometry.computeBoundingBox(); const b = m.geometry.boundingBox, v = new THREE.Vector3();
    for (let i = 0; i < m.count; i++) {
      m.getMatrixAt(i, M); M.decompose(p, q, s); let ex = 0, ez = 0, ey = 0;
      for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) { v.set(x, y, z).multiply(s).applyQuaternion(q); ex = Math.max(ex, Math.abs(p.x + v.x)); ez = Math.max(ez, Math.abs(p.z + v.z)); ey = Math.max(ey, p.y + v.y); }
      const kx = Math.min(1, w / 2 / Math.max(ex, 1e-6)), kz = Math.min(1, d / 2 / Math.max(ez, 1e-6)), ky = ey > h && ey > p.y ? Math.max(0.35, (h - p.y) / (ey - p.y)) : 1, k = Math.max(0.35, Math.min(kx, kz, ky));
      if (k < 1) m.setMatrixAt(i, M.compose(p, q, s.multiplyScalar(k)));
    }
    m.instanceMatrix.needsUpdate = true;
  });
}

/* ── miniaturas del catálogo: un solo lienzo 3D que dibuja cada pieza una vez ── */
const minis = new Map(); let foto = null, cola = Promise.resolve();
export function miniaturaPieza(kind) {
  if (minis.has(kind)) return minis.get(kind);
  const p = cola.then(() => new Promise(ok => setTimeout(() => {
    try {
      if (!foto) {
        const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); r.setSize(240, 180); r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05; const s = new THREE.Scene(); s.background = new THREE.Color('#4a443e');
        s.add(new THREE.HemisphereLight('#fff4e4', '#6b6058', 2.1)); const l = new THREE.DirectionalLight('#fff0da', 2.4); l.position.set(3, 5, 6); s.add(l); foto = { r, s, c: new THREE.PerspectiveCamera(30, 240 / 180, 0.01, 60) };
      }
      const P = PIEZAS_RANUSE[kind], g = construirPiezaRanuse({ id: kind, w: P.m[0], d: P.m[1], alto: P.m[2], color: P.op.some(q => q.frase) ? '#e8d3b4' : P.c, deco: { ...decoInicial(kind), ...(kind === 'letras_vaciadas' ? { alto: 190, dy: 0 } : {}) } }), b = new THREE.Box3(new THREE.Vector3(-P.m[0] / 200, 0, -P.m[1] / 200), new THREE.Vector3(P.m[0] / 200, P.m[2] / 100, P.m[1] / 200)), c = b.getCenter(new THREE.Vector3()), t = b.getSize(new THREE.Vector3()).length();
      if (P.m[2] < P.m[0] / 5) foto.c.zoom = 1.5; else foto.c.zoom = 1; foto.c.updateProjectionMatrix(); // piezas muy apaisadas: más cerca
      g.traverse(q => { if (q.userData.espejoDeco) q.material = new THREE.MeshBasicMaterial({ color: '#aeb9bd' }); });
      foto.s.add(g); const abajo = P.g === 'Techos' ? -0.55 : 0.28; foto.c.position.set(c.x + t * 0.75, c.y + t * abajo, c.z + t * 1.75); foto.c.lookAt(c); foto.r.render(foto.s, foto.c); const u = foto.r.domElement.toDataURL('image/jpeg', 0.85); foto.s.remove(g); g.traverse(q => q.geometry?.dispose()); ok(u);
    } catch (e) { console.warn('miniatura', kind, e); ok(null); }
  }, 0)));
  cola = p; minis.set(kind, p); return p;
}
