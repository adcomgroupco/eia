/* Tablero de pauta de EIA: filtros y render. La lectura y los cálculos están en datos-eia.js; la capa visual, en assets/ds. */

const { MESES, fCOP, fN, fP, div, fDate, days, addDays, weekStart, norm, esc, todayISO, cls, bgc, difCls } = EIA.util;
const { META_PER, opt, NIVELES, RAW, METAS, MENS, FUE, BRAND, BRAND_METAS, PERIODOS, CANAL_ORDER, CANAL_LBL, GEN_ORDER, SIN_PROG, D, Z, add, M, share, enRango, entradas, metaMensual, filasRango, groupRows } = EIA.pauta;
let SORT = {col: 'inv', dir: -1}, OPEN = {}, CHART = null, CHART_INV = null, CHART_MAT = null, QUICK = '', EVO = 'mes';

const fail = msg => { document.getElementById('ld-msg').textContent = msg };
EIA.cargar('pauta').then(() => { prepare(); document.getElementById('loading').style.display = 'none' }).catch(e => fail(e.message));
function prepare(){
  const t = new Date().toLocaleString('es-CO', {day:'numeric', month:'short', hour:'2-digit', minute:'2-digit'});
  document.getElementById('last-upd').textContent = 'Datos cargados: ' + t;
  document.getElementById('last-upd-side').textContent = t;
  const q = [['sem','Esta semana'],['semAnt','Semana pasada'],['mes','Este mes']];
  document.getElementById('quick').innerHTML = q.map(([k,l]) => `<button class="qbtn" data-q="${k}" onclick="setQuick('${k}')">${l}</button>`).join('')
    + `<span class="f-sep"></span><button class="qbtn" data-mt onclick="toggleMetaTotal()" title="Meta total del periodo ${META_PER}; las fechas no cambian">Meta ${META_PER}</button>`;
  // desde el Resumen llegan las fechas, el nivel y el tipo de meta por la URL
  const qs = new URLSearchParams(location.search);
  if(qs.get('desde') && qs.get('hasta')){ document.getElementById('f-desde').value = qs.get('desde'); document.getElementById('f-hasta').value = qs.get('hasta'); QUICK = '';
    if(qs.get('nivel')) document.getElementById('f-nivel').value = qs.get('nivel'); if(qs.get('meta') === 'rango') opt.metaTotal = false }
  // con fechas libres (QUICK vacío) se respetan las que ya estén puestas
  if(!QUICK && document.getElementById('f-desde').value && document.getElementById('f-hasta').value){ cascade(); render() }
  else setQuick(QUICK || 'mes');
}

// ── Filtros ──────────────────────────────────────────────────────────────────
function fill(id, opts, sel, labelFn){ const el = document.getElementById(id), first = el.options[0].outerHTML;
  el.innerHTML = first + opts.map(o => `<option value="${esc(o)}"${o===sel?' selected':''}>${esc(labelFn ? labelFn(o) : o)}</option>`).join('');
  if(sel && !opts.includes(sel)) el.value = '' }
function setQuick(k){
  const hoy = todayISO(); let a, b = hoy;
  if(k === 'sem'){ a = weekStart(hoy) }
  else if(k === 'semAnt'){ a = addDays(weekStart(hoy), -7); b = addDays(a, 6) }
  else if(k === 'mes'){ a = hoy.slice(0,8) + '01' }
  else { const p = PERIODOS[k.slice(1)]; a = p[0]; b = p[1] < hoy ? p[1] : hoy }
  document.getElementById('f-desde').value = a; document.getElementById('f-hasta').value = b;
  QUICK = k; cascade(); render() }
function toggleMetaTotal(){ opt.metaTotal = !opt.metaTotal; render() }
function onDate(){ QUICK = ''; cascade(); render() }
function onSel(){ cascade(); render() }
function F(){ const g = id => document.getElementById(id).value;
  return { desde: g('f-desde'), hasta: g('f-hasta'), niv: g('f-nivel'), grp: g('f-grupo'), prog: g('f-programa'),
    per: '', rep: document.getElementById('f-repartir').checked } }
function cascade(){
  const f = F(), base = RAW.filter(r => enRango(r, f) && (!f.niv || r.niv === f.niv));
  const gs = [...new Set(base.map(r => r.grp))].sort((a, b) => (GEN_ORDER.indexOf(a) - GEN_ORDER.indexOf(b)) || a.localeCompare(b));
  fill('f-grupo', gs, f.grp);
  const b2 = base.filter(r => !f.grp || r.grp === f.grp);
  fill('f-programa', [...new Set(b2.map(r => r.pk))].sort((x, y) => D(x).localeCompare(D(y))), f.prog, D);
}
function resetFilters(){ ['f-nivel','f-grupo','f-programa'].forEach(id => document.getElementById(id).value = '');
  document.getElementById('f-repartir').checked = true; document.getElementById('q').value = ''; QUICK = 'mes'; prepare() }

// ── Render ───────────────────────────────────────────────────────────────────
let ENT = [];
function render(){
  const f = F(); if(!f.desde || !f.hasta) return;
  document.querySelectorAll('.qbtn[data-q]').forEach(b => b.classList.toggle('on', b.dataset.q === QUICK));
  document.querySelectorAll('.qbtn[data-mt]').forEach(b => b.classList.toggle('on', opt.metaTotal));
  ENT = entradas(f);
  const T = M(ENT.reduce((a, e) => add(a, e), Z()));
  document.getElementById('rango-note').textContent = `${fDate(f.desde)} – ${fDate(f.hasta)} ${f.hasta.slice(0,4)} · ${days(f.desde, f.hasta)} días`;
  const gen = RAW.filter(r => r.gen && enRango(r, f) && (!f.niv || r.niv === f.niv)).reduce((a, r) => a + r.inv, 0);
  document.getElementById('gen-note').textContent = gen ? `Campaña general y becas: ${fCOP(gen)}, ${f.rep ? 'repartidos entre programas según leads CRM' : 'en sus propios grupos'}` : '';
  const B = renderBrand(f, (r, f) => r.d >= f.desde && r.d <= f.hasta && (!f.niv || r.niv === f.niv), r => r.niv);
  renderKPIs(T, B); renderFunnel(T); renderFuentes(f, (r, f) => (r.d >= f.desde && r.d <= f.hasta) && (!f.niv || r.niv === f.niv)); renderNivel(); renderMedio(f); renderSemana(f); renderDetalle();
}

function bar(p, lbl){ if(p === null) return '';
  return `<div class="kpi-bwrap"><div class="kpi-brow"><span>${lbl}</span><span class="${cls(p)}">${fP(p)}</span></div><div class="kpi-bar"><div class="kpi-bfill ${bgc(p)}" style="width:${Math.min(p*100,100)}%"></div></div></div>` }
function renderKPIs(T, B){
  const cplMeta = div(T.ppto, T.lm);
  const hero = (l, v, sub, extra) => `<div class="stat"><div class="stat-l">${l}</div><div class="stat-n">${v}</div>${sub ? `<div class="stat-s">${sub}</div>` : ''}${extra || ''}</div>`;
  const st = (l, v, sub) => `<div class="stat"><div class="stat-l">${l}</div><div class="stat-n">${v}</div>${sub ? `<div class="stat-s">${sub}</div>` : ''}</div>`;
  document.getElementById('kpi-grid').innerHTML =
    '<div class="stats-hero">' + [
      hero('Inversión total', fCOP(T.inv + B.inv), `conversión ${fCOP(T.inv)} · branding y eventos ${fCOP(B.inv)}`, bar(div(T.inv + B.inv, T.ppto + B.ppto), (opt.metaTotal ? 'Ejecución vs presupuesto del periodo ' : 'Ejecución vs presupuesto proporcional al rango ') + fCOP(T.ppto + B.ppto))),
      hero('Leads CRM pauta', fN(T.lc), `<span class="${difCls(T.dif)}">${T.dif === null ? '' : (T.dif > 0 ? '+' : '') + fP(T.dif) + ' vs plataforma'}</span>`, bar(T.cumL, 'Meta ' + fN(T.lm))),
      hero('Matrículas', '<span class="ad-fill">' + fN(T.mat) + '</span>', fP(T.conv) + ' de los leads CRM', bar(T.cumM, 'Meta ' + fN(T.mm))),
    ].join('') + '</div>' +
    '<div class="stats-row">' + [
      st('Leads plataforma', fN(T.lp), 'CPL plataforma ' + fCOP(T.cplP)),
      st('CPL CRM', fCOP(T.cplC), cplMeta ? 'CPL meta ' + fCOP(cplMeta) : ''),
      st('Admitidos', fN(T.adm), fN(T.sol) + ' solicitudes de pauta'),
      st('Costo por matrícula', fCOP(T.cpm), T.mm ? 'meta ' + fCOP(div(T.ppto, T.mm)) : ''),
      st('Leads orgánicos', fN(T.lo), `${fN(T.matO)} matrículas orgánicas · conversión ${fP(div(T.matO, T.lo))}`),
      st('Costo por matrícula total', fCOP(div(T.inv + B.inv, T.mat)), 'incluye branding y eventos'),
      st(opt.metaTotal ? 'Meta de matrículas del periodo' : 'Meta de matrículas del rango', fN(T.mm), opt.metaTotal ? 'meta completa del periodo' : 'proporcional a los días elegidos'),
    ].join('') + '</div>';
}
function renderFunnel(T){
  // costo por etapa = inversión del rango / volumen de la etapa; se colorea contra el costo meta cuando existe
  const cplMeta = div(T.ppto, T.lm), cpmMeta = div(T.ppto, T.mm);
  const steps = [['Leads plataforma', T.lp, '', null], ['Leads CRM', T.lc, T.lp ? fP(div(T.lc, T.lp)) + ' de plataforma' : '', cplMeta],
    ['Solicitudes', T.sol, fP(div(T.sol, T.lc)) + ' de leads CRM', null], ['Admitidos', T.adm, fP(div(T.adm, T.sol)) + ' de solicitudes', null],
    ['Matrículas', T.mat, fP(div(T.mat, T.adm)) + ' de admitidos', cpmMeta]];
  const mx = Math.max(...steps.map(s => s[1]), 1);
  const costo = (v, meta) => { const c = div(T.inv, v); if(c === null) return '<span class="t-mute">—</span>';
    const k = meta ? (c <= meta ? 't-pos' : c <= meta * 1.25 ? 't-mid' : 't-neg') : '';
    return `<b class="${k}">${fCOP(c)}</b>${meta ? `<span class="t-mute">meta ${fCOP(meta)}</span>` : ''}` };
  document.getElementById('funnel').innerHTML =
    '<div class="f-row f-head"><div></div><div></div><div class="f-val"><span>Volumen</span><span>Tasa vs etapa anterior</span></div><div class="f-cost"><span>Costo por etapa</span></div></div>' +
    steps.map(([l, v, c, meta], i) => `<div class="f-row"><div class="f-lbl">${l}</div>
    <div class="f-track"><div class="f-fill${i === steps.length - 1 ? ' dark' : ''}" style="width:${Math.max(v/mx*100, .4)}%"></div></div>
    <div class="f-val"><b>${fN(v)}</b><span class="t-mute">${c}</span></div><div class="f-cost">${costo(v, meta)}</div></div>`).join('');
}
// Por nivel: una fila por nivel con lo principal; el chip abre una fila con el detalle del embudo y otras fuentes
const COLS_NIV = [['inv','Inversión','cop'],['cumI','Ejec. ppto','cum'],['lc','Leads CRM','n',1],['cplC','CPL CRM','cop'],['cumL','Cumpl. leads','cum'],
  ['sol','Solicitudes','n',1],['mat','Matrículas','n'],['cpm','Costo / mat.','cop'],['cumM','Cumpl. mat.','cum']];
let OPEN_NIV = {};
function togNiv(n){ OPEN_NIV[n] = !OPEN_NIV[n]; renderNivel() }
function renderNivel(){
  const tags = {'Pregrado':'tag-pre','Posgrado':'tag-pos'};
  const v = (l, x, c) => `<span>${l} <i class="${c||''}">${x}</i></span>`;
  const grp = (t, items) => `<div class="nv-det-grp"><b>${t}</b>${items.join('')}</div>`;
  const fila = (niv, e) => {
    const tag = tags[niv], open = !!OPEN_NIV[niv], n = FU_NIV[niv], cv = k => fP(div(n[k].mat, n[k].lc));
    let h = `<tr${tag ? '' : ' class="tr-total"'}><td>${tag ? `<span class="nv-chip${open ? ' open' : ''}" onclick="togNiv('${niv}')"><span class="car">▶</span><span class="nivel-tag ${tag}" style="margin:0">${niv}</span></span>` : 'Total'}</td>` +
      COLS_NIV.map(c => cell(e, c)).join('') + '</tr>';
    if(tag && open) h += `<tr class="nv-det"><td colspan="${COLS_NIV.length + 1}"><div class="nv-det-grid">` +
      grp('Plataforma', [v('Leads', fN(e.lp)), v('CPL', fCOP(e.cplP)), v('CRM vs plat.', e.dif === null ? '—' : (e.dif > 0 ? '+' : '') + fP(e.dif), difCls(e.dif))]) +
      grp('Embudo', [v('Costo / solicitud', fCOP(e.cps)), v('Admitidos', fN(e.adm)), v('Costo / adm.', fCOP(e.cpa)),
        v('Lead → solicitud', fP(div(e.sol, e.lc))), v('Solicitud → mat.', fP(div(e.mat, e.sol))), v('Lead → mat.', fP(e.conv))]) +
      grp('Metas', [v('Meta ppto', fCOP(e.ppto)), v('Meta leads', fN(e.lm)), v('Meta mat.', fN(e.mm))]) +
      (n ? grp('Orgánico', [v('Leads', fN(n['Orgánico'].lc)), v('Mat.', fN(n['Orgánico'].mat)), v('Conv.', cv('Orgánico'))]) +
           grp('Otras fuentes', [v('Leads', fN(n['Otras fuentes'].lc)), v('Mat.', fN(n['Otras fuentes'].mat)), v('Conv.', cv('Otras fuentes'))]) : '') +
      '</div></td></tr>';
    return h };
  const tot = niv => M(ENT.filter(x => x.niv === niv).reduce((a, x) => add(a, x), Z()));
  const pre = tot('Pregrado'), pos = tot('Posgrado'), T = M(add(add(Z(), pre), pos));
  document.getElementById('nivel-head').innerHTML = head('Nivel', COLS_NIV, false);
  document.getElementById('nivel-body').innerHTML = fila('Pregrado', pre) + fila('Posgrado', pos) + fila('Total', T);
}
const COLS_BASE = [['inv','Inversión','cop'],['lp','Leads plat.','n'],['lc','Leads CRM','n'],['dif','CRM vs plat.','dif'],['cplP','CPL plat.','cop'],['cplC','CPL CRM','cop'],
  ['adm','Admitidos','n'],['mat','Matrículas','n'],['cpm','Costo / mat.','cop'],['conv','Lead → mat.','pct']];
const COLS_MES = [['pm','Ppto meta','cop',1],['cumP','Ejec. ppto','cum'],['lmm','Meta leads','n'],['cumLm','Cumpl. leads','cum'],['cplM','CPL meta','cop']];
const COLS_META = [['lm','Meta leads','n',1],['cumL','Cumpl. leads','cum'],['mm','Meta mat.','n'],['cumM','Cumpl. mat.','cum'],['ppto','Presupuesto','cop',1],['cumI','Ejecución','cum']];
function cell(e, [k, , t, grp]){ const v = e[k], g = grp ? ' grp' : '';
  if(t === 'cop') return `<td class="r${g}">${fCOP(v)}</td>`;
  if(t === 'n') return `<td class="r${g}">${fN(v)}</td>`;
  if(t === 'pct') return `<td class="r${g}">${fP(v)}</td>`;
  if(t === 'dif') return `<td class="r${g} ${difCls(v)}">${v === null ? '—' : (v > 0 ? '+' : '') + fP(v)}</td>`;
  if(t === 'cum') return `<td class="r${g} ${cls(v)}">${fP(v)}</td>` }
function head(first, cols, sortable){ return '<tr><th>' + first + '</th>' + cols.map(c => {
  const act = SORT.col === c[0]; return `<th class="r${c[3] ? ' grp' : ''}${sortable ? ' sortable' : ''}${sortable && act ? ' sort-act' : ''}"${sortable ? ` onclick="sortBy('${c[0]}')"` : ''}>${c[1]}${sortable && act ? (SORT.dir > 0 ? ' ↑' : ' ↓') : ''}</th>` }).join('') + '</tr>' }

let MEDIO_VISTA = 'niv';
function setMedioVista(k){ MEDIO_VISTA = k; document.querySelectorAll('[data-mv]').forEach(b => b.classList.toggle('on', b.dataset.mv === k)); renderMedio(F()) }
function renderMedio(f){
  const rows = filasRango(f).filter(r => r.src === 'rg');
  const order = ['Facebook','Google'], lbl = {Facebook:'Meta (Facebook e Instagram)', Google:'Google Ads'};
  const agr = rs => { const x = {inv:0, lp:0, dias:new Set()}; rs.forEach(r => { x.inv += r.inv; x.lp += r.lp; if(r.inv) x.dias.add(r.d) }); return x };
  const tot = agr(rows), porNivel = MEDIO_VISTA === 'niv';
  document.getElementById('medio-head').innerHTML = `<tr><th>${porNivel ? 'Nivel / medio' : 'Medio'}</th><th class="r">Inversión</th><th class="r">% de la inversión</th><th class="r">Leads plat.</th><th class="r">CPL plat.</th><th class="r">Días con inversión</th></tr>`;
  const tr = (cl, n, x) => `<tr${cl ? ` class="${cl}"` : ''}><td>${n}</td><td class="r">${fCOP(x.inv)}</td><td class="r">${fP(div(x.inv, tot.inv))}</td><td class="r">${fN(x.lp)}</td><td class="r">${fCOP(div(x.inv, x.lp))}</td><td class="r">${fN(x.dias.size)}</td></tr>`;
  const medios = (rs, cl) => [...new Set(rs.map(r => r.medio))].sort((a, b) => (order.indexOf(a) + 1 || 9) - (order.indexOf(b) + 1 || 9))
    .map(k => ({k, x: agr(rs.filter(r => r.medio === k))})).filter(({x}) => x.inv || x.lp).map(({k, x}) => tr(cl, lbl[k] || esc(k), x)).join('');
  let h = '';
  if(porNivel){
    // cada nivel con su subtotal y debajo sus medios
    NIVELES.forEach(n => { const rs = rows.filter(r => r.niv === n); if(rs.length) h += tr('lv1', esc(n), agr(rs)) + medios(rs, 'lv3') });
  } else h = medios(rows, '');
  document.getElementById('medio-body').innerHTML = h + tr('tr-total', 'Total', tot);
}
function setEvo(k){ EVO = k; document.querySelectorAll('[data-ev]').forEach(b => b.classList.toggle('on', b.dataset.ev === k)); renderSemana(F()) }
function renderSemana(f){
  // la evolución usa siempre fecha de creación (también para matrículas)
  const fr = { ...f, per: '' }, mes = EVO === 'mes', rows = filasRango(fr), g = groupRows(rows, r => mes ? r.d.slice(0,7) : weekStart(r.d)), ks = Object.keys(g).sort();
  // metas mensuales: solo por nivel; con filtro de grupo o programa no aplican
  const conMeta = !f.grp && !f.prog;
  if(conMeta) ks.forEach(k => {
    let a = mes ? k + '-01' : k, b = mes ? addDays(new Date(Date.UTC(+k.slice(0,4), +k.slice(5,7), 1)).toISOString().slice(0,10), -1) : addDays(k, 6);
    if(!(mes && opt.metaTotal)) { if(f.desde > a) a = f.desde; if(f.hasta < b) b = f.hasta }
    Object.assign(g[k], metaMensual(a, b, f.niv)) });
  const lab = k => mes ? MESES[+k.slice(5,7)].replace(/^./, c => c.toUpperCase()) + ' ' + k.slice(0,4) : `${fDate(k)} – ${fDate(addDays(k, 6))}`;
  const cols = COLS_BASE.concat(COLS_MES);
  document.getElementById('sem-head').innerHTML = head(mes ? 'Mes' : 'Semana', cols, false);
  const T = M(ks.reduce((a, k) => add(a, g[k]), Z()));
  document.getElementById('sem-body').innerHTML = ks.slice().reverse().map(k => '<tr><td>' + lab(k) + '</td>' + cols.map(c => cell(M(g[k]), c)).join('') + '</tr>').join('') +
    '<tr class="tr-total"><td>Total</td>' + cols.map(c => cell(T, c)).join('') + '</tr>';
  const C = ADC.c, labels = ks.map(k => mes ? lab(k) : fDate(k));
  const base = { responsive:true, maintainAspectRatio:false, interaction:{mode:'index', intersect:false},
    scales:{ x:{grid:{display:false}, ticks:{maxRotation:0, autoSkip:true}}, y:{beginAtZero:true, border:{display:false}, ticks:{maxTicksLimit:5}} } };
  const pr = ks.length < 4 ? 4 : 0;
  if(CHART_INV) CHART_INV.destroy(); if(CHART) CHART.destroy(); if(CHART_MAT) CHART_MAT.destroy();
  CHART_INV = new Chart(document.getElementById('chart-inv'), { type:'bar', data:{ labels, datasets:[ { label:'Inversión', data: ks.map(k => Math.round(g[k].inv)), backgroundColor:C.sec, maxBarThickness:28 } ] },
    options:{ ...base, plugins:{ legend:{display:false}, tooltip:{callbacks:{label: c => 'Inversión: ' + fCOP(c.raw)}} },
      scales:{ ...base.scales, y:{...base.scales.y, ticks:{maxTicksLimit:5, callback: v => '$' + (v/1e6).toLocaleString('es-CO') + 'M'}} } } });
  CHART = new Chart(document.getElementById('chart-sem'), { type:'line', data:{ labels, datasets:[
    { label:'Leads plataforma', data: ks.map(k => g[k].lp), borderColor:C.otro, backgroundColor:C.otro, tension:.25, pointRadius:pr },
    { label:'Leads CRM', data: ks.map(k => g[k].lc), borderColor:C.sumi, backgroundColor:C.sumi, tension:.25, pointRadius:pr } ] },
    options:{ ...base, plugins:{ legend:{position:'bottom'}, tooltip:{callbacks:{label: c => c.dataset.label + ': ' + fN(c.raw)}} } } });
  CHART_MAT = new Chart(document.getElementById('chart-mat'), { type:'line', data:{ labels, datasets:[
    { label:'Matrículas', data: ks.map(k => g[k].mat), borderColor:C.tiktok, backgroundColor:C.tiktok, borderDash:[5,3], tension:.25, pointRadius:pr } ] },
    options:{ ...base, plugins:{ legend:{position:'bottom'}, tooltip:{callbacks:{label: c => c.dataset.label + ': ' + fN(c.raw)}} } } });
}

function sortBy(col){ SORT.dir = SORT.col === col ? -SORT.dir : -1; SORT.col = col; renderDetalle() }
function sorter(a, b){ const x = a.m[SORT.col], y = b.m[SORT.col];
  if(x === null && y === null) return 0; if(x === null) return 1; if(y === null) return -1; return SORT.dir * (x - y) }
function renderDetalle(){
  const cols = COLS_BASE.filter(c => c[0] !== 'dif' && c[0] !== 'cplP');
  cols.splice(cols.findIndex(c => c[0] === 'cpm'), 0, ['cps','Costo / solic.','cop'], ['cpa','Costo / adm.','cop']);
  cols.splice(3, 0, ['lo','Leads org.','n']);
  cols.push(...COLS_META);
  const q = norm(document.getElementById('q').value);
  document.getElementById('det-head').innerHTML = head('Nivel / grupo / programa', cols, true);
  const ents = ENT.filter(e => !q || norm(D(e.pk) + ' ' + e.grp + ' ' + e.niv).includes(q));
  const tree = {};
  ents.forEach(e => { const c = tree[e.niv] = tree[e.niv] || {t: Z(), grps: {}}; add(c.t, e);
    const g = c.grps[e.grp] = c.grps[e.grp] || {t: Z(), progs: []}; add(g.t, e); g.progs.push(e) });
  const nvTag = n => n === 'Pregrado' ? '<span class="nv nv-pre">PRE</span>' : '<span class="nv nv-pos">POS</span>';
  let h = '';
  NIVELES.filter(n => tree[n]).map(k => ({k, v: tree[k], m: M(tree[k].t)})).forEach(({k, v, m}) => {
    const cid = 'n_' + k, oc = q ? true : !!OPEN[cid];
    h += `<tr class="lv1" onclick="tog('${cid}')"><td><span class="tog${oc ? ' open' : ''}" id="t-${cid}">▶</span>${esc(k)}${nvTag(k)}</td>` + cols.map(c => cell(m, c)).join('') + '</tr>';
    // grupos de programas ordenados por la columna elegida; los generales siempre al final
    Object.entries(v.grps).map(([gk, gv]) => ({gk, gv, m: M(gv.t)})).sort((a, b) => (GEN_ORDER.indexOf(a.gk) - GEN_ORDER.indexOf(b.gk)) || sorter(a, b)).forEach(({gk, gv, m}) => {
      const gid = cid + '__' + gk.replace(/\W/g, '_'), og = q ? true : !!OPEN[gid];
      h += `<tr class="lv2${oc ? '' : ' hidden'}" data-p="${cid}" onclick="tog('${gid}')"><td><span class="tog${og ? ' open' : ''}" id="t-${gid}">▶</span>${esc(gk)}<span class="t-mute" style="font-weight:400;margin-left:6px">${gv.progs.length}</span></td>` + cols.map(c => cell(m, c)).join('') + '</tr>';
      gv.progs.map(e => ({e, m: M(e)})).sort(sorter).forEach(({e, m}) => {
        const tag = (!e.gen && !e.inv && e.lc) ? '<span class="nv nv-gen">sin pauta</span>' : '';
        h += `<tr class="lv3${oc && og ? '' : ' hidden'}" data-p="${gid}" data-c="${cid}"><td>${esc(D(e.pk))}${tag}</td>` + cols.map(c => cell(m, c)).join('') + '</tr>' }) }) });
  const T = M(ents.reduce((a, e) => add(a, e), Z()));
  h += '<tr class="tr-total"><td>Total</td>' + cols.map(c => cell(T, c)).join('') + '</tr>';
  document.getElementById('det-body').innerHTML = h;
}
// ── Branding y eventos (sección aparte: fuera de los costos del embudo y de la tabla de programas) ──
function renderBrand(f, enR, grupoDe){
  const rows = BRAND.filter(r => r.inv && enR(r, f)), metas = BRAND_METAS.filter(m => m.per === META_PER && (!f.niv || !m.niv || m.niv === f.niv) && (!f.mod || !m.mod || m.mod === f.mod));
  const medios = CANAL_ORDER.filter(c => rows.some(r => r.medio === c && r.inv));
  const conLp = rows.some(r => r.lp), G = {};
  rows.forEach(r => { const g = G[grupoDe(r)] = G[grupoDe(r)] || {inv:0, lp:0, ppto:0, items:{}};
    const it = g.items[r.nm] = g.items[r.nm] || {inv:0, lp:0, tipo:r.tipo, med:{}, dias:new Set()};
    g.inv += r.inv; it.inv += r.inv; g.lp += r.lp || 0; it.lp += r.lp || 0; it.med[r.medio] = (it.med[r.medio] || 0) + r.inv; if(r.inv) it.dias.add(r.d) });
  metas.forEach(m => { const s = share(m, f); if(!s) return;
    const g = G[m.grupo] = G[m.grupo] || {inv:0, lp:0, ppto:0, items:{}}; g.ppto += m.ppto * s });
  const tot = Object.values(G).reduce((a, g) => (a.inv += g.inv, a.lp += g.lp, a.ppto += g.ppto, a), {inv:0, lp:0, ppto:0});
  const lpTd = x => conLp ? `<td class="r">${fN(x.lp)}</td><td class="r">${fCOP(div(x.inv, x.lp))}</td>` : '';
  document.getElementById('brand-head').innerHTML = '<tr><th>Campaña</th><th class="r">Inversión</th>' + medios.map(m => `<th class="r">${CANAL_LBL[m] || m}</th>`).join('') +
    (conLp ? '<th class="r">Leads plat.</th><th class="r">CPL plat.</th>' : '') + '<th class="r">% de branding y eventos</th><th class="r">Días con inversión</th><th class="r grp">Presupuesto</th><th class="r">Ejecución</th></tr>';
  const pc = v => `<td class="r ${cls(v)}">${fP(v)}</td>`;
  let h = '';
  Object.entries(G).sort((a, b) => b[1].inv - a[1].inv).forEach(([gk, g]) => {
    const ej = div(g.inv, g.ppto);
    h += `<tr class="lv1"><td>${esc(gk)}</td><td class="r">${fCOP(g.inv)}</td>` + medios.map(m => `<td class="r">${fCOP(Object.values(g.items).reduce((a, it) => a + (it.med[m] || 0), 0))}</td>`).join('') +
      lpTd(g) + `<td class="r">${fP(div(g.inv, tot.inv))}</td><td class="r"></td><td class="r grp">${fCOP(g.ppto)}</td>${pc(ej)}</tr>`;
    Object.entries(g.items).sort((a, b) => b[1].inv - a[1].inv).forEach(([nm, it]) => {
      h += `<tr class="lv3"><td>${esc(nm)}<span class="nv ${it.tipo === 'Evento' ? 'nv-eve' : 'nv-bra'}">${esc(it.tipo)}</span></td><td class="r">${fCOP(it.inv)}</td>` + medios.map(m => `<td class="r">${fCOP(it.med[m])}</td>`).join('') +
        lpTd(it) + `<td class="r">${fP(div(it.inv, tot.inv))}</td><td class="r">${fN(it.dias.size)}</td><td class="r grp"></td><td class="r"></td></tr>` }) });
  h += `<tr class="tr-total"><td>Total</td><td class="r">${fCOP(tot.inv)}</td>` + medios.map(m => `<td class="r">${fCOP(rows.filter(r => r.medio === m).reduce((a, r) => a + r.inv, 0))}</td>`).join('') +
    lpTd(tot) + `<td class="r">${tot.inv ? '100%' : '—'}</td><td class="r"></td><td class="r grp">${fCOP(tot.ppto)}</td>${pc(div(tot.inv, tot.ppto))}</tr>`;
  document.getElementById('brand-body').innerHTML = Object.keys(G).length ? h : '<tr><td colspan="12" class="t-mute" style="padding:16px;text-align:center">Sin inversión en branding ni eventos en el rango</td></tr>';
  return tot;
}
// ── Pauta vs orgánico y otras fuentes (CRM de todas las fuentes) ─────────────
const FUENTES = ['Pauta', 'Orgánico', 'Otras fuentes'];
const FU_COLOR = {'Pauta':ADC.c.sumi, 'Orgánico':ADC.c.organico, 'Otras fuentes':ADC.c.borde};
const FU_TAG = {'Pauta':'tag-pau', 'Orgánico':'tag-org', 'Otras fuentes':'tag-otr'};
let CHART_FU = null, CHART_FU2 = null, FU_NIV = {};
function renderFuentes(f, enR){
  const rows = FUE.filter(r => enR(r, f)), Zf = () => ({lc:0, mat:0});
  const T = {}, MES = {}; FU_NIV = {};
  FUENTES.forEach(k => T[k] = Zf());
  rows.forEach(r => { const m = r.d.slice(0,7); MES[m] = MES[m] || Object.fromEntries(FUENTES.map(k => [k, Zf()]));
    [T[r.fu], MES[m][r.fu]].forEach(x => { x.lc += r.lc; x.mat += r.mat });
    const n = FU_NIV[r.niv] = FU_NIV[r.niv] || Object.fromEntries(FUENTES.map(k => [k, Zf()])); n[r.fu].lc += r.lc; n[r.fu].mat += r.mat });
  const tl = FUENTES.reduce((a, k) => a + T[k].lc, 0), tm = FUENTES.reduce((a, k) => a + T[k].mat, 0);
  const it = (l, v, c) => `<div><div class="nm-label">${l}</div><div class="nm-value ${c||''}">${v}</div></div>`;
  document.getElementById('fuente-cards').innerHTML = FUENTES.map(k => `<div class="card nivel-card"><span class="nivel-tag ${FU_TAG[k]}">${k}</span><div class="nm-grid">
    ${it('Leads CRM', fN(T[k].lc))}${it('% de los leads', fP(div(T[k].lc, tl)))}${it('Matrículas', fN(T[k].mat))}${it('% de las matrículas', fP(div(T[k].mat, tm)))}
    ${it('Conversión', fP(div(T[k].mat, T[k].lc)))}</div></div>`).join('');
  const ks = Object.keys(MES).sort(), MESES_C = ks.map(k => MESES[+k.slice(5,7)].replace(/^./, c => c.toUpperCase()) + ' ' + k.slice(0,4));
  document.getElementById('fu-head').innerHTML = '<tr><th>Mes</th>' + FUENTES.map(k => `<th class="r grp">Leads ${k.toLowerCase()}</th><th class="r">Matrículas</th><th class="r">Conversión</th>`).join('') + '<th class="r grp">% leads de pauta</th></tr>';
  const tr = (lab, x, tot) => `<tr${tot ? ' class="tr-total"' : ''}><td>${lab}</td>` + FUENTES.map(k => `<td class="r grp">${fN(x[k].lc)}</td><td class="r">${fN(x[k].mat)}</td><td class="r">${fP(div(x[k].mat, x[k].lc))}</td>`).join('') +
    `<td class="r grp">${fP(div(x['Pauta'].lc, FUENTES.reduce((a, k) => a + x[k].lc, 0)))}</td></tr>`;
  document.getElementById('fu-body').innerHTML = ks.slice().reverse().map((k, i) => tr(MESES_C[ks.length - 1 - i], MES[k])).join('') + tr('Total', T, true);
  const base = { responsive:true, maintainAspectRatio:false, interaction:{mode:'index', intersect:false}, plugins:{ legend:{position:'bottom'} } };
  if(CHART_FU) CHART_FU.destroy(); if(CHART_FU2) CHART_FU2.destroy();
  CHART_FU = new Chart(document.getElementById('chart-fu'), { type:'bar', data:{ labels: MESES_C, datasets: FUENTES.map(k => ({ label: k, data: ks.map(m => MES[m][k].lc), backgroundColor: FU_COLOR[k], stack:'leads', maxBarThickness:36 })) },
    options:{ ...base, plugins:{ ...base.plugins, tooltip:{callbacks:{label: c => c.dataset.label + ': ' + fN(c.raw)}} },
      scales:{ x:{stacked:true, grid:{display:false}, ticks:{maxRotation:0, autoSkip:true}}, y:{stacked:true, beginAtZero:true, border:{display:false}, ticks:{maxTicksLimit:5}} } } });
  CHART_FU2 = new Chart(document.getElementById('chart-fu2'), { type:'line', data:{ labels: MESES_C, datasets: FUENTES.map(k => ({ label: k, data: ks.map(m => MES[m][k].lc ? MES[m][k].mat / MES[m][k].lc * 100 : null), borderColor: FU_COLOR[k], backgroundColor: FU_COLOR[k], borderWidth:2, tension:.25, spanGaps:true })) },
    options:{ ...base, plugins:{ ...base.plugins, tooltip:{callbacks:{label: c => c.dataset.label + ': ' + (c.raw === null ? '—' : c.raw.toLocaleString('es-CO', {maximumFractionDigits:1}) + '%')}} },
      scales:{ x:{grid:{display:false}, ticks:{maxRotation:0, autoSkip:true}}, y:{beginAtZero:true, border:{display:false}, ticks:{maxTicksLimit:5, callback: v => v + '%'}} } } });
}
// fila extra de las tarjetas por nivel
function tog(id){
  OPEN[id] = !OPEN[id]; const ic = document.getElementById('t-' + id); if(ic) ic.classList.toggle('open', OPEN[id]);
  document.querySelectorAll(`tr[data-p="${id}"]`).forEach(tr => {
    tr.classList.toggle('hidden', !OPEN[id]);
    if(tr.classList.contains('lv2')){ const sub = tr.querySelector('.tog').id.slice(2);
      document.querySelectorAll(`tr[data-p="${sub}"]`).forEach(x => x.classList.toggle('hidden', !(OPEN[id] && OPEN[sub]))) } });
}
function expandAll(on){ document.querySelectorAll('#det-body .tog').forEach(t => OPEN[t.id.slice(2)] = on); renderDetalle() }

