import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { crearVistaNavegacion, visitarEquipos } from './navegacion3d.js';

function equipo(planta, id, distancia, nivel = 40000) {
  const grupo = new THREE.Group();
  const cuerpo = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), new THREE.MeshStandardMaterial({ visible: false }));
  const modelo = new THREE.Group();
  modelo.userData.mostrado = [100, 100, 200];
  grupo.add(cuerpo, modelo);
  grupo.userData = { equipo: { id }, cuerpo };
  grupo.position.z = -distancia;
  planta.add(grupo);
  return { grupo, cuerpo, modelo, coste: { triangulos: nivel, mallas: 1 } };
}

test('switches only far expensive equipment for the frame and always restores it', () => {
  const raiz = new THREE.Group(), planta = new THREE.Group(), oculta = new THREE.Group();
  raiz.add(planta, oculta);
  oculta.visible = false;
  const lejos = equipo(planta, 'lejos', 30);
  const cerca = equipo(planta, 'cerca', 2);
  const elegido = equipo(planta, 'elegido', 30);
  const ligero = equipo(planta, 'ligero', 30, 200);
  const invisible = equipo(oculta, 'invisible', 30);
  const vista = crearVistaNavegacion();
  for (const { grupo, modelo, coste } of [lejos, cerca, elegido, ligero, invisible]) {
    vista.registra(raiz, grupo, modelo, coste);
  }
  const camara = new THREE.PerspectiveCamera(54, 1, 0.1, 100);
  assert.throws(() => vista.dibuja(raiz, camara, 900, 'elegido', 40, () => {
    assert.equal(lejos.modelo.visible, false);
    assert.equal(lejos.cuerpo.material.visible, true);
    for (const eq of [cerca, elegido, ligero, invisible]) {
      assert.equal(eq.modelo.visible, true);
      assert.equal(eq.cuerpo.material.visible, false);
    }
    throw new Error('test de fotograma');
  }), /test de fotograma/);
  assert.equal(lejos.modelo.visible, true);
  assert.equal(lejos.cuerpo.material.visible, false);
});

test('equipment traversal stops before model meshes and only visits supplied floors', () => {
  const primera = new THREE.Group(), segunda = new THREE.Group();
  const maquina = equipo(primera, 'visible', 1);
  maquina.modelo.add(equipo(new THREE.Group(), 'pieza interna', 1).grupo);
  equipo(segunda, 'otra planta', 1);
  const encontrados = [];
  visitarEquipos([primera], g => encontrados.push(g.userData.equipo.id));
  assert.deepEqual(encontrados, ['visible']);
});
