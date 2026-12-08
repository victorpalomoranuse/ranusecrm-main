import test from 'node:test';import assert from 'node:assert/strict';import * as THREE from 'three';import {construirFosaYeso} from './fosaYeso3d.js';
test('cove has exact bounds, open centre and optional emissive strip',()=>{
 for(const radio of [0,40,300]){
 const g=construirFosaYeso(4,3,.2,{radio,led:true});g.updateMatrixWorld(true);
 const size=new THREE.Box3().setFromObject(g).getSize(new THREE.Vector3());assert.ok(Math.abs(size.x-4)<1e-5);assert.ok(Math.abs(size.z-3)<1e-5);assert.ok(Math.abs(size.y-.2)<1e-5);
 assert.equal(new THREE.Raycaster(new THREE.Vector3(0,2,0),new THREE.Vector3(0,-1,0)).intersectObject(g,true).length,0);
 assert.equal(g.children.length,4);assert.ok(g.children[3].material.emissiveIntensity>0);
 }
 assert.equal(construirFosaYeso(4,3,.2).children.length,3);
 assert.equal(construirFosaYeso(4,3,.2,{led:true},false).children[3].material.emissiveIntensity,0);
});
