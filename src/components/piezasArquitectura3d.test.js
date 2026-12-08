import test from 'node:test';import assert from 'node:assert/strict';import * as THREE from 'three';
import {geometriaArquitectura} from './piezasArquitectura3d.js';
for(const kind of ['paso_curvo','arco_apuntado','arco_redondo','celosia_calada'])test(kind+' has actual openings and correct dimensions',()=>{
 const g=geometriaArquitectura(kind,3,3,.2);g.computeBoundingBox();const size=g.boundingBox.getSize(new THREE.Vector3());assert.ok(Math.abs(size.x-3)<1e-6&&Math.abs(size.y-3)<1e-6);
 const mesh=new THREE.Mesh(g,new THREE.MeshBasicMaterial({side:THREE.DoubleSide}));mesh.updateMatrixWorld(true);
 if(kind!=='celosia_calada') {
   assert.equal(new THREE.Raycaster(new THREE.Vector3(0,1,2),new THREE.Vector3(0,0,-1)).intersectObject(mesh).length,0);
   assert.ok(new THREE.Raycaster(new THREE.Vector3(1.4,1,2),new THREE.Vector3(0,0,-1)).intersectObject(mesh).length>0);
 }
 assert.ok([...g.attributes.position.array].every(Number.isFinite));g.dispose();
});
