// Trophies: banded birds (log form, hunt page, Trophy Case in Stats, rare-prize reveal)
// and new-species unlock cards. Bands live in h.x.bands = [{ id, species, by, number, photo }].
// Exposes: HL.firstTaken(name) -> { hunt, by } | null · HL.speciesUnlocked() -> [names]
//          HL.emit('unlock', speciesName, hunt) when a species card is shown
//          HL.trophies = { bands(), preview('band' | 'species'), resetSeen() }
(function () {
  'use strict';
  if (!window.HL) return;

  const SEEN_KEY = 'huntlog.seenUnlocks' + (DEMO ? '.demo' : '');
  const LOCKED_MIN = 3;        // empty slots always shown past the earned ones
  const TAP_GUARD_MS = 600;    // ignore taps right as a reveal appears

  // ---------- pure data helpers ----------
  const hunts = () => (state && Array.isArray(state.hunts) ? state.hunts : []);
  const bandsOf = h => (h && h.x && Array.isArray(h.x.bands) ? h.x.bands.filter(b => b && typeof b === 'object') : []);
  const bandKey = (h, b, i) => String(b.id || (h.id + ':' + i));
  const byDate = (a, b) => String(a.date).localeCompare(String(b.date)) || String(a.id).localeCompare(String(b.id));
  const sorted = () => [...hunts()].sort(byDate);
  const has = (h, sp) => !!(h && h.species && h.species[sp] > 0);

  function allBands() {
    const out = [];
    for (const h of sorted()) bandsOf(h).forEach((band, i) => out.push({ band, hunt: h, key: bandKey(h, band, i) }));
    return out;
  }
  // Distinct species ever logged, in the order they were first taken.
  function speciesUnlocked() {
    const set = new Set();
    for (const h of sorted()) for (const [s, n] of Object.entries(h.species || {})) if (n > 0) set.add(s);
    return [...set];
  }
  // Who gets credit for a species on a hunt: named shooters if any, otherwise the group.
  function shooterOf(h, sp) {
    let shots = null;
    try { shots = HL.shotsOf(h); } catch (e) {}
    const names = Object.keys(shots || {}).filter(n => n !== 'Group' && shots[n] && shots[n][sp] > 0);
    names.sort((a, b) => SHOOTERS.indexOf(a) - SHOOTERS.indexOf(b));
    return names.length ? names.join(' & ') : 'Group';
  }
  function firstTaken(name) {
    const h = sorted().find(x => has(x, name));
    return h ? { hunt: h, by: shooterOf(h, name) } : null;
  }
  const lockedCount = earned => LOCKED_MIN + ((earned + LOCKED_MIN) % 2);   // keeps the two-column grid full

  const longDate = d => { try { return fmtDate(d); } catch (e) { return String(d || ''); } };
  const shortDate = d => {
    try { return new Date(d + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }); }
    catch (e) { return String(d || ''); }
  };
  const el = id => document.getElementById(id);
  const visible = id => { const e = el(id); return !!(e && e.classList && !e.classList.contains('hidden')); };

  // ---------- per-device "seen" list ----------
  let seen = null;   // { species: Set, bands: Set } once this device has a baseline
  let replayAll = false;   // set by replay(): show every unlock card again, however many
  function loadSeen() {
    try {
      const s = JSON.parse(localStorage.getItem(SEEN_KEY));
      if (s && Array.isArray(s.species) && Array.isArray(s.bands)) return { species: new Set(s.species), bands: new Set(s.bands), limits: new Set(s.limits || []) };
    } catch (e) {}
    return null;
  }
  function saveSeen() {
    if (!seen) return;
    try { localStorage.setItem(SEEN_KEY, JSON.stringify({ v: 1, species: [...seen.species], bands: [...seen.bands], limits: [...seen.limits] })); } catch (e) {}
  }
  // The log has to be loaded before a first-run baseline means anything (a new phone starts empty).
  const dataReady = () => (DEMO ? state.member === 'demo' : !!state.synced);
  function ensureSeen() {
    if (seen) return true;
    seen = loadSeen();
    if (seen) return true;
    if (!dataReady()) return false;
    seen = { species: new Set(speciesUnlocked()), bands: new Set(allBands().map(b => b.key)), limits: new Set(allLimits().map(l => l.key)) };   // first run: nothing to show
    saveSeen();
    return true;
  }
  function markSeen(item) {
    if (!seen || item.preview) return;
    (item.type === 'band' ? seen.bands : item.type === 'limit' ? seen.limits : seen.species).add(item.id);
    saveSeen();
  }

  // ---------- reveal queue ----------
  const queue = [];
  let showing = null, pumpTimer = null;
  function enqueue(type, id, data) {
    const key = (type === 'band' ? 'b:' : type === 'limit' ? 'l:' : 's:') + id;
    if (queue.some(q => q.key === key) || (showing && showing.key === key)) return;
    queue.push({ key, type, id, data: data || null, preview: !!data });
  }
  function resolve(item) {
    if (item.data) return item.data;
    if (item.type === 'band') { const b = allBands().find(x => x.key === item.id); return b ? { band: b.band, hunt: b.hunt } : null; }
    if (item.type === 'limit') return allLimits().find(l => l.key === item.id) || null;
    const ft = firstTaken(item.id);
    return ft ? { name: item.id, hunt: ft.hunt, by: ft.by, count: speciesUnlocked().length } : null;
  }
  const blocked = () => !!document.hidden || visible('who') || document.documentElement.classList.contains('rc-lock') ||   // rc-lock: the season recap or its music screen is open
    visible('gate') || visible('view-log') || visible('spot-modal') || visible('lightbox');
  function kick(ms) { clearTimeout(pumpTimer); pumpTimer = setTimeout(pump, ms == null ? 350 : ms); }
  function pump() {
    clearTimeout(pumpTimer);
    if (showing || !queue.length) return;
    if (blocked()) return kick(1200);
    const item = queue.shift(), d = resolve(item);
    if (!d) return pump();   // deleted since it was queued
    try { present(item, d); } catch (e) { console.error('trophies reveal', e); showing = null; kick(); }
  }
  // Anything in the log this device has not seen yet gets its reveal once.
  function scan() {
    if (!ensureSeen()) return;
    const fresh = speciesUnlocked().filter(s => !seen.species.has(s));
    if (fresh.length > 3 && !replayAll) {   // catching up after a long gap: one note, not a stack of cards
      fresh.forEach(s => seen.species.add(s)); saveSeen();
      try { toast(`${fresh.length} new species in the Duckdex`); } catch (e) {}
    } else for (const s of fresh) enqueue('species', s);
    replayAll = false;
    for (const b of allBands()) if (!seen.bands.has(b.key)) enqueue('band', b.key);
    const lims = allLimits().filter(l => !seen.limits.has(l.key));
    if (lims.length > 3) { lims.forEach(l => seen.limits.add(l.key)); saveSeen(); }   // long gap: the badges on the hunts are enough
    else for (const l of lims) enqueue('limit', l.key);
    if (queue.length) kick();
  }

  // ---------- reveal overlays ----------
  function ringSvg(number) {
    const n = String(number || '').trim(), fit = n.length > 11 ? ' textLength="168" lengthAdjust="spacingAndGlyphs"' : '';
    return `<svg class="trp-ringsvg" viewBox="0 0 240 150" aria-hidden="true">
      <defs>
        <linearGradient id="trpGa" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stop-color="#6b480c"/><stop offset=".16" stop-color="#e2b33c"/><stop offset=".34" stop-color="#fff6cf"/>
          <stop offset=".5" stop-color="#f1c84f"/><stop offset=".72" stop-color="#9a6c14"/><stop offset=".88" stop-color="#f2cf6a"/><stop offset="1" stop-color="#5e3f0a"/>
        </linearGradient>
        <linearGradient id="trpGb" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stop-color="#b98a22"/><stop offset=".45" stop-color="#4a3208"/><stop offset="1" stop-color="#a97c1c"/>
        </linearGradient>
      </defs>
      <ellipse cx="120" cy="40" rx="100" ry="26" fill="url(#trpGb)"/>
      <path d="M20 40v70a100 26 0 0 0 200 0v-70a100 26 0 0 1-200 0z" fill="url(#trpGa)"/>
      <ellipse cx="120" cy="40" rx="100" ry="26" fill="none" stroke="#fff3c4" stroke-width="2" opacity=".85"/>
      <path d="M20 110a100 26 0 0 0 200 0" fill="none" stroke="#4a3208" stroke-width="2" opacity=".55"/>
      <text x="120" y="96" text-anchor="middle" class="trp-engr"${fit}>${esc(n || 'BANDED')}</text>
      <text x="120" y="118" text-anchor="middle" class="trp-engr2">★ BAITED WATERS ★</text>
    </svg>`;
  }
  function bandRevealHtml(d) {
    const b = d.band || {}, h = d.hunt || {};
    const meta = [h.date ? longDate(h.date) : '', h.location || ''].filter(Boolean).map(esc).join(' · ');
    return `<div class="trp-rays"></div><div class="trp-flash"></div>
      <div class="trp-stage">
        <div class="trp-kicker">★ Rare trophy ★</div>
        <div class="trp-ring">${ringSvg(b.number)}<i class="trp-spark s1"></i><i class="trp-spark s2"></i><i class="trp-spark s3"></i><i class="trp-spark s4"></i><i class="trp-spark s5"></i></div>
        <div class="trp-title">Banded Bird</div>
        <div class="trp-sp">${esc(b.species || 'Unknown')}</div>
        <div class="trp-num">${b.number ? 'Band № ' + esc(b.number) : 'Band number not recorded'}</div>
        ${b.photo ? `<div class="trp-rphoto"><img data-trp-photo="${esc(b.photo)}" alt="Band photo"></div>` : ''}
        <div class="trp-by">Shot by <b>${esc(b.by || 'Group')}</b></div>
        ${meta ? `<div class="trp-meta">${meta}</div>` : ''}
      </div>`;
  }
  // The Duckdex illustration for a species; a loose name like "Merganser" borrows the first species that contains it.
  function artFor(name) {
    try {
      const dx = HL.duckdex, list = (dx && dx.species) || [], c = dx && dx.canon ? dx.canon(name) : name, low = String(name || '').toLowerCase();
      const hit = list.find(x => x.name === c) || (low.length > 3 && list.find(x => x.name.toLowerCase().includes(low)));
      return hit ? hit.image : '';
    } catch (e) { return ''; }
  }
  function speciesRevealHtml(d) {
    const h = d.hunt || {}, n = Number(d.count) || 0;
    return `<div class="trp-card">
        <div class="trp-badge${artFor(d.name) ? ' trp-art' : ''}">${artFor(d.name) ? `<img src="${esc(artFor(d.name))}" alt="">` : '<span>🦆</span>'}</div>
        <div class="trp-kicker">New species unlocked</div>
        <div class="trp-name">${esc(d.name)}</div>
        <div class="trp-rule"></div>
        <div class="trp-facts">
          <div><span>First taken</span><b>${esc(h.date ? longDate(h.date) : '—')}</b></div>
          <div><span>Where</span><b>${esc(h.location || 'Unknown spot')}</b></div>
          <div><span>Shot by</span><b>${esc(d.by || 'Group')}</b></div>
        </div>
        <div class="trp-count"><b>${n}</b> species unlocked</div>
      </div>`;
  }
  // ---------- limits ----------
  // Texas daily bag per hunter, read from TPWD's duck page for that season:
  // https://tpwd.texas.gov/regulations/outdoor-annual/regs/animals/duck  (2026-27 read on Dec 27, 2026)
  // A season that is not listed here earns no limit cards: add its numbers from TPWD, never from memory.
  const BAG = {
    2026: { total: 6, caps: [
      { id: 'mallard', label: 'Mallard', n: 5, names: ['Mallard'] },
      { id: 'woodduck', label: 'Wood Duck', n: 3, names: ['Wood Duck'] },
      { id: 'pintail', label: 'Pintail', n: 3, names: ['Northern Pintail', 'Pintail'] },
      { id: 'redhead', label: 'Redhead', n: 2, names: ['Redhead'] },
      { id: 'canvasback', label: 'Canvasback', n: 2, names: ['Canvasback'] },
      // Scaup (1) and dusky ducks (1) also have their own limits; one bird each is not much of a trophy, so no card.
    ] },
  };
  const notDuck = /goose|geese|speckle|crane|coot/i;
  const MAN = ['', 'Solo', 'Two-man', 'Three-man', 'Four-man', 'Five-man', 'Six-man'];
  function limitsOf(h) {
    const bag = h && BAG[seasonOf(h.date)], guns = h && (Number(h.hunters) || HL.crewOf(h).length);
    if (!bag || !guns) return [];
    const canon = n => { try { return HL.duckdex.canon(n) || n; } catch (e) { return n; } };
    const ducks = {};
    for (const [sp, n] of Object.entries(h.species || {})) if (n > 0 && !notDuck.test(sp)) ducks[canon(sp)] = (ducks[canon(sp)] || 0) + Number(n);
    const total = Object.values(ducks).reduce((a, b) => a + b, 0), who = MAN[guns] || guns + '-man', out = [];
    const top = Object.entries(ducks).sort((a, b) => b[1] - a[1])[0];
    if (total >= bag.total * guns) {
      const solo = Object.keys(ducks).length === 1;
      out.push({ key: h.id + ':full', hunt: h, who, guns, name: solo ? top[0] : 'Full limit', art: top[0], got: total, need: bag.total * guns, what: solo ? top[0] : 'ducks' });
    }
    for (const c of bag.caps) {
      const got = [...new Set(c.names.map(canon))].reduce((a, n) => a + (ducks[n] || 0), 0);
      if (got >= c.n * guns) out.push({ key: h.id + ':' + c.id, hunt: h, who, guns, name: c.label, art: c.names[0], got, need: c.n * guns, what: c.label });
    }
    return out;
  }
  const allLimits = () => sorted().flatMap(limitsOf);
  function limitRevealHtml(d) {
    const h = d.hunt || {}, art = artFor(d.art);
    return `<div class="trp-card trp-limit">
        <div class="trp-badge${art ? ' trp-art' : ''}">${art ? `<img src="${esc(art)}" alt="">` : '<span>🏆</span>'}</div>
        <div class="trp-kicker">★ ${esc(d.who)} limit ★</div>
        <div class="trp-name">${esc(d.name)}</div>
        <div class="trp-rule"></div>
        <div class="trp-facts">
          <div><span>Strap</span><b>${d.got} of ${d.need} ${esc(d.what === d.name ? '' : d.what)}</b></div>
          <div><span>When</span><b>${esc(h.date ? longDate(h.date) : '—')}</b></div>
          <div><span>Where</span><b>${esc(h.location || 'Unknown spot')}</b></div>
        </div>
        <div class="trp-count"><b>${d.guns}</b> gun${d.guns > 1 ? 's' : ''} limited out</div>
      </div>`;
  }
  function footHtml(more) {
    return `<div class="trp-foot">
      <div class="trp-tap">Tap anywhere to continue${more ? ` · ${more} more` : ''}</div>
      ${more >= 2 ? `<button type="button" class="trp-skip">Skip all</button>` : ''}
    </div>`;
  }
  // Photos inside reveals and the Trophy Case load here (not through data-photo) so a tap doesn't open the lightbox.
  function hydrateOwn(root) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll('img[data-trp-photo]').forEach(img => {
      Promise.resolve().then(() => photoUrl(img.dataset.trpPhoto)).then(u => { if (u) img.src = u; }).catch(() => {});
    });
  }
  function present(item, d) {
    const ov = document.createElement('div');
    ov.className = 'trp-ov ' + (item.type === 'band' ? 'trp-band' : 'trp-species');
    ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true');
    ov.setAttribute('aria-label', item.type === 'band' ? 'Banded bird' : item.type === 'limit' ? 'Limit' : 'New species unlocked');
    ov.innerHTML = (item.type === 'band' ? bandRevealHtml(d) : item.type === 'limit' ? limitRevealHtml(d) : speciesRevealHtml(d)) + footHtml(queue.length);
    const me = showing = { key: item.key, el: ov, at: Date.now(), closing: false };
    ov.addEventListener('click', e => {
      e.stopPropagation();
      if (Date.now() - me.at < TAP_GUARD_MS) return;
      if (e.target && e.target.closest && e.target.closest('.trp-skip')) skipAll();
      dismiss();
    });
    document.body.appendChild(ov);
    hydrateOwn(ov);
    markSeen(item);
    if (item.type === 'species' && !item.preview) HL.emit('unlock', d.name, d.hunt);
  }
  function skipAll() {
    queue.forEach(markSeen);
    queue.length = 0;
  }
  function dismiss() {
    const s = showing;
    if (!s || s.closing) return;
    s.closing = true;
    if (s.el.classList) s.el.classList.add('trp-out');
    setTimeout(() => {
      try { s.el.remove(); } catch (e) {}
      if (showing === s) showing = null;
      kick(120);
    }, 200);
  }
  document.addEventListener('keydown', e => {
    if (!showing || Date.now() - showing.at < TAP_GUARD_MS) return;
    if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') { e.preventDefault(); dismiss(); }
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && queue.length) kick(); });

  // ---------- log form ----------
  let draft = [];              // bands being edited in the form
  let draftNew = new Set();    // photo ids added in this form session (already in IndexedDB, not yet queued to upload)
  let ctx = null;              // what the hunt looked like before the save in flight
  let photoFor = null;         // band id the file picker is for

  const dropLocal = id => Promise.resolve().then(() => delPhoto(id)).catch(() => {});
  function speciesChoices(current) {
    let t = {};
    try { t = totals() || {}; } catch (e) {}
    let list = Object.keys(t).filter(s => t[s] > 0).sort((a, b) => t[b] - t[a]);
    if (!list.length) { try { list = allSpecies(); } catch (e) { list = []; } }
    if (current && !list.includes(current)) list = [current, ...list];
    return list;
  }
  const optionsHtml = cur => speciesChoices(cur).map(s => `<option value="${esc(s)}"${s === cur ? ' selected' : ''}>${esc(s)}</option>`).join('');
  function renderForm() {
    const box = HL.slot('form-extra', 'form-bands');
    box.innerHTML = `<div class="trp-form">
      ${draft.map(b => `<div class="trp-fb" data-band="${esc(b.id)}">
        <div class="trp-fbhead"><span class="trp-mini"></span><b>Banded bird</b>
          <button type="button" class="ghost danger" data-trp="rm" aria-label="Remove this band">Remove</button></div>
        <div class="trp-fbgrid">
          <select data-trp="sp" aria-label="Banded bird species">${optionsHtml(b.species)}</select>
          <input data-trp="num" value="${esc(b.number)}" maxlength="24" autocapitalize="characters" autocorrect="off" spellcheck="false"
            placeholder="Band number" aria-label="Band number">
        </div>
        <div class="chiprow trp-fbby">${SHOOTERS.map(n => `<button type="button" data-trp="by" data-v="${esc(n)}" class="${n === b.by ? 'on' : ''}">${esc(n)}</button>`).join('')}</div>
        <div class="trp-fbphoto">${b.photo
          ? `<span class="ph"><img data-photo="${esc(b.photo)}" alt="Band photo"><button type="button" data-trp="rmphoto" aria-label="Remove band photo">×</button></span>`
          : `<button type="button" data-trp="photo">＋ Band photo</button>`}</div>
      </div>`).join('')}
      <button type="button" class="trp-add" data-trp="add"><span class="trp-mini"></span>${draft.length ? 'Add another banded bird' : 'Add a banded bird'}</button>
      <input type="file" accept="image/*" class="hidden" data-trp="file">
    </div>`;
    try { hydratePhotos(box); } catch (e) {}
  }
  // The species list follows the birds in the form, so refresh the pickers when those change.
  function refreshChoices() {
    const box = el('form-bands'); if (!box || !draft.length || !box.querySelectorAll) return;
    box.querySelectorAll('.trp-fb').forEach(row => {
      const b = draft.find(x => x.id === row.dataset.band), sel = row.querySelector('select[data-trp="sp"]');
      if (b && sel && document.activeElement !== sel) sel.innerHTML = optionsHtml(b.species);
    });
  }
  function removeDraftPhoto(b) {
    if (!b || !b.photo) return;
    if (draftNew.has(b.photo)) { draftNew.delete(b.photo); dropLocal(b.photo); }   // an existing photo is cleaned up after the save
    b.photo = null;
  }
  async function attachPhoto(bandId, file) {
    try {
      const blob = await shrink(file), id = uid();
      await putPhoto(id, blob);
      const b = draft.find(x => x.id === bandId);
      if (!b) return dropLocal(id);   // the band or the form went away while the photo was loading
      removeDraftPhoto(b);
      b.photo = id; draftNew.add(id);
      renderForm();
    } catch (e) { alert(`Couldn't read ${(file && file.name) || 'that photo'}.`); }
  }
  function initForm() {
    const box = HL.slot('form-extra', 'form-bands');
    box.addEventListener('click', e => {
      const t = e.target && e.target.closest ? e.target.closest('[data-trp]') : null; if (!t) return;
      const row = t.closest('.trp-fb'), b = row ? draft.find(x => x.id === row.dataset.band) : null;
      const act = t.dataset.trp;
      if (act === 'add') {
        draft.push({ id: uid(), species: speciesChoices()[0] || '', by: 'Group', number: '', photo: null });
        renderForm();
      } else if (act === 'rm' && b) {
        removeDraftPhoto(b); draft = draft.filter(x => x !== b); renderForm();
      } else if (act === 'by' && b) {
        b.by = t.dataset.v; renderForm();
      } else if (act === 'photo' && b) {
        photoFor = b.id;
        const f = box.querySelector('input[data-trp="file"]'); if (f) f.click();
      } else if (act === 'rmphoto' && b) {
        removeDraftPhoto(b); renderForm();
      }
    });
    box.addEventListener('change', e => {
      const t = e.target; if (!t || !t.dataset) return;
      if (t.dataset.trp === 'file') {
        const file = t.files && t.files[0], id = photoFor; t.value = ''; photoFor = null;
        if (file && id) attachPhoto(id, file);
        return;
      }
      const row = t.closest('.trp-fb'), b = row ? draft.find(x => x.id === row.dataset.band) : null;
      if (b && t.dataset.trp === 'sp') b.species = t.value;
    });
    box.addEventListener('input', e => {
      const t = e.target; if (!t || !t.dataset || t.dataset.trp !== 'num') return;
      const row = t.closest('.trp-fb'), b = row ? draft.find(x => x.id === row.dataset.band) : null;
      if (b) b.number = t.value;
    });
    // Enter in the band number field would otherwise submit the whole hunt.
    box.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target && e.target.tagName === 'INPUT') { e.preventDefault(); e.target.blur(); } });
    document.addEventListener('click', e => {
      if (draft.length && e.target && e.target.closest && e.target.closest('#species-list, .addsp')) setTimeout(refreshChoices, 0);
    });
    document.addEventListener('keydown', e => {
      if (draft.length && e.key === 'Enter' && e.target && e.target.id === 'new-species') setTimeout(refreshChoices, 0);
    });
  }

  HL.on('formOpen', hunt => {
    draftNew.forEach(dropLocal);   // photos from a form that was backed out of
    draftNew = new Set(); ctx = null; photoFor = null;
    draft = bandsOf(hunt).map(b => ({
      id: String(b.id || uid()), species: String(b.species || ''), by: SHOOTERS.includes(b.by) ? b.by : 'Group',
      number: String(b.number || ''), photo: b.photo || null,
    }));
    renderForm();
  });
  HL.on('formCollect', (hunt, old) => {
    if (!hunt) return;
    const bands = draft.map(b => ({
      id: b.id, species: String(b.species || '').trim() || 'Unknown', by: SHOOTERS.includes(b.by) ? b.by : 'Group',
      number: String(b.number || '').trim(), photo: b.photo || null,
    }));
    hunt.x = hunt.x || {};
    if (bands.length) hunt.x.bands = bands; else delete hunt.x.bands;
    const up = state.pending.photoUp;
    for (const b of bands) if (b.photo && draftNew.has(b.photo) && !up.includes(b.photo)) up.push(b.photo);   // uploads with this save's sync
    ctx = {
      id: hunt.id,
      species: new Set(old ? Object.keys(old.species || {}) : []),
      bands: new Set(bandsOf(old).map((b, i) => bandKey(old, b, i))),
      photos: bandsOf(old).map(b => b.photo).filter(Boolean),
    };
  });
  HL.on('saved', (hunt, info) => {
    if (!hunt) return;
    const c = ctx && ctx.id === hunt.id ? ctx : null;
    ctx = null;
    // Photo housekeeping: drop band photos that were removed, and local copies that never got used.
    const used = new Set(bandsOf(hunt).map(b => b.photo).filter(Boolean));
    let dirty = false;
    try {
      if (c) for (const id of c.photos) if (!used.has(id)) {
        if (!state.pending.photoDel.includes(id)) state.pending.photoDel.push(id);
        dropLocal(id); dirty = true;
      }
      for (const id of draftNew) if (!used.has(id)) {
        dropLocal(id);
        if (state.pending.photoUp.includes(id)) { state.pending.photoUp = state.pending.photoUp.filter(x => x !== id); dirty = true; }
      }
      if (dirty) commit();
    } catch (e) { console.error('trophies photos', e); }
    draftNew = new Set(); draft = [];

    // Reveals: species nobody had logged before, then any band that is new on this hunt.
    const isNew = !!(info && info.isNew);
    if (!c && !isNew) return;   // an edit we know nothing about: never replay old unlocks
    const before = info && info.speciesBefore && typeof info.speciesBefore.has === 'function' ? info.speciesBefore
      : new Set(hunts().filter(h => h.id !== hunt.id).flatMap(h => Object.keys(h.species || {})));
    for (const [s, n] of Object.entries(hunt.species || {})) if (n > 0 && !before.has(s) && !(c && c.species.has(s))) enqueue('species', s);
    bandsOf(hunt).forEach((b, i) => { const k = bandKey(hunt, b, i); if (!(c && c.bands.has(k))) enqueue('band', k); });
    if (queue.length) kick();
  });

  // ---------- hunt page ----------
  HL.on('detail', h => {
    const box = HL.slot('detail-extra', 'detail-bands'), bands = bandsOf(h);
    box.innerHTML = bands.length ? `<h2>Banded bird${bands.length > 1 ? 's' : ''}</h2>` + bands.map(b => `
      <div class="trp-dband">
        <div class="trp-dart${b.photo ? ' has-photo' : ''}"><span class="trp-bigring"></span>${b.photo ? `<img data-photo="${esc(b.photo)}" alt="Band photo">` : ''}</div>
        <div class="trp-dtext">
          <div class="trp-no">${b.number ? esc(b.number) : 'No number recorded'}</div>
          <div class="trp-s">${esc(b.species || 'Unknown')}</div>
          <div class="trp-m">Shot by ${esc(b.by || 'Group')}</div>
        </div>
        <div class="trp-tag">Rare</div>
      </div>`).join('') : '';
    try { hydratePhotos(box); } catch (e) {}
  });

  // ---------- trophy case (Stats, all time) ----------
  let caseHtml = null;
  function renderCase() {
    const box = HL.slot('stats-extra', 'trophy-case');
    const earned = allBands().reverse();   // newest first
    // No bands yet: no Trophy Case at all. It appears with the first band.
    if (!earned.length) { if (box.childElementCount) box.innerHTML = ''; caseHtml = null; return; }
    const locked = 0;
    const html = `<h2>Trophy case</h2>
      <div class="trp-sub">${earned.length ? `${earned.length} banded bird${earned.length === 1 ? '' : 's'} · all time` : 'No bands yet. The first one lands here.'}</div>
      <div class="trp-case">
        ${earned.map(({ band: b, hunt: h }) => `<button type="button" class="trp-slot earned" data-trp-hunt="${esc(h.id)}">
          <span class="trp-art${b.photo ? ' has-photo' : ''}"><span class="trp-bigring"></span>${b.photo ? `<img data-trp-photo="${esc(b.photo)}" alt="">` : ''}</span>
          <span class="trp-no">${b.number ? esc(b.number) : 'No number'}</span>
          <span class="trp-s">${esc(b.species || 'Unknown')}</span>
          <span class="trp-m">${esc(shortDate(h.date))}</span>
          <span class="trp-m">${esc(h.location || 'Unknown spot')}</span>
          <span class="trp-m">Shot by ${esc(b.by || 'Group')}</span>
        </button>`).join('')}
        ${Array.from({ length: locked }, () => `<div class="trp-slot locked" aria-label="Locked trophy slot">
          <span class="trp-art"><span class="trp-bigring"></span><span class="trp-lock">🔒</span></span>
          <span class="trp-no">Locked</span><span class="trp-m">Banded bird</span>
        </div>`).join('')}
      </div>`;
    if (html === caseHtml && box.childElementCount) return;   // leave loaded photos alone when nothing changed
    caseHtml = html; box.innerHTML = html;
    hydrateOwn(box);
  }
  function initCase() {
    HL.slot('stats-extra', 'trophy-case').addEventListener('click', e => {
      const t = e.target && e.target.closest ? e.target.closest('[data-trp-hunt]') : null;
      if (t && hunts().some(h => h.id === t.dataset.trpHunt)) openHunt(t.dataset.trpHunt, 'stats');
    });
  }

  HL.on('render', () => {
    try { renderCase(); } catch (e) { console.error('trophy case', e); }
    scan();
  });
  HL.on('view', () => { if (queue.length) kick(); });

  // ---------- public API ----------
  HL.limitsOf = limitsOf;
  HL.on('detail', h => {
    const box = HL.slot('detail-extra', 'detail-limits'), ls = limitsOf(h);
    box.innerHTML = ls.length ? '<h2>Limits</h2>' + ls.map(l => `<div class="trp-limrow"><b>${esc(l.who)} limit</b><span>${l.got} of ${l.need} ${esc(l.what)}</span></div>`).join('') : '';
  });
  HL.firstTaken = firstTaken;
  HL.speciesUnlocked = speciesUnlocked;
  HL.trophies = {
    bands: allBands,
    // Try a reveal without logging anything: HL.trophies.preview('band') or ('species').
    preview(type) {
      const real = allBands()[0], h = (real && real.hunt) || sorted()[0] || { id: 'preview', date: '', location: 'Lake Palestine' };
      if (type === 'species') {
        const name = speciesUnlocked().slice(-1)[0] || 'Pintail', ft = firstTaken(name);
        enqueue('species', 'preview:' + Date.now(), { name, hunt: ft ? ft.hunt : h, by: ft ? ft.by : 'Group', count: speciesUnlocked().length || 1 });
      } else {
        enqueue('band', 'preview:' + Date.now(), { band: real ? real.band : { species: 'Mallard', by: 'Lyno', number: '2187-44519', photo: null }, hunt: h });
      }
      kick(0);
    },
    replay() { seen = { species: new Set(), bands: new Set(), limits: new Set() }; saveSeen(); replayAll = true; },
    resetSeen() { try { localStorage.removeItem(SEEN_KEY); } catch (e) {} seen = null; },
    _t: { bandsOf, bandKey, shooterOf, lockedCount, speciesChoices, ensureSeen, scan, pump, queue, seenState: () => seen, showing: () => showing, dismiss },
  };

  try { initForm(); renderForm(); } catch (e) { console.error('trophies form', e); }
  try { initCase(); } catch (e) { console.error('trophy case', e); }
})();
