import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import api from '../services/api';

// Editor de un tour ya generado (el enlace no cambia): se añaden más imágenes 360° y, estando dentro de una de ellas, se toca el sitio
// donde quieres el punto para moverte a otra imagen. Los puntos se pueden arrastrar, cambiar de destino o quitar.
// Los ángulos son los del visor público: lon = atan2(z, x), lat = asin(y) de la dirección en la que se mira.
const ORO = '#c9a46c', FONDO = '#141210';
const LAT_FLECHA = -0.3;
const num = v => Number(v) || 0;

// saltos automáticos de una imagen del modelo (los mismos que calcula el visor público), para poder pasarlos a manuales
function enlacesAuto(paradas, i) {
  const c = paradas[i];
  return paradas.map((p, k) => ({ p, k, d: Math.hypot(num(p.x) - num(c.x), num(p.z) - num(c.z)) })).filter(v => v.k !== i && !v.p.manual).sort((a, b) => a.d - b.d).slice(0, 6)
    .map(v => ({ a: v.p.id, lon: Math.PI + num(c.yaw) - Math.atan2(num(v.p.x) - num(c.x), num(v.p.z) - num(c.z)), lat: LAT_FLECHA }));
}

export function TourEditor({ id, tid, renders, onCerrar, onAviso, onCambio }) {
  const base = '/medicion/' + id + '/tour-version/' + tid;
  const [paradas, setParadas] = useState(null);
  const [sel, setSel] = useState(0);
  const [selPunto, setSelPunto] = useState(null);      // id de la imagen destino del punto seleccionado
  const [nuevo, setNuevo] = useState(null);            // { lon, lat }: sitio tocado, falta elegir a qué imagen lleva
  const [vuelta, setVuelta] = useState(true);
  const [galeria, setGaleria] = useState(false);
  const [ocupado, setOcupado] = useState('');
  const [cargando, setCargando] = useState(false);
  const cont = useRef(null), pr = useRef({}), puntos = useRef({}), paradasRef = useRef(null), selRef = useRef(0);
  paradasRef.current = paradas; selRef.current = sel;
  const par = paradas && paradas[Math.min(sel, paradas.length - 1)];

  const aviso = useCallback(m => { try { onAviso?.(m); } catch { /* sin aviso */ } }, [onAviso]);
  const aplica = useCallback(ps => { setParadas(ps); onCambio?.(ps.length); }, [onCambio]);

  useEffect(() => {
    let vivo = true;
    api.get(base + '/paradas').then(r => { if (vivo) setParadas(r.data.paradas || []); }).catch(() => { aviso('No se pudo abrir el tour'); onCerrar(); });
    return () => { vivo = false; };
  }, [base]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── guardar los puntos de una imagen ──
  const guardaEnlaces = useCallback(async (pid, enlaces) => {
    setParadas(ps => ps.map(p => (p.id === pid ? { ...p, enlaces } : p)));
    try { const r = await api.put(`${base}/parada/${pid}/enlaces`, { enlaces }); setParadas(r.data.paradas); }
    catch (e) { aviso(e.response?.data?.error || 'No se pudieron guardar los puntos'); try { setParadas((await api.get(base + '/paradas')).data.paradas); } catch { /* sigue */ } }
  }, [base, aviso]);

  // los puntos de una imagen: si todavía usa los saltos automáticos del modelo, se pasan a manuales para poder editarlos
  const enlacesDe = (ps, i) => (Array.isArray(ps[i].enlaces) ? ps[i].enlaces : enlacesAuto(ps, i));

  const anadePunto = async (destino) => {
    const ps = paradasRef.current, i = selRef.current, p = ps[i];
    const lista = enlacesDe(ps, i).filter(e => e.a !== destino).concat([{ a: destino, lon: nuevo.lon, lat: nuevo.lat }]);
    setNuevo(null); setSelPunto(destino);
    await guardaEnlaces(p.id, lista);
    if (vuelta) { // el de vuelta: en la otra imagen, justo detrás (donde está la puerta por la que se vino)
      const j = ps.findIndex(q => q.id === destino);
      if (j >= 0 && !enlacesDe(ps, j).some(e => e.a === p.id)) await guardaEnlaces(destino, enlacesDe(ps, j).concat([{ a: p.id, lon: nuevo.lon + Math.PI, lat: LAT_FLECHA }]));
    }
  };
  const quitaPunto = async (destino) => { const ps = paradasRef.current, i = selRef.current; setSelPunto(null); await guardaEnlaces(ps[i].id, enlacesDe(ps, i).filter(e => e.a !== destino)); };
  const cambiaDestino = async (viejo, nuevoId) => {
    const ps = paradasRef.current, i = selRef.current;
    if (viejo === nuevoId) return;
    setSelPunto(nuevoId);
    await guardaEnlaces(ps[i].id, enlacesDe(ps, i).filter(e => e.a !== nuevoId).map(e => (e.a === viejo ? { ...e, a: nuevoId } : e)));
  };
  const pasaAManual = async () => { const ps = paradasRef.current, i = selRef.current; await guardaEnlaces(ps[i].id, enlacesAuto(ps, i)); };

  // ── añadir otra imagen, renombrar y quitar ──
  const anadeImagen = async (cuerpo, nombre) => {
    setOcupado('Añadiendo la imagen…'); setGaleria(false);
    try {
      const r = await api.post(base + '/parada', { ...cuerpo, nombre }, { timeout: 180000 });
      aplica(r.data.paradas); setSel(r.data.paradas.length - 1); setSelPunto(null); setNuevo(null);
      aviso('Imagen añadida ✓ Toca en ella donde quieras el punto para ir a otra imagen.');
    } catch (e) { aviso(e.response?.data?.error || 'No se pudo añadir la imagen'); }
    setOcupado('');
  };
  const subeArchivo = async (fichero) => {
    if (!fichero) return;
    try {
      const u = URL.createObjectURL(fichero), im = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = u; });
      const k = Math.min(1, 8192 / im.naturalWidth), c = document.createElement('canvas'); c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(u);
      await anadeImagen({ imagen: c.toDataURL('image/jpeg', 0.9) }, String(fichero.name || '').replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').trim());
    } catch { aviso('No se ha podido leer esa imagen'); }
  };
  const renombra = async () => {
    const n = window.prompt('Nombre de esta imagen en el tour:', par.nombre || ''); if (n === null || !n.trim()) return;
    try { aplica((await api.put(`${base}/parada/${par.id}/nombre`, { nombre: n })).data.paradas); } catch { aviso('No se pudo cambiar el nombre'); }
  };
  const quita = async () => {
    if (!window.confirm('¿Quitar «' + par.nombre + '» del tour? Los puntos que llevaban a ella desaparecen.')) return;
    try { const r = await api.delete(`${base}/parada/${par.id}`); aplica(r.data.paradas); setSel(0); setSelPunto(null); setNuevo(null); }
    catch (e) { aviso(e.response?.data?.error || 'No se pudo quitar la imagen'); }
  };

  // ── visor 360° ──
  useEffect(() => {
    if (!paradas || !cont.current) return;
    const el = cont.current, w0 = el.clientWidth || 800, h0 = el.clientHeight || 450;
    const r = new THREE.WebGLRenderer({ antialias: true }); r.setSize(w0, h0); r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    r.domElement.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;cursor:crosshair';
    el.appendChild(r.domElement);
    const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(75, w0 / h0, 0.1, 1100);
    const g = new THREE.SphereGeometry(500, 64, 40); g.scale(-1, 1, 1);
    const mat = new THREE.MeshBasicMaterial({ color: 0x000000 }); sc.add(new THREE.Mesh(g, mat));
    let lon = Math.PI, lat = 0, drag = null, mov = 0, vivo = true, dedo = null;
    pr.current = { lon: () => lon, mira: l => { lon = l; lat = 0; }, mat, r, cam };
    const dir = (cx, cy) => {
      const rc = r.domElement.getBoundingClientRect(), v = new THREE.Vector3(((cx - rc.left) / rc.width) * 2 - 1, -((cy - rc.top) / rc.height) * 2 + 1, 0.5).unproject(cam).normalize();
      return { lon: Math.atan2(v.z, v.x), lat: Math.asin(Math.max(-1, Math.min(1, v.y))) };
    };
    pr.current.dir = dir;
    const dn = e => { drag = [e.clientX, e.clientY]; mov = 0; };
    const mv = e => {
      if (dedo) { // arrastrando un punto
        const d = dir(e.clientX, e.clientY); dedo.mov = true;
        puntos.current[dedo.a] && (puntos.current[dedo.a].pos = d); pr.current.mueve?.(dedo.a, d); return;
      }
      if (!drag) return; const k = 0.2 * (Math.PI / 180) * (cam.fov / 75);
      mov += Math.abs(e.clientX - drag[0]) + Math.abs(e.clientY - drag[1]);
      lon -= (e.clientX - drag[0]) * k; lat = Math.max(-1.3, Math.min(1.3, lat + (e.clientY - drag[1]) * k)); drag = [e.clientX, e.clientY];
    };
    const up = e => {
      if (dedo) { const d = dedo; dedo = null; pr.current.suelta?.(d); return; }
      if (!drag) return; const fue = mov < 6; drag = null;
      if (fue && e.target === r.domElement) { const d = dir(e.clientX, e.clientY); pr.current.toca?.(d); }
    };
    pr.current.agarra = a => { dedo = { a, mov: false }; };
    const wh = e => { e.preventDefault(); cam.fov = Math.max(40, Math.min(90, cam.fov + e.deltaY * 0.04)); cam.updateProjectionMatrix(); };
    r.domElement.addEventListener('pointerdown', dn); window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); r.domElement.addEventListener('wheel', wh, { passive: false });
    const v = new THREE.Vector3();
    const bucle = () => {
      if (!vivo) return; requestAnimationFrame(bucle);
      cam.lookAt(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon)); r.render(sc, cam);
      const W = r.domElement.clientWidth, H = r.domElement.clientHeight;
      for (const [a, o] of Object.entries(puntos.current)) {
        if (!o?.el) continue; const p = o.pos;
        v.set(Math.cos(p.lat) * Math.cos(p.lon), Math.sin(p.lat), Math.cos(p.lat) * Math.sin(p.lon)).multiplyScalar(10).project(cam);
        if (v.z > 1) { o.el.style.display = 'none'; continue; }
        o.el.style.display = 'flex'; o.el.style.transform = 'translate(' + ((v.x * 0.5 + 0.5) * W).toFixed(1) + 'px,' + ((-v.y * 0.5 + 0.5) * H).toFixed(1) + 'px) translate(-50%,-50%)'; void a;
      }
    };
    bucle();
    const ajusta = () => { const W = el.clientWidth, H = el.clientHeight; if (W && H) { r.setSize(W, H); cam.aspect = W / H; cam.updateProjectionMatrix(); } };
    window.addEventListener('resize', ajusta);
    return () => { vivo = false; window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('resize', ajusta); r.dispose(); g.dispose(); mat.map?.dispose(); if (r.domElement.parentNode) r.domElement.parentNode.removeChild(r.domElement); pr.current = {}; };
  }, [!!paradas]); // eslint-disable-line react-hooks/exhaustive-deps

  // textura de la imagen seleccionada
  const url = par?.url;
  useEffect(() => {
    if (!url || !pr.current.mat) return; let vivo = true; setCargando(true);
    const im = new Image(); im.crossOrigin = 'anonymous';
    im.onload = () => {
      if (!vivo || !pr.current.mat) return;
      let f = im; const tope = Math.min(pr.current.r.capabilities.maxTextureSize || 4096, 8192);
      if (im.naturalWidth > tope) { const c = document.createElement('canvas'); c.width = tope; c.height = Math.round(im.naturalHeight * tope / im.naturalWidth); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); f = c; }
      const t = new THREE.Texture(f); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.needsUpdate = true;
      const m = pr.current.mat; m.map?.dispose(); m.map = t; m.color.set(0xffffff); m.needsUpdate = true; setCargando(false);
    };
    im.onerror = () => { if (vivo) { setCargando(false); aviso('No se pudo cargar esa imagen'); } };
    im.src = url; pr.current.mira?.(Math.PI);
    return () => { vivo = false; };
  }, [url]); // eslint-disable-line react-hooks/exhaustive-deps

  // los puntos de la imagen actual se dibujan encima; se pueden coger y mover
  const enl = par ? (Array.isArray(par.enlaces) ? par.enlaces : null) : null;
  useEffect(() => {
    pr.current.toca = d => { if (par && Array.isArray(par.enlaces) || par) { setSelPunto(null); setNuevo({ lon: d.lon, lat: d.lat }); } };
    pr.current.mueve = (a, d) => { if (puntos.current[a]) puntos.current[a].pos = d; };
    pr.current.suelta = d => {
      const o = puntos.current[d.a]; if (!d.mov) { setSelPunto(d.a); return; }
      const ps = paradasRef.current, i = selRef.current; if (!o) return;
      guardaEnlaces(ps[i].id, enlacesDe(ps, i).map(e => (e.a === d.a ? { ...e, lon: o.pos.lon, lat: o.pos.lat } : e))); setSelPunto(d.a);
    };
  });

  if (!paradas) return <div style={{ position: 'fixed', inset: 0, zIndex: 10000, background: FONDO, color: '#fff', display: 'grid', placeItems: 'center', fontFamily: 'system-ui, sans-serif' }}>Abriendo el tour…</div>;
  const nom = p => p.nombre || 'Vista';
  const otros = paradas.filter(p => p.id !== par.id), sinPunto = otros.filter(p => !(enl || []).some(e => e.a === p.id));
  const btn = { background: 'rgba(255,255,255,0.14)', color: '#fff', border: 'none', borderRadius: 8, padding: '8px 12px', fontSize: 13, cursor: 'pointer' };
  const pto = selPunto && (enl || []).find(e => e.a === selPunto);

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 10000, background: FONDO, color: '#fff', fontFamily: 'system-ui, sans-serif', display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', background: 'rgba(0,0,0,0.5)', flexWrap: 'wrap' }}>
        <strong style={{ fontSize: 15 }}>Editar tour</strong>
        <span style={{ opacity: 0.7, fontSize: 12 }}>El enlace del cliente es el mismo; los cambios se guardan solos.</span>
        <span style={{ flex: 1 }} />
        <button style={{ ...btn, background: ORO, color: '#000', fontWeight: 600 }} onClick={onCerrar}>Listo</button>
      </div>
      <div style={{ position: 'relative', flex: 1, minHeight: 0 }}>
        <div ref={cont} style={{ position: 'absolute', inset: 0 }} />
        <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'hidden' }}>
          {(enl || []).map(e => { const d = paradas.find(p => p.id === e.a); if (!d) return null; const es = selPunto === e.a; return (
            <div key={par.id + e.a} ref={el => { if (el) puntos.current[e.a] = { el, pos: puntos.current[e.a]?.pos || { lon: e.lon, lat: e.lat } }; else delete puntos.current[e.a]; }}
              style={{ position: 'absolute', left: 0, top: 0, display: 'none', flexDirection: 'column', alignItems: 'center', gap: 4, pointerEvents: 'auto', cursor: 'grab', touchAction: 'none' }}
              onPointerDown={ev => { ev.stopPropagation(); pr.current.agarra?.(e.a); }}>
              <span style={{ width: 46, height: 46, borderRadius: '50%', border: '3px solid ' + (es ? ORO : '#fff'), background: 'rgba(0,0,0,0.45)', display: 'grid', placeItems: 'center', fontSize: 22, boxShadow: '0 2px 10px rgba(0,0,0,0.5)' }}>➤</span>
              <span style={{ fontSize: 12, background: es ? ORO : 'rgba(0,0,0,0.65)', color: es ? '#000' : '#fff', borderRadius: 10, padding: '2px 8px', whiteSpace: 'nowrap' }}>{nom(d)}</span>
            </div>); })}
        </div>
        {cargando && <div style={{ position: 'absolute', top: 14, left: '50%', transform: 'translateX(-50%)', background: 'rgba(0,0,0,0.65)', borderRadius: 16, padding: '6px 14px', fontSize: 13 }}>Cargando la imagen…</div>}
        {ocupado && <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'grid', placeItems: 'center', fontSize: 15 }}>⏳ {ocupado}</div>}
        <div style={{ position: 'absolute', left: 14, bottom: 12, right: 14, display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-start', pointerEvents: 'none' }}>
          {!enl && <div style={{ pointerEvents: 'auto', background: 'rgba(14,13,12,0.9)', border: '1px solid ' + ORO, borderRadius: 10, padding: '8px 12px', fontSize: 13, maxWidth: 520 }}>
            Esta imagen usa los saltos automáticos del modelo. <button style={{ ...btn, marginLeft: 6 }} onClick={pasaAManual}>Colocar los míos</button></div>}
          {enl && !pto && !nuevo && <div style={{ background: 'rgba(14,13,12,0.85)', borderRadius: 999, padding: '7px 14px', fontSize: 13 }}>
            {enl.length ? 'Toca otro sitio para añadir un punto, o coge uno para moverlo.' : 'Mueve la imagen y toca donde quieras el punto para ir a otra imagen.'}</div>}
          {pto && <div style={{ pointerEvents: 'auto', background: 'rgba(14,13,12,0.92)', border: '1px solid ' + ORO, borderRadius: 10, padding: '8px 12px', fontSize: 13, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            Va a
            <select value={selPunto} onChange={e => cambiaDestino(selPunto, e.target.value)} style={{ background: '#222', color: '#fff', border: '1px solid #555', borderRadius: 6, padding: '5px 8px' }}>
              {[...otros.filter(p => p.id === selPunto || sinPunto.includes(p))].map(p => <option key={p.id} value={p.id}>{nom(p)}</option>)}
            </select>
            <button style={{ ...btn, background: '#7a2b2b' }} onClick={() => quitaPunto(selPunto)}>🗑 Quitar punto</button>
            <button style={btn} onClick={() => setSelPunto(null)}>Cerrar</button></div>}
        </div>
        {nuevo && <div style={{ position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%,-50%)', background: 'rgba(14,13,12,0.96)', border: '1px solid ' + ORO, borderRadius: 12, padding: 14, minWidth: 260, maxWidth: '88%' }}>
          <div style={{ fontWeight: 600, marginBottom: 8 }}>¿A qué imagen lleva este punto?</div>
          {sinPunto.length ? sinPunto.map(p => <button key={p.id} style={{ ...btn, display: 'flex', alignItems: 'center', gap: 8, width: '100%', marginBottom: 6, textAlign: 'left' }} onClick={() => anadePunto(p.id)}>
            <img src={p.thumb || p.url} alt="" style={{ width: 34, height: 34, borderRadius: '50%', objectFit: 'cover' }} />{nom(p)}</button>)
            : <div style={{ opacity: 0.7, fontSize: 13, marginBottom: 8 }}>{otros.length ? 'Ya hay un punto hacia todas las demás imágenes.' : 'Añade primero otra imagen al tour (abajo).'}</div>}
          <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12, opacity: 0.85, margin: '6px 0' }}><input type="checkbox" checked={vuelta} onChange={e => setVuelta(e.target.checked)} />Poner también el punto de vuelta (detrás, en la otra imagen)</label>
          <button style={btn} onClick={() => setNuevo(null)}>Cancelar</button></div>}
      </div>
      {galeria && <div style={{ position: 'absolute', inset: 0, zIndex: 3, background: 'rgba(0,0,0,0.88)', overflow: 'auto', padding: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}><strong>Elige un panorama de la galería</strong><span style={{ flex: 1 }} /><button style={btn} onClick={() => setGaleria(false)}>Cerrar</button></div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 10 }}>
          {renders.filter(r => r.tipo === '360').map(r => <div key={r.id} onClick={() => anadeImagen({ renderId: r.id }, r.nombre)} style={{ cursor: 'pointer' }}>
            <img src={r.thumb} alt={r.nombre} style={{ width: '100%', borderRadius: 6, display: 'block' }} /><div style={{ fontSize: 12, opacity: 0.8, marginTop: 3 }}>{r.nombre}</div></div>)}
          {!renders.some(r => r.tipo === '360') && <div style={{ opacity: 0.7 }}>No hay panoramas en la galería.</div>}
        </div></div>}
      <div style={{ padding: '8px 12px 12px', display: 'flex', gap: 8, overflowX: 'auto', background: 'rgba(0,0,0,0.55)', alignItems: 'center' }}>
        {paradas.map((p, i) => (
          <button key={p.id} onClick={() => { setSel(i); setSelPunto(null); setNuevo(null); }} style={{ flex: '0 0 auto', display: 'flex', alignItems: 'center', gap: 8, background: i === sel ? ORO : 'rgba(255,255,255,0.14)', color: i === sel ? '#000' : '#fff', border: 'none', borderRadius: 999, padding: '4px 12px 4px 4px', fontSize: 13, cursor: 'pointer' }}>
            <img src={p.thumb || p.url} alt="" style={{ width: 32, height: 32, borderRadius: '50%', objectFit: 'cover' }} />{nom(p)}
          </button>
        ))}
        <span style={{ width: 1, alignSelf: 'stretch', background: 'rgba(255,255,255,0.2)' }} />
        <button style={{ ...btn, flex: '0 0 auto' }} onClick={() => setGaleria(true)}>➕ De la galería</button>
        <label style={{ ...btn, flex: '0 0 auto', cursor: 'pointer' }}>➕ Subir archivo<input type="file" accept="image/png,image/jpeg,image/webp" style={{ display: 'none' }} onChange={e => { subeArchivo(e.target.files?.[0]); e.target.value = ''; }} /></label>
        <button style={{ ...btn, flex: '0 0 auto' }} onClick={renombra} title="Cambiar el nombre de la imagen seleccionada">✏️ Nombre</button>
        {paradas.length > 1 && <button style={{ ...btn, flex: '0 0 auto', background: '#7a2b2b' }} onClick={quita} title="Quitar la imagen seleccionada del tour">🗑 Quitar imagen</button>}
      </div>
    </div>
  );
}
