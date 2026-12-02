// AT Repair Guide: fault lookup, guide step viewer, interactive checks.
// Content lives in data/*.json; the 3D view is in scene.js and loads only when a guide opens.

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TBD = '<span class="tbd">to fill</span>';
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode etc. */ } },
};
const getJSON = url => fetch(url).then(r => { if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.json(); });

// Names shown on the orange tag over the 3D view. Ids match the guide JSON and scene.js.
const PART_NAMES = {
  hooks: 'Casing clips (hooks)', grilles: 'Grilles', casing_upper: 'Casing', casing_lower: 'Casing',
  connector: 'Glow plug connector', glow_plug: 'Glow plug', bushing: 'Bushing', screen: 'Screen',
  plug_housing: 'Glow plug housing', all: 'Whole heater',
};

let CODES = {}, GUIDES = {}, scene = null, scenePromise = null;
let gid = null, si = 0;

const code = c => { const f = CODES[c]; return f && f.sameAs ? CODES[f.sameAs] : f; };
const stepIndex = (g, id) => Math.max(0, GUIDES[g].steps.findIndex(s => s.id === id));

/* ---------- home ---------- */
function renderHome(fc, gindex) {
  $('quick').innerHTML = fc.quickCodes.map(c => `<button class="cbtn" type="button" data-c="${esc(c)}">${esc(c)}</button>`).join('');
  $('guides').innerHTML = Object.values(GUIDES).map(g =>
    `<button class="card" type="button" data-g="${esc(g.id)}"><h3>${esc(g.title)}</h3><span>${esc(g.summary)}</span><em>${g.steps.length} steps · codes ${esc(g.codes.join(', '))}</em></button>`).join('') +
    gindex.coming.map(t => `<div class="card off"><h3>${esc(t)}</h3><span>Coming after the pilot</span></div>`).join('');
}
$('quick').addEventListener('click', e => { const b = e.target.closest('[data-c]'); if (b) location.hash = 'code-' + b.dataset.c; });
$('codeform').addEventListener('submit', e => {
  e.preventDefault();
  let v = $('code').value.trim().replace(/\D/g, '');
  if (v.length === 1) v = '0' + v;
  if (CODES[v]) { $('codeerr').textContent = ''; location.hash = 'code-' + v; }
  else $('codeerr').textContent = v ? `Code ${v} is not in the AIR fault table.` : 'Type the two-digit code first.';
});
$('guides').addEventListener('click', e => { const b = e.target.closest('[data-g]'); if (b) location.hash = 'guide-' + b.dataset.g + '/' + GUIDES[b.dataset.g].steps[0].id; });

/* ---------- fault ---------- */
function showCode(c) {
  const f = code(c), same = CODES[c].sameAs;
  $('fc').textContent = c;
  $('ft').innerHTML = esc(f.title) + (f.air8dOnly ? '<span class="tag8">AIR-8D only</span>' : '');
  $('fn').textContent = (same ? `Same as code ${same}. ` : '') + (f.note || 'Likely causes, most common first.');
  $('fcauses').innerHTML = f.causes.map(x => `<li><b>${esc(x.cause)}</b><p>${esc(x.action)}</p>${
    x.guide && GUIDES[x.guide.id]
      ? `<button class="go" type="button" data-g="${esc(x.guide.id)}" data-s="${esc(x.guide.step)}">Open guide →</button>`
      : `<span class="ref">${x.ref ? 'Manual ' + esc(x.ref) : ''}</span>`}</li>`).join('');
}
$('fcauses').addEventListener('click', e => { const b = e.target.closest('[data-g]'); if (b) location.hash = `guide-${b.dataset.g}/${b.dataset.s}`; });

/* ---------- guide ---------- */
function renderStep() {
  const g = GUIDES[gid], s = g.steps[si];
  store.set('step:' + gid, s.id);
  history.replaceState(null, '', `#guide-${gid}/${s.id}`);
  $('dots').innerHTML = g.steps.map((x, i) =>
    `<button type="button" class="${i < si ? 'd' : i === si ? 'c' : ''}" data-i="${i}" aria-label="Step ${i + 1}: ${esc(x.title)}"${i === si ? ' aria-current="step"' : ''}></button>`).join('');
  let h = `<p class="sn">Step ${si + 1} of ${g.steps.length} · ${esc(g.title)}</p><h2>${esc(s.title)}</h2>`;
  if (s.warning) h += `<p class="warn">${esc(s.warning)}</p>`;
  h += `<ol>${s.instructions.map(x => `<li>${esc(x)}</li>`).join('')}</ol>`;
  if (s.values) h += `<dl class="kv">${s.values.map(k => `<dt>${esc(k.label)}</dt><dd>${k.value == null ? TBD : esc(k.value)}</dd>`).join('')}</dl>`;
  if (s.tools || s.parts) h += `<div class="lists">${
    s.tools ? `<div><h3>Tools</h3><ul>${s.tools.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}${
    s.parts ? `<div><h3>Parts to have ready</h3><ul>${s.parts.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}</div>`;
  if (s.check === 'glow-plug') h += `<div class="test"><h3>Glow plug check</h3>
    <div class="row"><span>Heats from the tip towards the middle?</span><button class="yn" type="button" data-pat="1" aria-pressed="false">Yes</button><button class="yn" type="button" data-pat="0" aria-pressed="false">No</button></div>
    <div class="row"><label for="cur">Current after 30 s at 9 V</label><input id="cur" inputmode="decimal" placeholder="5.8"><span class="u">A · OK 5.2–6.78</span></div>
    <p class="v" id="pv" aria-live="polite"></p></div>`;
  if (s.check === 'final') h += `<div class="test"><h3>Values at maximum power</h3>
    <div class="row"><label for="dt">Outlet – inlet</label><input id="dt" inputmode="decimal" placeholder="80"><span class="u">°C · 70–90</span></div>
    <div class="row"><label for="ex">Exhaust gas</label><input id="ex" inputmode="decimal" placeholder="420"><span class="u">°C · max 500</span></div>
    <div class="row"><label for="co">CO</label><input id="co" inputmode="decimal" placeholder="0.05"><span class="u">% · max 0.1</span></div>
    <p class="v" id="fv" aria-live="polite"></p></div>`;
  if (s.info) h += `<p class="info">${esc(s.info)}</p>`;
  if (s.ref) h += `<p class="ref2">${esc(s.ref)}</p>`;
  $('step').innerHTML = h;
  $('prev').disabled = si === 0; $('prev').style.visibility = si === 0 ? 'hidden' : 'visible';
  $('next').textContent = si === g.steps.length - 1 ? 'Finish ✓' : 'Next step →';
  const hn = s.highlight.length ? PART_NAMES[s.highlight[0]] || s.highlight[0] : '';
  $('hlname').hidden = !hn; $('hlname').textContent = hn;
  if (scene) scene.go(s);
  bindChecks();
}

const num = id => { const el = $(id); if (!el) return null; const v = parseFloat(el.value.replace(',', '.')); return isFinite(v) ? v : null; };
function bindChecks() {
  let pat = null;
  const pv = () => {
    const el = $('pv'); if (!el) return;
    const c = num('cur'); const m = []; let bad = false;
    if (pat === 0) { bad = true; m.push('Wrong heating pattern: the glow plug is faulty. Replace it.'); }
    if (c != null) { if (c < 5.2 || c > 6.78) { bad = true; m.push(`${c} A is outside 5.2–6.78 A: replace the glow plug.`); } else m.push(`${c} A is within range.`); }
    const ok = pat != null && c != null;
    if (!bad && ok) m.push('Glow plug is OK. Check the wires and the contacts on the control unit; if they are clean, try a known-good control unit.');
    el.className = 'v ' + (bad ? 'bad' : ok ? 'ok' : ''); el.textContent = m.join(' ');
  };
  document.querySelectorAll('[data-pat]').forEach(b => b.addEventListener('click', () => {
    pat = +b.dataset.pat;
    document.querySelectorAll('[data-pat]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    pv();
  }));
  if ($('cur')) $('cur').addEventListener('input', pv);
  const fv = () => {
    const el = $('fv'); if (!el) return;
    const d = num('dt'), x = num('ex'), c = num('co'); const m = []; let bad = false;
    if (d != null && (d < 70 || d > 90)) { bad = true; m.push(`ΔT ${d} °C outside 70–90.`); }
    if (x != null && x > 500) { bad = true; m.push(`Exhaust ${x} °C is over 500.`); }
    if (c != null && c > 0.1) { bad = true; m.push(`CO ${c} % is over 0.1.`); }
    const all = d != null && x != null && c != null;
    el.className = 'v ' + (bad ? 'bad' : all ? 'ok' : '');
    el.textContent = bad ? m.join(' ') + ' Find the cause and repeat the test.' : all ? 'All values in range. The heater passes.' : '';
  };
  ['dt', 'ex', 'co'].forEach(i => { if ($(i)) $(i).addEventListener('input', fv); });
}
$('dots').addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (b) { si = +b.dataset.i; renderStep(); } });
$('prev').addEventListener('click', () => { if (si > 0) { si--; renderStep(); } });
$('next').addEventListener('click', () => {
  if (si < GUIDES[gid].steps.length - 1) { si++; renderStep(); if (matchMedia('(max-width:820px)').matches) window.scrollTo({ top: 0, behavior: 'smooth' }); }
  else location.hash = 'home';
});
document.addEventListener('keydown', e => {
  if ($('v-guide').hidden || e.target.tagName === 'INPUT') return;
  if (e.key === 'ArrowRight') $('next').click();
  if (e.key === 'ArrowLeft') $('prev').click();
});

function ensureScene() {
  if (!scenePromise) scenePromise = import('./scene.js')
    .then(m => m.createScene({ stage: $('stage'), canvas: $('cv'), label: $('stagelab'), resetBtn: $('camreset'), isVisible: () => !$('v-guide').hidden }))
    .then(sc => { scene = sc; if (gid) scene.go(GUIDES[gid].steps[si]); })
    .catch(err => {
      console.error(err);
      $('stagelab').hidden = true;
      $('stage').insertAdjacentHTML('beforeend', '<div class="nogl">The 3D view could not load on this device. The steps still work.</div>');
    });
  return scenePromise;
}

/* ---------- routing ---------- */
// #home · #code-NN · #guide-<id>[/<step-id>]
function route() {
  const h = decodeURIComponent(location.hash.slice(1)) || 'home';
  let v = 'home';
  if (h.startsWith('code-') && CODES[h.slice(5)]) { v = 'code'; showCode(h.slice(5)); }
  else if (h.startsWith('guide-')) {
    const [g, step] = h.slice(6).split('/');
    if (GUIDES[g]) {
      v = 'guide'; gid = g;
      si = stepIndex(g, step || store.get('step:' + g, ''));
      ensureScene(); renderStep();
    }
  }
  ['home', 'code', 'guide'].forEach(x => { $('v-' + x).hidden = x !== v; });
  $('back').hidden = v === 'home';
  window.scrollTo(0, 0);
}
$('back').addEventListener('click', () => { if (history.length > 1) history.back(); else location.hash = 'home'; });

/* ---------- start ---------- */
(async () => {
  try {
    const [fc, gindex] = await Promise.all([getJSON('data/faultcodes.json'), getJSON('data/guides/index.json')]);
    CODES = fc.codes;
    const list = await Promise.all(gindex.guides.map(id => getJSON(`data/guides/${id}.json`)));
    list.forEach(g => { GUIDES[g.id] = g; });
    renderHome(fc, gindex);
    window.addEventListener('hashchange', route);
    route();
  } catch (err) {
    console.error(err);
    $('loaderr').hidden = false;
    $('loaderr').textContent = location.protocol === 'file:'
      ? 'Open this through a web server (for example: python3 -m http.server -d public), not as a file.'
      : 'Could not load the guide content. Check the connection and reload.';
  }
})();
