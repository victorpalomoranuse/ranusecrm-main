import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import * as THREE from 'three';
import api from '../services/api';
import { VisorFoto, limpiaNombreRender } from '../components/VisorFoto';

// Presentador de proyecto (enlace público, solo lectura): la casa renderizada se gira con el dedo (fotogramas hechos con Blender, sin 3D en directo),
// con un punto por cada render o panorama publicado. Al tocar un punto la imagen se acerca hasta ese rincón y se abre la foto (o el 360°) a pantalla completa.
const ORO = '#d2ad70', FONDO = '#0c0a08';
const SUAVE = 'cubic-bezier(.65,0,.35,1)';

// Panorama 360° a pantalla completa: se mira alrededor arrastrando; con pellizco o rueda se acerca
function VisorPano360({ url, titulo, marca, onCerrar }) {
  const ref = useRef(null);
  const [cargando, setCargando] = useState(true);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const r = new THREE.WebGLRenderer({ antialias: true }); r.setPixelRatio(Math.min(2, devicePixelRatio || 1)); r.setSize(el.clientWidth, el.clientHeight);
    r.domElement.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;cursor:grab'; el.appendChild(r.domElement);
    const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(75, el.clientWidth / el.clientHeight, 0.1, 100);
    const mat = new THREE.MeshBasicMaterial({ side: THREE.BackSide }), esf = new THREE.Mesh(new THREE.SphereGeometry(10, 64, 40), mat); esf.scale.x = -1; sc.add(esf);
    let lon = Math.PI, lat = 0, fov = 75, vivo = true, arr = null, vel = 0; const ptrs = new Map(); let pinza = 0;
    const pinta = () => { lat = Math.max(-1.2, Math.min(1.2, lat)); cam.fov = fov; cam.updateProjectionMatrix(); const d = new THREE.Vector3(Math.sin(lon) * Math.cos(lat), Math.sin(lat), Math.cos(lon) * Math.cos(lat)); cam.lookAt(d); r.render(sc, cam); };
    const img = new Image(); img.crossOrigin = 'anonymous';
    img.onload = () => {
      // los móviles no admiten texturas de más de 4096 o 8192 px: se reduce lo necesario
      const max = r.capabilities.maxTextureSize || 4096; let src = img;
      if (img.naturalWidth > max) { const c = document.createElement('canvas'); c.width = max; c.height = Math.round(max / 2); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); src = c; }
      const t = new THREE.Texture(src); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.needsUpdate = true; mat.map = t; mat.needsUpdate = true; setCargando(false);
    };
    img.src = url;
    const bucle = () => { if (!vivo) return; if (!arr && Math.abs(vel) > 0.00005) { lon += vel; vel *= 0.94; } pinta(); requestAnimationFrame(bucle); };
    bucle();
    const abajo = e => { el.setPointerCapture?.(e.pointerId); ptrs.set(e.pointerId, [e.clientX, e.clientY]); arr = { x: e.clientX, y: e.clientY }; vel = 0; if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinza = Math.hypot(a[0] - b[0], a[1] - b[1]); } };
    const mueve = e => {
      if (!ptrs.has(e.pointerId)) return; ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      if (ptrs.size === 2) { const [a, b] = [...ptrs.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinza) fov = Math.max(35, Math.min(90, fov * pinza / d)); pinza = d; return; }
      if (!arr) return; const k = (fov * Math.PI / 180) / el.clientHeight; const dx = e.clientX - arr.x, dy = e.clientY - arr.y; arr = { x: e.clientX, y: e.clientY };
      lon -= dx * k; lat += dy * k; vel = -dx * k;
    };
    const arriba = e => { ptrs.delete(e.pointerId); if (ptrs.size < 2) pinza = 0; if (!ptrs.size) arr = null; };
    const rueda = e => { fov = Math.max(35, Math.min(90, fov * (e.deltaY > 0 ? 1.06 : 0.94))); };
    const tam = () => { r.setSize(el.clientWidth, el.clientHeight); cam.aspect = el.clientWidth / el.clientHeight; cam.updateProjectionMatrix(); };
    el.addEventListener('pointerdown', abajo); el.addEventListener('pointermove', mueve); el.addEventListener('pointerup', arriba); el.addEventListener('pointercancel', arriba); el.addEventListener('wheel', rueda, { passive: true }); addEventListener('resize', tam);
    return () => { vivo = false; el.removeEventListener('pointerdown', abajo); el.removeEventListener('pointermove', mueve); el.removeEventListener('pointerup', arriba); el.removeEventListener('pointercancel', arriba); el.removeEventListener('wheel', rueda); removeEventListener('resize', tam); mat.map?.dispose(); mat.dispose(); r.dispose(); r.domElement.remove(); };
  }, [url]);
  const btn = { font: '600 13px Montserrat, system-ui, sans-serif', color: '#f4ede3', background: 'rgba(11,10,9,.45)', border: '1px solid rgba(255,240,220,.16)', borderRadius: 999, padding: '9px 14px', cursor: 'pointer', letterSpacing: '.06em' };
  return (
    <div role="dialog" aria-modal="true" aria-label={titulo} style={{ position: 'fixed', inset: 0, background: '#0b0a09', zIndex: 50, fontFamily: 'Montserrat, system-ui, sans-serif', animation: 'pr-entra .9s ease-out both' }}>
      <div ref={ref} style={{ position: 'absolute', inset: 0 }} />
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: '30%', background: 'linear-gradient(to top, rgba(11,10,9,.7), rgba(11,10,9,0))', pointerEvents: 'none' }} />
      <div style={{ position: 'absolute', left: 14, top: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}><button type="button" style={btn} onClick={onCerrar} autoFocus>← Volver al plano</button></div>
      <div style={{ position: 'absolute', left: 18, right: 90, bottom: 'calc(env(safe-area-inset-bottom, 0px) + 22px)', pointerEvents: 'none' }}>
        <div style={{ font: '600 10px Montserrat, system-ui, sans-serif', letterSpacing: '.24em', textTransform: 'uppercase', color: ORO, marginBottom: 6 }}>{marca} · 360°</div>
        <div style={{ fontFamily: 'Georgia, "Times New Roman", serif', fontSize: 'clamp(24px, 5vw, 40px)', lineHeight: 1.1, color: '#f4ede3', textShadow: '0 2px 18px rgba(0,0,0,.7)' }}>{titulo}</div>
        <div style={{ marginTop: 8, fontSize: 11, letterSpacing: '.2em', textTransform: 'uppercase', color: 'rgba(244,237,227,.65)' }}>Arrastra para mirar alrededor</div>
      </div>
      {cargando && <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: 'rgba(244,237,227,.75)', fontSize: 13, letterSpacing: '.2em', textTransform: 'uppercase', pointerEvents: 'none' }}>Cargando…</div>}
    </div>
  );
}

export function Presentador() {
  const { id, firma } = useParams();
  const [plano, setPlano] = useState(null), [error, setError] = useState('');
  const [dentro, setDentro] = useState(null);   // {tipo:'foto'|'360', i}
  const [volando, setVolando] = useState(false), [zoom, setZoom] = useState(null), [intro, setIntro] = useState(true);
  const cont = useRef(null), pinesRef = useRef([]), imgA = useRef(null), imgB = useRef(null), est = useRef({ fp: 0, vel: 0, toque: false, auto: true, W: 0, H: 0 });

  const cargar = () => api.get('/tour-publico/' + encodeURIComponent(id) + '/' + encodeURIComponent(firma) + '/plano').then(r => setPlano(r.data.plano)).catch(e => setError(e.response?.data?.error || 'No se ha podido abrir el presentador'));
  useEffect(() => { cargar(); }, [id, firma]); // eslint-disable-line react-hooks/exhaustive-deps

  const esc = plano?.escena3d || {}, giro = esc.giro, frames = useMemo(() => (Array.isArray(giro?.frames) ? giro.frames : []), [giro]);
  const total = Math.max(giro?.total || 0, frames.length), hechos = frames.filter(Boolean).length;
  // mientras el giro se está generando, se vuelve a pedir cada 25 s para ir sumando fotogramas
  useEffect(() => { if (!giro || (total && hechos >= total)) return; const t = setInterval(cargar, 25000); return () => clearInterval(t); }, [giro, total, hechos]); // eslint-disable-line react-hooks/exhaustive-deps

  const pines = useMemo(() => (esc.renders || []).filter(r => r.publicado && r.url && r.tipo !== 'maqueta' && Number.isFinite(r.meta?.camara?.px)).sort((x, y) => String(x.creado).localeCompare(String(y.creado))), [esc.renders]);
  const fotos = useMemo(() => pines.filter(r => r.tipo !== '360'), [pines]);
  const imagenMaqueta = useMemo(() => (esc.renders || []).find(r => r.tipo === 'maqueta'), [esc.renders]);
  const disponibles = useMemo(() => frames.map((f, i) => (f ? i : -1)).filter(i => i >= 0), [frames]);
  useEffect(() => { const t = setTimeout(() => setIntro(false), 4200); return () => clearTimeout(t); }, []);

  // cámara interpolada entre dos fotogramas (para colocar los puntos justo donde toca)
  const camDe = (f) => { const c = frames[f]?.cam; if (!c?.pos || !c?.tg) return null; const k = new THREE.PerspectiveCamera(c.fov || 26, c.aspect || 16 / 9, 0.1, 500); k.position.set(...c.pos); k.lookAt(new THREE.Vector3(...c.tg)); k.updateMatrixWorld(true); k.updateProjectionMatrix(); return k; };

  useEffect(() => {
    if (!disponibles.length || !cont.current) return;
    const e = est.current, el = cont.current, v = new THREE.Vector3(), N = Math.max(total, frames.length, 1);
    let raf, t0 = performance.now(), vivo = true, camCache = {};
    const vecino = (x, dir) => { for (let s = 0; s < N; s++) { const j = (((Math.floor(x) + dir * s) % N) + N) % N; if (frames[j]) return j; } return disponibles[0]; };
    const dim = () => { const r = el.getBoundingClientRect(); e.W = r.width; e.H = r.height; };
    dim(); const ro = new ResizeObserver(dim); ro.observe(el);
    const paso = (ahora) => {
      if (!vivo) return; raf = requestAnimationFrame(paso);
      const dt = Math.min(0.05, (ahora - t0) / 1000); t0 = ahora;
      if (!e.toque && !volando && !dentro) { if (e.auto) e.fp += dt * 0.7; else if (Math.abs(e.vel) > 0.02) { e.fp += e.vel * dt; e.vel *= 0.93; } }
      if (volando || dentro) return;
      const base = ((e.fp % N) + N) % N, i0 = vecino(base, -1), i1 = vecino(base + 1, 1), d = ((i1 - i0 + N) % N) || N, fr = i0 === i1 ? 0 : Math.min(1, ((base - i0 + N) % N) / d);
      if (imgA.current && imgB.current) { const a = frames[i0].u, b = frames[i1].u; if (imgA.current.dataset.u !== a) { imgA.current.src = a; imgA.current.dataset.u = a; } if (imgB.current.dataset.u !== b) { imgB.current.src = b; imgB.current.dataset.u = b; } imgB.current.style.opacity = String(fr); }
      // puntos: se proyectan con la cámara de ese giro, mezclando los dos fotogramas vecinos
      const asp = frames[i0].cam?.aspect || 16 / 9, W = e.W, H = e.H; let w, h; if (W / H > asp) { h = H; w = H * asp; } else { w = W; h = W / asp; } const lx = (W - w) / 2, ly = (H - h) / 2;
      const c0 = camCache[i0] || (camCache[i0] = camDe(i0)), c1 = camCache[i1] || (camCache[i1] = camDe(i1));
      pines.forEach((p, k) => {
        const b = pinesRef.current[k]; if (!b || !c0) return; const cm = p.meta.camara; v.set(cm.px, Number.isFinite(cm.py) ? cm.py : 1.6, cm.pz);
        const q0 = v.clone().project(c0), q1 = c1 ? v.clone().project(c1) : q0, x = q0.x + (q1.x - q0.x) * fr, y = q0.y + (q1.y - q0.y) * fr;
        const ve = q0.z < 1 && Math.abs(x) <= 1.05 && Math.abs(y) <= 1.05;
        b.style.display = ve ? 'flex' : 'none'; if (ve) { const px = lx + (x + 1) / 2 * w, py = ly + (1 - y) / 2 * h; b.dataset.px = px; b.dataset.py = py; b.style.transform = `translate(${px}px, ${py}px) translate(-50%, -100%)`; }
      });
    };
    raf = requestAnimationFrame(paso);
    return () => { vivo = false; cancelAnimationFrame(raf); ro.disconnect(); };
  }, [disponibles, frames, pines, total, volando, dentro]); // eslint-disable-line react-hooks/exhaustive-deps

  // arrastrar para girar
  const ptr = useRef(null);
  const abajo = e => { if (volando || dentro) return; const s = est.current; s.toque = true; s.auto = false; s.vel = 0; ptr.current = { x: e.clientX, t: performance.now(), v: 0 }; e.currentTarget.setPointerCapture?.(e.pointerId); };
  const mueve = e => { const p = ptr.current; if (!p) return; const s = est.current, N = Math.max(total, frames.length, 1), dx = e.clientX - p.x, ahora = performance.now(); s.fp -= dx / Math.max(320, s.W) * N * 0.7; p.v = (-dx / Math.max(320, s.W) * N * 0.7) / Math.max(0.008, (ahora - p.t) / 1000); p.x = e.clientX; p.t = ahora; };
  const arriba = () => { const s = est.current; if (ptr.current) s.vel = Math.max(-18, Math.min(18, ptr.current.v)); ptr.current = null; s.toque = false; };

  const abre = (k) => {
    if (volando) return; const p = pines[k], b = pinesRef.current[k], s = est.current; if (!p) return;
    const px = Number(b?.dataset.px) || s.W / 2, py = Number(b?.dataset.py) || s.H / 2, sc = 2.6;
    setIntro(false); setVolando(true); setZoom({ tx: s.W / 2 - px * sc, ty: s.H / 2 - py * sc, s: sc });
    setTimeout(() => setDentro(p.tipo === '360' ? { tipo: '360', p } : { tipo: 'foto', i: Math.max(0, fotos.findIndex(f => f.id === p.id)) }), 1050);
  };
  const cierra = () => { setDentro(null); setTimeout(() => { setZoom(null); setTimeout(() => setVolando(false), 1400); }, 60); };

  const titulo = plano?.nombre || '';
  if (error) return <div style={{ minHeight: '100vh', background: FONDO, color: '#f4ede3', display: 'grid', placeItems: 'center', padding: 24, textAlign: 'center', fontFamily: 'Montserrat, system-ui, sans-serif' }}>{error}</div>;
  if (!plano) return <div style={{ minHeight: '100vh', background: FONDO, color: 'rgba(244,237,227,.7)', display: 'grid', placeItems: 'center', fontFamily: 'Montserrat, system-ui, sans-serif', fontSize: 12, letterSpacing: '.24em', textTransform: 'uppercase' }}>Cargando…</div>;
  const sinGiro = !disponibles.length;
  return (
    <div style={{ position: 'fixed', inset: 0, background: FONDO, color: '#f4ede3', fontFamily: 'Montserrat, system-ui, sans-serif', overflow: 'hidden', userSelect: 'none', WebkitUserSelect: 'none' }}>
      <style>{'@keyframes pr-latido{from{transform:scale(1);opacity:.9}to{transform:scale(2.4);opacity:0}}@keyframes pr-entra{from{opacity:0}to{opacity:1}}@keyframes pr-sube{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}.pr-pin .pr-et{opacity:0;transform:translateY(4px);transition:opacity .25s,transform .25s}.pr-pin:hover .pr-et,.pr-pin.pr-ver .pr-et{opacity:1;transform:none}'}</style>
      <div ref={cont} onPointerDown={abajo} onPointerMove={mueve} onPointerUp={arriba} onPointerCancel={arriba} style={{ position: 'absolute', inset: 0, touchAction: 'pan-y', cursor: 'grab' }}>
        <div style={{ position: 'absolute', inset: 0, transformOrigin: '0 0', transform: zoom ? `translate(${zoom.tx}px, ${zoom.ty}px) scale(${zoom.s})` : 'none', transition: `transform ${zoom ? 1.5 : 1.3}s ${SUAVE}` }}>
          {sinGiro ? (imagenMaqueta && <img src={imagenMaqueta.url} alt="" draggable={false} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain' }} />) : <>
            <img ref={imgA} alt="" draggable={false} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain' }} />
            <img ref={imgB} alt="" draggable={false} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain', opacity: 0 }} />
          </>}
        </div>
      </div>
      <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', background: 'radial-gradient(ellipse at center, rgba(0,0,0,0) 55%, rgba(8,6,5,.5) 100%)', opacity: volando ? 0 : 1, transition: 'opacity .8s' }} />
      <div style={{ position: 'absolute', left: 16, top: 'calc(env(safe-area-inset-top, 0px) + 14px)', fontSize: 10, letterSpacing: '.28em', textTransform: 'uppercase', color: ORO, fontWeight: 600, opacity: volando ? 0 : 1, transition: 'opacity .6s', pointerEvents: 'none' }}>Ranuse Design</div>
      {!sinGiro && pines.map((p, k) => (
        <button key={p.id} ref={el => { pinesRef.current[k] = el; }} type="button" className={'pr-pin' + (pines.length <= 6 ? ' pr-ver' : '')} onClick={() => abre(k)} onPointerDown={e => e.stopPropagation()} aria-label={'Ver ' + limpiaNombreRender(p.nombre)}
          style={{ position: 'absolute', left: 0, top: 0, display: 'none', background: 'none', border: 0, padding: 0, cursor: 'pointer', flexDirection: 'column', alignItems: 'center', gap: 6, color: '#f4ede3', willChange: 'transform', opacity: volando ? 0 : 1, pointerEvents: volando ? 'none' : 'auto', transition: 'opacity .5s' }}>
          <span className="pr-et" style={{ font: '500 11px Montserrat, system-ui, sans-serif', letterSpacing: '.06em', background: 'rgba(14,11,9,.78)', border: '1px solid rgba(255,240,220,.14)', borderRadius: 999, padding: '5px 11px', whiteSpace: 'nowrap' }}>{limpiaNombreRender(p.nombre)}{p.tipo === '360' ? ' · 360°' : ''}</span>
          <span style={{ position: 'relative', width: 22, height: 22, borderRadius: p.tipo === '360' ? '6px' : '50%', background: 'rgba(14,11,9,.7)', border: '1.5px solid ' + ORO, boxShadow: '0 0 18px rgba(210,173,112,.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', font: '600 10px Montserrat, system-ui, sans-serif', color: ORO }}>
            {k + 1}
            <span style={{ position: 'absolute', inset: -1, borderRadius: p.tipo === '360' ? '6px' : '50%', border: '1.5px solid ' + ORO, animation: 'pr-latido 2.4s ease-out infinite', animationDelay: (k * 0.35) + 's' }} />
          </span>
        </button>
      ))}
      {intro && !volando && <div style={{ position: 'absolute', left: 0, right: 0, bottom: 'calc(env(safe-area-inset-bottom, 0px) + 56px)', textAlign: 'center', padding: '0 24px', animation: 'pr-sube 1.4s ease-out both', pointerEvents: 'none' }}>
        <div style={{ fontFamily: 'Georgia, "Times New Roman", serif', fontSize: 'clamp(26px, 6vw, 46px)', lineHeight: 1.1, textShadow: '0 2px 22px rgba(0,0,0,.8)' }}>{titulo}</div>
        <div style={{ marginTop: 10, fontSize: 11, letterSpacing: '.26em', textTransform: 'uppercase', color: ORO }}>Toca un punto para entrar</div>
      </div>}
      {!intro && !volando && !sinGiro && <div style={{ position: 'absolute', left: '50%', bottom: 'calc(env(safe-area-inset-bottom, 0px) + 16px)', transform: 'translateX(-50%)', fontSize: 11, letterSpacing: '.2em', textTransform: 'uppercase', color: 'rgba(244,237,227,.7)', whiteSpace: 'nowrap', animation: 'pr-sube 1s ease-out both', pointerEvents: 'none' }}>Arrastra para girar · toca un punto{total && hechos < total ? ' · mejorando la imagen…' : ''}</div>}
      {sinGiro && !imagenMaqueta && <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', fontSize: 12, letterSpacing: '.22em', textTransform: 'uppercase', color: 'rgba(244,237,227,.7)', textAlign: 'center', padding: 24 }}>Este presentador se está preparando…</div>}
      {dentro?.tipo === 'foto' && <VisorFoto fotos={fotos} inicio={dentro.i} onCerrar={cierra} cerrarTexto="Volver al plano" cinematico marca={'Ranuse Design · ' + titulo} />}
      {dentro?.tipo === '360' && <VisorPano360 url={dentro.p.url} titulo={limpiaNombreRender(dentro.p.nombre)} marca={'Ranuse Design · ' + titulo} onCerrar={cierra} />}
    </div>
  );
}
