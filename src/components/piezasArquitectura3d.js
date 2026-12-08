import * as THREE from 'three';

export const PIEZAS_ARQUITECTURA = {
 paso_curvo: 'Paso con esquinas curvas', arco_apuntado: 'Paso con arco apuntado', arco_redondo: 'Paso con arco redondo', celosia_calada: 'Celosía geométrica calada',
};
export function geometriaArquitectura(kind,w,h,depth,options={}) {
 const s=new THREE.Shape(),a=w*.36,top=h*.92,spring=h*.57;
 if(kind==='paso_curvo') {
   const border=Math.max(.02,Math.min(w*.4,h*.3,(options.marco??15)/100)),x=w/2-border,y=h-border,r=Math.max(0,Math.min(x,y,(options.radio??35)/100));
   s.moveTo(-w/2,0);s.lineTo(-w/2,h);s.lineTo(w/2,h);s.lineTo(w/2,0);s.lineTo(x,0);s.lineTo(x,y-r);s.quadraticCurveTo(x,y,x-r,y);s.lineTo(-x+r,y);s.quadraticCurveTo(-x,y,-x,y-r);s.lineTo(-x,0);s.closePath();
 } else if(kind==='celosia_calada') {
   s.moveTo(-w/2,0);s.lineTo(w/2,0);s.lineTo(w/2,h);s.lineTo(-w/2,h);s.closePath();
   const cols=Math.max(2,Math.min(16,Math.round(w/.22))),rows=Math.max(2,Math.min(24,Math.round(h/.22)));
   const dx=w/cols,dy=h/rows;
   for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
     const cx=-w/2+(x+.5)*dx,cy=(y+.5)*dy,p=new THREE.Path();
     for(let i=0;i<16;i++){const t=i*Math.PI/8,r=i%2?.24:.43,px=cx+Math.cos(t)*dx*r,py=cy+Math.sin(t)*dy*r;i?p.lineTo(px,py):p.moveTo(px,py);}p.closePath();s.holes.push(p);
   }
 } else {
   // A continuous contour opens at the floor: no solid wall across the passage.
   s.moveTo(-w/2,0);s.lineTo(-w/2,h);s.lineTo(w/2,h);s.lineTo(w/2,0);s.lineTo(a,0);s.lineTo(a,spring);
   if(kind==='arco_apuntado') { s.bezierCurveTo(a,spring+(top-spring)*.45,a*.48,top*.88,0,top);s.bezierCurveTo(-a*.48,top*.88,-a,spring+(top-spring)*.45,-a,spring); }
   else s.absellipse(0,spring,a,top-spring,0,Math.PI,false,0);
   s.lineTo(-a,0);s.closePath();
 }
 const g=new THREE.ExtrudeGeometry(s,{depth,bevelEnabled:false,curveSegments:32});g.translate(0,0,-depth/2);return g;
}
