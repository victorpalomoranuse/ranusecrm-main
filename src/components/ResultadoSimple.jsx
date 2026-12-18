import { useEffect, useState } from 'react';
import { Wallet } from 'lucide-react';
import api from '../services/api';

// Cuenta de resultados en 6 líneas: de lo que entra a lo que te queda antes de impuestos.
const eur = n => (Math.round(Number(n) || 0)).toLocaleString('es-ES') + ' €';
const tenue = { fontSize: 11.5, color: 'rgba(255,255,255,0.5)' };

export function ResultadoSimple() {
  const [año, setAño] = useState(new Date().getFullYear());
  const [r, setR] = useState(null);
  useEffect(() => { api.get('/finanzas/resultado', { params: { año } }).then(x => setR(x.data)).catch(() => setR(null)); }, [año]);
  if (!r) return null;
  const pct = r.ingresos > 0 ? Math.round((r.ebitda / r.ingresos) * 100) : 0;
  const fila = (txt, v, { resta, fuerte, color, nota } = {}) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10, padding: fuerte ? '9px 0' : '5px 0', borderTop: fuerte ? '1px solid rgba(255,255,255,0.18)' : '1px solid rgba(255,255,255,0.05)', fontSize: fuerte ? 15 : 13, fontWeight: fuerte ? 700 : 400 }}>
      <span>{resta ? '− ' : ''}{txt}{nota && <span style={{ ...tenue, marginLeft: 8 }}>{nota}</span>}</span>
      <span style={{ color: color || (resta ? 'rgba(255,255,255,0.7)' : '#fff') }}>{eur(v)}</span>
    </div>
  );
  return (
    <div className="fz-chart-card" style={{ marginBottom: '1.5rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <p className="fz-chart-title" style={{ margin: 0 }}><Wallet size={15} /> Lo que me queda antes de impuestos</p>
        <input type="number" className="ap-select" style={{ width: 90 }} value={año} onChange={e => setAño(parseInt(e.target.value) || new Date().getFullYear())} />
      </div>
      <div style={{ margin: '10px 0 14px' }}>
        <strong style={{ fontSize: 30, color: r.ebitda >= 0 ? '#22c55e' : '#ef4444' }}>{eur(r.ebitda)}</strong>
        <span style={{ ...tenue, marginLeft: 10 }}>EBITDA {año} · {pct} % de lo que ingresas</span>
      </div>
      {fila('Ingresos', r.ingresos)}
      {fila('Costes directos (materiales)', r.costes, { resta: true })}
      {fila('Margen bruto', r.margenBruto, { fuerte: true })}
      {fila('Equipo (comisiones y nóminas)', r.equipo, { resta: true })}
      {fila('Fijos (autónomo, gestoría, software, alquiler)', r.fijos, { resta: true })}
      {fila('Marketing y ads', r.ads, { resta: true })}
      {fila('Otros gastos', r.otros, { resta: true, nota: 'viajes y gastos sin clasificar' })}
      {fila('EBITDA: lo que me queda antes de impuestos', r.ebitda, { fuerte: true, color: r.ebitda >= 0 ? '#22c55e' : '#ef4444' })}
      {r.impuestos > 0 && fila('Impuesto sobre el beneficio (IRPF, pagos a cuenta)', r.impuestos, { resta: true })}
      {r.impuestos > 0 && fila('Neto', r.neto, { fuerte: true })}
      {r.nHacienda > 0 && <p style={{ ...tenue, marginTop: 10 }}>Fuera del cálculo: {eur(r.hacienda)} de IVA y retenciones pagados a Hacienda ({r.nHacienda} pagos). Como apuntas los importes sin IVA, no es gasto tuyo.</p>}
      {r.nTraspasos > 0 && <p style={{ ...tenue, marginTop: 10 }}>Fuera del cálculo: {r.nTraspasos} movimientos entre cuentas (liquidaciones de tarjeta, retiradas de cajero, transferencias a ti, cripto) por {eur(Math.abs(r.traspasos))}.</p>}
    </div>
  );
}
