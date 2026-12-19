import { Vector3 } from 'three';

// Use the plan's existing lightweight representations only for an interactive frame.
// Picking, exports and every frame drawn at rest continue to use the original meshes.
export function crearVistaNavegacion() {
  const equipos = new Map();
  const centro = new Vector3();
  const cambios = [];

  function registra(raiz, grupo, modelo, coste) {
    const cuerpo = grupo.userData.cuerpo;
    if (!cuerpo || grupo.userData.escalada || Array.isArray(cuerpo.material)) return;
    if (coste.triangulos < 18000 && coste.mallas < 20) return;
    const medidas = modelo.userData.mostrado;
    if (!medidas?.every(v => Number.isFinite(v) && v > 0)) return;
    equipos.set(modelo, { raiz, grupo, cuerpo, alto: medidas[2] / 100, diametro: Math.hypot(...medidas) / 100 });
  }

  function dibuja(raiz, camara, alto, seleccion, demora, render) {
    if (!equipos.size) return render();
    const perspectiva = camara.isPerspectiveCamera;
    const proyeccion = alto * Math.abs(camara.projectionMatrix.elements[5]) / 2;
    const umbral = demora > 50 ? 160 : 100;
    // Both 3D and Modelar share their drawing loop with still captures.
    // Run the effect inside the render only, even when WebGL rejects a frame.
    try {
      for (const [modelo, dato] of equipos) {
        const { grupo, cuerpo } = dato;
        if (dato.raiz !== raiz || modelo.parent !== grupo || !grupo.parent) {
          equipos.delete(modelo);
          continue;
        }
        if (grupo.userData.equipo?.id === seleccion || cuerpo.material.visible || !cuerpo.visible) continue;
        let visible = modelo.visible, padre = grupo;
        while (visible && padre && padre !== raiz) { visible = padre.visible; padre = padre.parent; }
        if (!visible || padre !== raiz) continue;
        modelo.getWorldPosition(centro);
        centro.y += dato.alto / 2;
        const distancia = perspectiva ? camara.position.distanceTo(centro) : 1;
        if (perspectiva && distancia < 4) continue;
        if (dato.diametro * proyeccion > umbral * distancia) continue;
        cambios.push([modelo, cuerpo]);
        modelo.visible = false;
        cuerpo.material.visible = true;
      }
      return render();
    } finally {
      for (const [modelo, cuerpo] of cambios) {
        modelo.visible = true;
        cuerpo.material.visible = false;
      }
      cambios.length = 0;
    }
  }

  return { registra, dibuja, limpia: () => equipos.clear() };
}

// Equipment can be nested under floor containers, but not inside another piece
// of equipment. Stop at each wrapper without walking the manufacturer meshes.
export function visitarEquipos(raices, fn) {
  for (const raiz of raices) {
    const visita = objeto => {
      if (objeto.userData.equipo) fn(objeto);
      else objeto.children.forEach(visita);
    };
    visita(raiz);
  }
}
