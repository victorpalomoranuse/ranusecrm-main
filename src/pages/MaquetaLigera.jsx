import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import api from '../services/api';

// Maqueta ligera para el cliente: una página sencilla (sin el visor del editor) con el edificio por plantas, muros bajos y las máquinas
// con modelos aligerados y coloreadas por grupo muscular. Se dibuja con muy pocos recursos, igual en un móvil que en un ordenador.
const CM = 0.01;
const GRUPO_COLOR = { Pecho: '#d9534f', Espalda: '#2f7fc4', Hombro: '#e08a1e', Brazos: '#8e5bc7', Pierna: '#3a9d5d', 'Glúteo': '#d6458f', Abdomen: '#c9a21a', Cardio: '#1fa6a0', Funcional: '#6b7a8c', 'Peso libre': '#c48a2c', Otros: '#8d8780' };
const ORO = '#8a6a45', NEGRO = '#111111', PAPEL = '#f5f2ed';

export default function MaquetaLigera() {
  const { id, firma } = useParams(), editar = typeof window !== 'undefined' && /[?&]editar=1/.test(window.location.search);
  const caja = useRef(null), pinBox = useRef(null), api3 = useRef({}), [datos, setDatos] = useState(null), [error, setError] = useState(''), [planta, setPlanta] = useState(0), [listo, setListo] = useState(false), [sel, setSel] = useState(null), [ocultosN, setOcultosN] = useState(0), [filtro, setFiltro] = useState(null);

  useEffect(() => {
    const f = document.createElement('link'); f.rel = 'stylesheet'; f.href = 'https://fonts.googleapis.com/css2?family=Poppins:wght@500;600;700&family=Montserrat:wght@400;500;600;700&display=swap'; document.head.appendChild(f);
    api.get(editar ? '/medicion/' + id + '/ligera' : '/tour-publico/' + id + '/' + firma + '/ligera', { timeout: 240000 }).then(r => { setDatos(r.data); setOcultosN(r.data.plantas.reduce((n, p) => n + p.equipos.filter(e => e.oc).length, 0)); }).catch(() => setError('No se ha podido abrir la maqueta.'));
    return () => f.remove();
  }, [id, firma, editar]);

  useEffect(() => {
    if (!datos || !caja.current) return;
    const cont = caja.current, A = api3.current;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75)); renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    cont.appendChild(renderer.domElement); renderer.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;touch-action:none';
    const scene = new THREE.Scene(); scene.background = new THREE.Color(PAPEL);
    const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    const cam = new THREE.PerspectiveCamera(36, 1, 0.1, 400), ctrl = new OrbitControls(cam, renderer.domElement);
    ctrl.enableDamping = true; ctrl.enablePan = false; ctrl.autoRotate = true; ctrl.autoRotateSpeed = 0.5;
    // límites del edificio entero
    const xs = [], zs = []; datos.plantas.forEach(p => p.muros.forEach(w => { xs.push(w.a[0], w.b[0]); zs.push(w.a[1], w.b[1]); }));
    const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs), c = new THREE.Vector3((x0 + x1) / 2 * CM, 0, (z0 + z1) / 2 * CM), R = Math.hypot(x1 - x0, z1 - z0) * CM / 2;
    A.c = c; A.R = R; 
    const M = {
      muro: new THREE.MeshStandardMaterial({ color: 0xe9e4dc, roughness: 0.85 }), corte: new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.7 }),
      vidrio: new THREE.MeshStandardMaterial({ color: 0xbfd6e0, roughness: 0.1, transparent: true, opacity: 0.35 }), suelo: new THREE.MeshStandardMaterial({ color: 0x8a847b, roughness: 0.95 }),
      base: new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 1 }), pilar: new THREE.MeshStandardMaterial({ color: 0xe8e3db, roughness: 0.9 }),
    };
    const zocalo = new THREE.Mesh(new RoundedBoxGeometry((x1 - x0) * CM + 3, 0.3, (z1 - z0) * CM + 3, 4, 0.08), M.base); zocalo.position.set(c.x, -0.17, c.z); zocalo.receiveShadow = true; scene.add(zocalo);
    scene.add(new THREE.HemisphereLight(0xffffff, 0xcfc6b8, 1.1));
    const sol = new THREE.DirectionalLight(0xffffff, 2.1); sol.position.set(c.x - R * 0.7, R * 1.6, c.z - R * 0.5); sol.target.position.copy(c); sol.castShadow = true; sol.shadow.mapSize.set(1024, 1024); sol.shadow.bias = -0.0005; sol.shadow.normalBias = 0.03;
    const sc = sol.shadow.camera; sc.left = sc.bottom = -R * 1.2; sc.right = sc.top = R * 1.2; sc.near = 1; sc.far = R * 6; scene.add(sol, sol.target);
    const texL = new THREE.TextureLoader(), texC = {}, fantasma = new THREE.MeshStandardMaterial({ color: 0xbbbbbb, roughness: 0.8, transparent: true, opacity: 0.22 });
    const textura = (u) => (texC[u] = texC[u] || (() => { const t = texL.load(u, () => { A.pide?.(); }); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; })());
    // acabado de una superficie: color liso o foto de la textura (cada baldosa mide f.tam cm); las paredes se simplifican a un tono liso si no hay acabado
    const matAcab = (f, defecto, rep2) => { if (!f) return defecto; if (f.t) { const t = textura(f.t).clone(); t.needsUpdate = true; if (rep2) t.repeat.set(rep2[0] / ((f.tam || 100) * CM), rep2[1] / ((f.tam || 100) * CM)); return new THREE.MeshStandardMaterial({ map: t, roughness: 0.85 }); } return f.c ? new THREE.MeshStandardMaterial({ color: f.c, roughness: 0.85 }) : defecto; };
    const loader = new GLTFLoader(), cacheGlb = {}, grupos = [], pines = [];
    const cargaGlb = u => (cacheGlb[u] = cacheGlb[u] || loader.loadAsync(u));
    const tinta = {}; const mat = hex => (tinta[hex] = tinta[hex] || new THREE.MeshStandardMaterial({ color: hex, roughness: 0.55, metalness: 0.05 }));
    const ajusta = (obj, e) => {
      const b = new THREE.Box3().setFromObject(obj), s = b.getSize(new THREE.Vector3()), cc = b.getCenter(new THREE.Vector3()), piv = new THREE.Group(); obj.position.sub(cc); piv.add(obj);
      piv.scale.set(e.w * CM / Math.max(s.x, 1e-4), e.alto * CM / Math.max(s.y, 1e-4), e.d * CM / Math.max(s.z, 1e-4)); piv.position.y = e.alto * CM / 2; return piv;
    };
    const construyeMuros = (p, g) => {
      for (const w of p.muros) {
        const mw = w.f ? matAcab(w.f, M.muro, null) : M.muro;
        const [ax, ay] = w.a, [bx, by] = w.b, L = Math.hypot(bx - ax, by - ay); if (L < 1) continue;
        const H = Math.min(w.h, 115), ang = Math.atan2(by - ay, bx - ax), tr = []; let cur = 0;
        for (const o of [...w.ab].sort((u, v) => u.p - v.p)) { const p0 = Math.max(0, o.p), p1 = Math.min(L, o.p + o.w); if (p0 > cur) tr.push([cur, p0, 0, H]); if (o.k === 'win' && o.s > 0) tr.push([p0, p1, 0, Math.min(o.s, H)]); if (o.k === 'win') tr.push([p0, p1, Math.min(o.s, H), Math.min(o.s + o.h, H), 1]); cur = Math.max(cur, p1); }
        if (cur < L) tr.push([cur, L, 0, H]);
        for (const [d0, d1, h0, h1, vid] of tr) {
          if (d1 - d0 < 0.5 || h1 - h0 < 0.5) continue;
          const m = new THREE.Mesh(new THREE.BoxGeometry((d1 - d0) * CM, (h1 - h0) * CM, (vid ? 2 : w.t) * CM), vid ? M.vidrio : [mw, mw, M.corte, mw, mw, mw]), mid = (d0 + d1) / 2;
          if (!vid && w.f?.t) { const mc = []; for (const k2 of [0, 1, 4, 5]) { const m2 = mw.clone(); m2.map = mw.map.clone(); m2.map.needsUpdate = true; m2.map.repeat.set(((k2 < 2 ? w.t : d1 - d0)) * CM / ((w.f.tam || 100) * CM), (h1 - h0) / (w.f.tam || 100)); mc[k2] = m2; } m.material = [mc[0], mc[1], M.corte, M.corte, mc[4], mc[5]]; }
          m.position.set((ax + Math.cos(ang) * mid) * CM, (h0 + h1) / 2 * CM, (ay + Math.sin(ang) * mid) * CM); m.rotation.y = -ang; m.castShadow = !vid; m.receiveShadow = true; g.add(m);
        }
      }
    };
    datos.plantas.forEach((p, ip) => {
      const g = new THREE.Group(); g.visible = ip === 0; scene.add(g); grupos.push(g);
      p.salas.forEach((s, i) => { if (s.pts.length < 3) return; const geo = new THREE.ShapeGeometry(new THREE.Shape(s.pts.map(q => new THREE.Vector2(q[0] * CM, -q[1] * CM)))); geo.rotateX(-Math.PI / 2); if (s.f?.t) { const uv = geo.attributes.uv, ps = geo.attributes.position, k = 1 / ((s.f.tam || 100) * CM); for (let q = 0; q < uv.count; q++) uv.setXY(q, ps.getX(q) * k, ps.getZ(q) * k); } const m = new THREE.Mesh(geo, matAcab(s.f, M.suelo, null)); m.position.y = 0.002 + i * 0.001; m.receiveShadow = true; g.add(m); });
      construyeMuros(p, g);
      p.pilares.forEach(q => { const m = new THREE.Mesh(new THREE.BoxGeometry(q.w * CM, 1.15, q.d * CM), M.pilar); m.position.set(q.cx * CM, 0.575, q.cy * CM); m.rotation.y = -q.rot * Math.PI / 180; m.castShadow = m.receiveShadow = true; g.add(m); });
      p.equipos.forEach(e => {
        const eg = new THREE.Group(); eg.position.set(e.cx * CM, e.z0 * CM, e.cy * CM); eg.rotation.y = -e.rot * Math.PI / 180; if (e.fx) eg.scale.x = -1; if (e.fy) eg.scale.z = -1; g.add(eg); (A.porId = A.porId || {})[e.i || Math.random()] = { eg, e };
        const col = GRUPO_COLOR[e.grupo] || null, top = Math.min(e.alto, 260) * CM;
        if (col && !e.cesped) { const pad = new THREE.Mesh(new RoundedBoxGeometry(e.w * CM + 0.5, 0.02, e.d * CM + 0.5, 2, 0.08), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: e.oc ? 0.08 : 0.5, depthWrite: false })); pad.position.y = 0.008; pad.renderOrder = 1; eg.add(pad); }
        const bloque = () => { if (e.cesped) { const m = new THREE.Mesh(new THREE.BoxGeometry(e.w * CM, 0.03, e.d * CM), mat('#5f8f4e')); m.position.y = 0.016; m.receiveShadow = true; eg.add(m); return; } if (!col) { const m = new THREE.Mesh(new THREE.BoxGeometry(e.w * CM, 0.05, e.d * CM), mat('#c9c2b6')); m.position.y = 0.03; m.receiveShadow = true; eg.add(m); return; } const al = Math.min(e.alto, 120); const m = new THREE.Mesh(new RoundedBoxGeometry(e.w * CM, al * CM, e.d * CM, 3, Math.min(e.w, e.d, al) * CM * 0.1), matAcab(e.f, mat('#8d8780'), null)); m.position.y = al * CM / 2; m.castShadow = m.receiveShadow = true; eg.add(m); };
        if (e.g) cargaGlb(e.g.u).then(gl => { const gi = new THREE.Group(); gi.add(gl.scene.clone(true)); gi.rotation.y = -(e.g.rot || 0) * Math.PI / 180; const env = new THREE.Group(); env.add(gi); env.traverse(o => { if (o.isMesh) { if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals(); if (e.oc) o.material = fantasma; else if (e.f) o.material = matAcab(e.f, o.material, null); o.castShadow = o.receiveShadow = !e.oc; } }); eg.add(ajusta(env, e)); A.pide?.(); }).catch(bloque); else bloque();
        if (!e.cesped && e.grupo && (editar || !e.oc)) pines.push({ ip, e, pos: new THREE.Vector3(e.cx * CM, e.z0 * CM + top + 0.25, e.cy * CM), col: col || '#8d8780' });
      });
    });
    A.grupos = grupos; A.pines = pines;
    // cámara: tres cuartos desde arriba, inclinación fija y poco recorrido de zoom
    const coloca = () => {
      const asp = cam.aspect || 1, fov = asp < 1 ? 50 : 34, el = 50 * Math.PI / 180, d = R / Math.sin(fov * Math.PI / 360 * Math.min(1, asp)) * 0.82;
      cam.fov = fov; cam.updateProjectionMatrix(); cam.position.set(c.x + Math.sin(Math.PI / 4) * Math.cos(el) * d, Math.sin(el) * d, c.z + Math.cos(Math.PI / 4) * Math.cos(el) * d);
      ctrl.target.set(c.x, 0.3, c.z); ctrl.minDistance = d * 0.78; ctrl.maxDistance = d * 1.08; ctrl.minPolarAngle = Math.PI / 2 - el - 0.12; ctrl.maxPolarAngle = Math.PI / 2 - el + 0.12; ctrl.update();
    };
    const tam = () => { const w = cont.clientWidth, h = cont.clientHeight; renderer.setSize(w, h, false); cam.aspect = w / h; coloca(); };
    new ResizeObserver(tam).observe(cont); tam();
    // pines (puntos de las máquinas): se mueven con la cámara
    let raf = 0, dormir = 0; A.pide = () => { dormir = performance.now() + 600; };
    const v = new THREE.Vector3(), els = A.els = [];
    const bucle = () => {
      raf = requestAnimationFrame(bucle); const ahora = performance.now();
      if (!ctrl.autoRotate && ahora > dormir && !ctrl.dirty) { /* nada que mover */ }
      ctrl.update(); renderer.render(scene, cam);
      const w = cont.clientWidth, h = cont.clientHeight;
      const kids = pinBox.current ? pinBox.current.children : []; for (let i = 0; i < kids.length; i++) { const el = kids[i], p = pines[i]; if (!el || !p) continue; const on = p.ip === A.ipAct && (!A.filtro || A.filtro === p.e.grupo); v.copy(p.pos).project(cam); const ok = on && v.z < 1; el.style.display = ok ? '' : 'none'; if (ok) el.style.transform = `translate(${(v.x * 0.5 + 0.5) * w}px,${(-v.y * 0.5 + 0.5) * h}px) translate(-50%,-50%)`; }
    };
    bucle(); setListo(true);
    const parar = () => { ctrl.autoRotate = false; }; renderer.domElement.addEventListener('pointerdown', parar, { once: true });
    return () => { cancelAnimationFrame(raf); renderer.dispose(); pm.dispose(); renderer.domElement.remove(); };
  }, [datos]);

  useEffect(() => { const A = api3.current; if (!A.grupos) return; A.ipAct = planta; A.grupos.forEach((g, i) => { g.visible = i === planta; }); A.filtro = filtro; }, [planta, filtro, listo]);

  if (error) return <div style={{ position: 'fixed', inset: 0, display: 'grid', placeItems: 'center', font: '500 15px Montserrat, system-ui, sans-serif', color: '#5a5148', background: '#efebe4' }}>{error}</div>;
  const pls = datos?.plantas || [], pinesPl = api3.current.pines || [];
  const usados = [...new Set(pls[planta]?.equipos.map(e => e.grupo).filter(Boolean) || [])];
  const fuente = 'Montserrat, system-ui, sans-serif', titulo = 'Poppins, Montserrat, system-ui, sans-serif';
  const alternaOculto = async (e) => {
    e.oc = !e.oc; const lista = datos.plantas.flatMap(p => p.equipos).filter(x => x.oc && x.i).map(x => x.i);
    try { await api.put('/medicion/' + id + '/ligera-ocultos', { ocultos: lista }); } catch { e.oc = !e.oc; return; }
    setOcultosN(lista.length); setSel(null); setDatos(d => ({ ...d }));
  };
  const pill = on => ({ font: '600 11px ' + fuente, letterSpacing: '.14em', textTransform: 'uppercase', padding: '9px 18px', borderRadius: 999, cursor: 'pointer', border: '1px solid ' + (on ? NEGRO : 'rgba(17,17,17,.14)'), background: on ? NEGRO : 'rgba(255,255,255,.86)', color: on ? '#fff' : NEGRO, backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)', boxShadow: '0 6px 22px rgba(60,45,30,.14)' });
  return (
    <div style={{ position: 'fixed', inset: 0, background: PAPEL, fontFamily: fuente, color: NEGRO, overflow: 'hidden' }}>
      <div ref={caja} style={{ position: 'absolute', inset: 0 }}>
        <div ref={pinBox} style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 2 }}>{listo && pinesPl.map((p, i) => <button key={i} type="button" onClick={() => setSel(p.e)} style={{ position: 'absolute', left: 0, top: 0, display: 'none', width: 18, height: 18, borderRadius: '50%', background: p.col, border: '2.5px solid #fff', boxShadow: '0 2px 10px rgba(0,0,0,.35)', padding: 0, cursor: 'pointer', pointerEvents: 'auto' }} aria-label={p.e.n} />)}</div>
      </div>
      <div style={{ position: 'absolute', left: 20, top: 'calc(env(safe-area-inset-top, 0px) + 16px)', pointerEvents: 'none' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}><img src="/iconoNegro.svg" alt="" style={{ height: 22 }} /><span style={{ fontSize: 10, letterSpacing: '.3em', textTransform: 'uppercase', color: ORO, fontWeight: 700 }}>Ranuse Design</span></div>
        <div style={{ font: '600 clamp(18px, 4vw, 28px) ' + titulo, letterSpacing: '.12em', textTransform: 'uppercase', marginTop: 6 }}>Plano axonométrico</div>
        <div style={{ fontSize: 'clamp(10px, 2vw, 12px)', letterSpacing: '.3em', textTransform: 'uppercase', color: ORO, marginTop: 4 }}>{datos?.plano || datos?.titulo || ''}</div>
      </div>
      {!datos && <div style={{ position: 'absolute', left: 0, right: 0, top: '46%', textAlign: 'center', fontSize: 13, letterSpacing: '.2em', textTransform: 'uppercase', opacity: .6 }}>Preparando la maqueta…</div>}
      {pls.length > 1 && <div style={{ position: 'absolute', right: 16, top: 'calc(env(safe-area-inset-top, 0px) + 16px)', display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-end' }}>{pls.map((p, i) => <button key={i} type="button" style={pill(planta === i)} onClick={() => { setSel(null); setPlanta(i); setFiltro(null); }}>{p.nombre}</button>)}</div>}
      {editar && <div style={{ position: 'absolute', left: 20, top: 'calc(env(safe-area-inset-top, 0px) + 112px)', ...pill(false), padding: '7px 13px', pointerEvents: 'none' }}>Modo edición · {ocultosN} oculta{ocultosN === 1 ? '' : 's'} · toca un punto</div>}
      {usados.length > 0 && <div style={{ position: 'absolute', left: 16, bottom: 'calc(env(safe-area-inset-bottom, 0px) + 16px)', display: 'flex', flexWrap: 'wrap', gap: 6, maxWidth: 'calc(100% - 32px)' }}>{usados.map(g => <button key={g} type="button" onClick={() => setFiltro(filtro === g ? null : g)} style={{ ...pill(filtro === g), padding: '7px 13px', display: 'flex', alignItems: 'center', gap: 8 }}><i style={{ width: 10, height: 10, borderRadius: '50%', background: GRUPO_COLOR[g] || '#8d8780', display: 'inline-block' }} />{g}</button>)}</div>}
      {sel && <div style={{ position: 'absolute', right: 16, bottom: 'calc(env(safe-area-inset-bottom, 0px) + 16px)', width: 'min(300px, calc(100% - 32px))', background: 'rgba(255,255,255,.86)', backdropFilter: 'blur(14px)', WebkitBackdropFilter: 'blur(14px)', borderRadius: 18, padding: '16px 18px', boxShadow: '0 10px 34px rgba(60,45,30,.2)' }}>
        <button type="button" onClick={() => setSel(null)} style={{ position: 'absolute', right: 12, top: 8, border: 0, background: 'none', fontSize: 20, cursor: 'pointer', color: '#8d8780' }} aria-label="Cerrar">×</button>
        <div style={{ fontSize: 10, letterSpacing: '.24em', textTransform: 'uppercase', color: GRUPO_COLOR[sel.grupo] || '#8d8780', fontWeight: 700 }}>{sel.grupo || 'Máquina'}</div>
        <div style={{ font: '600 16px ' + titulo, marginTop: 6 }}>{sel.n || 'Máquina'}{sel.oc ? ' · oculta' : ''}</div>
        <div style={{ fontSize: 12, opacity: .6, marginTop: 6 }}>{Math.round(sel.w)} × {Math.round(sel.d)} cm</div>
        {editar && <button type="button" onClick={() => alternaOculto(sel)} style={{ ...pill(!sel.oc), marginTop: 12, width: '100%' }}>{sel.oc ? 'Mostrar en la presentación' : 'Ocultar en la presentación'}</button>}
      </div>}
    </div>
  );
}
