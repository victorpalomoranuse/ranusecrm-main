import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import api from '../services/api';
import { construirCesped, cespedPorDefecto, aplicaPresetMarcaje } from '../components/cesped3d';
import { construirRack } from '../components/rack3d';
import { construirSauna } from '../components/sauna3d';
import { construirMueble } from '../components/mueble3d';
import { construirDeco } from '../components/deco3d';
import { construirEscalada } from '../components/escalada3d';
import { construirCortina } from '../components/cortinas3d';
import { construirRevest } from '../components/revestimientos';
import { geometriaExtr } from '../components/modelar3d';
import { creaAcabados, proyectaUV } from '../components/acabadosLigera';
// lo que se construye en el editor 3D (sauna, muebles de cocina y a medida, decoración…): aquí se monta con las mismas piezas
const CONSTRUYE = { sauna: o => construirSauna(o), mueble: (o, A, tx) => construirMueble(o, A.texturas(tx), false, A.aux), deco: o => construirDeco(o, false), escalada: o => construirEscalada(o), cortina: o => construirCortina(o), rack: o => construirRack(o) };
import { VisorFoto, limpiaNombreRender } from '../components/VisorFoto';
import { transicionRender } from '../utils/transicionRender';

// solo las máquinas de entrenar van en negro; muebles, sofás, plantas y decoración se ven con su material
const DE_ENTRENAR = new Set(['cardio', 'pin', 'discos', 'poleas', 'libre', 'multifuncional', 'funcional']);
// Maqueta ligera para el cliente: una página sencilla (sin el visor del editor) con el edificio por plantas, muros bajos y las máquinas
// con modelos aligerados y coloreadas por grupo muscular. Se dibuja con muy pocos recursos, igual en un móvil que en un ordenador.
const CM = 0.01;
// superficie destinada a cada zona: las máquinas de un mismo grupo que están a menos de 2 m se agrupan y se mide el casco que las rodea (con 60 cm de margen)
// máquinas juntas de una misma clase = una zona, con el contorno que la rodea
function zonasDeClase(equipos, clave) {
  const res = [];
  const casco = (pts) => { const P = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]); if (P.length < 3) return P; const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], up = []; for (const q of P) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); } for (const q of [...P].reverse()) { while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); } return lo.slice(0, -1).concat(up.slice(0, -1)); };
  const area = (h) => { let a = 0; for (let i = 0; i < h.length; i++) { const p = h[i], q = h[(i + 1) % h.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a) / 2; };
  const grupos = {}; equipos.filter(e => !e.cesped && !e.oc && !e.esc && clave(e)).forEach(e => (grupos[clave(e)] = grupos[clave(e)] || []).push(e));
  for (const [g, l] of Object.entries(grupos)) {
    const padre = l.map((_, i) => i), raiz = i => (padre[i] === i ? i : (padre[i] = raiz(padre[i])));
    for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) if (Math.hypot(l[i].cx - l[j].cx, l[i].cy - l[j].cy) < Math.max(200, (Math.max(l[i].w, l[i].d) + Math.max(l[j].w, l[j].d)) / 2 + 120)) padre[raiz(i)] = raiz(j);
    const cl = {}; l.forEach((e, i) => (cl[raiz(i)] = cl[raiz(i)] || []).push(e));
    for (const ms of Object.values(cl)) { const pts = []; ms.forEach(e => { const c = Math.cos(-e.rot * Math.PI / 180), s = Math.sin(-e.rot * Math.PI / 180), hw = e.w / 2 + 30, hd = e.d / 2 + 30; [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].forEach(([x, z]) => pts.push([e.cx + x * c - z * s, e.cy + x * s + z * c])); }); const h = casco(pts); res.push({ g, pts: h, area: area(h) / 10000, n: ms.length, x: ms.reduce((a, e) => a + e.cx, 0) / ms.length, y: ms.reduce((a, e) => a + e.cy, 0) / ms.length }); }
  }
  return res;
}
function m2PorGrupo(equipos) { const res = {}; zonasDeClase(equipos, e => e.grupo).forEach(z => { res[z.g] = (res[z.g] || 0) + z.area; }); return res; }
// recorrido «cómo está pensado»: si una máquina no tiene músculo puesto, se reconoce por el nombre
const musculoDe = e => (e.grupo && e.grupo !== 'Otros') ? e.grupo : /hip thrust|prensa|hack|femoral|abductor|aductor|extensi[oó]n de p|squat|sentadilla|gl[uú]teo|pierna|leg /i.test(e.n || '') ? 'Pierna' : /pecho|press banca|chest|incline press/i.test(e.n || '') ? 'Pecho' : /remo|row|dorsal|espalda|back|jal[oó]n/i.test(e.n || '') ? 'Espalda' : /b[ií]ceps|tr[ií]ceps|bicep|tricep/i.test(e.n || '') ? 'Brazos' : null;
const PASOS = [
  { modo: 'tipo', titulo: 'Zonas por tipo', texto: 'Primero se junta lo que se usa igual: máquinas de pin con máquinas de pin, discos con discos, cardio y peso libre. Se encuentra todo y se mueve menos material.' },
  { modo: 'musculo', titulo: 'Dentro, por músculo', texto: 'Dentro de cada zona, las máquinas del mismo grupo muscular van juntas: se encadena el entrenamiento sin cruzar la sala.' },
  { modo: 'musculo', titulo: 'Lo fuerte, separado', texto: 'Los esfuerzos más grandes se alejan entre sí para que no coincidan en el mismo punto: hay sitio para cargar, descansar y pasar.' },
];
const GRUPO_COLOR = { Pecho: '#d9534f', Espalda: '#2f7fc4', Hombro: '#e08a1e', Brazos: '#8e5bc7', Pierna: '#3a9d5d', 'Glúteo': '#d6458f', Abdomen: '#c9a21a', Cardio: '#1fa6a0', Funcional: '#6b7a8c', 'Peso libre': '#c48a2c', Multifuncional: '#4f6bd8', Mobiliario: '#a9825a', Wellness: '#5fb3c9', Otros: '#8d8780' };
// vista por tipo de máquina (de pin, de discos, almacenaje…): si nadie lo ha clasificado, los soportes y accesorios se reconocen por el nombre
const TIPO = { cardio: ['Cardio', '#1fa6a0'], pin: ['Máquinas de pin', '#7a64c4'], discos: ['Máquinas de discos', '#d9774f'], poleas: ['Poleas', '#3f84c9'], libre: ['Peso libre', '#c48a2c'], multifuncional: ['Multifuncional', '#4f6bd8'], funcional: ['Funcional', '#6b7a8c'], accesorios: ['Accesorios', '#8aa05a'], almacenaje: ['Almacenaje', '#d8c24a'], mobiliario: ['Mobiliario', '#a9825a'], wellness: ['Sauna y wellness', '#5fb3c9'], otro: ['Otros', '#8d8780'] };
const tipoDe = e => (e.tipo && e.tipo !== 'otro' && TIPO[e.tipo]) ? e.tipo : /all[\s-]*in[\s-]*one|multi[\s-]?estaci|multi[\s-]?gym|multifunci/i.test(e.n || '') ? 'multifuncional' : /sauna|ba[ñn]o de hielo|ice ?bath|jacuzzi|\bspa\b/i.test(e.n || '') ? 'wellness' : /cocina|mueble|sof[aá]|\bmesa\b|silla|taquilla|mostrador|recepci|nevera|encimera/i.test(e.n || '') ? 'mobiliario' : /soporte|almacen|mancuernero|armario|storage|dumbbell rack|plate tree/i.test(e.n || '') ? 'almacenaje' : /caj[oó]n|kettlebell|bal[oó]n|accesor|banco|colchoneta/i.test(e.n || '') ? 'accesorios' : 'otro';
const COLOR_TIPO = Object.fromEntries(Object.values(TIPO));
const ORO = '#baafa5', NEGRO = '#111111', PAPEL = '#ece8e1';

// el suelo más pequeño queda unos milímetros por encima: así dos suelos montados no parpadean
const alza = pts => { let a = 0; pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; a += p[0] * q[1] - q[0] * p[1]; }); return 0.006 / (1 + Math.abs(a) / 200000); };

export default function MaquetaLigera() {
  const { id, firma } = useParams(), editar = typeof window !== 'undefined' && /[?&]editar=1/.test(window.location.search), oscuro = !(typeof window !== 'undefined' && /[?&]fondo=claro/.test(window.location.search));
  const [, setVer] = useState(0);
  const [modo, setModo] = useState('musculo'), [nuevoR, setNuevoR] = useState(null), colocar = useRef(null);
  const [renombrando, setRenombrando] = useState(false);
  const [movil, setMovil] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 700px)').matches);
  useEffect(() => { const q = window.matchMedia('(max-width: 700px)'), h = () => setMovil(q.matches); q.addEventListener('change', h); return () => q.removeEventListener('change', h); }, []);
  const [paso, setPaso] = useState(null), etBox = useRef(null);
  const [flecha, setFlecha] = useState(null); // puntos de la flecha que se está poniendo
  const [nuevaZona, setNuevaZona] = useState(null), [menuZona, setMenuZona] = useState(false), zBox = useRef(null), lBox = useRef(null), tipBox = useRef(null);
  useEffect(() => { api3.current.pide?.(); }); // cualquier cambio en pantalla vuelve a dibujar
  const gr = e => (modo === 'tipo' ? TIPO[tipoDe(e)][0] : e.grupo), colores = modo === 'tipo' ? COLOR_TIPO : GRUPO_COLOR;
  const caja = useRef(null), pinBox = useRef(null), rBox = useRef(null), api3 = useRef({}), [datos, setDatos] = useState(null), [error, setError] = useState(''), [planta, setPlanta] = useState(0), [listo, setListo] = useState(false), [sel, setSel] = useState(null), [ocultosN, setOcultosN] = useState(0), [foto, setFoto] = useState(null), [filtro, setFiltro] = useState(null);

  useEffect(() => {
    const f = document.createElement('link'); f.rel = 'stylesheet'; f.href = 'https://fonts.googleapis.com/css2?family=Poppins:wght@500;600;700&family=Montserrat:wght@300;400;500;600;700&display=swap'; document.head.appendChild(f);
    api.get(editar ? '/medicion/' + id + '/ligera' : '/tour-publico/' + id + '/' + firma + '/ligera', { timeout: 240000 }).then(r => { if (r.data.inicio > 0) { api3.current.ipAct = r.data.inicio; setPlanta(r.data.inicio); } setDatos(r.data); setOcultosN(r.data.plantas.reduce((n, p) => n + p.equipos.filter(e => e.oc).length, 0)); }).catch(() => setError('No se ha podido abrir la maqueta.'));
    return () => f.remove();
  }, [id, firma, editar]);
  // en modo edición, los cambios hechos en el modelo se reflejan solos: se vuelve a pedir cada pocos segundos y solo se redibuja si algo cambió
  useEffect(() => {
    if (!editar) return; let vivo = true, huella = null, t;
    const vuelta = async () => {
      if (!document.hidden) { try { const r = await api.get('/medicion/' + id + '/ligera', { timeout: 240000 }); const h = JSON.stringify(r.data); if (vivo && huella && h !== huella) { setDatos(r.data); setOcultosN(r.data.plantas.reduce((n, p) => n + p.equipos.filter(e => e.oc).length, 0)); } huella = h; } catch { /* se reintenta */ } }
      if (vivo) t = setTimeout(vuelta, 6000);
    };
    t = setTimeout(vuelta, 6000); return () => { vivo = false; clearTimeout(t); };
  }, [id, editar]);

  useEffect(() => {
    if (!datos || !caja.current) return;
    const cont = caja.current, A = api3.current;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75)); renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 0.94; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false; // las sombras solo se recalculan cuando cambia algo, no al girar
    cont.appendChild(renderer.domElement); renderer.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;touch-action:none';
    const scene = new THREE.Scene(); scene.background = new THREE.Color(oscuro ? '#2b2824' : PAPEL);
    const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.7;
    const cam = new THREE.PerspectiveCamera(36, 1, 0.1, 400), ctrl = new OrbitControls(cam, renderer.domElement);
    ctrl.enableDamping = true; ctrl.autoRotate = false;
    // se puede entrar en la sala: zoom hacia donde apuntas y moverse por el suelo (botón derecho o dos dedos)
    ctrl.enablePan = true; ctrl.screenSpacePanning = false; ctrl.zoomToCursor = true;
    // límites del edificio entero
    const xs = [], zs = []; datos.plantas.forEach(p => p.muros.forEach(w => { xs.push(w.a[0], w.b[0]); zs.push(w.a[1], w.b[1]); }));
    const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs), c = new THREE.Vector3((x0 + x1) / 2 * CM, 0, (z0 + z1) / 2 * CM), R = Math.hypot(x1 - x0, z1 - z0) * CM / 2;
    A.c = c; A.R = R; 
    const M = {
      muro: new THREE.MeshStandardMaterial({ color: 0xa7a398, roughness: 0.92 }), corte: new THREE.MeshStandardMaterial({ color: 0x8f8b82, roughness: 0.9 }),
      vidrio: new THREE.MeshStandardMaterial({ color: 0xbfd6e0, roughness: 0.1, transparent: true, opacity: 0.35 }), suelo: new THREE.MeshStandardMaterial({ color: 0x8a847b, roughness: 0.95 }),
      base: new THREE.MeshStandardMaterial({ color: oscuro ? 0x3b3732 : 0xd9d3c9, roughness: 1 }), pilar: new THREE.MeshStandardMaterial({ color: 0xaaa69c, roughness: 0.9 }),
    };
    const zocalo = new THREE.Mesh(new RoundedBoxGeometry((x1 - x0) * CM + 1.6, 0.3, (z1 - z0) * CM + 1.6, 4, 0.08), M.base); zocalo.position.set(c.x, -0.17, c.z); zocalo.receiveShadow = true; scene.add(zocalo);
    scene.add(new THREE.HemisphereLight(0xfffaf2, 0xcabfb0, 1.25));
    const sol = new THREE.DirectionalLight(0xfff0dc, 1.7); sol.position.set(c.x - R * 0.7, R * 1.6, c.z - R * 0.5); sol.target.position.copy(c); sol.castShadow = true; sol.shadow.mapSize.set(2048, 2048); sol.shadow.radius = 5; sol.shadow.bias = -0.0005; sol.shadow.normalBias = 0.03;
    const sc = sol.shadow.camera; sc.left = sc.bottom = -R * 1.2; sc.right = sc.top = R * 1.2; sc.near = 1; sc.far = R * 6; scene.add(sol, sol.target);
    const texL = new THREE.TextureLoader(), texC = {}, fantasma = new THREE.MeshStandardMaterial({ color: 0xbbbbbb, roughness: 0.8, transparent: true, opacity: 0.22 });
    const copias = new Map();
    const copiaTex = u => { const o = textura(u), c = o.clone(); if (o.image) c.needsUpdate = true; else copias.set(o, [...(copias.get(o) || []), c]); return c; };
    const textura = (u) => (texC[u] = texC[u] || (() => { const t = texL.load(u, () => { (copias.get(t) || []).forEach(c => { c.needsUpdate = true; }); A.pide?.(); }); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; })());
    // acabado de una superficie: color liso o foto de la textura (cada baldosa mide f.tam cm); las paredes se simplifican a un tono liso si no hay acabado
    const losetaTex = (hex) => { const cv = document.createElement('canvas'); cv.width = cv.height = 128; const c2 = cv.getContext('2d'); c2.fillStyle = hex; c2.fillRect(0, 0, 128, 128); const g = c2.createLinearGradient(0, 0, 128, 128); g.addColorStop(0, 'rgba(255,255,255,.07)'); g.addColorStop(1, 'rgba(0,0,0,.12)'); c2.fillStyle = g; c2.fillRect(0, 0, 128, 128); c2.strokeStyle = 'rgba(0,0,0,.45)'; c2.lineWidth = 3; c2.strokeRect(0, 0, 128, 128); const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
    const matAcab = (f, defecto, rep2) => { if (!f) return defecto; if (f.loseta) { const t = losetaTex(f.c); if (rep2) t.repeat.set(rep2[0] / ((f.tam || 100) * CM), rep2[1] / ((f.tam || 100) * CM)); return new THREE.MeshStandardMaterial({ map: t, roughness: 0.4, metalness: 0.1 }); } if (f.t) { const t = copiaTex(f.t); if (rep2) t.repeat.set(rep2[0] / ((f.tam || 100) * CM), rep2[1] / ((f.tam || 100) * CM)); return new THREE.MeshStandardMaterial({ map: t, roughness: 0.85 }); } return f.c ? new THREE.MeshStandardMaterial({ color: f.c, roughness: 0.85 }) : defecto; };
    // el sol de la maqueta quema los suelos claros a blanco: los suelos se atenúan para que se vea el material
    const matSuelo = f => { const m = matAcab(f, M.suelo, null); if (!f) return m; const s = m.clone(); s.color.multiplyScalar(f.t ? 0.82 : f.loseta ? 1 : 0.85); return s; };
    const AC = creaAcabados(u => copiaTex(u)), eje = new THREE.Matrix4();
    const loader = new GLTFLoader(), cacheGlb = {}, grupos = [], pines = [];
    // cada máquina en una sola pieza: de más de mil órdenes de dibujo por fotograma a unas pocas
    const fundidas = new Map();
    // proyecto con los colores reales de cada máquina: se funden igual en una pieza, con el color de cada parte en los vértices
    const real = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.15 });
    const lisa = o => datos.limpio && !Array.isArray(o.material) && o.material.color && !o.material.map && !o.material.transparent && !o.geometry.attributes.color;
    const funde = (env, clave) => {
      let geo = fundidas.get(clave);
      env.updateMatrixWorld(true);
      const sueltas = []; env.traverse(o => { if (o.isMesh) sueltas.push(o); });
      const juntas = sueltas.filter(o => o.material === negro || o.material === fantasma || lisa(o)), conColor = juntas[0] && juntas[0].material !== negro && juntas[0].material !== fantasma; if (juntas.length < 2) return env;
      if (!geo) {
        const pos = [], nor = [], col = [], v = new THREE.Vector3(), nm = new THREE.Matrix3();
        for (const m of juntas) {
          const g = m.geometry, p = g.attributes.position, n = g.attributes.normal, ix = g.index, total = ix ? ix.count : p.count, espejo = m.matrixWorld.determinant() < 0; nm.getNormalMatrix(m.matrixWorld);
          for (let i = 0; i + 2 < total; i += 3) for (const k of espejo ? [0, 2, 1] : [0, 1, 2]) { const j = ix ? ix.getX(i + k) : i + k; v.fromBufferAttribute(p, j).applyMatrix4(m.matrixWorld); pos.push(v.x, v.y, v.z); v.fromBufferAttribute(n, j).applyMatrix3(nm).normalize(); nor.push(v.x, v.y, v.z); if (conColor) col.push(m.material.color.r, m.material.color.g, m.material.color.b); }
        }
        geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); if (conColor) geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); fundidas.set(clave, geo);
      }
      const nuevo = new THREE.Group(), una = new THREE.Mesh(geo, conColor ? real : juntas[0].material); una.castShadow = juntas[0].castShadow; una.receiveShadow = juntas[0].receiveShadow; nuevo.add(una);
      sueltas.filter(o => !juntas.includes(o)).forEach(o => nuevo.attach(o));
      return nuevo;
    };
    const cargaGlb = u => (cacheGlb[u] = cacheGlb[u] || loader.loadAsync(u));
    // todas las máquinas en el mismo negro: así se leen igual y mandan los colores de las zonas
    const negro = new THREE.MeshStandardMaterial({ color: 0x1f1f21, roughness: 0.55, metalness: 0.35 });
    const aNegro = raiz => raiz.traverse(o => { if (!o.isMesh) return; const mt = Array.isArray(o.material) ? o.material[0] : o.material; if (!(mt?.transparent && (mt.opacity ?? 1) < 0.9)) o.material = negro; });
    const tinta = {}; const mat = hex => (tinta[hex] = tinta[hex] || new THREE.MeshStandardMaterial({ color: hex, roughness: 0.55, metalness: 0.05 }));
    // «Serie» del editor: estructura, tapizado, cromo y detalles con los colores elegidos (por marca si hay cambios propios)
    const SERIE_DEF = { estructura: '#2b2b2e', tapizado: '#3a2f28', cromo: '#cfd2d6', detalles: '#18181a' }, SERIE_PBR = { estructura: [0.55, 0.45], tapizado: [0.0, 0.78], cromo: [1.0, 0.18], detalles: [0.05, 0.8] }, serieMats = {};
    const serieMat = (marca, slot) => { const S = { ...SERIE_DEF, ...datos.serie, ...(datos.serie?.marcas?.[marca] || {}) }, k = marca + '|' + slot + '|' + S[slot]; return (serieMats[k] = serieMats[k] || new THREE.MeshStandardMaterial({ color: S[slot], metalness: SERIE_PBR[slot][0], roughness: SERIE_PBR[slot][1], envMapIntensity: slot === 'cromo' ? 1.4 : 1 })); };
    const clasifica = (m, nombre) => {
      const cl = datos.serie?.clases; if (cl && cl[nombre]) return cl[nombre];
      const n = String(nombre || '').toLowerCase(), c = m.color || new THREE.Color(0x808080), lum = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b, met = m.metalness ?? 0, rou = m.roughness ?? 0.5, mx = Math.max(c.r, c.g, c.b), mn = Math.min(c.r, c.g, c.b), sat = mx > 0 ? (mx - mn) / mx : 0;
      if (/tapiz|cuero|piel|leather|vinil|vinyl|skai|espuma|foam|cushion|cojin|cojín|upholst|asiento|respaldo|seat|banqueta/.test(n)) return 'tapizado';
      if (/cromo|chrome|inox|stainless|acero|steel|niquel|níquel|nickel|aluminio|alumin|plata|silver|pulid|polish/.test(n)) return 'cromo';
      if (/goma|rubber|plast|nylon|grip|empu|handle|tornill|bolt|screw/.test(n)) return 'detalles';
      if (met > 0.7 && rou < 0.4 && lum > 0.3) return 'cromo';
      if (rou > 0.5 && met < 0.3 && sat > 0.25) return 'tapizado';
      return 'estructura';
    };
    const ajusta = (obj, e) => {
      const b = new THREE.Box3().setFromObject(obj), s = b.getSize(new THREE.Vector3()), cc = b.getCenter(new THREE.Vector3()), piv = new THREE.Group(); obj.position.sub(cc); piv.add(obj);
      piv.scale.set(e.w * CM / Math.max(s.x, 1e-4), e.alto * CM / Math.max(s.y, 1e-4), e.d * CM / Math.max(s.z, 1e-4)); piv.position.y = e.alto * CM / 2; return piv;
    };
    // muros de fuera: el que queda entre la cámara y la sala se recoge en un zócalo, para ver el interior desde cualquier lado
    const muros3d = [], dentro = (p, x, y) => p.salas.some(s => { let r = false; for (let i = 0, j = s.pts.length - 1; i < s.pts.length; j = i++) { const [xi, yi] = s.pts[i], [xj, yj] = s.pts[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) r = !r; } return r; });
    const abreMuros = () => { let cambia = false; const vx = cam.position.x - ctrl.target.x, vz = cam.position.z - ctrl.target.z, L = Math.hypot(vx, vz) || 1; for (const m of muros3d) { const s = m.n[0] * vx / L + m.n[1] * vz / L > 0.12 ? 0.05 : 1; if (m.g.scale.y !== s) { m.g.scale.y = s; m.g.updateMatrixWorld(true); m.sobre.forEach(q => { q.visible = s === 1; }); cambia = true; } } return cambia; };
    const pegaAMuro = (o, w) => { if (w) { /* se sabe en qué muro está pintado: se esconde con él, aunque sea largo e inclinado */ muros3d.find(m => Math.hypot(m.a[0] - w.a[0], m.a[1] - w.a[1], m.b[0] - w.b[0], m.b[1] - w.b[1]) < 1)?.sobre.push(o); return; } o.updateMatrixWorld(true); const b = new THREE.Box3().setFromObject(o); if (b.isEmpty()) return; const q = b.getCenter(new THREE.Vector3()).divideScalar(CM), t = b.getSize(new THREE.Vector3()).divideScalar(CM); muros3d.find(m => { const ux = (m.b[0] - m.a[0]) / m.L, uy = (m.b[1] - m.a[1]) / m.L, s = (q.x - m.a[0]) * ux + (q.z - m.a[1]) * uy; return s > -5 && s < m.L + 5 && Math.abs((q.x - m.a[0]) * -uy + (q.z - m.a[1]) * ux) < 25 && Math.abs(t.x * uy) + Math.abs(t.z * ux) < 16; })?.sobre.push(o); };
    const construyeMuros = (p, gp) => {
      for (const w of p.muros) {
        const mw = w.f?.vidrio ? M.vidrio : w.f ? matAcab(w.f, M.muro, null) : M.muro;
        const [ax, ay] = w.a, [bx, by] = w.b, L = Math.hypot(bx - ax, by - ay); if (L < 1) continue;
        const g = new THREE.Group(), nx = -(by - ay) / L, ny = (bx - ax) / L, md = [(ax + bx) / 2, (ay + by) / 2], sep = (w.t || 12) / 2 + 25, d1 = dentro(p, md[0] + nx * sep, md[1] + ny * sep), d2 = dentro(p, md[0] - nx * sep, md[1] - ny * sep), hacia = nx * (md[0] - c.x / CM) + ny * (md[1] - c.z / CM) > 0; gp.add(g); if (!(d1 && d2)) muros3d.push({ g, n: (d1 !== d2 ? d1 : !hacia) ? [-nx, -ny] : [nx, ny], a: w.a, b: w.b, L, sobre: [] });
        const H = w.h || 260, ang = Math.atan2(by - ay, bx - ax), tr = []; let cur = 0;
        for (const o of [...w.ab].sort((u, v) => u.p - v.p)) { const p0 = Math.max(0, o.p), p1 = Math.min(L, o.p + o.w); if (p0 > cur) tr.push([cur, p0, 0, H]); if (o.k === 'win' && o.s > 0) tr.push([p0, p1, 0, Math.min(o.s, H)]); if (o.k === 'win') tr.push([p0, p1, Math.min(o.s, H), Math.min(o.s + o.h, H), 1]); cur = Math.max(cur, p1); }
        if (cur < L) tr.push([cur, L, 0, H]);
        for (const [d0, d1, h0, h1, vid] of tr) {
          if (d1 - d0 < 0.5 || h1 - h0 < 0.5) continue;
          const m = new THREE.Mesh(new THREE.BoxGeometry((d1 - d0) * CM, (h1 - h0) * CM, (vid ? 2 : w.t) * CM), vid ? M.vidrio : [mw, mw, M.corte, mw, mw, mw]), mid = (d0 + d1) / 2;
          if (!vid && w.f?.t) { const mc = []; for (const k2 of [0, 1, 4, 5]) { const m2 = mw.clone(); m2.map = copiaTex(w.f.t); m2.map.repeat.set(((k2 < 2 ? w.t : d1 - d0)) * CM / ((w.f.tam || 100) * CM), (h1 - h0) / (w.f.tam || 100)); mc[k2] = m2; } m.material = [mc[0], mc[1], M.corte, M.corte, mc[4], mc[5]]; }
          m.position.set((ax + Math.cos(ang) * mid) * CM, (h0 + h1) / 2 * CM, (ay + Math.sin(ang) * mid) * CM); m.rotation.y = -ang; m.castShadow = !vid; m.receiveShadow = true; g.add(m);
        }
      }
    };
    // rótulos de zona fuera del dibujo: cada uno sale por el lado más cercano del edificio y una línea fina lo une con su zona
    const rotulosFuera = (w, h) => {
      const els = zBox.current ? [...zBox.current.children].filter(e => e.dataset.fuera) : [], gs = lBox.current ? lBox.current.children : [], pl = datos.plantas[A.ipAct]; if (!pl) return;
      const aPant = (x, y, z) => { v.set(x, y, z).project(cam); return v.z < 1 ? [(v.x * 0.5 + 0.5) * w, (-v.y * 0.5 + 0.5) * h] : null; }, y0 = 0.1;
      const P = []; (pl.muros || []).forEach(m => [m.a, m.b].forEach(q => [y0, (m.h || 260) * CM].forEach(y => { const s = aPant(q[0] * CM, y, q[1] * CM); if (s) P.push(s); }))); (pl.equipos || []).forEach(e => { const s = aPant(e.cx * CM, 1, e.cy * CM); if (s) P.push(s); });
      if (P.length < 3) return;
      const mx = P.reduce((s, q) => s + q[0], 0) / P.length, my = P.reduce((s, q) => s + q[1], 0) / P.length; let a = 0, b = 0, c = 0; P.forEach(([x, y]) => { a += (x - mx) ** 2; b += (x - mx) * (y - my); c += (y - my) ** 2; });
      const t = 0.5 * Math.atan2(2 * b, a - c), ex = Math.cos(t), ey = Math.sin(t), nx = -ey, ny = ex, puestos = [[w - 38, h / 2, 34, 100]]; // el hueco de los botones + y − queda libre
      const L = els.map((el, i) => ({ el, g: gs[i], s: Number(el.dataset.ip) === A.ipAct && cam.position.distanceTo(v.set(Number(el.dataset.x), 0, Number(el.dataset.z))) > 24 ? aPant(Number(el.dataset.x), 0.35, Number(el.dataset.z)) : null }));
      L.filter(o => { const on = o.s && o.s[0] > 0 && o.s[0] < w && o.s[1] > 0 && o.s[1] < h; o.el.style.display = on ? '' : 'none'; if (o.g) o.g.style.display = on ? '' : 'none'; return on; }).sort((p, q) => p.s[0] - q.s[0]).forEach(o => {
        const [x, y] = o.s, u = (x - mx) * ex + (y - my) * ey, n = (x - mx) * nx + (y - my) * ny, W = o.el.offsetWidth / 2 + 8, H = o.el.offsetHeight / 2 + 8; let hi = n, lo = n;
        P.forEach(q => { const uu = (q[0] - mx) * ex + (q[1] - my) * ey; if (Math.abs(uu - u) > W + 30) return; const nn = (q[0] - mx) * nx + (q[1] - my) * ny; if (nn > hi) hi = nn; if (nn < lo) lo = nn; });
        const pone = (sg, extra) => { const k = sg > 0 ? hi - n : n - lo, r = k + 26 + Math.abs(nx) * W + Math.abs(ny) * H + extra; const X = x + sg * nx * r, Y = y + sg * ny * r, cx = Math.min(w - W, Math.max(W, X)), cy = Math.min(h - H, Math.max(H, Y)); return Math.hypot(X - cx, Y - cy) > 260 ? null : [cx, cy]; };
        const choca = q => puestos.some(p => Math.abs(p[0] - q[0]) < p[2] + W && Math.abs(p[1] - q[1]) < p[3] + H), s1 = hi - n <= n - lo ? 1 : -1; let q = null;
        for (let e = 0; e < 5 && !q; e++) for (const sg of [s1, -s1]) { const r = pone(sg, e * 36); if (r && !choca(r)) { q = r; break; } }
        if (!q) { o.el.style.display = 'none'; if (o.g) o.g.style.display = 'none'; return; } // sin sitio fuera, mejor sin rótulo que encima de una máquina (y a menos de 24 m de la cámara no se pintan)
        puestos.push([q[0], q[1], W, H]);
        o.el.style.transform = `translate(${q[0]}px,${q[1]}px) translate(-50%,-50%)`;
        if (o.g) { [0, 1].forEach(j => { const l = o.g.children[j]; l.setAttribute('x1', x); l.setAttribute('y1', y); l.setAttribute('x2', q[0]); l.setAttribute('y2', q[1]); }); o.g.children[2].setAttribute('cx', x); o.g.children[2].setAttribute('cy', y); }
      });
    };
    // hoja de la puerta, abierta para que se vea hacia dónde gira y el sitio que ocupa (solo si el plano pide enseñar las puertas)
    const hojaDePuerta = (o, t) => {
      const gh = new THREE.Group(), W = o.w * CM, H = (o.h || 210) * CM, neg = new THREE.MeshStandardMaterial({ color: '#1b1a19', roughness: 0.5, metalness: 0.3 }), mad = new THREE.MeshStandardMaterial({ color: o.osc ? '#4a3021' : '#b08a62', roughness: 0.65 });
      const caja = (gp, a, b, c2, px, py, pz, mat) => { const m = new THREE.Mesh(new THREE.BoxGeometry(a, b, c2), mat); m.position.set(px, py, pz); m.castShadow = mat !== M.vidrio; gp.add(m); };
      const hoja = (gp, a, px, pz) => { if (o.vid) { caja(gp, a - 0.06, H - 0.1, 0.012, px, H / 2, pz, M.vidrio); [[a, 0.04, 0, H - 0.02], [a, 0.04, 0, 0.04], [0.035, H, -a / 2 + 0.018, H / 2], [0.035, H, a / 2 - 0.018, H / 2]].forEach(([q, r, dx, y]) => caja(gp, q, r, 0.04, px + dx, y, pz, neg)); } else caja(gp, a - 0.01, H - 0.02, 0.04, px, H / 2, pz, mad); };
      caja(gh, W, 0.05, t * CM + 0.03, 0, H + 0.025, 0, neg); [-1, 1].forEach(k => caja(gh, 0.04, H, t * CM + 0.03, k * (W / 2 - 0.02), H / 2, 0, neg));
      if (/corredera/.test(o.hoja)) { const dx = (o.der ? 1 : -1) * W * 0.6, z0 = o.lado * (t / 2 * CM + 0.045); hoja(gh, W, dx, z0); caja(gh, W * 2, 0.05, 0.05, dx / 1.2, H + 0.05, z0, neg); return gh; }
      const dos = /doble/.test(o.hoja), a = dos ? W / 2 : W;
      (dos ? [-1, 1] : [o.der ? 1 : -1]).forEach(k => { const eje = new THREE.Group(); eje.position.set(k * W / 2, 0, o.lado * t / 2 * CM); eje.rotation.y = k * o.lado * 80 * Math.PI / 180; hoja(eje, a, -k * a / 2, 0); caja(eje, 0.12, 0.025, 0.11, -k * (a - 0.1), 1, 0, neg); gh.add(eje); });
      return gh;
    };
    datos.plantas.forEach((p, ip) => {
      const g = new THREE.Group(); g.visible = ip === (A.ipAct || 0); scene.add(g); grupos.push(g);
      p.salas.forEach((s, i) => { if (s.pts.length < 3) return; const geo = new THREE.ShapeGeometry(new THREE.Shape(s.pts.map(q => new THREE.Vector2(q[0] * CM, -q[1] * CM)))); geo.rotateX(-Math.PI / 2); if (s.f?.t || s.f?.loseta) { const uv = geo.attributes.uv, ps = geo.attributes.position, k = 1 / ((s.f.tam || 100) * CM); for (let q = 0; q < uv.count; q++) uv.setXY(q, ps.getX(q) * k, ps.getZ(q) * k); } const m = new THREE.Mesh(geo, matSuelo(s.f)); m.position.y = 0.002 + alza(s.pts); m.receiveShadow = true; g.add(m); });
      (p.zonas || []).forEach((s, i) => { if (s.pts.length < 3) return; const geo = new THREE.ShapeGeometry(new THREE.Shape(s.pts.map(q => new THREE.Vector2(q[0] * CM, -q[1] * CM)))); geo.rotateX(-Math.PI / 2); if (s.f?.t || s.f?.loseta) { const uv = geo.attributes.uv, ps = geo.attributes.position, k = 1 / ((s.f.tam || 100) * CM); for (let q = 0; q < uv.count; q++) uv.setXY(q, ps.getX(q) * k, ps.getZ(q) * k); } const m = new THREE.Mesh(geo, matSuelo(s.f)); m.position.y = 0.012 + alza(s.pts); m.receiveShadow = true; g.add(m); });
      (p.bajan || []).forEach(e => { const r = -e.rot * Math.PI / 180, cs = Math.cos(-r), sn = Math.sin(-r), alto = Math.max(...e.t.map(t => t.h), 1); e.t.forEach(t => { if (!(t.pts?.length >= 3)) return; const geo = new THREE.ShapeGeometry(new THREE.Shape(t.pts.map(q => { const x = q[0] - e.w / 2, y = q[1] - e.d / 2; return new THREE.Vector2((e.cx + x * cs - y * sn) * CM, -(e.cy + x * sn + y * cs) * CM); }))); geo.rotateX(-Math.PI / 2); const k = 0.12 + 0.6 * (t.h / alto), m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: new THREE.Color(k, k * 0.97, k * 0.93), side: THREE.DoubleSide })); m.position.y = 0.022; g.add(m); g.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: 0x111111 })).translateY(0.023)); }); });
      (p.logos || []).forEach(o => {
        const gl = new THREE.Group(); gl.position.set(o.cx * CM, 0, o.cy * CM); gl.rotation.y = -o.rot * Math.PI / 180; g.add(gl);
        if (o.url) { const horiz = o.plano === 'horizontal', t = new THREE.TextureLoader().setCrossOrigin('anonymous').load(o.url); t.colorSpace = THREE.SRGBColorSpace; const m = new THREE.Mesh(new THREE.PlaneGeometry(o.w * CM, o.alto * CM), new THREE.MeshStandardMaterial({ map: t, transparent: true, alphaTest: 0.02, side: THREE.DoubleSide })); if (horiz) { m.rotation.x = -Math.PI / 2; m.position.y = o.z0 * CM + 0.03; } else m.position.y = (o.z0 + o.alto / 2) * CM; gl.add(m); return; }
        if (o.aro) { const r = o.w * 0.64 * CM, m = new THREE.Mesh(new THREE.RingGeometry(r - o.w * 0.035 * CM, r, 96), new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide })); m.position.set(0, (o.z0 + o.alto / 2) * CM, Math.max(0.2, o.d) * CM); gl.add(m); }
        const k = o.w / 100, V = q => new THREE.Vector2(q[0] * CM * k, q[1] * CM * k), color = /^#/.test(o.f?.c || '') ? o.f.c.slice(0, 7) : '#222222';
        (o.formas || []).forEach(f => { if (!(f.pts?.length >= 3)) return; const sh = new THREE.Shape(f.pts.map(V)); (f.holes || []).forEach(h => sh.holes.push(new THREE.Path(h.map(V)))); const geo = new THREE.ExtrudeGeometry(sh, { depth: Math.max(0.2, o.d) * CM, bevelEnabled: false }); if (o.plano === 'horizontal') geo.rotateX(-Math.PI / 2); const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.1 })); m.position.y = o.z0 * CM + (o.plano === 'horizontal' ? 0.03 : 0); gl.add(m); });
      });
      construyeMuros(p, g);
      // paneles de lamas sobre la pared (se esconden con ella al girar)
      (p.paneles || []).forEach(q => { const geo = new THREE.ExtrudeGeometry(new THREE.Shape(q.pts.map(v => new THREE.Vector2(v[0] * CM, -v[1] * CM))), { depth: q.h * CM, bevelEnabled: false }); geo.rotateX(-Math.PI / 2); const xs = q.pts.map(v => v[0]), ys = q.pts.map(v => v[1]), largo = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)); let mat = matAcab(q.f, M.muro, null); if (q.f?.t) { mat = mat.clone(); mat.map = copiaTex(q.f.t); mat.map.repeat.set(1 / ((q.f.tam || 100) * CM), 1 / ((q.f.tam || 100) * CM)); } const m = new THREE.Mesh(geo, mat); m.position.y = q.z0 * CM; m.castShadow = m.receiveShadow = true; if (largo > 0) { g.add(m); pegaAMuro(m); } });
      // accesos: las puertas se marcan en el suelo con una franja y su rótulo, para entender desde dónde se entra a cada zona
      p.muros.forEach(w => { const [ax, ay] = w.a, [bx, by] = w.b, L = Math.hypot(bx - ax, by - ay); if (L < 1) return; w.ab.filter(o => o.k === 'door').forEach(o => {
        const m = (o.p + o.w / 2) / L, x = (ax + (bx - ax) * m) * CM, z = (ay + (by - ay) * m) * CM, ang = Math.atan2(by - ay, bx - ax);
        const franja = new THREE.Mesh(new THREE.BoxGeometry(o.w * CM, 0.015, 0.5), new THREE.MeshBasicMaterial({ color: 0xbaafa5, transparent: true, opacity: 0.6 })); franja.position.set(x, 0.03, z); franja.rotation.y = -ang; franja.renderOrder = 2; g.add(franja);
        const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64; const c2 = cv.getContext('2d'); c2.shadowColor = 'rgba(0,0,0,.7)'; c2.shadowBlur = 8; c2.fillStyle = '#fff'; c2.font = '600 24px Montserrat, sans-serif'; c2.textAlign = 'center'; c2.textBaseline = 'middle'; c2.fillText('A C C E S O', 128, 34);
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), depthTest: false })); sp.scale.set(1.5, 0.375, 1); sp.position.set(x, 0.35, z); sp.renderOrder = 5; g.add(sp);
        if (o.hoja && o.hoja !== 'hueco') { const gh = hojaDePuerta(o, w.t || 12); gh.position.set(x, 0, z); gh.rotation.y = -ang; g.add(gh); }
      }); });
      p.pilares.forEach(q => { const m = new THREE.Mesh(new THREE.BoxGeometry(q.w * CM, (p.altura || 260) * CM, q.d * CM), q.f ? matAcab(q.f, M.pilar, null) : M.pilar); m.position.set(q.cx * CM, (p.altura || 260) * CM / 2, q.cy * CM); m.rotation.y = -q.rot * Math.PI / 180; m.castShadow = m.receiveShadow = true; g.add(m); });
      // revestimientos, formas y zonas de pared con su acabado; los techos dibujados no se ponen (taparían la planta)
      (p.formas || []).forEach(o => { try {
        const gf = new THREE.Group();
        if (o.k === 'pared') {
          const sh = new THREE.Shape(o.pts.map(q => new THREE.Vector2(q[0] * CM, q[1] * CM))), geo = o.prof ? new THREE.ExtrudeGeometry(sh, { depth: o.prof * CM, bevelEnabled: false }) : new THREE.ShapeGeometry(sh);
          const m = new THREE.Mesh(o.f.t ? proyectaUV(geo, eje.identity()) : geo, AC.material(o.f)); m.position.z = o.lado * (o.t / 2 * CM + 0.006); m.scale.z = o.lado; m.castShadow = !!o.prof; m.receiveShadow = true; gf.add(m);
          gf.position.set(o.a[0] * CM, 0, o.a[1] * CM); gf.rotation.y = -Math.atan2(o.b[1] - o.a[1], o.b[0] - o.a[0]);
        } else {
          let cont;
          if (o.k === 'extr') {
            const geo = geometriaExtr(o.ob); geo.computeBoundingBox(); const bb = geo.boundingBox, sz = bb.getSize(new THREE.Vector3()); if (bb.min.y > 1.9 && Math.max(sz.x, sz.z) > 0.5) return; if (o.cx < x0 - 40 || o.cx > x1 + 40 || o.cy < z0 - 40 || o.cy > z1 + 40) return; // techos y restos sueltos fuera del edificio
            cont = new THREE.Group(); cont.add(new THREE.Mesh(geo, AC.material(o.f && !o.f.t ? o.f : { c: '#9aa3ad' }))); AC.viste(cont, o.rg); if (o.f?.t) { cont.children[0].geometry = proyectaUV(geo, eje.identity()); cont.children[0].material = AC.material(o.f); }
          } else { cont = construirRevest(o.ob); cont.position.y = o.ob.z0 * CM; AC.viste(cont, o.rg); }
          cont.traverse(x => { if (x.isMesh) { x.castShadow = !o.f?.led; x.receiveShadow = true; } }); gf.add(cont); gf.position.set(o.cx * CM, 0, o.cy * CM); gf.rotation.y = -o.rot * Math.PI / 180;
        }
        g.add(gf); pegaAMuro(gf, o.k === 'pared' ? o : null);
      } catch (err) { console.warn('forma ' + o.k, err); } });
      p.equipos.forEach(e => {
        if (e.z0 > 190 && e.ob?.tipo !== 'mueble') return; // vigas, conductos y focos del techo: vistos desde arriba taparían la planta
        const eg = new THREE.Group(); eg.position.set(e.cx * CM, e.z0 * CM, e.cy * CM); eg.rotation.y = -e.rot * Math.PI / 180; eg.userData.eq /* el volteo del plano (fx/fy) no se aplica: el modelo 3D no lo usa y aquí dejaba las máquinas giradas */ = e; g.add(eg); (A.porId = A.porId || {})[e.i || Math.random()] = { eg, e };
        const col = colores[gr(e)] || null, top = Math.min(e.alto, 260) * CM;
        const entrena = !e.ob && (e.rack || DE_ENTRENAR.has(tipoDe(e)));
        if (col && entrena && !e.cesped && !datos.limpio) { const pad = new THREE.Mesh(new RoundedBoxGeometry(e.w * CM + 0.5, 0.02, e.d * CM + 0.5, 2, 0.08), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: e.oc ? 0.08 : 0.2, depthWrite: false })); pad.position.y = 0.008; pad.renderOrder = 1; eg.add(pad); }
        const bloque = () => { if (e.esc?.length) { eg.scale.set(1, 1, 1); /* los peldaños ya vienen con el espejo aplicado */ e.esc.forEach(t => { if (!(t.pts?.length >= 3) || !(t.h > 0)) return; const geo = new THREE.ExtrudeGeometry(new THREE.Shape(t.pts.map(q => new THREE.Vector2((q[0] - e.w / 2) * CM, -(q[1] - e.d / 2) * CM))), { depth: t.h * CM, bevelEnabled: false }); geo.rotateX(-Math.PI / 2); const m = new THREE.Mesh(geo, e.oc ? fantasma : mat('#8f8b82')); m.castShadow = m.receiveShadow = true; eg.add(m); }); return; } if (e.ob) { /* sauna, muebles, decoración…: se construyen como en el editor; si algo falla, un volumen con sus medidas */ const al = Math.max(1, e.alto); let cont = null; if (!e.oc) { try { const fn = CONSTRUYE[e.ob.tipo]; if (fn) cont = AC.viste(fn(e.ob, AC, e.tx), e.rg); } catch (err) { console.warn('objeto ' + e.ob.tipo, err); } } if (!cont) { const hex = /^#[0-9a-f]{6}/i.test(e.ob.color || '') ? e.ob.color.slice(0, 7) : '#c9c2b6'; cont = new THREE.Mesh(new RoundedBoxGeometry(e.w * CM, al * CM, e.d * CM, 2, Math.min(e.w, e.d, al) * CM * 0.05), e.oc ? fantasma : mat(hex)); cont.position.y = al * CM / 2; } cont.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = !e.oc; }); eg.add(cont); return; } if (e.rk && !e.oc) { try { const rk = construirRack(e.rk); rk.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; }); aNegro(rk); eg.add(rk); return; } catch (err) { console.warn('rack', err); } } if (e.oc && e.cesped) return; if (e.cesped) { try { let C = e.cc; if (!C) { C = cespedPorDefecto(e.cp || 'gris').cesped; if (e.cd) aplicaPresetMarcaje(C, e.cd); C.carriles = Math.max(1, Math.min(8, Math.ceil(e.d / 400))); C.anchoCarril = Math.max(60, Math.min(400, e.d / C.carriles)); } const cont = construirCesped({ id: 'c', tipo: 'cesped', w: e.w, d: e.d, cesped: C, alto: C.grosor }); cont.position.y = e.z0 * CM; cont.traverse(o => { if (o.isMesh) o.receiveShadow = true; }); eg.add(cont); } catch { const m = new THREE.Mesh(new THREE.BoxGeometry(e.w * CM, 0.03, e.d * CM), mat('#5f8f4e')); m.position.y = 0.016; eg.add(m); } return; } if (!col) { const m = new THREE.Mesh(new THREE.BoxGeometry(e.w * CM, 0.05, e.d * CM), e.oc ? fantasma : mat('#c9c2b6')); m.position.y = 0.03; m.receiveShadow = true; eg.add(m); return; } const al = Math.min(e.alto, 120); const m = new THREE.Mesh(new RoundedBoxGeometry(e.w * CM, al * CM, e.d * CM, 3, Math.min(e.w, e.d, al) * CM * 0.1), e.oc ? fantasma : entrena ? negro : AC.material(e.f || { c: '#b5ada1' })); m.position.y = al * CM / 2; m.castShadow = m.receiveShadow = true; eg.add(m); };
        if (e.g) cargaGlb(e.g.u).then(gl => { const gi = new THREE.Group(); gi.add(gl.scene.clone(true)); let rt = e.g.rot || 0; if (e.g.au) { const sz = new THREE.Box3().setFromObject(gl.scene).getSize(new THREE.Vector3()), rm = sz.x / Math.max(sz.z, 1e-4), rc = e.w / Math.max(e.d, 1e-4); if ((rm > 1.15 && rc < 1 / 1.15) || (rm < 1 / 1.15 && rc > 1.15)) rt = 90; } gi.rotation.y = -rt * Math.PI / 180; if (e.g.es) gi.scale[((e.g.es === 'z') === (rt % 180 !== 0)) ? 'x' : 'z'] = -1; const env = new THREE.Group(); env.add(gi); env.traverse(o => { if (o.isMesh) { if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals(); if (e.oc) o.material = fantasma; o.castShadow = o.receiveShadow = !e.oc; } }); if (!e.oc && entrena && !datos.limpio) aNegro(env); const pz = ajusta(entrena || e.oc ? funde(env, e.g.u + '|' + rt + '|' + (e.g.es || '') + '|' + !!e.oc) : env, e); if (!e.oc && !entrena) AC.visteModelo(pz, e.f, e.pt); eg.add(pz); if (e.d < 14) pegaAMuro(eg); A.pide?.(); }).catch(bloque); else bloque();
        if (!e.cesped && (editar || (gr(e) && !e.oc))) pines.push({ ip, e, pos: new THREE.Vector3(e.cx * CM, e.z0 * CM + top + 0.25, e.cy * CM), col: col || '#8d8780' });
      });
    });
    // tocar una máquina (sin arrastrar) abre su ficha
    const ray = new THREE.Raycaster(), pt = new THREE.Vector2(); let d0 = null;
    const dn = ev => { d0 = [ev.clientX, ev.clientY, performance.now()]; };
    const up = ev => {
      if (!ctrl.enabled) return;
      if (!d0 || Math.hypot(ev.clientX - d0[0], ev.clientY - d0[1]) > 6 || performance.now() - d0[2] > 500) { d0 = null; return; } d0 = null;
      const r = renderer.domElement.getBoundingClientRect(); pt.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(pt, cam);
      if (colocar.current) { const q = new THREE.Vector3(); if (ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), q)) colocar.current(q.x, q.z, A.ipAct || 0); return; }
      const g = grupos[A.ipAct || 0]; if (!g) return; const hit = ray.intersectObjects(g.children, true).find(h => { for (let o = h.object; o; o = o.parent) if (o.userData.eq) return true; return false; });
      if (!hit) { setSel(null); return; } let o = hit.object; while (o && !o.userData.eq) o = o.parent; if (o && !o.userData.eq.cesped) setSel(o.userData.eq);
    };
    let tMov = 0; const mov = ev => { if (ev.pointerType !== 'mouse' || ev.buttons || performance.now() - tMov < 60) return; tMov = performance.now();
      const r = renderer.domElement.getBoundingClientRect(), g = grupos[A.ipAct || 0], t = tipBox.current; if (!g || !t) return; pt.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(pt, cam);
      let o = colocar.current ? null : ray.intersectObjects(g.children, true)[0]?.object; while (o && !o.userData.eq) o = o.parent; const e = o?.userData.eq, n = e && !e.cesped ? e.al || e.n : '';
      renderer.domElement.style.cursor = colocar.current ? 'crosshair' : n ? 'pointer' : 'grab'; t.style.opacity = n ? 1 : 0; if (n) { t.textContent = n; t.style.transform = `translate(${ev.clientX - r.left + 14}px,${ev.clientY - r.top + 16}px)`; } };
    renderer.domElement.addEventListener('pointermove', mov); renderer.domElement.addEventListener('pointerleave', () => { if (tipBox.current) tipBox.current.style.opacity = 0; });
    renderer.domElement.addEventListener('pointerdown', dn); renderer.domElement.addEventListener('pointerup', up);
    setTimeout(() => setVer(v => v + 1), 0); A.gr = gr; A.scene = scene; A.grupos = grupos; A.pines = pines; // los renders hechos desde lejos (fachada) se señalan pegados al edificio, para que el punto no quede fuera de la pantalla
    const cerca = (n, a, b) => Math.max(a * CM - 1.2, Math.min(b * CM + 1.2, n));
    A.rpos = (datos.renders || []).map(r => ({ ip: r.ip, pos: new THREE.Vector3(cerca(r.px, x0, x1), r.py + 0.25, cerca(r.pz, z0, z1)) }));
    // cámara: tres cuartos desde arriba; desde ahí se puede acercar hasta dentro de cada espacio e inclinar
    const mira = [0, 0]; datos.plantas[0]?.equipos.forEach(e => { if (e.ob?.tipo === 'mueble') { const r = e.rot * Math.PI / 180; mira[0] -= Math.sin(r) * e.w; mira[1] += Math.cos(r) * e.w; } });
    const coloca = () => { ctrl.enabled = true; setTimeout(() => { if (A.vista) { cam.position.copy(A.vista.p); ctrl.target.copy(A.vista.t); ctrl.update(); } }, 0);
      const asp = cam.aspect || 1, fov = asp < 1 ? 50 : 34, el = 58 * Math.PI / 180, largoX = (x1 - x0) > (z1 - z0), alargado = asp >= 1 && Math.max(x1 - x0, z1 - z0) > 2 * Math.min(x1 - x0, z1 - z0),
        // plano alargado: tumbado a lo ancho de la pantalla y desde el lado hacia el que miran los muebles, para verlos de frente
        az = alargado ? (largoX ? (mira[1] < 0 ? Math.PI : 0) : (mira[0] < 0 ? -Math.PI / 2 : Math.PI / 2)) + 0.18 : asp >= 1 ? Math.PI / 4 : largoX ? Math.PI / 2 : 0, d = alargado ? R * Math.max(1.9, 1.3 / (Math.tan(fov * Math.PI / 360) * asp)) /* que quepa a lo ancho */ : R / Math.sin(fov * Math.PI / 360 * Math.min(1, asp)) * (asp < 1 ? 0.7 : 0.9);
      if (asp >= 1) cam.setViewOffset(1000 * asp, 1000, 0, alargado ? 70 : 25, 1000 * asp, 1000); else cam.clearViewOffset();
      cam.fov = fov; cam.updateProjectionMatrix(); cam.position.set(c.x + Math.sin(az) * Math.cos(el) * d, Math.sin(el) * d, c.z + Math.cos(az) * Math.cos(el) * d);
      ctrl.target.set(c.x, 0.3, c.z); ctrl.minDistance = Math.min(3, d * 0.2); ctrl.maxDistance = d * 1.15; ctrl.minAzimuthAngle = -Infinity; ctrl.maxAzimuthAngle = Infinity; ctrl.minPolarAngle = 0.15; ctrl.maxPolarAngle = 1.38; ctrl.update();
    };
    let rafVuelo = 0, vistaAntes = null, rafZoom = 0;
    const entre = (n, a, b) => Math.max(a, Math.min(b, n));
    // que al moverse no se pierda el edificio de vista
    const sujeta = () => { const o = ctrl.target, x = entre(o.x, x0 * CM, x1 * CM), y = entre(o.y, 0, 4), z = entre(o.z, z0 * CM, z1 * CM); cam.position.x += x - o.x; cam.position.y += y - o.y; cam.position.z += z - o.z; o.set(x, y, z); };
    // acercamiento suave: a «dist» metros del punto «hacia», con la inclinación «polar»
    const acerca = (hacia, dist, polar) => {
      if (!ctrl.enabled) return;
      cancelAnimationFrame(rafZoom); A.vista = null;
      const o0 = ctrl.target.clone(), s0 = new THREE.Spherical().setFromVector3(cam.position.clone().sub(o0)), o1 = hacia || o0, r1 = entre(dist(s0.radius), ctrl.minDistance, ctrl.maxDistance), p1 = polar ?? s0.phi, ini = performance.now();
      const paso = ahora => {
        const k = Math.max(0, Math.min(1, (ahora - ini) / 600)), e = k * k * (3 - 2 * k);
        ctrl.target.lerpVectors(o0, o1, e);
        cam.position.setFromSphericalCoords(s0.radius + (r1 - s0.radius) * e, s0.phi + (p1 - s0.phi) * e, s0.theta).add(ctrl.target);
        cam.lookAt(ctrl.target); A.pide?.();
        if (k < 1) rafZoom = requestAnimationFrame(paso);
      };
      rafZoom = requestAnimationFrame(paso);
    };
    A.vuelaA = (x, z, d) => acerca(new THREE.Vector3(x, 0.5, z), () => d * (cam.aspect < 1 ? 1.25 : 1), 0.8);
    A.masZoom = f => acerca(null, r => r * f);
    A.vistaGeneral = () => { cancelAnimationFrame(rafZoom); A.vista = null; coloca(); A.pide?.(); };
    const suelta = () => { cancelAnimationFrame(rafZoom); A.vista = null; };
    renderer.domElement.addEventListener('pointerdown', suelta); renderer.domElement.addEventListener('wheel', suelta, { passive: true });
    // doble clic (o doble toque) en un sitio: entra ahí
    const entra = ev => {
      if (!ctrl.enabled || colocar.current) return;
      const r = renderer.domElement.getBoundingClientRect(); pt.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(pt, cam);
      const ip = A.ipAct || 0, q = new THREE.Vector3(); if (!ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -((datos.plantas[ip]?.z || 0) * CM + 0.8)), q)) return;
      setSel(null); acerca(q, d => Math.min(d * 0.45, 12), 1.05);
    };
    renderer.domElement.addEventListener('dblclick', entra);
    A.coloca = () => {
      cancelAnimationFrame(rafVuelo);
      rafVuelo = 0;
      A.vista = null;
      coloca();
      if (vistaAntes) {
        cam.position.copy(vistaAntes.p);
        ctrl.target.copy(vistaAntes.t);
        cam.fov = vistaAntes.fov;
        cam.updateProjectionMatrix();
        ctrl.update();
        vistaAntes = null;
      }
      A.pide?.();
    };
    renderer.domElement.addEventListener('pointerdown', () => { A.vista = null; });
    // Baja desde la vista general hasta la cámara del render y gira hacia su encuadre.
    A.zoomA = (i, fin) => {
      const render = datos.renders?.[i], pin = A.rpos[i];
      if (!render || !pin || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { fin(); return; }
      const imagen = new Image();
      imagen.src = render.url;
      cancelAnimationFrame(rafVuelo);
      vistaAntes ||= { p: cam.position.clone(), t: ctrl.target.clone(), fov: cam.fov };
      ctrl.autoRotate = false;
      ctrl.enabled = false;
      const suelo = (datos.plantas[pin.ip]?.z || 0) * CM;
      const destino = new THREE.Vector3(render.px, render.py, render.pz);
      const guardada = render.camara;
      const objetivo = guardada ? new THREE.Vector3(guardada.tx, guardada.ty, guardada.tz) : null;
      const encuadre = objetivo && destino.distanceToSquared(objetivo) > 0.0025;
      const direccion = new THREE.Vector3(c.x - pin.pos.x, 0, c.z - pin.pos.z);
      if (direccion.lengthSq() < 0.01) cam.getWorldDirection(direccion).setY(0);
      if (direccion.lengthSq() < 0.01) direccion.set(0, 0, -1);
      if (!encuadre) destino.set(pin.pos.x, suelo + 1.6, pin.pos.z).addScaledVector(direccion.normalize(), -0.8);
      const foco = encuadre ? objetivo : destino.clone().addScaledVector(direccion, 3);
      const fov = encuadre && guardada.fov >= 20 && guardada.fov <= 100 ? guardada.fov : 47;
      const vuelo = transicionRender(cam, destino, foco, fov), inicio = performance.now();
      const pasoVuelo = ahora => {
        if (pin.ip !== A.ipAct) { A.coloca(); return; }
        const k = Math.min(1, (ahora - inicio) / vuelo.duracion);
        vuelo.aplica(k);
        if (k < 1) rafVuelo = requestAnimationFrame(pasoVuelo);
        else { rafVuelo = 0; A.pide?.(); fin(); }
      };
      rafVuelo = requestAnimationFrame(pasoVuelo);
    };
    const tam = () => { const w = cont.clientWidth, h = cont.clientHeight; renderer.setSize(w, h, false); cam.aspect = w / h; if (ctrl.enabled) coloca(); else cam.updateProjectionMatrix(); };
    const medidas = new ResizeObserver(tam); medidas.observe(cont); tam();
    // pines (puntos de las máquinas): se mueven con la cámara
    let raf = 0, dormir = performance.now() + 3000, ultimo = 0, sombra = 0; A.pide = () => { dormir = performance.now() + 500; };
    const v = new THREE.Vector3(), els = A.els = [];
    const bucle = () => {
      raf = requestAnimationFrame(bucle); const ahora = performance.now();
      // solo se dibuja si la cámara se mueve o algo ha cambiado (y de vez en cuando, por si acaso): parado no gasta
      const movida = ctrl.enabled && ctrl.update(); if (movida) sujeta(); const cambio = rafVuelo !== 0 || ahora < dormir;
      if (!movida && !cambio && ahora - ultimo < 500) return;
      ultimo = ahora;
      if (cambio || ahora - sombra > 3000) { renderer.shadowMap.needsUpdate = true; sombra = ahora; }
      if (abreMuros()) renderer.shadowMap.needsUpdate = true;
      { const n = Math.min(3, Math.max(0.1, cam.position.distanceTo(ctrl.target) * 0.04)); if (Math.abs(n - cam.near) > cam.near * 0.08) { cam.near = n; cam.updateProjectionMatrix(); } } // de lejos se recorta más cerca: con más precisión de profundidad, los pavimentos casi a ras (jardín) no parpadean
      renderer.render(scene, cam);
      const w = cont.clientWidth, h = cont.clientHeight;
      // puntos de render: si dos nombres se pisan, el segundo sube hasta que se lee
      const rk = rBox.current ? rBox.current.children : [], puestos = [];
      for (let i = 0; i < rk.length; i++) {
        const el = rk[i], p = A.rpos[i]; if (!el || !p) continue; v.copy(p.pos).project(cam); const ok = p.ip === A.ipAct && v.z < 1; el.style.display = ok ? 'flex' : 'none'; if (!ok) continue;
        const an = 24, al = 24, x = Math.max(an / 2 + 4, Math.min(w - an / 2 - 4, (v.x * 0.5 + 0.5) * w)); let y = (-v.y * 0.5 + 0.5) * h, choca;
        let vueltas = 0; do { choca = puestos.find(q => Math.abs(q.x - x) < (q.an + an) / 2 + 4 && Math.abs(q.y - y) < al); if (choca) y = choca.y - al - 0.5; } while (choca && ++vueltas < 40); // el medio píxel evita que el redondeo lo deje dando vueltas sin fin
        puestos.push({ x, y, an }); el.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%)`;
      }
      const kids = pinBox.current ? pinBox.current.children : []; for (let i = 0; i < kids.length; i++) { const el = kids[i], p = pines[i]; if (!el || !p) continue; const on = p.ip === A.ipAct && (!A.filtro || A.filtro === A.gr(p.e)); v.copy(p.pos).project(cam); const ok = on && v.z < 1; el.style.display = ok ? '' : 'none'; if (ok) el.style.transform = `translate(${(v.x * 0.5 + 0.5) * w}px,${(-v.y * 0.5 + 0.5) * h}px) translate(-50%,-50%)`; }
      if (datos.rotulosFuera) rotulosFuera(w, h);
      const zk = zBox.current ? zBox.current.children : []; for (let i = 0; i < zk.length; i++) { const el = zk[i]; if (el.dataset.fuera) continue; v.set(Number(el.dataset.x), 0.35, Number(el.dataset.z)); const on = Number(el.dataset.ip) === A.ipAct; v.project(cam); const ok = on && v.z < 1; el.style.display = ok ? '' : 'none'; if (ok) el.style.transform = `translate(${(v.x * 0.5 + 0.5) * w}px,${(-v.y * 0.5 + 0.5) * h}px) translate(-50%,-50%)`; }
      const et = etBox.current ? etBox.current.children : []; for (let i = 0; i < et.length; i++) { const el = et[i], p = A.etq?.[i]; if (!p) continue; v.copy(p.pos).project(cam); el.style.display = v.z < 1 ? '' : 'none'; el.style.transform = `translate(${(v.x * 0.5 + 0.5) * w}px,${(-v.y * 0.5 + 0.5) * h}px) translate(-50%,-50%)`; }
    };
    bucle(); setListo(true);
    const parar = () => { ctrl.autoRotate = false; }; renderer.domElement.addEventListener('pointerdown', parar, { once: true });
    return () => {
      A.vista = vistaAntes || { p: cam.position.clone(), t: ctrl.target.clone() };
      cancelAnimationFrame(raf);
      cancelAnimationFrame(rafVuelo); cancelAnimationFrame(rafZoom);
      medidas.disconnect();
      ctrl.dispose();
      renderer.dispose();
      pm.dispose();
      renderer.domElement.remove();
    };
  }, [datos, oscuro, modo]);

  useEffect(() => { const A = api3.current; if (!A.grupos) return; A.ipAct = planta; A.grupos.forEach((g, i) => { g.visible = i === planta; }); A.filtro = filtro; }, [planta, filtro, listo]);

  // dibujo del paso: zonas rellenas en el suelo y su rótulo; en el último, la distancia entre lo más fuerte
  const [etq, setEtq] = useState([]);
  useEffect(() => {
    const A = api3.current; if (paso == null || datos?.guion?.length || !A.scene || !datos?.plantas?.[planta]) { A.etq = []; setEtq([]); return; }
    const g = new THREE.Group(), et = [], eq = datos.plantas[planta].equipos;
    const clave = paso === 0 ? e => TIPO[tipoDe(e)][0] : musculoDe, color = paso === 0 ? COLOR_TIPO : GRUPO_COLOR;
    let zonas = zonasDeClase(eq, clave).filter(z => z.g !== 'Otros');
    const fuertes = ['Pierna', 'Pecho', 'Espalda', 'Cardio'];
    if (paso === 2) zonas = fuertes.map(f => zonas.filter(z => z.g === f).sort((a, b) => b.n - a.n)[0]).filter(Boolean);
    zonas.forEach(z => {
      const geo = new THREE.ShapeGeometry(new THREE.Shape(z.pts.map(q => new THREE.Vector2(q[0] * CM, -q[1] * CM)))); geo.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: color[z.g] || '#8d8780', transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide })); m.position.y = 0.05; m.renderOrder = 3; g.add(m);
      const borde = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(z.pts.map(q => new THREE.Vector3(q[0] * CM, 0.07, q[1] * CM))), new THREE.LineBasicMaterial({ color: color[z.g] || '#8d8780' })); g.add(borde);
      if (z.n > 1 || !zonas.some(o => o !== z && o.g === z.g)) et.push({ t: z.g, col: color[z.g] || '#8d8780', pos: new THREE.Vector3(z.x * CM, 1.7, z.y * CM) });
    });
    if (paso === 2) for (const b of zonas.slice(1)) {
      const a = zonas[0], largo = Math.hypot(b.x - a.x, b.y - a.y) * CM; if (largo < 1) continue;
      const barra = new THREE.Mesh(new THREE.BoxGeometry(largo, 0.03, 0.09), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true, opacity: 0.9 })); barra.position.set((a.x + b.x) / 2 * CM, 0.12, (a.y + b.y) / 2 * CM); barra.rotation.y = -Math.atan2(b.y - a.y, b.x - a.x); barra.renderOrder = 4; g.add(barra);
      et.push({ t: Math.round(largo) + ' m', col: '#ffffff', pos: new THREE.Vector3((a.x + b.x) / 2 * CM, 0.3, (a.y + b.y) / 2 * CM) });
    }
    A.scene.add(g); A.etq = et; setEtq(et); A.pide?.();
    return () => { A.scene?.remove(g); g.traverse(o => { o.geometry?.dispose(); o.material?.dispose?.(); }); };
  }, [datos, oscuro, modo, paso, planta, listo]);
  // flechas de circulación y accesos: camino en el suelo con puntas que marcan el sentido
  useEffect(() => {
    const A = api3.current; if (!A.scene) return;
    const g = new THREE.Group(), mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide });
    const punta = t => { const s = new THREE.Shape([new THREE.Vector2(t, 0), new THREE.Vector2(-t * 0.6, t * 0.75), new THREE.Vector2(-t * 0.2, 0), new THREE.Vector2(-t * 0.6, -t * 0.75)]); const geo = new THREE.ShapeGeometry(s); geo.rotateX(-Math.PI / 2); return geo; };
    const pon = (geo, x, z, ang) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, 0.045, z); m.rotation.y = ang; m.renderOrder = 4; g.add(m); };
    const lista = [...(datos?.flechas || []).filter(f => f.ip === planta), ...(flecha && flecha.length > 1 ? [{ pts: flecha }] : [])];
    for (const f of lista) for (let i = 1; i < f.pts.length; i++) {
      const [ax, az] = f.pts[i - 1], [bx, bz] = f.pts[i], L = Math.hypot(bx - ax, bz - az); if (L < 0.05) continue; const ang = -Math.atan2(bz - az, bx - ax);
      pon(new THREE.BoxGeometry(L, 0.006, 0.09), (ax + bx) / 2, (az + bz) / 2, ang);
      for (let d = 0.8; d < L - 0.6; d += 1.2) pon(punta(0.17), ax + (bx - ax) * d / L, az + (bz - az) * d / L, ang);
      if (i === f.pts.length - 1) pon(punta(0.36), bx, bz, ang);
    }
    if (flecha?.length === 1) pon(punta(0.2), flecha[0][0], flecha[0][1], 0);
    A.scene.add(g); A.pide?.();
    return () => { A.scene?.remove(g); g.traverse(o => o.geometry?.dispose()); mat.dispose(); };
  }, [datos, oscuro, modo, planta, listo, flecha]);
  const irPaso = i => { setSel(null); setFiltro(null); setPaso(i); const g = datos?.guion?.length ? datos.guion[i ?? -1] : null; if (g) { setPlanta(g.ip); api3.current.vuelaA?.(g.x, g.z, g.d); } else if (datos?.guion?.length) api3.current.vistaGeneral?.(); else if (i != null) setModo(PASOS[i].modo); };
  const pasos = datos?.guion?.length ? datos.guion.map(g => ({ titulo: g.t, texto: g.p, lista: g.l })) : PASOS;

  const pegar = useRef(null);
  useEffect(() => { const h = ev => pegar.current?.(ev); window.addEventListener('paste', h); return () => window.removeEventListener('paste', h); }, []);
  if (error) return <div style={{ position: 'fixed', inset: 0, display: 'grid', placeItems: 'center', font: '500 15px Montserrat, system-ui, sans-serif', color: '#5a5148', background: '#efebe4' }}>{error}</div>;
  const pls = datos?.plantas || [], pinesPl = api3.current.pines || [];
  const usados = [...new Set(pls[planta]?.equipos.filter(e => !e.cesped).map(gr).filter(Boolean) || [])];
  const cuenta = g => (pls[planta]?.equipos || []).filter(e => !e.cesped && gr(e) === g && !e.oc).length, m2 = pls[planta] ? m2PorGrupo(pls[planta].equipos.map(e => ({ ...e, grupo: gr(e) }))) : {}, m2Tot = Object.values(m2).reduce((a, b) => a + b, 0);
  const fuente = 'Montserrat, system-ui, sans-serif', titulo = 'Poppins, Montserrat, system-ui, sans-serif', GREIGE = '#baafa5';
  const recarga = async () => { const r = await api.get('/medicion/' + id + '/ligera', { timeout: 240000 }); setDatos(r.data); };
  // render nuevo: se elige la imagen y después se toca el suelo donde va el punto
  const guardaZonas = async lista => { const antes = datos.etiquetas || []; setDatos(d => ({ ...d, etiquetas: lista })); api3.current.vista = null;
    try { await api.put('/medicion/' + id + '/ligera-etiquetas', { etiquetas: lista }); } catch { setDatos(d => ({ ...d, etiquetas: antes })); window.alert('No se pudo guardar: entra primero en el CRM con tu sesión y vuelve a abrir este enlace.'); } };
  const guardaFlechas = async lista => { const antes = datos.flechas || []; setDatos(d => ({ ...d, flechas: lista })); api3.current.vista = null;
    try { await api.put('/medicion/' + id + '/ligera-etiquetas', { flechas: lista }); } catch { setDatos(d => ({ ...d, flechas: antes })); window.alert('No se pudo guardar: entra primero en el CRM con tu sesión y vuelve a abrir este enlace.'); } };
  colocar.current = flecha ? (x, z) => setFlecha(f => [...f, [x, z]]) : nuevaZona ? (x, z, ip) => { const nombre = nuevaZona; setNuevaZona(null); guardaZonas([...(datos.etiquetas || []), { id: 'z' + Date.now().toString(36), nombre, ip, px: x, pz: z }]); } : nuevoR ? async (x, z, ip) => {
    const f = nuevoR; setNuevoR(null); const nombre = window.prompt('Nombre del punto (por ejemplo: Zona de cardio)', 'Render') || 'Render';
    try { const fd = new FormData(); fd.append('px', x); fd.append('pz', z); fd.append('ip', ip); fd.append('nombre', nombre); fd.append('file', f); await api.post('/medicion/' + id + '/ligera-render', fd); await recarga(); } catch { window.alert('No se pudo guardar el render.'); }
  } : null;
  // vale para las fotos subidas a mano y para los renders del 3D (estos solo salen de la distribución: siguen en la galería)
  const quitaRender = async (r) => {
    if (!window.confirm('¿Quitar «' + r.nombre + '» de la distribución?')) return;
    try {
      if (r.mio) await api.delete('/medicion/' + id + '/ligera-render/' + r.id); else await api.put('/medicion/' + id + '/render/' + r.id + '/distribucion', { activo: false });
      setFoto(null); await recarga();
    } catch { window.alert('No se pudo quitar: entra primero en el CRM con tu sesión y vuelve a abrir este enlace.'); }
  };
  const renombraRender = async r => {
    const entrada = window.prompt('Nombre del render', r.nombre || '');
    if (entrada === null) return;
    const nombre = entrada.trim();
    if (!nombre || nombre.length > 80) {
      window.alert('Escribe un nombre de entre 1 y 80 caracteres.');
      return;
    }
    if (nombre === r.nombre) return;
    setRenombrando(true);
    try {
      const { data } = await api.patch('/medicion/' + id + '/ligera-render/' + r.id, { nombre });
      setDatos(d => ({ ...d, renders: d.renders.map(p => p.id === r.id ? { ...p, nombre: data.nombre } : p) }));
    } catch (err) {
      window.alert(err.response?.data?.error || 'No se pudo guardar el nombre del render.');
    } finally {
      setRenombrando(false);
    }
  };
  const alternaOculto = async (e) => {
    e.oc = !e.oc; const lista = datos.plantas.flatMap(p => p.equipos).filter(x => x.oc && x.i).map(x => x.i);
    try { await api.put('/medicion/' + id + '/ligera-ocultos', { ocultos: lista }); } catch { e.oc = !e.oc; window.alert('No se pudo guardar: entra primero en el CRM con tu sesión y vuelve a abrir este enlace.'); return; }
    setOcultosN(lista.length); setSel(null); setDatos(d => ({ ...d }));
  };
  // ficha editable (solo en modo edición): nombre y grupo de cada máquina o bloque; se guarda en el proyecto y vale para todas las del mismo nombre
  const clave = n => String(n || '').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 120);
  const guardaFicha = async (e, cambio) => {
    const k = clave(e.n); if (!k) return; Object.assign(e, cambio);
    datos.plantas.forEach(p => p.equipos.forEach(x => { if (clave(x.n) === k) Object.assign(x, cambio); }));
    const maquinas = [{ clave: k, nombre: e.n, tipo: e.tipo || 'otro', grupo: e.grupo || 'Otros', alias: e.al || '', foto: e.fo || '' }];
    try { await api.put('/lamina-zonas/' + id, { maquinas }); } catch { window.alert('No se ha guardado el cambio. Comprueba tu sesión del CRM y vuelve a intentarlo.'); }
    setDatos(d => ({ ...d })); setSel({ ...e });
  };
  // foto de la ficha: desde archivo o pegando (Ctrl+V); sin ficha abierta, lo pegado se toma como imagen de un punto de render
  const subeFoto = async (e, f) => { if (!f) return; try { const fd = new FormData(); fd.append('file', f); const r = await api.post('/lamina-zonas/' + id + '/foto', fd); await guardaFicha(e, { fo: r.data.url }); } catch { window.alert('No se pudo subir la foto.'); } };
  pegar.current = ev => { if (!editar) return; const it = [...(ev.clipboardData?.items || [])].find(x => x.type.startsWith('image/')), f = it?.getAsFile(); if (!f) return; ev.preventDefault(); if (sel) subeFoto(sel, f); else setNuevoR(f); };
  const marco = movil ? { position: 'absolute', left: 0, right: 0, top: 'calc(env(safe-area-inset-top, 0px) + ' + (editar ? 138 : 100) + 'px)', bottom: 'calc(env(safe-area-inset-bottom, 0px) + 112px)' } : { position: 'absolute', inset: 0 };
  const cap = { fontFamily: fuente, fontSize: 10, letterSpacing: '.24em', textTransform: 'uppercase', fontWeight: 600 }, txt = oscuro ? '#f2eee7' : NEGRO;
  return (
    <div style={{ position: 'fixed', inset: 0, background: oscuro ? '#2b2824' : PAPEL, fontFamily: fuente, color: oscuro ? '#f2eee7' : NEGRO, overflow: 'hidden' }}>
      <div ref={caja} style={marco} />
      <div style={{ ...marco, pointerEvents: 'none', zIndex: 4, overflow: 'hidden' }}><div ref={tipBox} style={{ position: 'absolute', left: 0, top: 0, opacity: 0, transition: 'opacity .15s', background: 'rgba(17,17,17,.88)', color: '#fff', padding: '6px 10px', borderRadius: 3, font: '500 11px ' + fuente, maxWidth: 240, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} /></div>
      <div ref={pinBox} style={{ ...marco, pointerEvents: 'none', zIndex: 2 }}>
        {listo && paso == null && filtro && pinesPl.map((p, i) => <button key={i} type="button" onClick={() => setSel(p.e)} style={{ position: 'absolute', left: 0, top: 0, display: 'none', width: 10, height: 10, borderRadius: '50%', background: p.col, border: '1.5px solid #fff', boxShadow: '0 1px 4px rgba(0,0,0,.35)', padding: 0, cursor: 'pointer', pointerEvents: 'auto' }} aria-label={p.e.n} />)}
      </div>
      {datos?.rotulosFuera && <svg ref={lBox} style={{ ...marco, width: movil ? '100%' : marco.width, height: movil ? undefined : marco.height, pointerEvents: 'none', zIndex: 2, overflow: 'visible' }}>{(datos.etiquetas || []).map(z => <g key={z.id} style={{ display: 'none' }}><line stroke="#111111" strokeOpacity="0.55" strokeWidth="3" /><line stroke="#ece8e1" strokeWidth="1.3" /><circle r="4" fill="#ece8e1" stroke="#111111" strokeWidth="1.3" /></g>)}</svg>}
      <div ref={zBox} style={{ ...marco, pointerEvents: 'none', zIndex: 3 }}>
        {listo && editar && (datos.flechas || []).map(f => { const m = f.pts[0]; return <span key={f.id} data-x={m[0]} data-z={m[1]} data-ip={f.ip} onClick={() => { if (window.confirm('¿Quitar esta flecha?')) guardaFlechas(datos.flechas.filter(q => q.id !== f.id)); }} style={{ position: 'absolute', left: 0, top: 0, display: 'none', background: NEGRO, color: '#fff', width: 22, height: 22, borderRadius: '50%', textAlign: 'center', lineHeight: '22px', font: '600 13px system-ui', pointerEvents: 'auto', cursor: 'pointer' }}>×</span>; })}
        {listo && (datos.etiquetas || []).map(z => <span key={z.id} data-fuera={datos.rotulosFuera ? 1 : undefined} data-x={z.px} data-z={z.pz} data-ip={z.ip} onClick={() => { if (editar && window.confirm('¿Quitar «' + z.nombre + '»?')) guardaZonas(datos.etiquetas.filter(q => q.id !== z.id)); }} style={{ position: 'absolute', left: 0, top: 0, display: 'none', background: '#e6e2dc', color: '#2b2824', padding: '6px 10px', borderRadius: 3, font: '600 10px Montserrat, system-ui, sans-serif', letterSpacing: '.2em', textTransform: 'uppercase', whiteSpace: 'nowrap', pointerEvents: editar ? 'auto' : 'none', cursor: editar ? 'pointer' : 'default' }}>{z.nombre}{editar ? ' ×' : ''}</span>)}
      </div>
      <div ref={etBox} style={{ ...marco, pointerEvents: 'none', zIndex: 3 }}>
        {etq.map((e, i) => <span key={paso + '-' + i + e.t} style={{ position: 'absolute', left: 0, top: 0, background: NEGRO, color: '#fff', borderBottom: '3px solid ' + e.col, padding: '5px 9px', font: '600 10px Montserrat, system-ui, sans-serif', letterSpacing: '.18em', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>{e.t}</span>)}
      </div>
      <style>{`.ml-punto{width:11px;height:11px;border-radius:50%;background:#fff;box-shadow:0 0 0 4px rgba(255,255,255,.28),0 1px 6px rgba(0,0,0,.45);transition:transform .2s,box-shadow .2s}.ml-nombre{opacity:0;transform:translate(-50%,4px);transition:opacity .18s,transform .18s}.ml-render:hover,.ml-render:focus-visible{z-index:2}.ml-render:hover .ml-punto,.ml-render:focus-visible .ml-punto{transform:scale(1.25);box-shadow:0 0 0 6px rgba(255,255,255,.35),0 1px 6px rgba(0,0,0,.45)}.ml-render:hover .ml-nombre,.ml-render:focus-visible .ml-nombre{opacity:1;transform:translate(-50%,0)}`}</style>
      <div ref={rBox} style={{ ...marco, pointerEvents: 'none', zIndex: 3 }}>
        {listo && (datos.renders || []).map((r, i) => <button key={r.id} type="button" onClick={() => api3.current.zoomA(i, () => setFoto(i))} aria-label={'Ver ' + limpiaNombreRender(r.nombre)} style={{ position: 'absolute', left: 0, top: 0, display: 'none', pointerEvents: 'auto', background: 'none', border: 0, padding: 0, cursor: 'pointer', width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }} className="ml-render"><span className="ml-nombre" style={{ ...cap, position: 'absolute', bottom: 32, left: '50%', background: 'rgba(17,17,17,.88)', color: '#fff', padding: '6px 10px', borderRadius: 3, whiteSpace: 'nowrap', fontSize: 9, letterSpacing: '.16em', pointerEvents: 'none' }}>{limpiaNombreRender(r.nombre)}</span><span className="ml-punto" /></button>)}
      </div>
      {foto != null && <div style={{ position: 'absolute', inset: 0, zIndex: 20 }}><VisorFoto fotos={datos.renders} inicio={foto} onCerrar={() => { setFoto(null); api3.current.coloca?.(); }} onRenombrar={editar ? renombraRender : undefined} onQuitar={editar ? quitaRender : undefined} renombrando={renombrando} cerrarTexto="Volver a la distribución" cinematico fundido marca={'Ranuse Design · ' + (datos.plano || datos.titulo || '')} /></div>}
      {/* cabecera como la de la historia del proyecto: logo, marca y botón de contorno */}
      <div style={{ position: 'absolute', left: 'max(24px, env(safe-area-inset-left, 0px))', top: 'calc(env(safe-area-inset-top, 0px) + 20px)', display: 'flex', alignItems: 'center', gap: 12, pointerEvents: 'none', zIndex: 3 }}>
        <img src="/iconoNegro.svg" alt="" style={{ height: 30, filter: 'brightness(0) invert(1)' }} /><span style={{ ...cap, fontSize: 12, letterSpacing: '.28em', color: '#f2eee7', fontWeight: 700 }}>Ranuse Design</span>
      </div>
      {editar && <div style={{ position: 'absolute', right: 'max(24px, env(safe-area-inset-right, 0px))', top: 'calc(env(safe-area-inset-top, 0px) + 22px)', ...cap, border: '1px solid #f2eee7', borderRadius: 9999, padding: '12px 20px', color: '#f2eee7', zIndex: 3, pointerEvents: 'none' }}>Edición · {ocultosN} oculta{ocultosN === 1 ? '' : 's'}</div>}
      {editar && <div style={{ position: 'absolute', right: 'max(24px, env(safe-area-inset-right, 0px))', top: 'calc(env(safe-area-inset-top, 0px) + 20px)', transform: movil ? 'translateY(150px)' : 'translateX(-210px)', zIndex: 8 }}><label style={{ ...cap, display: 'block', border: '1px solid #f2eee7', borderRadius: 9999, padding: '12px 20px', color: nuevoR ? NEGRO : '#f2eee7', background: nuevoR ? '#f2eee7' : 'transparent', cursor: 'pointer' }}>{nuevoR ? 'Toca el suelo' : '+ Render'}<input type="file" accept="image/*" style={{ display: 'none' }} onChange={ev => { setNuevoR(ev.target.files?.[0] || null); setSel(null); ev.target.value = ''; }} /></label></div>}
      {editar && <div style={{ position: 'absolute', right: 'max(24px, env(safe-area-inset-right, 0px))', top: 'calc(env(safe-area-inset-top, 0px) + 20px)', transform: movil ? 'translateY(200px)' : 'translateX(-340px)', zIndex: 7, display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 4 }}>
        <button type="button" onClick={() => { if (nuevaZona) setNuevaZona(null); else setMenuZona(m => !m); setSel(null); }} style={{ ...cap, border: '1px solid #f2eee7', borderRadius: 9999, padding: '12px 20px', color: nuevaZona ? NEGRO : '#f2eee7', background: nuevaZona ? '#f2eee7' : 'transparent', cursor: 'pointer' }}>{nuevaZona ? 'Toca el suelo' : '+ Zona'}</button>
        {menuZona && ['Recepción', 'Vestuario', 'Aseos', 'Duchas', 'Entrada', 'Oficina', 'Almacén', 'Otra…'].map(n => <button key={n} type="button" onClick={() => { setMenuZona(false); const nombre = n === 'Otra…' ? window.prompt('Nombre de la zona') : n; if (nombre) setNuevaZona(nombre.trim()); }} style={{ ...cap, background: NEGRO, color: '#fff', border: '1px solid #5a554e', padding: '9px 12px', cursor: 'pointer', textAlign: 'left' }}>{n}</button>)}
      </div>}
      {editar && <div style={{ position: 'absolute', right: 'max(24px, env(safe-area-inset-right, 0px))', top: 'calc(env(safe-area-inset-top, 0px) + ' + (movil ? 270 : 64) + 'px)', zIndex: 8, display: 'flex', gap: 6 }}>
        <button type="button" onClick={() => { setSel(null); setNuevaZona(null); setMenuZona(false); if (flecha && flecha.length > 1) guardaFlechas([...(datos.flechas || []), { id: 'f' + Date.now().toString(36), ip: planta, pts: flecha }]); setFlecha(flecha ? null : []); }} style={{ ...cap, border: '1px solid #f2eee7', borderRadius: 9999, padding: '12px 20px', color: flecha ? NEGRO : '#f2eee7', background: flecha ? '#f2eee7' : 'transparent', cursor: 'pointer' }}>{!flecha ? '+ Flecha' : flecha.length > 1 ? '✓ Guardar flecha' : 'Toca el suelo · cancelar'}</button>
      </div>}
      {editar && listo && (datos.renders || []).some(r => r.mio && r.ip === planta) && <div style={{ position: 'absolute', left: 'max(24px, env(safe-area-inset-left, 0px))', top: 'calc(env(safe-area-inset-top, 0px) + 70px)', zIndex: 5, display: 'flex', flexDirection: 'column', gap: 6 }}>{datos.renders.filter(r => r.mio && r.ip === planta).map(r => <button key={r.id} type="button" onClick={() => quitaRender(r)} style={{ ...cap, border: '1px solid #5a554e', background: NEGRO, color: '#fff', padding: '6px 10px', cursor: 'pointer', textAlign: 'left' }}>× {r.nombre}</button>)}</div>}
      {/* miniaturas de los renders de la planta en la que estás: para quien no ve los puntos. Tocar una vuela hasta su punto y abre el render */}
      {listo && paso == null && !sel && foto == null && (datos.renders || []).some(r => r.ip === planta) && <div style={{ position: 'absolute', zIndex: 4, display: 'flex', gap: 10, overflowX: 'auto', scrollbarWidth: 'thin', scrollbarColor: 'rgba(242,238,231,.3) transparent', paddingBottom: 4, ...(movil ? { left: 16, right: 16, bottom: 'calc(env(safe-area-inset-bottom, 0px) + 112px)' } : { right: 'max(24px, env(safe-area-inset-right, 0px))', bottom: 'calc(env(safe-area-inset-bottom, 0px) + 44px)', maxWidth: 'calc(100% - 560px)' }) }}>
        {datos.renders.map((r, i) => r.ip !== planta ? null : <button key={r.id} type="button" onClick={() => api3.current.zoomA(i, () => setFoto(i))} aria-label={'Ver ' + limpiaNombreRender(r.nombre)} style={{ flex: '0 0 auto', width: movil ? 96 : 124, border: '1px solid rgba(242,238,231,.35)', borderRadius: 8, padding: 0, overflow: 'hidden', background: '#1f1d1a', cursor: 'pointer', textAlign: 'left' }}>
          <img src={r.url} alt="" loading="lazy" style={{ display: 'block', width: '100%', height: movil ? 58 : 88, objectFit: 'cover' }} />
          <span style={{ display: 'block', ...cap, fontSize: 8, letterSpacing: '.14em', color: '#f2eee7', padding: '6px 8px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{limpiaNombreRender(r.nombre)}</span>
        </button>)}
      </div>}
      {/* plantas: puntos a la izquierda, con la etiqueta de la planta activa */}
      <div style={movil ? { position: 'absolute', left: 16, right: 16, top: 'calc(env(safe-area-inset-top, 0px) + 58px)', display: 'flex', gap: 8, zIndex: 3 } : { position: 'absolute', left: 'max(24px, env(safe-area-inset-left, 0px))', top: '38%', display: 'flex', flexDirection: 'column', gap: 18, zIndex: 3 }}>
        {pls.length < 2 ? null : movil ? pls.map((p, i) => <button key={i} type="button" onClick={() => { setSel(null); setPlanta(i); setFiltro(null); setFlecha(null); }} style={{ ...cap, fontSize: 9, letterSpacing: '.12em', flex: 1, border: 0, borderRadius: 3, padding: '10px 4px', background: planta === i ? '#e6e2dc' : 'rgba(186,175,165,.16)', color: planta === i ? '#2b2824' : GREIGE, cursor: 'pointer' }}>{(p.nombre || '').replace(/^planta\s+/i, '')}</button>) : pls.map((p, i) => <button key={i} type="button" onClick={() => { setSel(null); setPlanta(i); setFiltro(null); setFlecha(null); }} aria-label={p.nombre} style={{ display: 'flex', alignItems: 'center', gap: 12, border: 0, background: 'none', cursor: 'pointer', padding: 0 }}><i style={{ width: planta === i ? 14 : 9, height: planta === i ? 14 : 9, borderRadius: '50%', background: planta === i ? GREIGE : 'rgba(186,175,165,.45)', display: 'block', margin: planta === i ? 0 : '0 2.5px' }} />{planta === i && <span style={{ ...cap, background: '#e6e2dc', color: '#2b2824', padding: '6px 10px', borderRadius: 3 }}>{p.nombre}</span>}</button>)}
      </div>
      {paso != null && <div style={{ position: 'absolute', ...(movil ? { left: 12, right: 12, bottom: 'calc(env(safe-area-inset-bottom, 0px) + 12px)' } : { right: 'max(16px, env(safe-area-inset-right, 0px))', top: 'calc(env(safe-area-inset-top, 0px) + 16px)', width: 'min(270px, calc(100% - 32px))' }), zIndex: 6, background: NEGRO, color: '#fff', padding: '14px 16px' }}>
        <div style={{ ...cap, color: GREIGE }}>Paso {paso + 1} de {pasos.length}</div>
        <div style={{ font: '600 17px ' + titulo, marginTop: 6 }}>{pasos[paso].titulo}</div>
        <div style={{ font: '400 12px ' + fuente, color: '#e6e2dc', marginTop: 8, lineHeight: 1.5 }}>{pasos[paso].texto}</div>
        {pasos[paso].lista?.length > 0 && <ul style={{ listStyle: 'none', margin: '10px 0 0', padding: 0 }}>{pasos[paso].lista.map(x => <li key={x} style={{ font: '500 12px ' + fuente, color: '#fff', padding: '6px 0', borderTop: '1px solid rgba(186,175,165,.25)', lineHeight: 1.4 }}>{x}</li>)}</ul>}
        <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
          {paso > 0 && <button type="button" onClick={() => irPaso(paso - 1)} style={{ ...cap, border: '1px solid #5a554e', background: 'transparent', color: '#fff', padding: '10px 14px', cursor: 'pointer' }}>←</button>}
          <button type="button" onClick={() => irPaso(paso < pasos.length - 1 ? paso + 1 : null)} style={{ ...cap, flex: 1, border: '1px solid #fff', background: '#fff', color: NEGRO, padding: '10px 0', cursor: 'pointer' }}>{paso < pasos.length - 1 ? 'Siguiente' : 'Terminar'}</button>
          <button type="button" onClick={() => irPaso(null)} aria-label="Cerrar" style={{ ...cap, border: '1px solid #5a554e', background: 'transparent', color: '#fff', padding: '10px 14px', cursor: 'pointer' }}>×</button>
        </div>
      </div>}
      {/* título */}
      {movil && paso == null && <div style={{ position: 'absolute', left: 16, right: 16, bottom: 'calc(env(safe-area-inset-bottom, 0px) + 38px)', display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 10, zIndex: 3 }}>
        <div style={{ minWidth: 0 }}><div style={{ ...cap, fontSize: 8, color: GREIGE, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{datos?.plano || datos?.titulo || ''}</div><div style={{ font: '300 24px ' + fuente, lineHeight: 1.1, color: '#fff', marginTop: 4 }}>Distribución</div></div>
        {listo && <button type="button" onClick={() => irPaso(0)} style={{ ...cap, fontSize: 9, letterSpacing: '.14em', flexShrink: 0, border: '1px solid #f2eee7', borderRadius: 9999, background: 'transparent', color: '#f2eee7', padding: '11px 14px', cursor: 'pointer' }}>Cómo está pensado →</button>}
      </div>}
      <div style={{ position: 'absolute', left: 'max(24px, env(safe-area-inset-left, 0px))', bottom: 'calc(env(safe-area-inset-bottom, 0px) + 56px)', pointerEvents: 'none', zIndex: 3, display: !movil && paso == null ? 'block' : 'none' }}>
        <div style={{ ...cap, letterSpacing: '.3em', color: GREIGE }}>Proyecto creativo · {datos?.plano || datos?.titulo || ''}</div>
        <div style={{ font: '300 clamp(40px, 7vw, 76px) ' + fuente, letterSpacing: '-.01em', lineHeight: 1.05, color: '#fff', marginTop: 10 }}>Distribución</div>
        <div style={{ font: '400 clamp(13px, 1.6vw, 17px) ' + fuente, color: '#e6e2dc', marginTop: 14, maxWidth: 380, lineHeight: 1.5 }}>{pls[planta]?.nombre}: así se reparten las máquinas y las zonas de entrenamiento.</div>
        {listo && <button type="button" onClick={() => irPaso(0)} style={{ ...cap, pointerEvents: 'auto', marginTop: 18, border: '1px solid #f2eee7', borderRadius: 9999, background: 'transparent', color: '#f2eee7', padding: '12px 22px', cursor: 'pointer' }}>Cómo está pensado →</button>}
      </div>
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 'calc(env(safe-area-inset-bottom, 0px) + 18px)', textAlign: 'center', ...cap, fontSize: 9, letterSpacing: '.34em', color: GREIGE, pointerEvents: 'none', zIndex: 3 }}>{movil ? 'Pellizca para acercar · dos dedos para moverte · doble toque para entrar' : 'Arrastra para girar · rueda para acercar · doble clic para entrar · botón derecho para moverte'}</div>
      {listo && foto == null && !sel && <div style={{ position: 'absolute', zIndex: 4, right: movil ? 12 : 'max(24px, env(safe-area-inset-right, 0px))', top: movil ? '40%' : '48%', display: 'flex', flexDirection: 'column', gap: 6 }}>
        {[['+', 'Acercar', () => api3.current.masZoom?.(0.6)], ['−', 'Alejar', () => api3.current.masZoom?.(1.6)], ['⤢', 'Ver todo', () => api3.current.vistaGeneral?.()]].map(([s, n, f]) => <button key={n} type="button" aria-label={n} title={n} onClick={f} style={{ width: 38, height: 38, borderRadius: 999, border: '1px solid rgba(242,238,231,.35)', background: 'rgba(17,17,17,.72)', color: '#f2eee7', font: '500 18px Montserrat, system-ui, sans-serif', cursor: 'pointer' }}>{s}</button>)}
      </div>}
      {!datos && <div style={{ position: 'absolute', left: 0, right: 0, top: '46%', textAlign: 'center', ...cap, color: GREIGE }}>Preparando la distribución…</div>}
      {/* leyenda por grupo muscular: líneas finas, sin píldoras */}
      {editar && movil && paso == null && usados.length > 0 && <div style={{ position: 'absolute', left: 0, right: 0, top: 'calc(env(safe-area-inset-top, 0px) + 100px)', display: 'flex', gap: 6, overflowX: 'auto', padding: '0 16px', zIndex: 3, scrollbarWidth: 'none' }}>
        <button type="button" onClick={() => { setModo(modo === 'musculo' ? 'tipo' : 'musculo'); setFiltro(null); }} style={{ ...cap, fontSize: 9, flexShrink: 0, border: '1px solid ' + GREIGE, borderRadius: 9999, background: 'transparent', color: '#fff', padding: '7px 11px' }}>{modo === 'musculo' ? 'Músculo' : 'Tipo'} ⇄</button>
        {usados.map(g => <button key={g} type="button" onClick={() => setFiltro(filtro === g ? null : g)} style={{ ...cap, fontSize: 9, letterSpacing: '.12em', flexShrink: 0, display: 'flex', alignItems: 'center', gap: 6, border: '1px solid ' + (filtro === g ? '#fff' : 'rgba(186,175,165,.35)'), borderRadius: 9999, background: 'transparent', color: txt, padding: '7px 11px', opacity: filtro && filtro !== g ? 0.4 : 1, whiteSpace: 'nowrap' }}><i style={{ width: 8, height: 8, background: colores[g] || '#8d8780' }} />{g} · {cuenta(g)}</button>)}
      </div>}
      {editar && !movil && paso == null && usados.length > 0 && <div style={{ position: 'absolute', right: 'max(20px, env(safe-area-inset-right, 0px))', top: 'calc(env(safe-area-inset-top, 0px) + 122px)', width: 210, zIndex: 3 }}>
        <div style={{ display: 'flex', gap: 14, marginBottom: 8 }}>{[['musculo', 'Músculo'], ['tipo', 'Tipo']].map(([k, n]) => <button key={k} type="button" onClick={() => { setModo(k); setFiltro(null); }} style={{ ...cap, border: 0, borderBottom: modo === k ? '2px solid ' + GREIGE : '2px solid transparent', background: 'none', color: modo === k ? '#fff' : GREIGE, padding: '0 0 4px', cursor: 'pointer' }}>{n}</button>)}<span style={{ ...cap, color: GREIGE, marginLeft: 'auto' }}>{Math.round(m2Tot)} m²</span></div>
        {usados.map(g => <button key={g} type="button" onClick={() => setFiltro(filtro === g ? null : g)} style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', border: 0, borderTop: '1px solid rgba(128,128,128,.28)', background: 'none', padding: '9px 0', cursor: 'pointer', opacity: filtro && filtro !== g ? 0.35 : 1, textAlign: 'left' }}><i style={{ width: 10, height: 10, background: colores[g] || '#8d8780', display: 'inline-block', flexShrink: 0 }} /><span style={{ ...cap, flex: 1, color: txt }}>{g}</span><span style={{ fontFamily: fuente, fontSize: 11, color: GREIGE, textAlign: 'right' }}>{Math.round(m2[g] || 0)} m²<br /><span style={{ fontSize: 9, opacity: .8 }}>{cuenta(g)} uds</span></span></button>)}
      </div>}
            {sel && <div style={{ position: 'absolute', right: 'max(20px, env(safe-area-inset-right, 0px))', bottom: 'calc(env(safe-area-inset-bottom, 0px) + 22px)', width: 'min(300px, calc(100% - 40px))', background: NEGRO, color: '#fff', padding: '18px 20px 18px 22px', borderLeft: '4px solid ' + (colores[gr(sel)] || '#8d8780'), zIndex: 4 }}>
        <button type="button" onClick={() => setSel(null)} style={{ position: 'absolute', right: 10, top: 6, border: 0, background: 'none', fontSize: 20, cursor: 'pointer', color: '#baafa5' }} aria-label="Cerrar">×</button>
        {(sel.fo || sel.fc) && <img src={sel.fo || sel.fc} alt="" style={{ width: '100%', height: sel.fo ? 130 : 170, objectFit: sel.fo ? 'cover' : 'contain', display: 'block', margin: '0 0 12px', background: sel.fo ? '#222' : '#fff' }} />}
        <div style={{ ...cap, color: GREIGE }}>{sel.grupo || 'Máquina'}</div>
        {editar ? <input defaultValue={sel.al || sel.n || ''} key={sel.i || sel.n} onBlur={ev => guardaFicha(sel, { al: ev.target.value.trim() })} placeholder="Nombre" style={{ width: '100%', boxSizing: 'border-box', marginTop: 8, background: 'transparent', color: '#fff', border: '1px solid #5a554e', padding: '8px 10px', font: '600 15px ' + fuente }} /> : <div style={{ font: '600 17px ' + titulo, marginTop: 8, lineHeight: 1.25 }}>{sel.al || sel.n || 'Máquina'}{sel.oc ? ' · oculta' : ''}</div>}
        {editar && <label style={{ ...cap, display: 'block', textAlign: 'center', marginTop: 8, border: '1px solid #5a554e', padding: '10px 0', cursor: 'pointer', color: '#fff' }}>{sel.fo || sel.fc ? 'Cambiar foto' : 'Añadir foto'} · o Ctrl+V<input type="file" accept="image/*" style={{ display: 'none' }} onChange={ev => { const f = ev.target.files?.[0]; ev.target.value = ''; subeFoto(sel, f); }} /></label>}
        {editar && <select value={sel.tipo || 'otro'} onChange={ev => guardaFicha(sel, { tipo: ev.target.value })} style={{ width: '100%', marginTop: 8, background: '#1f1d1a', color: '#fff', border: '1px solid #5a554e', padding: '8px 10px', font: '500 13px ' + fuente }}>{[['cardio','Cardio'],['pin','De pin (selectorizada)'],['discos','De discos'],['poleas','Poleas'],['libre','Peso libre'],['funcional','Funcional'],['accesorios','Accesorios'],['almacenaje','Almacenaje'],['multifuncional','Multifuncional'],['mobiliario','Mobiliario'],['wellness','Sauna y wellness'],['otro','Otro']].map(([v,n]) => <option key={v} value={v}>{n}</option>)}</select>}
        {editar && <select value={sel.grupo || 'Otros'} onChange={ev => guardaFicha(sel, { grupo: ev.target.value })} style={{ width: '100%', marginTop: 8, background: '#1f1d1a', color: '#fff', border: '1px solid #5a554e', padding: '8px 10px', font: '500 13px ' + fuente }}>{Object.keys(GRUPO_COLOR).map(g => <option key={g} value={g}>{g}</option>)}</select>}
        {!editar && sel.de && <div style={{ font: '400 13px ' + fuente, color: '#e6e2dc', marginTop: 8, lineHeight: 1.5 }}>{sel.de}</div>}
        <div style={{ fontSize: 11, color: GREIGE, marginTop: 8, letterSpacing: '.08em' }}>{Math.round(sel.w)} × {Math.round(sel.d)} cm</div>
        {!editar && /^https:\/\//i.test(sel.en || '') && <a href={sel.en} target="_blank" rel="noopener noreferrer" style={{ ...cap, display: 'block', marginTop: 14, textAlign: 'center', border: '1px solid #fff', color: '#fff', padding: '11px 0', textDecoration: 'none' }}>Ver producto</a>}
        {editar && <button type="button" onClick={() => alternaOculto(sel)} style={{ ...cap, marginTop: 14, width: '100%', border: '1px solid #fff', background: sel.oc ? '#fff' : 'transparent', color: sel.oc ? NEGRO : '#fff', padding: '10px 0', cursor: 'pointer' }}>{sel.oc ? 'Mostrar en la presentación' : 'Ocultar en la presentación'}</button>}
      </div>}
    </div>
  );
}
