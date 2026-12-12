/* Datos de la EIA: la única lectura de la hoja "[EIA] Fuente de datos" y todos los cálculos de pauta y de gestión.
   Los tres tableros (Resumen, Pauta y Gestión comercial) usan este archivo y solo se ocupan de dibujar.
   EIA.cargar('pauta' | 'sem' | ambos) devuelve una promesa; luego se usan EIA.pauta y EIA.sem. */
const EIA = (() => {
const SHEET_ID = '1J862C3EvVo9XEBGq0nsfPjNRKD5kTqIEu8hZFWt4Aks';
const MESES = ['','ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
const vaciar = o => { if(Array.isArray(o)) o.length = 0; else Object.keys(o).forEach(k => delete o[k]) };

// ── Parsers y formato (compartidos) ──────────────────────────────────────────
function num(v){ const s = String(v ?? '').replace(/[$\s%]/g,''); if(!s) return 0;
  return parseFloat(s.indexOf(',') >= 0 ? s.replace(/\./g,'').replace(',','.') : s.replace(/\./g,'')) || 0 }
function iso(v){ const m = String(v||'').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if(m) return `${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`;
  const i = String(v||'').match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  return i ? `${i[1]}-${i[2].padStart(2,'0')}-${i[3].padStart(2,'0')}` : '' }
function norm(s){ return String(s||'').trim().toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g,'') }
const esc = s => String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const fCOP = n => (n && isFinite(n)) ? '$' + Math.round(n).toLocaleString('es-CO') : '—';
const fN = n => (n && isFinite(n)) ? (Math.abs(n) < 10 && n % 1 ? n.toLocaleString('es-CO',{maximumFractionDigits:1}) : Math.round(n).toLocaleString('es-CO')) : '—';
const fP = n => (n === null || !isFinite(n)) ? '—' : (n*100).toLocaleString('es-CO',{maximumFractionDigits:1}) + '%';
const div = (a,b) => b ? a/b : null;
const fDate = s => { const p = s.split('-'); return `${+p[2]} ${MESES[+p[1]]}` };
function days(a,b){ return Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1 }
function addDays(s,n){ const d = new Date(Date.parse(s) + n*864e5); return d.toISOString().slice(0,10) }
function weekStart(s){ const d = new Date(Date.parse(s)); const w = (d.getUTCDay() + 6) % 7; return addDays(s, -w) }
const todayISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset()*6e4).toISOString().slice(0,10) };
function cls(p){ return p === null ? 't-mute' : p >= .8 ? 't-pos' : p >= .5 ? 't-mid' : 't-neg' }
function bgc(p){ return p >= .8 ? 'bg-pos' : p >= .5 ? 'bg-mid' : 'bg-neg' }
function difCls(d){ return d === null ? 't-mute' : Math.abs(d) <= .1 ? 't-pos' : Math.abs(d) <= .25 ? 't-mid' : 't-neg' }
const util = { SHEET_ID, MESES, num, iso, norm, esc, fCOP, fN, fP, div, fDate, days, addDays, weekStart, todayISO, cls, bgc, difCls };

// ════════════════════════════ PAUTA ════════════════════════════
const pauta = (() => {
const GV = gid => `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:csv&gid=${gid}&_cb=${Date.now()}`;
const GID = { rg: 110278945, mat: 188018772, leads: 383719236, metas: 1793435013,
  // metas mensuales por nivel (MENSUAL, la llena el script del forecast)
  mens: 1757610172 };
// Las metas y presupuestos salen solo de este periodo; las fechas del tablero no cambian con él.
const META_PER = '2027-1';
// Con el botón del periodo encendido la meta es la total del periodo; lo logrado se sigue contando por las fechas elegidas.
const opt = { metaTotal: true };
const NIVELES = ['Pregrado','Posgrado'];
const RAW = [], METAS = [], MENS = [], FUE = [], BRAND = [], BRAND_METAS = [], PERIODOS = {}, NIV_BY_PK = {}, DISP = {};
const CANAL_ORDER = ['Facebook','Google'], CANAL_LBL = {Facebook:'Meta Ads', Google:'Google Ads'};
const BRANDING = 'Branding y eventos';

// ── Homologación de programas ────────────────────────────────────────────────
// La llave ignora tildes, guiones, mayúsculas y espacios. Los alias cubren nombres
// que cambiaron o que la pauta abrevia; el primero de cada fila es el que se muestra.
const pkey = s => norm(s).replace(/[^A-Z0-9 ]/g,' ').replace(/\s+/g,' ').trim();
const PROG_CANON = [
  ['Inteligencia de Negocios y Analítica de Datos', ['Inteligencia de Negocios']],
  ['Especialización en Analítica y Ciencia de Datos', ['Especialización en Big Data e Inteligencia de Negocios']],
  ['Maestría en Analítica y Ciencia de Datos', []],
  ['Maestría en Administración – MBA', ['Maestría en Administración']],
  ['Maestría en Finanzas', ['Maestría en Finanzas – MEF']],
  ['Maestría en Ciudades Inteligentes', ['Maestría en Smart Cities']],
  ['Especialización en Geriatría', ['Especialización Geriatría', 'Geriatría', 'Geriatría en Alianza con el Hospital Pablo Tóbón Uribe']],
  ['Doctorado en Ingeniería', []],
  ['Ciencia de Datos', []],
];
const ALIAS = {};
PROG_CANON.forEach(([c, al]) => [c, ...al].forEach(n => ALIAS[pkey(n)] = c));
function prog(s){ // devuelve la llave del programa y guarda el nombre a mostrar
  const t = String(s||'').trim(), canon = ALIAS[pkey(t)], k = pkey(canon || t);
  const acc = x => (String(x).match(/[^\x00-\x7F]/g)||[]).length;
  if(canon) DISP[k] = canon; else if(!DISP[k] || acc(t) > acc(DISP[k])) DISP[k] = t;
  return k }
const D = k => DISP[k] || k;

// Campañas que no son de un programa: se agrupan y se pueden repartir.
function grupoGeneral(nombre, tipo){
  if(tipo === 'Branding' || tipo === 'Evento' || /branding|evento/i.test(nombre)) return 'Branding y eventos';
  if(/^becas/i.test(nombre)) return 'Becas';
  if(/campa.a general|cierre|remarketing/i.test(nombre)) return 'Campaña general';
  return '' }
const SIN_PROG = 'Sin programa definido';
function grupoPrograma(niv, nombre){
  if(/no estoy seguro/i.test(nombre)) return SIN_PROG;
  if(niv === 'Pregrado') return 'Programas de pregrado';
  if(/^especializaci/i.test(nombre)) return 'Especializaciones';
  if(/^maestr/i.test(nombre)) return 'Maestrías';
  if(/^doctorado/i.test(nombre)) return 'Doctorados';
  return 'Especialidades médicas y otros' }
const GEN_ORDER = [SIN_PROG,'Campaña general','Becas'];
function genKey(gen, nm){ const k = 'GEN|' + gen + '|' + prog(nm); DISP[k] = D(prog(nm)); return k }
function nivelCRM(tipo, diseno, pk){
  if(tipo === 'Pregrado') return 'Pregrado';
  if(/posgrado|maestr|especializ|doctorado|m.dico/i.test(tipo)) return 'Posgrado';
  if(/^pregrado/i.test(diseno)) return 'Pregrado';
  if(/^posgrado/i.test(diseno)) return 'Posgrado';
  return NIV_BY_PK[pk] || '' }
const fuenteDe = s => s === 'Pauta' ? 'Pauta' : s === 'Orgánico' ? 'Orgánico' : 'Otras fuentes';

// ── Carga ────────────────────────────────────────────────────────────────────
const fetchTab = gid => new Promise((ok, ko) => Papa.parse(GV(gid), {download:true, header:false, skipEmptyLines:true, complete: r => ok(r.data), error: ko }));
function cargar(){
  return Promise.all([fetchTab(GID.rg), fetchTab(GID.leads), fetchTab(GID.mat), fetchTab(GID.metas), fetchTab(GID.mens).catch(() => [])])
    .catch(() => { throw new Error('No se pudo leer la hoja de EIA') })
    .then(([rg, leads, mat, metas, mens]) => {
    // MENSUAL: Periodo | Fecha (1.º del mes) | Mes | Nivel | % Mes | Presupuesto | Meta leads | CPL meta. Solo Pregrado y Posgrado (el branding va aparte)
    vaciar(MENS);
    mens.filter(x => !/^periodo$/i.test(String(x[0]).trim())).map(x => ({ mes: iso(x[1]).slice(0,7), niv: String(x[3]||'').trim(), ppto: num(x[5]), lm: num(x[6]) }))
      .filter(m => m.mes && (m.niv === 'Pregrado' || m.niv === 'Posgrado')).forEach(m => MENS.push(m));
    [rg, leads, mat, metas].forEach(d => { if(d.length && /^(date|fecha|id|periodo)$/i.test(String(d[0][0]).trim())) d.shift() });
    build(rg, leads, mat, metas);
  });
}

// Une las cuatro fuentes en filas diarias con el mismo esquema:
// RG (inversión y leads plataforma), CRM leads, CRM matrícula y METAS aparte.
function build(rg, leads, mat, metas){
  [RAW, METAS, FUE, BRAND, BRAND_METAS, PERIODOS, NIV_BY_PK, DISP].forEach(vaciar);
  const row = (o) => RAW.push({ inv:0, lp:0, lc:0, lo:0, sol:0, adm:0, mat:0, matO:0, medio:'', per:'', ...o });
  // RG: Date | Periodo | Campaign | Amount Spent | Registros | Medio | Modalidad | Programa | Tipo
  rg.forEach(x => {
    const d = iso(x[0]), niv = String(x[6]||'').trim(), nm = String(x[7]||'').trim(), tipo = String(x[8]||'').trim();
    if(!d || !NIVELES.includes(niv) || !nm) return;
    const gen = grupoGeneral(nm, tipo), medio = String(x[5]||'').trim() || 'Otro';
    if(gen === BRANDING){ BRAND.push({ d, niv, nm, tipo: tipo === 'Evento' ? 'Evento' : 'Branding', medio, inv: num(x[3]), lp: num(x[4]) }); return }
    const pk = gen ? genKey(gen, nm) : prog(nm);
    if(!gen) NIV_BY_PK[pk] = NIV_BY_PK[pk] || niv;
    row({ src:'rg', d, niv, pk, grp: gen || grupoPrograma(niv, D(pk)), gen: !!gen, medio: String(x[5]||'').trim() || 'Otro',
      inv: num(x[3]), lp: num(x[4]) });
  });
  // METAS: Periodo | Inicio | Fin | Modalidad | Programa | % | Presupuesto | CPL | Leads | % Conv | Matrículas (meta de pauta) | Matrículas meta (institucional, no se usa)
  metas.forEach(x => {
    const ini = iso(x[1]), fin = iso(x[2]), nm = String(x[4]||'').trim(); let niv = String(x[3]||'').trim();
    if(!ini || !fin || !nm) return;
    if(niv === 'Branding') niv = 'Pregrado';
    if(!NIVELES.includes(niv)) return;
    const gen = grupoGeneral(nm, ''), per = String(x[0]||'').trim();
    if(gen === BRANDING){ BRAND_METAS.push({ per, ini, fin, niv, grupo: niv, ppto: num(x[6]) }); return }
    const pk = gen ? genKey(gen, nm) : prog(nm);
    if(!gen) NIV_BY_PK[pk] = NIV_BY_PK[pk] || niv;
    METAS.push({ per, ini, fin, niv, pk, grp: gen || grupoPrograma(niv, D(pk)), gen: !!gen, ppto: num(x[6]), lm: num(x[8]), mm: num(x[10]) });
    PERIODOS[per] = PERIODOS[per] || [ini, fin];
    if(ini < PERIODOS[per][0]) PERIODOS[per][0] = ini; if(fin > PERIODOS[per][1]) PERIODOS[per][1] = fin;
  });
  // CRM leads: Id | Fuente | Hora de creación | Periodo | Programa | Tipo de programa | Diseño
  // El CRM de EIA no trae el medio del lead: sus leads y matrículas quedan sin medio (solo la plataforma lo trae).
  leads.forEach(x => {
    const d = iso(x[2]), fuente = String(x[1]||'').trim(), nm = String(x[4]||'').trim();
    // todas las fuentes van a la comparación pauta vs orgánico y otras fuentes
    const nf = d && nivelCRM(String(x[5]||'').trim(), String(x[6]||'').trim(), nm ? prog(nm) : '');
    if(nf) FUE.push({ d, niv: nf, fu: fuenteDe(fuente), lc: 1, mat: 0 });
    if(!d || !nm || (fuente !== 'Pauta' && fuente !== 'Orgánico')) return;
    const pk = prog(nm), niv = nivelCRM(String(x[5]||'').trim(), String(x[6]||'').trim(), pk);
    if(!niv) return;
    row({ src:'crm', d, niv, pk, grp: grupoPrograma(niv, D(pk)), gen:false, lc: fuente === 'Pauta' ? 1 : 0, lo: fuente === 'Orgánico' ? 1 : 0 });
  });
  // CRM matrícula: Id | Nombre | Hora de creación | Fase | Fuente | Periodo de interés | Programa | Tipo de programa | Diseño
  mat.forEach(x => {
    const d = iso(x[2]), fase = String(x[3]||'').trim(), fuente = String(x[4]||'').trim(), nm = String(x[6]||'').trim();
    if(!d || !nm || fase === 'Descartado' || fase === 'Oportunidad perdida') return;
    const pk = prog(nm), niv = nivelCRM(String(x[7]||'').trim(), String(x[8]||'').trim(), pk);
    if(!niv) return;
    const m = fase === 'Matriculado' ? 1 : 0, a = (m || fase === 'Admitido no matriculado') ? 1 : 0;
    if(m) FUE.push({ d, per: String(x[5]||'').trim(), kind: 'mat', niv, fu: fuenteDe(fuente), lc: 0, mat: 1 });
    row({ src:'mat', d, per: String(x[5]||'').trim(), niv, pk, grp: grupoPrograma(niv, D(pk)), gen:false,
      sol: fuente === 'Pauta' ? 1 : 0, adm: fuente === 'Pauta' ? a : 0, mat: fuente === 'Pauta' ? m : 0, matO: fuente === 'Orgánico' ? m : 0 });
  });
  // el grupo de los programas se fija con el nombre final (ya homologado)
  RAW.forEach(r => { if(!r.gen) r.grp = grupoPrograma(r.niv, D(r.pk)) });
  METAS.forEach(m => { if(!m.gen) m.grp = grupoPrograma(m.niv, D(m.pk)) });
}

// Parte de una meta que entra en el filtro: con un periodo elegido, la meta completa de ese periodo;
// con fechas libres, proporcional a los días del rango que caen dentro de la meta.
function share(m, f){
  if(opt.metaTotal) return m.per === META_PER ? 1 : 0;
  const a = m.ini > f.desde ? m.ini : f.desde, b = m.fin < f.hasta ? m.fin : f.hasta;
  return a > b ? 0 : days(a, b) / days(m.ini, m.fin) }
const enRango = (r, f) => r.d >= f.desde && r.d <= f.hasta;

// ── Cálculo ──────────────────────────────────────────────────────────────────
const Z = () => ({inv:0, invG:0, lp:0, lc:0, lo:0, sol:0, adm:0, mat:0, matO:0, ppto:0, lm:0, mm:0, pm:0, lmm:0});
const NUM = Object.keys(Z());
function add(a, b){ NUM.forEach(k => a[k] += b[k] || 0); return a }
function M(e){ return { ...e, dif: e.lp ? e.lc/e.lp - 1 : null, cplP: div(e.inv, e.lp), cplC: div(e.inv, e.lc), cps: div(e.inv, e.sol), cpa: div(e.inv, e.adm), cpm: div(e.inv, e.mat),
  conv: div(e.mat, e.lc), cumL: div(e.lc, e.lm), cumM: div(e.mat, e.mm), cumI: div(e.inv, e.ppto),
  cumP: div(e.inv, e.pm), cumLm: div(e.lc, e.lmm), cplM: div(e.pm, e.lmm) } }

// Filas del rango + nivel -> entradas por nivel·programa (con reparto y metas), luego filtro de grupo/programa
function entradas(f){
  const E = {}, get = (niv, pk, grp, gen) => { const k = niv + '|' + pk; return E[k] = E[k] || { ...Z(), niv, pk, grp, gen } };
  RAW.forEach(r => { if(!enRango(r, f) || (f.niv && r.niv !== f.niv)) return; add(get(r.niv, r.pk, r.grp, r.gen), r) });
  METAS.forEach(m => {
    if(m.per !== META_PER) return; if(f.niv && m.niv !== f.niv) return;
    const s = share(m, f); if(!s) return;
    const e = get(m.niv, m.pk, m.grp, m.gen);
    e.ppto += m.ppto * s; e.lm += m.lm * s; e.mm += m.mm * s });
  let list = Object.values(E);
  if(f.rep){
    list.filter(g => g.gen).forEach(g => {
      const c = list.filter(e => !e.gen && e.grp !== SIN_PROG && e.niv === g.niv && e.lc > 0); if(!c.length) return;
      const t = c.reduce((a, e) => a + e.lc, 0);
      c.forEach(e => { const s = e.lc / t; e.inv += g.inv * s; e.invG += g.inv * s; e.lp += g.lp * s; e.ppto += g.ppto * s; e.lm += g.lm * s; e.mm += g.mm * s });
      g.repartido = true });
    list = list.filter(e => !e.repartido);
  }
  return list.filter(e => (!f.grp || e.grp === f.grp) && (!f.prog || e.pk === f.prog));
}
// Meta mensual (MENSUAL) que cae entre a y b: cada mes aporta su meta × días del mes dentro del rango / días del mes
function metaMensual(a, b, niv){
  const out = {pm:0, lmm:0};
  MENS.forEach(m => { if(niv && m.niv !== niv) return;
    const ini = m.mes + '-01', fin = addDays(new Date(Date.UTC(+m.mes.slice(0,4), +m.mes.slice(5,7), 1)).toISOString().slice(0,10), -1);
    const x = a > ini ? a : ini, y = b < fin ? b : fin; if(x > y) return;
    const s = days(x, y) / days(ini, fin); out.pm += m.ppto * s; out.lmm += m.lm * s });
  return out }
function filasRango(f){ // filas diarias con todos los filtros (para semana y medio; sin reparto)
  return RAW.filter(r => enRango(r, f) && (!f.niv || r.niv === f.niv) && (!f.grp || r.grp === f.grp) && (!f.prog || r.pk === f.prog)) }
function groupRows(rows, keyFn){ const g = {}; rows.forEach(r => { const k = keyFn(r); g[k] = g[k] || Z(); add(g[k], r) }); return g }

return { META_PER, opt, NIVELES, RAW, METAS, MENS, FUE, BRAND, BRAND_METAS, PERIODOS, NIV_BY_PK, DISP, CANAL_ORDER, CANAL_LBL, BRANDING, SIN_PROG, GEN_ORDER,
  prog, D, cargar, share, enRango, Z, NUM, add, M, entradas, metaMensual, filasRango, groupRows };
})();

// ════════════════════════════ GESTIÓN COMERCIAL ════════════════════════════
const sem = (() => {
const PER_DEF = '2027-1';
const INICIO_LLAMADAS = new Date(2026, 2, 9);
const EQUIPOS = new Set(['Mercadeo Pregrados 1', 'Mercadeo Pregrados 2', 'Posgrados EIA', 'Educación ejecutiva', 'Internacionalización']);
const RES_SI = new Set(['Sí', 'Sí quiero iniciar']);
const RES_SIN = new Set(['', 'No contesta', 'Llamada no efectiva']);
const FASES = ['Formulario', 'Inscrito', 'Admitido no matriculado', 'Matriculado'];
const FASES_FIN = ['Oportunidad perdida', 'Descartado'];
const SITS = ['Directo a admisión', 'Convertido', 'En gestión del equipo', 'Perfilado sin gestión', 'En la IA', 'Sin gestionar', 'Oportunidad futura', 'Descartado'];
const ABIERTOS = ['Sin gestionar', 'Perfilado sin gestión', 'En gestión del equipo', 'En la IA'];
const D = { leads: [], calls: [], adm: [], upd: '' };
const P = { nA: 24, nR: 36, sA: 3, sR: 5 };
const PAR_DEF = { ...P };

const fmt = n => (n == null || isNaN(n)) ? '—' : Math.round(n).toLocaleString('es-CO');
const pct = (a, b) => b ? (100 * a / b) : NaN;
const fp = (a, b) => b ? pct(a, b).toFixed(1).replace('.', ',') + ' %' : '—';
const clean = s => String(s == null ? '' : s).trim();
function pd(s) {
  const m = String(s || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  return m ? new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)) : null;
}
const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
function median(a) { if (!a.length) return NaN; a = a.slice().sort((x, y) => x - y); const k = a.length >> 1; return a.length % 2 ? a[k] : (a[k - 1] + a[k]) / 2; }
function fh(h) { if (isNaN(h)) return '—'; if (h < 1) return Math.round(h * 60) + ' min'; if (h < 48) return h.toFixed(1).replace('.', ',') + ' h'; return (h / 24).toFixed(1).replace('.', ',') + ' días'; }
function count(arr, f) { const m = new Map(); arr.forEach(x => { const k = f(x); m.set(k, (m.get(k) || 0) + 1); }); return m; }
function group(arr, f) { const m = new Map(); arr.forEach(x => { const k = f(x); (m.get(k) || m.set(k, []).get(k)).push(x); }); return m; }
const sorted = m => [...m.entries()].sort((a, b) => b[1] - a[1]);
const semH = h => h < P.nA ? 'v' : h < P.nR ? 'a' : 'r';
const semD = d => d < P.sA ? 'v' : d < P.sR ? 'a' : 'r';
const c3 = s => [0, 1, 2].map(i => s.filter(x => x === 'var'[i]).length);
const nivelDe = d => /^pregrado/i.test(d) ? 'Pregrado' : /^posgrado/i.test(d) ? 'Posgrado' : 'Sin definir';
const lunes = d => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - (x.getDay() + 6) % 7); return x; };
// Día a día si caben; por semana (lunes) si el rango es largo. Devuelve función de clave y si es semanal.
function agrupa(fechas) {
  const sem = new Set(fechas.map(ymd)).size > 60;
  return { sem, key: d => ymd(sem ? lunes(d) : d), lbl: k => k.slice(8) + '/' + +k.slice(5, 7) };
}

/* ---------- carga ---------- */
async function sheet(n, primera, tq) {
  const url = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:csv&headers=1&sheet=${encodeURIComponent(n)}${tq ? '&tq=' + encodeURIComponent(tq) : ''}&_=${Date.now()}`;
  const r = await fetch(url);
  if (!r.ok) throw new Error(n + ': HTTP ' + r.status);
  const d = Papa.parse(await r.text(), { header: false, skipEmptyLines: true }).data;
  // Si la pestaña no existe, Google devuelve la primera hoja: se valida el encabezado.
  if (!d.length || clean(d[0][0]) !== primera) throw new Error('la pestaña ' + n + ' no existe o cambió');
  return d.slice(1);
}
async function cargar() {
  try { const s = JSON.parse(localStorage.getItem('eia-sem') || 'null'); if (s) Object.assign(P, s); } catch (e) {}
  let le, ad, hf, lla, he, log;
  try {
    [le, ad, hf, lla, he, log] = await Promise.all([
      sheet('GES_LEADS', 'ID'), sheet('GES_ADMISIONES', 'ID'), sheet('GES_HIST_FASE', 'ID admisión', 'select A,B,C,D'),
      sheet('GES_LLAMADAS', 'ID registro', 'select B,C,D,E'), sheet('GES_HIST_ESTADO', 'ID posible aspirante', 'select A,B,C,D,E'),
      sheet('CRM_LOG', 'Fecha')]);
  } catch (e) { console.error(e); throw new Error('No se pudieron cargar los datos: ' + e.message); }
  D.leads = le.filter(r => r[0]).map(r => ({
    id: r[0], cre: pd(r[1]), owner: clean(r[2]) || 'Sin responsable', fuente: clean(r[3]) || 'Sin fuente', canal: clean(r[4]) || 'Sin canal', camp: clean(r[5]) || 'Sin campaña',
    per: clean(r[6]) || 'Sin periodo', prog: clean(r[7]) || 'Sin programa', niv: nivelDe(clean(r[9])), estado: clean(r[10]), det: clean(r[11]), motivo: clean(r[12]),
    intentos: +r[13] || 0, res: clean(r[14]), contesta: clean(r[15]), conAsesor: clean(r[16]), conv: clean(r[20]) === 'Sí', tConv: pd(r[21]), idAsp: clean(r[22]), idAdm: clean(r[23])
  })).filter(l => l.cre);
  D.adm = ad.filter(r => r[0]).map(r => ({
    id: r[0], idAsp: clean(r[1]), cre: pd(r[2]), owner: clean(r[3]) || 'Sin responsable', fase: clean(r[4]), fuente: clean(r[8]) || 'Sin fuente',
    per: clean(r[9]) || 'Sin periodo', prog: clean(r[10]) || 'Sin programa', niv: nivelDe(clean(r[12])) })).filter(a => a.cre);
  D.calls = lla.map(r => ({ reg: clean(r[0]), ia: clean(r[1]) === 'IA', t: pd(r[2]), dur: +r[3] || 0 })).filter(c => c.t);
  preparar(he.map(r => ({ lead: clean(r[0]), est: clean(r[1]), to: clean(r[2]), t: pd(r[3]), por: clean(r[4]) })).filter(h => h.t),
    hf.map(r => ({ adm: clean(r[0]), fase: clean(r[1]), to: clean(r[2]), t: pd(r[3]) })).filter(h => h.t));
  const ok = log.filter(r => /^GES_LEADS/.test(r[1]) && /^OK/.test(r[4]));
  D.upd = ok.length ? ok[ok.length - 1][0] : '';
}

function preparar(he, hf) {
  const asp2lead = new Map(); D.leads.forEach(l => { if (l.idAsp) asp2lead.set(l.idAsp, l.id); });
  const leadIds = new Set(D.leads.map(l => l.id));
  const callsBy = new Map();
  D.calls.forEach(c => { const id = leadIds.has(c.reg) ? c.reg : asp2lead.get(c.reg); c.lead = id; if (id && c.ia) (callsBy.get(id) || callsBy.set(id, []).get(id)).push(c); });
  const hBy = group(he.filter(h => h.lead), h => h.lead);
  const fBy = group(hf.filter(h => h.adm), h => h.adm);
  const now = new Date();
  D.adm.forEach(a => {
    a.i = FASES.indexOf(a.fase);
    const hs = (fBy.get(a.id) || []).filter(h => h.fase === a.fase).sort((x, y) => x.t - y.t);
    a.tFase = hs.length ? hs[hs.length - 1].t : a.cre;
    a.dias = (now - a.tFase) / 864e5;
    a.abierta = a.i >= 0 && a.i < 3;
  });
  const admBy = new Map(D.adm.map(a => [a.id, a]));
  const admAsp = group(D.adm.filter(a => a.idAsp), a => a.idAsp);
  const porDeal = new Map(D.leads.filter(l => l.idAdm).map(l => [l.idAdm, l])), porAsp = group(D.leads.filter(l => l.idAsp), l => l.idAsp);
  D.adm.forEach(a => { const c = porAsp.get(a.idAsp) || []; a.lead = porDeal.get(a.id) || c.find(l => l.per === a.per) || c[0] || null; });
  const usadas = new Set();
  D.leads.forEach(l => { l.adm = l.idAdm && admBy.get(l.idAdm) || null; if (l.adm) usadas.add(l.adm.id); });
  D.leads.forEach(l => {
    if (l.adm || !l.idAsp) return;
    const op = (admAsp.get(l.idAsp) || []).filter(a => a.per === l.per && !usadas.has(a.id)).sort((x, y) => y.i - x.i);
    if (op.length) { l.adm = op[0]; usadas.add(op[0].id); }
  });
  D.leads.forEach(l => {
    const cs = (callsBy.get(l.id) || []).sort((a, b) => a.t - b.t), hs = (hBy.get(l.id) || []).sort((a, b) => a.t - b.t);
    l.calls = cs; l.hs = hs;
    l.primera = cs.length ? cs[0].t : null;
    l.llamado = l.intentos > 0 || cs.length > 0;
    l.directo = l.conv && !l.llamado && l.tConv && (l.tConv - l.cre) < 36e5;
    l.contesto = l.contesta === 'Sí' || !RES_SIN.has(l.res);
    l.interesado = RES_SI.has(l.res) || l.conAsesor === 'Sí' || l.det === 'Perfilado IA';
    const ult = hs.length ? hs[hs.length - 1] : null;
    // Quedar en "Por gestionar" es crear el registro, no gestionarlo
    const ultEq = hs.filter(h => EQUIPOS.has(h.por) && h.est !== 'Por gestionar').pop();
    l.gestEquipo = !!ultEq;
    const tPerf = cs.length ? cs[cs.length - 1].t : (ult ? ult.t : l.cre);
    let s;
    if (l.directo) s = 'Directo a admisión';
    else if (l.conv || l.estado === 'Convertir') s = 'Convertido';
    else if (l.estado === 'Descartado') s = 'Descartado';
    else if (l.estado === 'Oportunidad futura') s = 'Oportunidad futura';
    else if (l.estado === 'Por gestionar' || !l.estado) s = 'Sin gestionar';
    else if (l.det === 'Perfilado IA') s = ultEq && ultEq.t > tPerf ? 'En gestión del equipo' : 'Perfilado sin gestión';
    else if (l.estado === 'Activo' || /^Se (asesora|le envía)/.test(l.det) || (ult && EQUIPOS.has(ult.por))) s = 'En gestión del equipo';
    else s = 'En la IA';
    l.sit = s;
    l.h = (now - (s === 'Perfilado sin gestión' ? tPerf : l.cre)) / 36e5;
    l.d = (now - (ult ? ult.t : l.cre)) / 864e5;
  });
}
// Filtro común de posibles aspirantes y admisiones. f: { desde, hasta (aaaa-mm-dd o ''), per, niv, fuente, prog, own }
function filtra(arr, f, todasFuentes) {
  const a = f.desde ? new Date(f.desde + 'T00:00:00') : null, b = f.hasta ? new Date(f.hasta + 'T23:59:59') : null;
  const fu = todasFuentes ? '' : f.fuente;
  return arr.filter(x => (!f.per || x.per === f.per) && (!f.niv || x.niv === f.niv) && (!fu || x.fuente === fu) && (!f.prog || x.prog === f.prog) && (!f.own || x.owner === f.own) && (!a || x.cre >= a) && (!b || x.cre <= b));
}
return { PER_DEF, INICIO_LLAMADAS, EQUIPOS, RES_SI, RES_SIN, FASES, FASES_FIN, SITS, ABIERTOS, D, P, PAR_DEF, fmt, pct, fp, clean, pd, ymd, median, fh, count, group, sorted,
  semH, semD, c3, nivelDe, lunes, agrupa, cargar, filtra };
})();

// Carga las partes pedidas: EIA.cargar('pauta'), EIA.cargar('sem') o EIA.cargar('pauta', 'sem')
function cargar(...partes){ return Promise.all(partes.map(p => (p === 'pauta' ? pauta : sem).cargar())) }
return { util, pauta, sem, cargar };
})();
