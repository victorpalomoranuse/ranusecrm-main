import * as THREE from 'three';

function contorno(w,d,r) {
 const p=new THREE.Shape(),x=w/2,z=d/2; r=Math.max(0,Math.min(r,x,z));
 p.moveTo(-x+r,-z);p.lineTo(x-r,-z);p.quadraticCurveTo(x,-z,x,-z+r);p.lineTo(x,z-r);p.quadraticCurveTo(x,z,x-r,z);p.lineTo(-x+r,z);p.quadraticCurveTo(-x,z,-x,z-r);p.lineTo(-x,-z+r);p.quadraticCurveTo(-x,-z,-x+r,-z);p.closePath();return p;
}
export function construirFosaYeso(w,d,h,options={},iluminado=true,color='#eeeae2') {
 const g=new THREE.Group(),band=Math.max(.04,Math.min(w*.4,d*.4,(options.banda??30)/100)),r=Math.max(0,Math.min(w/2,d/2,(options.radio??40)/100)),th=Math.min(.025,band/4,h/4);
 const material=new THREE.MeshStandardMaterial({color,roughness:.95,metalness:0});
 const ring=(ow,od,rr,b,height,y)=>{
  const shape=contorno(ow,od,rr);shape.holes.push(new THREE.Path(contorno(ow-2*b,od-2*b,Math.max(0,rr-b)).getPoints(32)));
  const geo=new THREE.ExtrudeGeometry(shape,{depth:height,bevelEnabled:false,curveSegments:32});geo.rotateX(-Math.PI/2);
  const mesh=new THREE.Mesh(geo,material);mesh.position.y=y;mesh.castShadow=mesh.receiveShadow=true;g.add(mesh);
 };
 // Bottom shelf, outer fascia and short inner lip leave an upward-facing cove.
 ring(w,d,r,band,th,0);ring(w,d,r,th,h,0);
 ring(w-2*band+2*th,d-2*band+2*th,Math.max(0,r-band+th),th,Math.min(h*.45,.07),th);
 if(options.led){
  const inset=band-th*2,points=contorno(w-2*inset,d-2*inset,Math.max(0,r-inset)).getPoints(48),path=new THREE.CurvePath();
  for(let i=1;i<points.length;i++)path.add(new THREE.LineCurve3(new THREE.Vector3(points[i-1].x,th+.006,-points[i-1].y),new THREE.Vector3(points[i].x,th+.006,-points[i].y)));
  const mat=new THREE.MeshStandardMaterial({color:'#fff1d2',emissive:'#ffcf85',emissiveIntensity:iluminado?Math.max(0,Math.min(10,options.intensidadLed??2)):0});
  g.add(new THREE.Mesh(new THREE.TubeGeometry(path,points.length*2,.004,6,false),mat));
 }
 return g;
}
