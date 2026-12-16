// «Inferencia» como la de SketchUp: al acercar el ratón a una esquina, al medio de una arista o a una arista de cualquier cosa
// (muros, pilares, formas, modelos), el punto se pega ahí y se enseña con un puntito de color y su nombre.
import * as THREE from 'three';

export const TIPOS = {
  punto: { color: '#2e9e3a', texto: 'Punto final' },
  medio: { color: '#00b4d8', texto: 'Punto medio' },
  arista: { color: '#e53935', texto: 'En arista' },
  cara: { color: '#1e63e9', texto: 'En cara' },
};
const PX = { punto: 13, medio: 11, arista: 8 }; // a cuántos píxeles de la pantalla «tira» cada cosa
const MAX_TRI = 40000; // los modelos muy pesados no se analizan arista a arista (frenaría el ratón)

const cache = new WeakMap();
function aristasDe(geo) {
  let a = cache.get(geo);
  if (a !== undefined) return a;
  const tri = (geo.index ? geo.index.count : geo.attributes.position?.count || 0) / 3;
  if (!tri || tri > MAX_TRI) a = null;
  else { const e = new THREE.EdgesGeometry(geo, 25); a = e.attributes.position.array; e.dispose(); } // solo aristas de verdad, no las diagonales de los triángulos
  cache.set(geo, a);
  return a;
}

// c = { cam, dom, rayo, raices: () => [grupos], visible(impacto) }
export function crearInferencia(c) {
  const p2 = new THREE.Vector2(), A = new THREE.Vector3(), B = new THREE.Vector3(), Q = new THREE.Vector3(), S = new THREE.Vector3(), esfera = new THREE.Sphere();
  let chivato = null;

  const ocultar = () => { if (chivato) chivato.style.display = 'none'; };
  const mostrar = (inf) => {
    const t = inf && TIPOS[inf.tipo];
    if (!t || typeof document === 'undefined' || !c.dom.parentElement) { ocultar(); return; }
    if (!chivato) {
      chivato = document.createElement('div');
      chivato.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;z-index:7;display:none';
      chivato.innerHTML = '<i style="position:absolute;left:-6px;top:-6px;width:8px;height:8px;border-radius:50%;border:2px solid #fff;box-shadow:0 0 0 1px #0006"></i><span style="position:absolute;left:12px;top:10px;background:#fffbe6;color:#222;border:1px solid #0003;border-radius:3px;padding:1px 6px;font:12px system-ui,sans-serif;white-space:nowrap"></span>';
      c.dom.parentElement.appendChild(chivato);
    }
    const r = c.dom.getBoundingClientRect(), q = inf.P.clone().project(c.cam);
    chivato.style.display = '';
    chivato.style.transform = `translate(${c.dom.offsetLeft + (q.x * 0.5 + 0.5) * r.width}px, ${c.dom.offsetTop + (-q.y * 0.5 + 0.5) * r.height}px)`;
    chivato.firstChild.style.background = t.color;
    chivato.lastChild.textContent = t.texto;
  };

  // opciones: excluir(mesh) = no pegarse a eso; extra = puntos sueltos que también atraen (p. ej. los ya dibujados)
  const buscar = (e, { excluir, extra = [] } = {}) => {
    const r = c.dom.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
    p2.set((mx / r.width) * 2 - 1, -(my / r.height) * 2 + 1);
    c.cam.updateMatrixWorld();
    c.rayo.setFromCamera(p2, c.cam);
    const ray = c.rayo.ray.clone(), raices = c.raices();
    const impactos = () => c.rayo.intersectObjects(raices, true).filter(h => h.object.isMesh && h.face && !h.object.userData.hit && c.visible(h) && !excluir?.(h.object));
    const bajo = impactos()[0] || null;
    // píxeles que ocupa un metro a 1 m de distancia: para descartar rápido lo que queda lejos del ratón
    const pxPorM = r.height / (2 * Math.tan((c.cam.fov * Math.PI) / 360));
    const enPantalla = P => { S.copy(P).applyMatrix4(c.cam.matrixWorldInverse); if (S.z > -c.cam.near) return null; S.applyMatrix4(c.cam.projectionMatrix); return Math.hypot((S.x * 0.5 + 0.5) * r.width - mx, (-S.y * 0.5 + 0.5) * r.height - my); };
    const cand = [];
    const prueba = (tipo, P, extraPeso = 0, objeto = null) => { const d = enPantalla(P); if (d !== null && d <= PX[tipo]) cand.push({ tipo, P: P.clone(), objeto, peso: { punto: 0, medio: 100, arista: 200 }[tipo] + d + extraPeso }); };
    extra.forEach(P => prueba('punto', P, -1));
    const mira = obj => {
      if (!obj.visible) return;
      if (obj.isMesh && obj.geometry && !obj.userData.hit && !obj.userData.overlay && !excluir?.(obj)) {
        if (!obj.geometry.boundingSphere) obj.geometry.computeBoundingSphere();
        esfera.copy(obj.geometry.boundingSphere).applyMatrix4(obj.matrixWorld);
        const lejos = ray.origin.distanceTo(esfera.center);
        if (ray.distanceToPoint(esfera.center) <= esfera.radius + (16 * (lejos + esfera.radius)) / pxPorM) {
          const a = aristasDe(obj.geometry);
          if (a) for (let i = 0; i < a.length; i += 6) {
            A.set(a[i], a[i + 1], a[i + 2]).applyMatrix4(obj.matrixWorld);
            B.set(a[i + 3], a[i + 4], a[i + 5]).applyMatrix4(obj.matrixWorld);
            prueba('punto', A, 0, obj); prueba('punto', B, 0, obj);
            prueba('medio', Q.copy(A).add(B).multiplyScalar(0.5), 0, obj);
            ray.distanceSqToSegment(A, B, undefined, Q); prueba('arista', Q, 0, obj);
          }
        }
      }
      obj.children.forEach(mira);
    };
    raices.forEach(mira);
    // el mejor que se vea de verdad (que no esté tapado por otra cosa)
    cand.sort((x, y) => x.peso - y.peso);
    let probados = 0;
    for (const k of cand) {
      if (probados++ > 5) break;
      const dir = k.P.clone().sub(ray.origin), dist = dir.length();
      c.rayo.set(ray.origin, dir.normalize());
      const tapa = impactos()[0];
      if (tapa && tapa.distance < dist - 0.025) continue;
      c.rayo.set(ray.origin, ray.direction);
      return { tipo: k.tipo, P: k.P, objeto: k.objeto, hit: bajo };
    }
    c.rayo.set(ray.origin, ray.direction);
    return bajo ? { tipo: 'cara', P: bajo.point.clone(), hit: bajo } : { tipo: null, P: null, hit: null };
  };

  const destruir = () => { chivato?.remove(); chivato = null; };
  return { buscar, mostrar, ocultar, destruir };
}
