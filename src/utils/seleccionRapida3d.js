import * as THREE from 'three';
import { MeshBVH, acceleratedRaycast } from 'three-mesh-bvh';

const records = new WeakMap();
const inverse = new THREE.Matrix4(), localRay = new THREE.Ray();
function raycast(raycaster, hits) {
  const g = this.geometry, p = g?.attributes.position;
  if (!p || this.isSkinnedMesh || Object.keys(g.morphAttributes || {}).length) return THREE.Mesh.prototype.raycast.call(this, raycaster, hits);
  const old = records.get(g), index = g.index;
  if (!old || old.p !== p || old.pv !== p.version || old.index !== index || old.iv !== index?.version) {
    g.computeBoundingBox(); g.computeBoundingSphere();
    g.boundsTree = null;
    records.set(g, { p, pv:p.version, index, iv:index?.version, built:false });
  }
  inverse.copy(this.matrixWorld).invert(); localRay.copy(raycaster.ray).applyMatrix4(inverse);
  if (!localRay.intersectsBox(g.boundingBox)) return;
  const record = records.get(g);
  if (!record.built) {
    record.built = true;
    // Indirect mode leaves original triangle order intact for face painting.
    if ((g.index?.count || p.count) >= 3000 && !p.isInterleavedBufferAttribute && !g.index?.isInterleavedBufferAttribute) {
      try { g.boundsTree = new MeshBVH(g, { indirect:true }); } catch { g.boundsTree = null; }
    }
  }
  return acceleratedRaycast.call(this, raycaster, hits);
}
export function instalarSeleccionRapida(root) {
  root.traverse(mesh => {
    if (mesh.isMesh && !mesh.isSkinnedMesh && !mesh.isInstancedMesh && mesh.raycast === THREE.Mesh.prototype.raycast) mesh.raycast = raycast;
  });
  return root;
}
