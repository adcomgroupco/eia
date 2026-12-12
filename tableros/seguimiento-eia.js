/* Gestión comercial de la EIA: filtros y render. La lectura y los cálculos están en datos-eia.js; la capa visual, en assets/ds. */
const SEM = EIA.sem;
const { PER_DEF, INICIO_LLAMADAS, EQUIPOS, FASES, SITS, ABIERTOS, D, P, fmt, pct, fp, pd, ymd, median, fh, count, group, sorted, semH, semD, c3, lunes, agrupa } = SEM;
const { esc } = EIA.util;
const AC = ADC.c;
// Series: azul = Meta, verde = estado correcto, naranja = atención (el sistema no trae un naranja de serie)
const C = { azul: AC.meta, naranja: '#d9742b', verde: AC.ok, gris: AC.otro, grisO: AC.sec };
const COL_FASE = { 'Formulario': AC.organico, 'Inscrito': AC.meta, 'Admitido no matriculado': '#2f9e5f', 'Matriculado': AC.ok };
const COL_SIT = { 'Directo a admisión': ADC.alpha(AC.meta, .5), 'Convertido': AC.ok, 'En gestión del equipo': '#2f9e5f', 'Perfilado sin gestión': C.naranja, 'En la IA': AC.meta,
  'Sin gestionar': ADC.alpha(C.naranja, .45), 'Oportunidad futura': AC.organico, 'Descartado': AC.otro };
const colorDe = mapa => k => { for (const [re, c] of mapa) if (re.test(k)) return c; return C.azul; };
const COLOR_PRIMERA = colorDe([[/15 min|15 a 60/, C.verde], [/Más de 24/, C.naranja], [/Sin llamada/, C.gris]]);
const COLOR_RES = colorDe([[/^Sí/, C.verde], [/No contesta|no efectiva/i, C.naranja], [/Sin resultado/, C.gris]]);
let FL = [], FA = [];
const charts = {};
const $ = id => document.getElementById(id);
const fail = msg => { $('ld-msg').textContent = msg };
EIA.cargar('sem').then(() => { initUI(); $('loading').style.display = 'none' }).catch(e => fail(e.message));

/* ---------- filtros ---------- */
function initUI() {
  const fill = (id, vals) => { const s = $(id); vals.forEach(v => { const o = document.createElement('option'); o.value = o.textContent = v; s.appendChild(o); }); };
  const todo = D.leads.concat(D.adm);
  fill('f-per', [...count(todo, l => l.per).keys()].sort());
  fill('f-fue', sorted(count(todo, l => l.fuente)).map(e => e[0]));
  fill('f-prog', [...new Set(todo.map(l => l.prog))].sort((a, b) => a.localeCompare(b, 'es')));
  fill('f-own', [...new Set(todo.map(l => l.owner))].sort());
  const q = $('quick');
  [['7 días', 7], ['30 días', 30], ['Todo', 0]].forEach(([t, d]) => { const b = document.createElement('button'); b.className = 'qbtn'; b.textContent = t; b.onclick = () => quick(d, b); q.appendChild(b); });
  ['nA', 'nR', 'sA', 'sR'].forEach(k => $('p-' + k).value = P[k]);
  $('last-upd').textContent = 'Datos del CRM al ' + (D.upd || '—');
  $('last-upd-side').textContent = D.upd || '—';
  const sin = D.calls.filter(c => c.ia && !c.reg), sep = new Date(2026, 8, 1), ia = D.calls.filter(c => c.ia);
  $('nota-llam').innerHTML = `<b>Llamadas sin registro:</b> ${fmt(sin.length)} de ${fmt(ia.length)} llamadas de la IA no están asociadas a nadie en el CRM; desde el 1-sep-2026 son ${fmt(sin.filter(c => c.t >= sep).length)} de ${fmt(ia.filter(c => c.t >= sep).length)}. No entran a las cifras de la sección IA.`;
  $('f-per').value = PER_DEF;
  // desde el Resumen llegan las fechas y el nivel por la URL
  const qs = new URLSearchParams(location.search);
  if (qs.get('desde') && qs.get('hasta')) {
    $('f-desde').value = qs.get('desde'); $('f-hasta').value = qs.get('hasta');
    if (qs.get('nivel')) $('f-niv').value = qs.get('nivel');
    render();
  } else quick(0, q.lastChild);
}
function quick(d, btn) {
  document.querySelectorAll('#quick .qbtn').forEach(b => b.classList.toggle('on', b === btn));
  const h = new Date();
  $('f-desde').value = d ? ymd(new Date(h.getFullYear(), h.getMonth(), h.getDate() - d + 1)) : '';
  $('f-hasta').value = d ? ymd(h) : '';
  render();
}
function onDate() { document.querySelectorAll('#quick .qbtn').forEach(b => b.classList.remove('on')); render(); }
function resetFilters() { ['f-niv', 'f-fue', 'f-prog', 'f-own'].forEach(id => $(id).value = ''); $('f-per').value = PER_DEF; quick(0, $('quick').lastChild); }
function onPar() {
  ['nA', 'nR', 'sA', 'sR'].forEach(k => { const v = +$('p-' + k).value; if (v > 0) P[k] = v; });
  if (P.nR <= P.nA) P.nR = P.nA + 1; if (P.sR <= P.sA) P.sR = P.sA + 1;
  ['nA', 'nR', 'sA', 'sR'].forEach(k => $('p-' + k).value = P[k]);
  try { localStorage.setItem('eia-sem', JSON.stringify(P)); } catch (e) {}
  render();
}
const fv = () => ({ desde: $('f-desde').value, hasta: $('f-hasta').value, per: $('f-per').value, niv: $('f-niv').value, fuente: $('f-fue').value, prog: $('f-prog').value, own: $('f-own').value });
const filtra = (arr, todasFuentes) => SEM.filtra(arr, fv(), todasFuentes);

/* ---------- componentes ---------- */
function kpi(label, value, sub, cls) { return `<div class="card kpi-card ${cls || ''}"><div class="kpi-label">${label}</div><div class="kpi-value">${value}</div>${sub ? `<div class="kpi-sub">${sub}</div>` : ''}</div>`; }
function barList(id, entries, opts) {
  opts = opts || {};
  const tot = opts.total || entries.reduce((s, e) => s + e[1], 0), max = Math.max(1, ...entries.map(e => e[1]));
  $(id).innerHTML = !entries.length ? '<div class="bl-empty">Sin datos en el filtro</div>' : entries.map(([k, n]) => `<div class="bl-row" title="${esc(k)}: ${fmt(n)} (${fp(n, tot)})"><div class="bl-lbl">${esc(k)}</div>
    <div class="bl-track"><div class="bl-fill" style="width:${(100 * n / max).toFixed(1)}%;background:${typeof opts.color === 'function' ? opts.color(k) : (opts.color || C.azul)}"></div></div>
    <div class="bl-n"><b>${fmt(n)}</b><span>${fp(n, tot)}</span></div></div>`).join('');
}
function stack(v, a, r) {
  const t = v + a + r; if (!t) return '<span class="t-mute">—</span>';
  return `<span class="stack" title="Verde ${v} · Amarillo ${a} · Rojo ${r}"><i class="v" style="width:${100 * v / t}%"></i><i class="a" style="width:${100 * a / t}%"></i><i class="r" style="width:${100 * r / t}%"></i></span>
    <span class="sem-n"><span class="c-v">${fmt(v)}</span> · <span class="c-a">${fmt(a)}</span> · <span class="c-r">${fmt(r)}</span></span>`;
}
const sem3 = c => `<span class="c-v">${fmt(c[0])}</span> · <span class="c-a">${fmt(c[1])}</span> · <span class="c-r">${fmt(c[2])}</span>`;
function chart(id, cfg) { if (charts[id]) charts[id].destroy(); charts[id] = new Chart($(id), cfg); }
function barCfg(labels, sets) {
  return { type: 'bar', data: { labels, datasets: sets.map(s => Object.assign({ borderRadius: 3, borderSkipped: 'start', borderColor: AC.papel, borderWidth: { top: 1 }, maxBarThickness: 28 }, s)) },
    options: { maintainAspectRatio: false, animation: false, interaction: { mode: 'index', intersect: false },
      plugins: { legend: { position: 'bottom' },
        tooltip: { callbacks: { label: c => ' ' + c.dataset.label + ': ' + fmt(c.parsed.y) } } },
      scales: { x: { stacked: true, grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true } },
        y: { stacked: true, beginAtZero: true, border: { display: false }, ticks: { maxTicksLimit: 5, precision: 0 } } } } };
}
/* ---------- render ---------- */
function render() {
  FL = filtra(D.leads); FA = filtra(D.adm);
  ['nA', 'sA'].forEach(k => $('lbl-' + k).textContent = P[k]);
  $('rango-note').textContent = ($('f-per').value ? 'periodo de interés ' + $('f-per').value : 'todos los periodos') + ' · ' + fmt(FL.length) + ' posibles aspirantes y ' + fmt(FA.length) + ' admisiones';
  const L = FL, n = L.length, G = L.filter(l => !l.directo);
  const ll = G.filter(l => l.llamado), inter = G.filter(l => l.interesado), AP = FA.filter(a => a.i >= 0);
  const sg = L.filter(l => l.sit === 'Sin gestionar'), ps = L.filter(l => l.sit === 'Perfilado sin gestión'), eq = L.filter(l => l.sit === 'En gestión del equipo');
  const cSg = c3(sg.map(l => semH(l.h))), cPs = c3(ps.map(l => semH(l.h))), cEq = c3(eq.map(l => semD(l.d)));
  const llegaron = i => AP.filter(a => a.i >= i).length;
  const ban = $('banner'); ban.classList.toggle('on', cPs[2] > 0);
  ban.innerHTML = `<b>${fmt(cPs[2])} perfilados por la IA llevan ${P.nR} h o más sin gestión del equipo.</b> Ver la sección 2.`;
  $('kpi-grid').innerHTML =
    kpi('Posibles aspirantes', fmt(n), fmt(n - G.length) + ' entraron directo a admisión') +
    kpi('Llamados por la IA', fmt(ll.length), fp(ll.length, G.length) + ' de los que no entraron directo') +
    kpi('Interesados según la IA', fmt(inter.length), fp(inter.length, ll.length) + ' de los llamados') +
    kpi('Perfilados sin gestión', fmt(ps.length), sem3(cPs), cPs[2] ? 'k-r' : '') +
    kpi('En gestión del equipo', fmt(eq.length), sem3(cEq), cEq[2] ? 'k-r' : '') +
    kpi('Matriculados', fmt(FA.filter(a => a.i === 3).length), 'de ' + fmt(FA.length) + ' admisiones');
  const pasos = [['Posibles aspirantes', n, 'llegan al CRM'], ['Llamados por la IA', ll.length, 'al menos un intento'], ['Contestaron', ll.filter(l => l.contesto).length, 'a la IA'],
    ['Interesados', inter.length, 'según la IA'], ['Gestionados por el equipo', G.filter(l => l.gestEquipo).length, 'cambio de estado del equipo'],
    ['Con admisión', AP.length, 'admisiones del filtro'], ['Inscritos', llegaron(1), 'o más adelante'], ['Admitidos', llegaron(2), 'o más adelante'], ['Matriculados', llegaron(3), '']];
  $('embudo').innerHTML = `<div class="sf-row fun-row sf-head"><div>Paso</div><div>Registros</div><div class="sf-r">% de posibles aspirantes</div><div></div></div>` +
    pasos.map((p, i) => { const w = n ? 100 * p[1] / n : 0; return `<div class="sf-row fun-row"><div class="sf-lbl">${p[0]}<small>${p[2]}</small></div>
      <div class="sf-bar"><div class="f-track"><div class="f-fill ${i >= 5 ? 'dark' : ''}" style="width:${w.toFixed(1)}%"></div></div><span class="${w > 12 ? 'on-dark' : ''}" style="${w <= 12 ? 'left:calc(' + w.toFixed(1) + '% + 8px)' : ''}"><b>${fmt(p[1])}</b></span></div>
      <div class="sf-r">${fp(p[1], n)}</div><div></div></div>`; }).join('');
  renderIA(G, ll, inter);
  // sección 2
  const ab = L.filter(l => ['Sin gestionar', 'Perfilado sin gestión', 'En gestión del equipo', 'En la IA'].includes(l.sit));
  $('kpi-pos').innerHTML =
    kpi('Abiertos', fmt(ab.length), fmt(L.filter(l => l.sit === 'En la IA').length) + ' siguen en la IA · ' + fmt(L.filter(l => l.sit === 'Descartado').length) + ' descartados') +
    kpi('Sin gestionar', fmt(sg.length), sem3(cSg) + ' · horas desde el ingreso', cSg[2] ? 'k-r' : '') +
    kpi('Perfilados sin gestión', fmt(ps.length), sem3(cPs) + ' · horas desde la IA', cPs[2] ? 'k-r' : '') +
    kpi('En gestión del equipo', fmt(eq.length), sem3(cEq) + ' · días sin cambio', cEq[2] ? 'k-r' : '');
  renderSem();
  const ag = agrupa(L.map(l => l.cre)), por = group(L, l => ag.key(l.cre)), ks = [...por.keys()].sort();
  $('n-agr2').textContent = ag.sem ? 'por semana' : 'por día';
  chart('ch-ent', barCfg(ks.map(ag.lbl), SITS.map(s => ({ label: s, backgroundColor: COL_SIT[s], data: ks.map(k => por.get(k).filter(l => l.sit === s).length) }))));
  const desde = lunes(new Date()); desde.setDate(desde.getDate() - 49);
  const hs = L.flatMap(l => l.hs).filter(h => EQUIPOS.has(h.por) && h.est !== 'Por gestionar' && h.t >= desde);
  const sems = Array.from({ length: 8 }, (_, i) => { const d = new Date(desde); d.setDate(d.getDate() + 7 * i); return ymd(d); });
  const COL_EQ = { 'Mercadeo Pregrados 1': C.azul, 'Mercadeo Pregrados 2': C.verde, 'Posgrados EIA': C.naranja };
  chart('ch-ges', barCfg(sems.map(ag.lbl), [...EQUIPOS].filter(e => hs.some(h => h.por === e)).map(e => ({ label: e, backgroundColor: COL_EQ[e] || C.gris, data: sems.map(k => hs.filter(h => h.por === e && ymd(lunes(h.t)) === k).length) }))));
  renderFuentes();
  renderAdm();
  renderCon();
}

function renderIA(G, ll, inter) {
  const calls = G.flatMap(l => l.calls);
  const c0 = calls.filter(c => !c.dur).length, c30 = calls.filter(c => c.dur >= 30).length;
  const conLl = G.filter(l => l.calls.length);
  const base = G.filter(l => l.cre >= INICIO_LLAMADAS), conP = base.filter(l => l.primera);
  const tiempos = conP.map(l => Math.max(0, (l.primera - l.cre) / 36e5));
  $('kpi-ia').innerHTML =
    kpi('Llamadas de la IA', fmt(calls.length), 'a ' + fmt(conLl.length) + ' posibles aspirantes') +
    kpi('Llamadas por registro', conLl.length ? (calls.length / conLl.length).toFixed(1).replace('.', ',') : '—', 'promedio entre los llamados') +
    kpi('Contestadas', fp(calls.length - c0, calls.length), fmt(calls.length - c0) + ' de más de 0 s') +
    kpi('Con conversación', fp(c30, calls.length), fmt(c30) + ' de 30 s o más') +
    kpi('Primera llamada', fh(median(tiempos)), 'mediana · ' + fp(tiempos.filter(h => h < 1).length, tiempos.length) + ' en menos de 1 h') +
    kpi('Sin ninguna llamada', fmt(G.length - ll.length), fp(G.length - ll.length, G.length) + ' de los que no entraron directo');
  const z = () => ({ s: 0, c: 0, v: 0 }), suma = (o, c) => { if (!c.dur) o.s++; else if (c.dur < 30) o.c++; else o.v++; };
  const sets = os => [{ label: 'Sin respuesta (0 s)', data: os.map(o => o.s), backgroundColor: C.naranja }, { label: 'Corta (1–29 s)', data: os.map(o => o.c), backgroundColor: C.azul }, { label: 'Conversación (30 s o más)', data: os.map(o => o.v), backgroundColor: C.verde }];
  const ag = agrupa(calls.map(c => c.t)), dias = new Map();
  $('n-agr').textContent = ag.sem ? 'por semana' : 'por día';
  calls.forEach(c => { const k = ag.key(c.t); suma(dias.get(k) || dias.set(k, z()).get(k), c); });
  const ks = [...dias.keys()].sort();
  chart('ch-dia', barCfg(ks.map(ag.lbl), sets(ks.map(k => dias.get(k)))));
  const hrs = Array.from({ length: 24 }, z); calls.forEach(c => suma(hrs[c.t.getHours()], c));
  const hk = [...hrs.keys()].filter(i => hrs[i].s + hrs[i].c + hrs[i].v);
  const cfg = barCfg(hk.map(i => i + 'h'), sets(hk.map(i => hrs[i])));
  cfg.options.plugins.tooltip.callbacks.footer = it => { const o = hrs[hk[it[0].dataIndex]]; return 'Con conversación: ' + fp(o.v, o.s + o.c + o.v); };
  chart('ch-hora', cfg);
  const ent = [['Menos de 15 min', 0, .25], ['15 a 60 min', .25, 1], ['1 a 6 h', 1, 6], ['6 a 24 h', 6, 24], ['Más de 24 h', 24, 1e9]].map(([k, a, b]) => [k, tiempos.filter(h => h >= a && h < b).length]);
  ent.push(['Sin llamada registrada', base.length - conP.length]);
  $('n-primera').textContent = fmt(base.length) + ' registros';
  barList('bl-primera', ent, { total: base.length, color: COLOR_PRIMERA });
  barList('bl-res', sorted(count(ll, l => l.res || 'Sin resultado')), { color: COLOR_RES });
  barList('bl-int', [...count(G, l => l.intentos ? (l.intentos >= 5 ? '5 o más' : l.intentos + (l.intentos === 1 ? ' intento' : ' intentos')) : 'Sin intentos').entries()].sort((a, b) => a[0].localeCompare(b[0])));
  $('n-inter').textContent = fmt(inter.length) + ' registros';
  const mi = count(inter, l => l.sit);
  barList('bl-inter', SITS.filter(s => mi.has(s)).map(s => [s, mi.get(s)]), { color: k => COL_SIT[k] });
  barList('bl-motivo', sorted(count(G.filter(l => l.estado === 'Descartado' && !l.conv), l => l.motivo || 'Sin motivo')), { color: C.naranja });
}

// Participación por fuente: ignora el filtro de fuente (no los demás)
const COL_FUE = { 'Pauta': AC.sumi, 'Orgánico': AC.organico, 'EVENTO9MAYO': C.naranja, 'N/A': AC.otro, 'Sin fuente': AC.piedra };
const colFue = k => COL_FUE[k] || C.grisO;
function torta(id, entries) {
  const tot = entries.reduce((x, e) => x + e[1], 0);
  chart(id, { type: 'doughnut', data: { labels: entries.map(e => `${e[0]}: ${fmt(e[1])} (${fp(e[1], tot)})`),
      datasets: [{ data: entries.map(e => e[1]), backgroundColor: entries.map(e => colFue(e[0])), borderColor: AC.papel, borderWidth: 2 }] },
    options: { maintainAspectRatio: false, animation: false, cutout: '58%', plugins: { legend: { position: 'right' },
      tooltip: { callbacks: { label: c => ' ' + c.label } } } } });
}
function partic(id, filas, fuentes) {
  $(id).innerHTML = `<div class="sf-leg" style="justify-content:flex-start;margin:0 0 8px">${fuentes.map(f => `<span><i class="dot" style="background:${colFue(f)}"></i>${esc(f)}</span>`).join('')}</div>` +
    filas.map(([k, xs]) => { const m = count(xs, x => x.fuente), n = xs.length;
      return `<div class="bl-row" style="grid-template-columns:170px 1fr 60px"><div class="bl-lbl" title="${esc(k)}">${esc(k)}</div><div style="display:flex;height:22px;border-radius:4px;overflow:hidden;background:var(--piedra)">` +
        fuentes.filter(f => m.get(f)).map(f => { const w = 100 * m.get(f) / n; return `<div title="${esc(k)} · ${esc(f)}: ${fmt(m.get(f))} (${fp(m.get(f), n)})" style="width:${w}%;background:${colFue(f)};color:${['Sin fuente', 'Orgánico', 'EVENTO9MAYO', 'N/A'].includes(f) ? 'var(--sumi)' : 'var(--papel)'};font-size:11px;font-weight:600;line-height:22px;text-align:center;overflow:hidden;white-space:nowrap">${w >= 9 ? fp(m.get(f), n) : ''}</div>`; }).join('') +
        `</div><div class="sf-r"><b>${fmt(n)}</b></div></div>`; }).join('');
}
function renderFuentes() {
  const L = filtra(D.leads, true), A = filtra(D.adm, true).filter(a => a.i >= 0);
  const fl = sorted(count(L, l => l.fuente)), fa = sorted(count(A, a => a.fuente));
  $('n-tf-pos').textContent = fmt(L.length) + ' posibles aspirantes'; torta('ch-tf-pos', fl);
  partic('pf-pos', [['Todos', L]].concat(SITS.map(x => [x, L.filter(l => l.sit === x)])).filter(f => f[1].length), fl.map(e => e[0]));
  $('n-tf-adm').textContent = fmt(A.length) + ' admisiones, sin descartadas ni perdidas'; torta('ch-tf-adm', fa);
  partic('pf-adm', FASES.map((f, i) => [f, A.filter(a => a.i >= i)]).filter(f => f[1].length), fa.map(e => e[0]));
}

function renderSem() {
  const g = $('f-sem').value, key = l => l[g];
  const fila = (k, xs, tot) => {
    const de = s => xs.filter(l => l.sit === s);
    const sg = de('Sin gestionar'), ps = de('Perfilado sin gestión'), eq = de('En gestión del equipo');
    const max = a => a.reduce((m, l) => Math.max(m, l.h), 0);
    return `<tr class="${tot ? 'tr-total' : ''}"><td>${esc(k)}</td><td class="r">${fmt(xs.length)}</td><td class="r grp">${fmt(de('En la IA').length)}</td>
      <td class="grp">${stack(...c3(sg.map(l => semH(l.h))))}</td><td class="grp">${stack(...c3(ps.map(l => semH(l.h))))}</td><td class="r">${ps.length ? fh(max(ps)) : '—'}</td>
      <td class="grp">${stack(...c3(eq.map(l => semD(l.d))))}</td><td class="r">${eq.length ? fh(24 * median(eq.map(l => l.d))) : '—'}</td></tr>`;
  };
  const ab = FL.filter(l => ['Sin gestionar', 'Perfilado sin gestión', 'En gestión del equipo', 'En la IA'].includes(l.sit));
  const rows = [...group(ab, key).entries()].sort((a, b) => b[1].length - a[1].length);
  $('t-sem').innerHTML = `<thead><tr><th>${$('f-sem').selectedOptions[0].text}</th><th class="r">Abiertos</th><th class="r grp">En la IA</th><th class="grp">Sin gestionar (horas)</th>
    <th class="grp">Perfilado sin gestión (horas)</th><th class="r">Más antiguo</th><th class="grp">En gestión del equipo (días)</th><th class="r">Mediana sin cambio</th></tr></thead>
    <tbody>${rows.map(r => fila(r[0], r[1])).join('')}${fila('Total', ab, true)}</tbody>`;
}

const convCls = (c, gris) => gris ? 't-mute' : c >= 70 ? 'c-v' : c >= 40 ? '' : 'c-r';
function renderAdm() {
  const A = FA.filter(a => a.i >= 0), fin = FA.length - A.length, n = FASES.map((f, i) => A.filter(a => a.i >= i).length);
  const ab = A.filter(a => a.abierta), s = c3(ab.map(a => semD(a.dias)));
  $('kpi-adm').innerHTML = kpi('Admisiones', fmt(FA.length), fin ? fmt(fin) + ' descartadas o perdidas' : 'ninguna descartada ni perdida') +
    kpi('Inscritos', fmt(n[1]), fp(n[1], n[0]) + ' · o más adelante') + kpi('Admitidos', fmt(n[2]), fp(n[2], n[0]) + ' · incluye matriculados') +
    kpi('Matriculados', fmt(n[3]), fp(n[3], n[0]) + ' de las admisiones') +
    kpi('Admitidos por matricular', fmt(n[2] - n[3]), 'están en "Admitido no matriculado"') +
    kpi('Sin avanzar', fmt(ab.length), sem3(s) + ' · días en la fase', s[2] ? 'k-r' : '');
  $('fun-adm').innerHTML = `<div class="fa-row fa-head"><div>Fase</div><div>Llegaron</div><div class="sf-r">% del total</div><div class="sf-r">Desde la anterior</div></div>` +
    FASES.map((f, i) => `<div class="fa-row"><div class="sf-lbl">${f}</div><div class="fa-bar"><div class="fa-fill" style="width:${n[0] ? 100 * n[i] / n[0] : 0}%;background:${COL_FASE[f]}"></div><b>${fmt(n[i])}</b></div>
      <div class="sf-r">${fp(n[i], n[0])}</div><div class="sf-r">${i ? `<span class="${convCls(pct(n[i], n[i - 1]))}">${fp(n[i], n[i - 1])}</span>` : '—'}</div></div>`).join('');
  $('fun-nota').innerHTML = 'Conversión: <span class="c-v">70 % o más</span> · entre 40 y 70 % · <span class="c-r">menos de 40 %</span>.';
  const bk = [['0–3 d', 0, 3], ['3–7 d', 3, 7], ['7–15 d', 7, 15], ['15–30 d', 15, 30], ['> 30 d', 30, 1e9]];
  const fila = (f, xs, tot) => `<tr class="${tot ? 'tr-total' : ''}"><td>${f}</td><td class="r">${fmt(xs.length)}</td><td class="grp">${stack(...c3(xs.map(a => semD(a.dias))))}</td>` +
    bk.map(([, a, b], i) => `<td class="r${i ? '' : ' grp'}">${fmt(xs.filter(x => x.dias >= a && x.dias < b).length)}</td>`).join('') + `<td class="r grp">${fh(24 * median(xs.map(a => a.dias)))}</td></tr>`;
  $('t-fase').innerHTML = `<thead><tr><th>Fase</th><th class="r">Hoy</th><th class="grp">Semáforo</th>${bk.map((b, i) => `<th class="r${i ? '' : ' grp'}">${b[0]}</th>`).join('')}<th class="r grp">Mediana</th></tr></thead><tbody>` +
    FASES.slice(0, 3).map((f, i) => fila(f, ab.filter(a => a.i === i))).join('') + fila('Total', ab, true) + '</tbody>';
  renderAdmT();
}
function renderAdmT() {
  const g = $('f-adm').value, A = FA.filter(a => a.i >= 0);
  const fila = (k, xs, tot) => { const n = FASES.map((f, i) => xs.filter(a => a.i >= i).length), ab = xs.filter(a => a.abierta), ch = !tot && n[0] < 10;
    return `<tr class="${tot ? 'tr-total' : ''}"><td>${esc(k)}</td>` + n.map((v, i) => `<td class="r${i ? ' grp' : ''}">${fmt(v)}</td>` + (i ? `<td class="r"><span class="${convCls(pct(v, n[i - 1]), ch)}">${fp(v, n[i - 1])}</span></td>` : '')).join('') +
      `<td class="r grp"><span class="${ch ? 't-mute' : ''}">${fp(n[3], n[0])}</span></td><td class="grp">${stack(...c3(ab.map(a => semD(a.dias))))}</td></tr>`; };
  $('t-adm').innerHTML = `<thead><tr><th>${$('f-adm').selectedOptions[0].text}</th><th class="r">Admisiones</th><th class="r grp">Inscritos</th><th class="r">%</th><th class="r grp">Admitidos</th><th class="r">%</th>
    <th class="r grp">Matriculados</th><th class="r">%</th><th class="r grp">De admisión a matrícula</th><th class="grp">Sin avanzar (días en la fase)</th></tr></thead><tbody>` +
    [...group(A, a => a[g]).entries()].sort((a, b) => b[1].length - a[1].length).map(r => fila(r[0], r[1])).join('') + fila('Total', A, true) + '</tbody>';
}

function renderCon() {
  const L = FL, A = FA.filter(a => a.i >= 0);
  const mat = A.filter(a => a.i === 3).length, otro = A.filter(a => a.lead && a.lead.per !== a.per).length, sin = A.filter(a => !a.lead).length;
  const tc = L.filter(l => l.conv && !l.directo && l.tConv && l.tConv >= l.cre).map(l => (l.tConv - l.cre) / 36e5);
  $('kpi-con').innerHTML = kpi('Con admisión', fmt(A.length), 'las mismas de la sección 3') +
    kpi('Matriculados', fmt(mat), fp(mat, A.length) + ' de las admisiones') +
    kpi('Admisiones que vienen de otro periodo', fmt(otro), fp(otro, A.length) + ' · su posible aspirante tiene otro periodo' + (sin ? ' · ' + fmt(sin) + ' sin posible aspirante' : '')) +
    kpi('Tiempo a la conversión', fh(median(tc)), 'mediana · ' + fmt(tc.length) + ' que no entraron directo');
  const fila = (k, xs, as, tot) => { const n = xs.length, cel = (v, b) => `<td class="r grp">${fmt(v)}</td><td class="r"><span class="${(!tot && b < 10) ? 't-mute' : ''}">${fp(v, b)}</span></td>`;
    const f = i => as.filter(a => a.i >= i).length, na = as.length;
    return `<tr class="${tot ? 'tr-total' : ''}"><td>${esc(k)}</td><td class="r">${fmt(n)}</td>` +
      `${cel(na, n)}<td class="r">${fmt(as.filter(a => a.lead && a.lead.per !== a.per).length)}</td>${cel(f(1), na)}${cel(f(2), na)}${cel(f(3), na)}<td class="r grp"><b class="${!tot && n < 10 ? 't-mute' : ''}">${fp(f(3), n)}</b></td></tr>`; };
  const gl = group(L, l => l.fuente), ga = group(A, a => a.fuente);
  const ks = [...new Set([...gl.keys(), ...ga.keys()])].sort((x, y) => (gl.get(y) || []).length - (gl.get(x) || []).length || (ga.get(y) || []).length - (ga.get(x) || []).length);
  $('t-con').innerHTML = `<thead><tr><th>Fuente</th><th class="r">Posibles aspirantes</th>
    <th class="r grp">Con admisión</th><th class="r">%</th><th class="r">De otro periodo</th><th class="r grp">Inscritos</th><th class="r">%</th><th class="r grp">Admitidos</th><th class="r">%</th><th class="r grp">Matriculados</th><th class="r">%</th><th class="r grp">Conversión final</th></tr></thead><tbody>` +
    ks.map(k => fila(k, gl.get(k) || [], ga.get(k) || [])).join('') + fila('Total', L, A, true) + '</tbody>';
  const G = L.filter(l => !l.directo);
  const gr = [['Sin llamada de la IA', l => !l.llamado], ['Llamado, no contestó', l => l.llamado && !l.contesto && !l.interesado], ['Contestó, no interesado', l => l.llamado && l.contesto && !l.interesado],
    ['Interesado, sin gestión del equipo', l => l.interesado && !l.gestEquipo], ['Interesado y gestionado por el equipo', l => l.interesado && l.gestEquipo]];
  $('bl-cruce').innerHTML = gr.map(([k, f]) => { const x = G.filter(f), a = x.filter(l => l.adm).length, p = x.length ? pct(a, x.length) : 0;
    return `<div class="bl-row" style="grid-template-columns:260px 1fr 190px"><div class="bl-lbl">${k}</div><div class="bl-track"><div class="bl-fill" style="width:${Math.min(100, p)}%;background:${C.azul}"></div></div><div class="bl-n"><b>${fp(a, x.length)}</b><span>${fmt(a)} de ${fmt(x.length)}</span></div></div>`; }).join('');
}

