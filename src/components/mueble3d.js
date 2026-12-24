// Mueble a medida (cocinas, armarios, estanterías, mostradores…): lo usan el editor 3D (Visor3D) y la maqueta ligera de la presentación.
// Las ayudas de materiales del editor (texturas propias, LED, halo de luz) llegan en «aux»; sin ellas el mueble sale con sus colores lisos.
import * as THREE from 'three';

const CM = 0.01;
const color = (hex, def) => { try { return new THREE.Color(String(hex || def).replace(/!$/, '')); } catch { return new THREE.Color(def); } };
let AUX = {};
// Mueble a medida por módulos: cuerpo (laterales, base, tapa, trasera, baldas), frentes (puertas, cajones, abierto o hueco) y tiradores.
// Medidas en cm; el mueble queda centrado en X y Z, apoyado en el suelo, con el frente hacia +Z.
function matMueble(valor, defHex, texturas, w, h) {
  const m = new THREE.MeshStandardMaterial({ color: color(/^#/.test(valor || '') ? valor : null, defHex), roughness: 0.6, metalness: 0 });
  const t = valor && String(valor).startsWith('tex:') ? texturas.find(x => 'tex:' + x.id === valor) : null;
  if (t && AUX.texturaDe) { const mp = AUX.texturaDe(t, true).clone(); mp.needsUpdate = true; mp.repeat.set(Math.max(0.2, w / t.tam), Math.max(0.2, h / (t.tamH || t.tam))); m.map = mp; m.color.setHex(0xffffff); }
  AUX.ledEm?.(m, valor);
  return m;
}
// Uñero: perfil redondeado en el canto del frente donde entran los dedos (como los uñeros integrados de cocina). Se extruye a lo largo del eje X y queda centrado.
function geoUnero(largo) {
  const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.lineTo(0.017, 0); sh.lineTo(0.017, -0.009); sh.quadraticCurveTo(0.017, -0.022, 0.006, -0.022); sh.lineTo(0, -0.022); sh.lineTo(0, 0);
  const g = new THREE.ExtrudeGeometry(sh, { depth: Math.max(0.02, largo), bevelEnabled: false });
  g.rotateY(-Math.PI / 2); g.translate(Math.max(0.02, largo) / 2, 0, 0); return g;
}
export function construirMueble(o, texturas = [], iluminado = true, aux = {}) {
  AUX = aux || {}; if (!AUX.texLuzMural) iluminado = false; // sin las ayudas del editor (maqueta ligera): sin texturas propias ni halos de LED
  const M = o.mueble || {}, esp = (M.esp || 1.8) * CM, zoc = (M.zocalo ?? 10) * CM, ef = 1.9 * CM;
  const D = o.d * CM, H = o.alto * CM, mods = M.modulos || [];
  const total = mods.reduce((s, m) => s + m.w, 0) * CM;
  const cuerpo = matMueble(o.color, '#e8e2d8', texturas, o.w, o.alto), frente = matMueble(o.colorFrente || o.color, '#f4f1ec', texturas, 60, o.alto);
  const zocMat = new THREE.MeshStandardMaterial({ color: 0x3a3a3c, roughness: 0.8 }), tiradorMat = new THREE.MeshStandardMaterial({ color: 0xb8b8b8, roughness: 0.3, metalness: 0.8 });
  // encimera (tablero superior) y acabado del uñero: del mismo color que el frente, o negro, inox o blanco
  const ENC = M.encimera && M.encimera.on ? M.encimera : null, encH = ENC ? Math.max(1, ENC.esp || 3) * CM : 0, encVuelo = ENC ? Math.max(0, ENC.vuelo ?? 2) * CM : 0;
  const matEnc = ENC ? matMueble(ENC.color, '#c8c3bb', texturas, 120, 60) : null;
  const uMat = M.uneroColor === 'inox' ? tiradorMat : /^#/.test(M.uneroColor || '') ? new THREE.MeshStandardMaterial({ color: color(M.uneroColor, '#1a1a1a'), roughness: 0.5, metalness: 0.1 }) : frente;
  const g = new THREE.Group();
  const caja = (w, h, d, px, py, pz, mat, zona, padre) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(Math.max(w, 0.001), Math.max(h, 0.001), Math.max(d, 0.001)), mat);
    b.position.set(px, py, pz); b.castShadow = b.receiveShadow = true; b.userData.zona = zona; (padre || g).add(b); return b;
  };
  let x = -total / 2;
  // medidas de cada módulo: altura propia (columnas y semicolumnas), elevación (muebles altos) y fondo propio
  const hBase = (M.hBase > 0 ? M.hBase : o.alto) * CM;
  const dimMod = m => { const elev = Math.max(0, m.elev || 0) * CM, altoM = m.h > 0 ? m.h * CM : hBase, esBase = !elev && !(m.h > 0 && altoM > hBase + 0.02), Dm = m.d > 0 ? m.d * CM : D; return { elev, altoM, esBase, Dm, dz: -(D - Dm) / 2, hc: altoM - (elev ? 0 : zoc) - (esBase ? encH : 0), y0: elev || zoc }; };
  const tramos = []; let tramo = null;
  mods.forEach((mod, iMod) => {
    const W = mod.w * CM, cx = x + W / 2, { elev, esBase, Dm, dz, hc, y0 } = dimMod(mod), zf = Dm / 2 + ef / 2 + 0.001;
    if (esBase) { if (tramo) tramo.x1 = x + W; else { tramo = { x0: x, x1: x + W }; tramos.push(tramo); } } else tramo = null;
    const gM = new THREE.Group(); gM.position.z = dz; g.add(gM);
    const cajaM = (w, h, d, px, py, pz, mat, zona, padre) => caja(w, h, d, px, py, pz, mat, zona, padre || gM);
    if (mod.t === 'regleta') { if (zoc > 0) cajaM(Math.max(W - 0.002, 0.005), zoc, Dm - 0.05, cx, zoc / 2, -0.02, zocMat, 'cuerpo'); cajaM(Math.max(W - 0.002, 0.005), hc, Dm + ef, cx, y0 + hc / 2, ef / 2, frente, 'frente'); x += W; return; }
    if (mod.t === 'mesa') { // hueco para sentarse: libre hasta el suelo, con trasera y un costado solo donde no hay otro módulo al lado
      cajaM(W, y0 + hc, esp, cx, (y0 + hc) / 2, -Dm / 2 + esp / 2, cuerpo, 'cuerpo');
      if (iMod === 0) cajaM(esp, y0 + hc, Dm + ef, x + esp / 2, (y0 + hc) / 2, ef / 2, frente, 'frente');
      if (iMod === mods.length - 1) cajaM(esp, y0 + hc, Dm + ef, x + W - esp / 2, (y0 + hc) / 2, ef / 2, frente, 'frente');
      if (!ENC || !esBase) cajaM(W, esp, Dm + ef, cx, y0 + hc - esp / 2, ef / 2, frente, 'frente');
      x += W; return;
    }
    if (zoc > 0 && !elev) cajaM(W - 0.004, zoc, Dm - 0.05, cx, zoc / 2, -0.02, zocMat, 'cuerpo');
    cajaM(esp, hc, Dm, x + esp / 2, y0 + hc / 2, 0, cuerpo, 'cuerpo');
    cajaM(esp, hc, Dm, x + W - esp / 2, y0 + hc / 2, 0, cuerpo, 'cuerpo');
    cajaM(W - 2 * esp, esp, Dm, cx, y0 + esp / 2, 0, cuerpo, 'cuerpo');
    cajaM(W - 2 * esp, esp, Dm, cx, y0 + hc - esp / 2, 0, cuerpo, 'cuerpo');
    cajaM(W - 2 * esp, hc - 2 * esp, 0.006, cx, y0 + hc / 2, -Dm / 2 + 0.003, cuerpo, 'cuerpo');
    const nb = mod.t === 'abierto' ? (mod.nb ?? 3) : mod.t === 'puertas' ? (mod.nb ?? 1) : 0;
    // módulo abierto con puertas abajo y/o arriba (como una librería de pared con armarios bajos y altos): las baldas se reparten en el nicho de en medio
    const pAb = mod.t === 'abierto' ? Math.max(0, mod.pAb || 0) * CM : 0, pAr = mod.t === 'abierto' ? Math.max(0, mod.pAr || 0) * CM : 0, zy0 = y0 + (pAb > 0 ? pAb : esp), zy1 = y0 + hc - (pAr > 0 ? pAr : esp);
    for (let i = 1; i <= nb; i++) cajaM(W - 2 * esp, esp, Dm - 0.02, cx, zy0 + (zy1 - zy0) * (i / (nb + 1)), -0.01, cuerpo, 'cuerpo');
    // luz LED escondida bajo cada balda y bajo la tapa del hueco abierto: cinta cálida junto al frente y brillo suave sobre la trasera
    if (iluminado && M.ledBaldas && mod.t === 'abierto') {
      const cl = new THREE.Color(/^#[0-9a-fA-F]{6}$/.test(M.colorLed || '') ? M.colorLed : '#ffd9a0'), ledM = new THREE.MeshBasicMaterial({ color: cl }), glowM = new THREE.MeshBasicMaterial({ color: cl, map: AUX.texLuzMural(), transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const bajos = []; for (let i = 1; i <= nb; i++) bajos.push(zy0 + (zy1 - zy0) * (i / (nb + 1)) - esp / 2); bajos.push(y0 + hc - (pAr > 0 ? pAr + esp : esp) + (pAr > 0 ? esp : 0));
      bajos.forEach(yb => { cajaM(W - 2 * esp - 0.03, 0.008, 0.012, cx, yb - 0.004, Dm / 2 - 0.04, ledM, 'led'); const gp = new THREE.Mesh(new THREE.PlaneGeometry(W - 2 * esp - 0.02, 0.2), glowM); gp.position.set(cx, yb - 0.1, -Dm / 2 + 0.01); gM.add(gp); });
    }
    if (pAb > 0) cajaM(W - 2 * esp, esp, Dm - 0.02, cx, y0 + pAb - esp / 2, -0.01, cuerpo, 'cuerpo'); // balda sobre las puertas de abajo
    if (pAr > 0) cajaM(W - 2 * esp, esp, Dm - 0.02, cx, y0 + hc - pAr + esp / 2, -0.01, cuerpo, 'cuerpo'); // balda bajo las puertas de arriba
    const TIP = M.tirador || 'barra';
    const tmat = M.tiradorColor ? new THREE.MeshStandardMaterial({ color: color(M.tiradorColor, '#b8b8b8'), roughness: 0.3, metalness: 0.8 }) : tiradorMat;
    const oscuro = new THREE.MeshStandardMaterial({ color: 0x161616, roughness: 0.75 });
    // fcx, fcy = centro del frente; z0 = cara delantera; fw, fh = medidas del frente; vert = puerta (tirador vertical); lado = borde libre de la hoja (1 derecha, -1 izquierda)
    const tir = (padre, fcx, fcy, z0, fw, fh, vert, lado) => {
      if (TIP === 'ninguno' || TIP === 'push') return;
      const hx = vert ? fcx + lado * (fw / 2 - 0.04) : fcx, hy = vert ? fcy : fcy + fh * 0.3;
      if (TIP === 'barra') { if (vert) cajaM(0.012, 0.14, 0.014, hx, hy, z0 + 0.007, tmat, 'frente', padre); else cajaM(Math.min(0.16, fw * 0.5), 0.012, 0.014, hx, hy, z0 + 0.007, tmat, 'frente', padre); }
      else if (TIP === 'asa') {
        if (vert) { const L = 0.14; cajaM(0.01, L, 0.01, hx, hy, z0 + 0.03, tmat, 'frente', padre); cajaM(0.01, 0.012, 0.03, hx, hy + L / 2 - 0.006, z0 + 0.015, tmat, 'frente', padre); cajaM(0.01, 0.012, 0.03, hx, hy - L / 2 + 0.006, z0 + 0.015, tmat, 'frente', padre); }
        else { const L = Math.min(0.16, fw * 0.5); cajaM(L, 0.01, 0.01, hx, hy, z0 + 0.03, tmat, 'frente', padre); cajaM(0.012, 0.01, 0.03, hx - L / 2 + 0.006, hy, z0 + 0.015, tmat, 'frente', padre); cajaM(0.012, 0.01, 0.03, hx + L / 2 - 0.006, hy, z0 + 0.015, tmat, 'frente', padre); }
      } else if (TIP === 'pomo' || TIP === 'pomoplano') {
        const r = TIP === 'pomo' ? 0.015 : 0.02, h = TIP === 'pomo' ? 0.03 : 0.015, c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 20), tmat);
        c.rotation.x = Math.PI / 2; c.position.set(hx, vert ? hy + 0.12 * 0 : hy, z0 + h / 2); c.userData.zona = 'frente'; c.castShadow = true; padre.add(c);
        if (TIP === 'pomo') { const s = new THREE.Mesh(new THREE.SphereGeometry(0.019, 14, 10), tmat); s.position.set(hx, hy, z0 + h + 0.004); s.userData.zona = 'frente'; padre.add(s); }
      } else if (TIP === 'unero') {
        // perfil de uñero: puerta, en el borde libre (todo el alto); cajón o puerta de abajo, en el canto de arriba (todo el ancho)
        const un = vert ? (() => { const gm = geoUnero(fh - 0.03); gm.rotateZ(Math.PI / 2); return new THREE.Mesh(gm, uMat); })() : new THREE.Mesh(geoUnero(fw - 0.01), uMat);
        if (vert) un.position.set(fcx + lado * (fw / 2) - (lado > 0 ? 0.022 : 0), fcy, z0); else un.position.set(fcx, fcy + fh / 2, z0);
        un.castShadow = un.receiveShadow = true; un.userData.zona = 'frente'; padre.add(un);
      } else if (TIP === 'gola') {
        // perfil de gola: canal continuo en el canto de arriba del frente
        cajaM(fw - 0.004, 0.035, 0.005, fcx, fcy + fh / 2 - 0.0185, z0 + 0.0005, oscuro, 'frente', padre);
        cajaM(fw - 0.004, 0.004, 0.012, fcx, fcy + fh / 2 - 0.037, z0 - 0.004, tmat, 'frente', padre);
      }
    };
    const hacePuertas = (ya, ha, nd) => {
      const wd = (W - 0.004) / nd, ang = 100 * Math.PI / 180;
      for (let k = 0; k < nd; k++) {
        const izq = nd === 1 || k === 0; // bisagra a la izquierda (la hoja derecha, a la derecha)
        const bis = izq ? x + 0.002 + wd * k : x + 0.002 + wd * (k + 1);
        const pivote = new THREE.Group(); pivote.position.set(bis, ya + ha / 2, zf);
        if (mod.abierto) pivote.rotation.y = izq ? -ang : ang;
        cajaM(wd - 0.003, ha - 0.004, ef, izq ? wd / 2 : -wd / 2, 0, 0, frente, 'frente', pivote);
        tir(pivote, izq ? wd / 2 : -wd / 2, 0, ef / 2, wd - 0.003, ha - 0.004, true, izq ? 1 : -1);
        gM.add(pivote);
      }
    };
    if (mod.t === 'puertas') hacePuertas(y0, hc, mod.n === 2 ? 2 : 1);
    else if (mod.t === 'abierto') { const npu = mod.nPu === 2 ? 2 : 1; if (pAb > 0) hacePuertas(y0, pAb, npu); if (pAr > 0) hacePuertas(y0 + hc - pAr, pAr, npu); }
    else if (mod.t === 'cajones') {
      const nc = Math.max(1, mod.n || 3), hf = (hc - 0.004) / nc, saca = mod.abierto ? 0.28 : 0;
      for (let i = 0; i < nc; i++) {
        const yc = y0 + 0.002 + hf * i + hf / 2;
        cajaM(W - 0.004, hf - 0.003, ef, cx, yc, zf + (i === 0 ? saca : 0), frente, 'frente');
        tir(gM, cx, yc, zf + ef / 2 + (i === 0 ? saca : 0), W - 0.004, hf - 0.003, false, 0);
        if (i === 0 && saca) cajaM(W - 2 * esp - 0.03, hf * 0.6, Dm * 0.75, cx, yc - 0.02, Dm / 2 - Dm * 0.375 + saca, cuerpo, 'cuerpo');
      }
    }
    else if (mod.t === 'nevera') {
      // frigorífico bajo encimera: cuerpo del aparato dentro del hueco, puerta grande, puerta pequeña del congelador arriba y dos asas verticales en inox
      const inox = mod.color === 'inox', ap = new THREE.MeshStandardMaterial({ color: inox ? 0xb9bcc0 : mod.color === 'negro' ? 0x1c1c1e : 0xf3f3f1, roughness: inox ? 0.35 : 0.4, metalness: inox ? 0.8 : 0.1 });
      cajaM(W - 2 * esp - 0.004, hc - 2 * esp - 0.006, Dm - 0.06, cx, y0 + hc / 2, -0.01, ap, 'cuerpo');
      const fw = W - 0.004, fh = hc - 0.004, yb = y0 + 0.002, hCong = Math.min(0.28, fh * 0.28);
      cajaM(fw, fh - hCong - 0.003, ef, cx, yb + (fh - hCong - 0.003) / 2, zf, ap, 'frente');
      cajaM(fw, hCong, ef, cx, yb + fh - hCong / 2, zf, ap, 'frente');
      cajaM(0.012, Math.min(0.5, fh * 0.45), 0.016, cx + fw / 2 - 0.035, yb + (fh - hCong) * 0.6, zf + ef / 2 + 0.008, tiradorMat, 'frente');
      cajaM(0.012, Math.min(0.12, hCong * 0.6), 0.016, cx + fw / 2 - 0.035, yb + fh - hCong / 2, zf + ef / 2 + 0.008, tiradorMat, 'frente');
    }
    else if (mod.t === 'columna') {
      // columna: cuerpo a toda su altura con secciones de abajo arriba (puertas, cajones, horno, microondas, abierto o hueco); cada una con su alto en cm (0 = reparte el resto)
      const secs = (mod.secs && mod.secs.length ? mod.secs : [{ t: 'puertas', h: 0 }]).slice(0, 8);
      const fijas = secs.reduce((acc, sc) => acc + (sc.h > 0 ? sc.h * CM : 0), 0), libres = secs.filter(sc => !(sc.h > 0)).length, hl = libres ? Math.max(0.12, (hc - fijas) / libres) : 0;
      const cristal = new THREE.MeshStandardMaterial({ color: 0x0b0b0d, roughness: 0.1, metalness: 0.45 }), negroAp = new THREE.MeshStandardMaterial({ color: 0x1a1a1c, roughness: 0.4, metalness: 0.5 }), panelM = new THREE.MeshStandardMaterial({ color: 0x2e2e31, roughness: 0.35, metalness: 0.5 });
      let yy = y0;
      secs.forEach((sc, i) => {
        const hs = sc.h > 0 ? sc.h * CM : hl, yc = yy + hs / 2, fw = W - 0.004, fh = hs - 0.004;
        if (i > 0) cajaM(W - 2 * esp, esp, Dm - 0.02, cx, yy, -0.01, cuerpo, 'cuerpo');
        if (sc.t === 'puertas') {
          const nd = W > 0.85 ? 2 : 1, wd = fw / nd;
          for (let k = 0; k < nd; k++) { const px = x + 0.002 + wd * k + wd / 2; cajaM(wd - 0.003, fh, ef, px, yc, zf, frente, 'frente'); tir(gM, px, yc, zf + ef / 2, wd - 0.003, fh, true, nd === 1 ? 1 : (k === 0 ? 1 : -1)); }
        } else if (sc.t === 'cajones') {
          const nc = Math.max(1, sc.n || 1), hf = fh / nc;
          for (let k = 0; k < nc; k++) { const yk = yy + 0.002 + hf * k + hf / 2; cajaM(fw, hf - 0.003, ef, cx, yk, zf, frente, 'frente'); tir(gM, cx, yk, zf + ef / 2, fw, hf - 0.003, false, 0); }
        } else if (sc.t === 'horno') {
          cajaM(W - 2 * esp - 0.004, hs - 0.006, Dm - 0.1, cx, yc, -0.03, negroAp, 'cuerpo');
          cajaM(fw, fh, ef, cx, yc, zf, negroAp, 'frente');
          cajaM(fw * 0.78, fh * 0.5, 0.004, cx, yc - fh * 0.06, zf + ef / 2 + 0.002, cristal, 'frente');
          cajaM(fw * 0.86, 0.016, 0.022, cx, yc + fh / 2 - 0.05, zf + ef / 2 + 0.014, tiradorMat, 'frente');
          [-1, 0, 1].forEach(j => { const bt = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.012, 16), panelM); bt.rotation.x = Math.PI / 2; bt.position.set(cx + j * fw * 0.22, yc + fh / 2 - 0.02, zf + ef / 2 + 0.006); bt.userData.zona = 'frente'; gM.add(bt); });
        } else if (sc.t === 'micro') {
          cajaM(W - 2 * esp - 0.004, hs - 0.006, Dm - 0.1, cx, yc, -0.03, negroAp, 'cuerpo');
          cajaM(fw, fh, ef * 0.7, cx, yc, zf - ef * 0.15, negroAp, 'frente');
          cajaM(fw * 0.62, fh * 0.74, 0.004, cx - fw * 0.15, yc, zf + ef * 0.2 + 0.002, cristal, 'frente');
          cajaM(fw * 0.2, fh * 0.74, 0.004, cx + fw * 0.34, yc, zf + ef * 0.2 + 0.002, panelM, 'frente');
          [0.2, -0.05, -0.25].forEach(f => cajaM(fw * 0.1, 0.014, 0.005, cx + fw * 0.34, yc + fh * f, zf + ef * 0.2 + 0.005, tiradorMat, 'frente'));
        }
        yy += hs;
      });
    }
    // frente de lamas verticales (como los frentes acanalados de madera): tiras finas pegadas al frente de puertas y cajones
    if (M.lamas && (mod.t === 'puertas' || mod.t === 'cajones' || mod.t === 'regleta')) {
      const ancho = 0.022, paso = 0.032, nL = Math.max(1, Math.floor((W - 0.01) / paso)), im = new THREE.InstancedMesh(new THREE.BoxGeometry(ancho, Math.max(0.05, hc - 0.006), 0.012), frente, nL), mx = new THREE.Matrix4(), x00 = cx - ((nL - 1) * paso) / 2;
      for (let i = 0; i < nL; i++) { mx.makeTranslation(x00 + i * paso, y0 + hc / 2, zf + ef / 2 + 0.006); im.setMatrixAt(i, mx); }
      im.castShadow = im.receiveShadow = true; im.userData.zona = 'frente'; gM.add(im);
    }
    // zócalo con luz: cinta fina en el suelo bajo el frente y un halo cálido sobre el suelo
    if (iluminado && M.zocaloLed && !elev && zoc > 0) {
      const cl = new THREE.Color(/^#[0-9a-fA-F]{6}$/.test(M.colorLed || '') ? M.colorLed : '#ffd9a0');
      cajaM(W - 0.01, 0.01, 0.008, cx, zoc * 0.45, Dm / 2 - 0.04, new THREE.MeshBasicMaterial({ color: cl }), 'led');
      const hp = new THREE.Mesh(new THREE.PlaneGeometry(W + 0.1, 0.22), new THREE.MeshBasicMaterial({ color: cl, map: AUX.texLuzMural(), transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false })); hp.rotation.x = -Math.PI / 2; hp.position.set(cx, 0.004, Dm / 2 + 0.06); gM.add(hp);
    }
    x += W;
  });
  // costados a la altura y el fondo de los módulos de los extremos; la encimera solo cubre los tramos de muebles bajos (las columnas la cortan)
  const CO = M.costados || {}, ceH = Math.max(1, CO.esp || 1.8) * CM, cI = CO.izq ? ceH : 0, cD = CO.der ? ceH : 0;
  if (mods.length) {
    const dL = dimMod(mods[0]), dR = dimMod(mods[mods.length - 1]);
    if (cI) caja(ceH, dL.hc, dL.Dm + ef, -(total / 2 + ceH / 2), dL.y0 + dL.hc / 2, ef / 2 + dL.dz, frente, 'frente');
    if (cD) caja(ceH, dR.hc, dR.Dm + ef, total / 2 + ceH / 2, dR.y0 + dR.hc / 2, ef / 2 + dR.dz, frente, 'frente');
  }
  if (ENC) tramos.forEach(t => { const x0 = t.x0 - (Math.abs(t.x0 + total / 2) < 1e-6 ? cI : 0), x1 = t.x1 + (Math.abs(t.x1 - total / 2) < 1e-6 ? cD : 0); caja(x1 - x0, encH, D + ef + encVuelo, (x0 + x1) / 2, hBase - encH / 2, (ef + encVuelo) / 2, matEnc, 'encimera'); });
  return g;
}
