import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { instalarSeleccionRapida } from './seleccionRapida3d.js';
test('accelerated picking preserves hits, face indices and geometry',()=>{
 const mesh=new THREE.Mesh(new THREE.SphereGeometry(2,80,40),new THREE.MeshBasicMaterial());mesh.updateMatrixWorld(true);
 const ray=new THREE.Raycaster(new THREE.Vector3(.13,.21,5),new THREE.Vector3(0,0,-1));
 const before=ray.intersectObject(mesh),indices=Array.from(mesh.geometry.index.array);
 instalarSeleccionRapida(mesh);const after=ray.intersectObject(mesh);
 assert.equal(after.length,before.length);assert.equal(after[0].faceIndex,before[0].faceIndex);assert.ok(after[0].point.distanceTo(before[0].point)<1e-8);
 assert.deepEqual(Array.from(mesh.geometry.index.array),indices);assert.ok(mesh.geometry.boundsTree);
 mesh.geometry.translate(0,0,-2);const moved=ray.intersectObject(mesh);assert.ok(Math.abs(moved[0].distance-before[0].distance-2)<1e-6);
});
test('missed objects do not build trees and custom hit handlers remain untouched',()=>{
 const mesh=new THREE.Mesh(new THREE.SphereGeometry(2,80,40),new THREE.MeshBasicMaterial());mesh.updateMatrixWorld(true);instalarSeleccionRapida(mesh);
 assert.equal(new THREE.Raycaster(new THREE.Vector3(20,0,5),new THREE.Vector3(0,0,-1)).intersectObject(mesh).length,0);assert.equal(mesh.geometry.boundsTree,null);
 const custom=()=>{};mesh.raycast=custom;instalarSeleccionRapida(mesh);assert.equal(mesh.raycast,custom);
});
