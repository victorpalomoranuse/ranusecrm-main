import test from 'node:test'; import assert from 'node:assert/strict';
import { limpiaDeco } from './deco-limpio.js';
import { PIEZAS_RANUSE, decoInicial } from '../../src/components/piezasRanuse3d.js';
import { FRASE_RANUSE } from '../../src/components/fraseRanuse.js';
test('cada pieza Estilo Ranuse vuelve del guardado igual que se colocó', () => { for (const k of Object.keys(PIEZAS_RANUSE)) assert.deepEqual(limpiaDeco(decoInicial(k)), decoInicial(k), k); });
test('los topes de cada ajuste también se conservan', () => { for (const [k, P] of Object.entries(PIEZAS_RANUSE)) for (const q of P.op) if (q.min !== undefined) for (const v of [q.min, q.max]) { const d = { ...decoInicial(k), [q.k]: v }; assert.equal(limpiaDeco(d)[q.k], v, k + '.' + q.k); } });
test('la frase conserva sus letras', () => { const d = { ...decoInicial('frase_dos'), fuente: 'Anton-Regular', lineas: FRASE_RANUSE }; assert.deepEqual(limpiaDeco(d), d); });
test('la hiedra guarda su densidad y su luz como antes', () => assert.deepEqual(limpiaDeco({ kind: 'jardinera_hiedra', dens: 1.8, luz: 'off', color2: '#3f7d3a' }), { kind: 'jardinera_hiedra', luz: 'off', dens: 1.8, color2: '#3f7d3a' }));
test('lo que no vale se descarta', () => { const d = limpiaDeco(JSON.parse('{"kind":"<b>","__proto__":{"x":1},"a b":1,"txt":{"x":1},"n":null,"formas":[{"pts":[[1,2]]}],"lineas":[[]]}')); assert.deepEqual(d, { kind: 'planta' }); assert.equal(limpiaDeco({ txt: 'x'.repeat(500) }).txt.length, 120); assert.deepEqual(limpiaDeco(null), { kind: 'planta' }); });
