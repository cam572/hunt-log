// Home map: a stylized, Texas-only map with one pin per spot (that season's duck total on it).
// Zoomed out it is drawn from data/texas-geo.js (outline, lakes, rivers); zoomed in close it cross-fades
// to satellite. Tapping a pin flies to the spot and opens a sheet listing every hunt there.
(function () {
  'use strict';

  const TX = [[25.84, -106.66], [36.5, -93.51]];   // Texas' bounding box
  const GEO_SRC = 'data/texas-geo.js';
  const HOME_PAD = 12;        // px kept clear around Texas at the state view
  const SAT_ZOOM = 10.5;      // at or above this the satellite shows instead of the drawn map
  const SAT_PRELOAD = 9;      // start loading satellite tiles a little early so the fade has something to show
  const SPOT_ZOOM = 15.5;     // how tight a tapped pin zooms
  const EXIT_ZOOM = 12.5;     // zooming out past this with a spot open goes back to Texas
  const LABEL_ZOOM = 7.25;    // lake names appear from here
  const PIN_MIN = 44, PIN_MAX = 62, PIN_GAP = 6;
  // side: which way the name sits from the dot, so Dallas/Tyler and Austin/San Antonio stay apart
  const CITIES = [
    ['Tyler', 32.3513, -95.3011, 'r'], ['Austin', 30.2672, -97.7431, 'l'], ['Dallas', 32.7767, -96.797, 'l'],
    ['Houston', 29.7604, -95.3698, 'r'], ['San Antonio', 29.4241, -98.4936, 'l'],
    ['Lubbock', 33.5779, -101.8552, 'r'], ['Amarillo', 35.222, -101.8313, 'r'],
  ];

  let map, box, sat, satOn = false, satMode = null, satTimer, hideTimer;
  let geo = 'pending';        // pending | ready | failed
  let minHome = 5, fitted = false;
  let fly = null;             // { dir: 'in' | 'out', from, done, timer, onEnd } while a programmatic flight runs
  let sel = null;             // { id, phase: 'fly' | 'open' } the spot whose sheet is (about to be) open
  let sheet, popped = 0, cityMarkers = [];
  const recs = new Map();     // spot id -> { id, marker, lat, lng, name, total, count, size, dx, dy, key }

  const reduceMotion = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const finite = n => typeof n === 'number' && isFinite(n);
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

  // ---------- pin de-confliction (pure, also used by the node test) ----------
  // items: [{ x, y, r }] circles at their true pixel positions. Returns [{ x, y }] nudged so no two circles
  // come closer than `gap`, each staying as near its true position as it can. `rect` ({ x0, y0, x1, y1 }),
  // when given, keeps circles whose anchor is on screen fully on screen.
  function layout(items, gap, rect) {
    const n = items.length, P = items.map(it => ({ x: it.x, y: it.y }));
    const clamp = () => {
      if (!rect) return;
      for (let i = 0; i < n; i++) {
        const it = items[i];
        if (it.x < rect.x0 || it.x > rect.x1 || it.y < rect.y0 || it.y > rect.y1) continue;
        if (rect.x1 - rect.x0 >= 2 * it.r) P[i].x = Math.min(Math.max(P[i].x, rect.x0 + it.r), rect.x1 - it.r);
        if (rect.y1 - rect.y0 >= 2 * it.r) P[i].y = Math.min(Math.max(P[i].y, rect.y0 + it.r), rect.y1 - it.r);
      }
    };
    clamp();
    if (n < 2) return P;
    const SPRING_UNTIL = 180, MAX = 420;
    for (let k = 0; k < MAX; k++) {
      let moved = false;
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        let dx = P[j].x - P[i].x, dy = P[j].y - P[i].y, d = Math.hypot(dx, dy);
        const need = items[i].r + items[j].r + gap;
        if (d >= need - 0.01) continue;
        if (d < 1e-6) { const a = 2.39996 * (i * 7 + j * 13 + 1); dx = Math.cos(a); dy = Math.sin(a); d = 0; } else { dx /= d; dy /= d; }
        const push = (need - d) / 2 + 0.01;
        P[i].x -= dx * push; P[i].y -= dy * push; P[j].x += dx * push; P[j].y += dy * push;
        moved = true;
      }
      // A light pull home keeps the group compact around where the spots really are; the last passes only separate.
      if (k < SPRING_UNTIL) for (let i = 0; i < n; i++) { P[i].x += (items[i].x - P[i].x) * 0.03; P[i].y += (items[i].y - P[i].y) * 0.03; }
      clamp();
      if (!moved && k >= SPRING_UNTIL) break;
    }
    return P;
  }
  // Pin diameter from a duck total: grows with the square root, clamped to thumb size .. PIN_MAX.
  // top = the busiest spot's total, so the best spot of the season is always the biggest pin.
  function pinSize(total, top) {
    return Math.round(Math.max(PIN_MIN, Math.min(PIN_MAX, PIN_MIN + (PIN_MAX - PIN_MIN) * Math.sqrt(Math.max(0, total) / Math.max(1, top || 80)))));
  }
  // Flat delta-encoded [lng, lat] * q integers -> [[lat, lng], ...]
  function decode(a, q) {
    const out = []; let x = 0, y = 0;
    for (let i = 0; i + 1 < a.length; i += 2) { x += a[i]; y += a[i + 1]; out.push([y / q, x / q]); }
    return out;
  }

  // ---------- setup ----------
  function init() {
    box = $('map'); if (!box || map) return;
    if (!hasMap) { box.innerHTML = '<div class="empty">The map needs an internet connection.</div>'; return; }
    try { build(); } catch (e) {
      console.error('homemap init', e);
      if (!map) box.innerHTML = '<div class="empty">The map could not be loaded.</div>';
    }
  }

  function build() {
    const bounds = L.latLngBounds(TX);
    box.classList.add('hm');
    map = L.map(box, {
      zoomSnap: 0.25, zoomDelta: 0.5, minZoom: 4, maxZoom: 18,
      maxBounds: bounds.pad(0.12), maxBoundsViscosity: 1, bounceAtZoomLimits: false,
    });
    map.setView(bounds.getCenter(), 5, { animate: false });
    if (map.attributionControl) map.attributionControl.addAttribution('Natural Earth');

    // Everything drawn for the stylized view lives in one parent pane so it can fade as a whole.
    const styl = map.createPane('hmStyl'); styl.classList.add('hm-styl'); styl.style.zIndex = 250;
    [['hmGeo', 'hm-geo', 1], ['hmFx1', 'hm-fx hm-fx1', 2], ['hmFx2', 'hm-fx hm-fx2', 3], ['hmFx3', 'hm-fx hm-fx3', 4], ['hmLabels', 'hm-labels', 5]]
      .forEach(([name, cls, z]) => { const p = map.createPane(name, styl); p.className += ' ' + cls; p.style.zIndex = z; p.style.pointerEvents = 'none'; });

    // City names get their own pane above the pins so a pin can never cover one; it fades with the stylized map.
    const cp = map.createPane('hmCities'); cp.classList.add('hm-styl'); cp.style.zIndex = 640; cp.style.pointerEvents = 'none';
    cityMarkers = CITIES.map(([name, lat, lng, side]) => L.marker([lat, lng], {
      pane: 'hmCities', hmSide: side, interactive: false, keyboard: false,
      icon: L.divIcon({ className: 'hm-city hm-city-' + side, html: `<i></i><span>${esc(name)}</span>`, iconSize: [0, 0] }),
    }).addTo(map));

    try { sat = baseLayers().Satellite; } catch (e) { sat = null; }

    buildSheet();
    map.on('zoom', () => { applyMode(); zoomClass(); });
    map.on('moveend', onMoveEnd);
    map.on('resize', onResize);

    fitHome();
    applyMode(); zoomClass();
    loadGeo();
  }

  // ---------- Texas geography ----------
  function loadGeo() {
    if (window.HL_TX_GEO) return drawGeo(window.HL_TX_GEO);
    const s = document.createElement('script');
    s.src = GEO_SRC; s.async = true;
    s.onload = () => drawGeo(window.HL_TX_GEO);
    s.onerror = () => geoFailed();
    document.head.appendChild(s);
    setTimeout(() => { if (geo === 'pending') geoFailed(); }, 12000);   // a stalled download shouldn't leave an empty map
  }
  function geoFailed(e) {
    if (e) console.error('homemap geo', e);
    geo = 'failed'; box.classList.add('hm-nogeo');   // plain satellite map, still locked to Texas
    applyMode();
  }
  function drawGeo(g) {
    if (geo !== 'pending') return;
    if (!g || !Array.isArray(g.outline) || !g.outline.length) return geoFailed();
    try {
      const q = g.q || 1000;
      const R = L.svg({ pane: 'hmGeo', padding: 0.4 });
      const FX = ['hmFx1', 'hmFx2', 'hmFx3'].map(p => L.svg({ pane: p, padding: 0.2 }));
      const base = { renderer: R, interactive: false, smoothFactor: 1 };
      const rings = g.outline.map(r => decode(r, q));
      const land = rings.map(r => [r]);
      L.polygon(land, { ...base, stroke: false, fillColor: '#23281a', fillOpacity: 1 }).addTo(map);
      // the glow is three stacked strokes: cheaper on phones than an SVG blur
      [[11, 0.07], [6, 0.16], [1.6, 0.95]].forEach(([weight, opacity]) =>
        L.polygon(land, { ...base, fill: false, color: '#f47a1f', weight, opacity, lineJoin: 'round' }).addTo(map));

      const rivers = (g.rivers || []).map(r => ({ major: !!r[1], lines: (r[2] || []).map(l => decode(l, q)).filter(l => l.length > 1) }));
      rivers.filter(r => !r.major).forEach(r => L.polyline(r.lines, { ...base, color: '#7d9aa8', weight: 1, opacity: 0.5 }).addTo(map));
      rivers.filter(r => r.major).forEach(r => L.polyline(r.lines, { ...base, color: '#A5C4D4', weight: 2, opacity: 0.9, lineCap: 'round' }).addTo(map));

      const lakes = (g.lakes || []).map(l => ({ name: l[0], lat: l[1], lng: l[2], ring: decode(l[4] || [], q) })).filter(l => l.ring.length > 2);
      lakes.forEach(l => L.polygon(l.ring, { ...base, color: '#cfe2ec', weight: 1, opacity: 0.85, fillColor: '#7fa8bd', fillOpacity: 0.95 }).addTo(map));

      // Shimmer: three copies of the water with staggered dashes of light. Only each pane's opacity is
      // animated (see css), so the glints appear to run along the rivers without repainting anything.
      FX.forEach((renderer, i) => {
        const fx = { renderer, interactive: false, smoothFactor: 1, color: '#EDE8DB', lineCap: 'round', dashArray: '2 22', dashOffset: String(i * 8) };
        rivers.filter(r => r.major).forEach(r => L.polyline(r.lines, { ...fx, weight: 2.2, opacity: 0.9 }).addTo(map));
        lakes.forEach(l => L.polygon(l.ring, { ...fx, weight: 1.6, opacity: 0.9, dashArray: '2 13', dashOffset: String(i * 5),
          fillColor: '#EDE8DB', fillOpacity: i ? 0 : 0.22 }).addTo(map));
      });

      const named = new Set();
      lakes.forEach(l => {
        if (!l.name || named.has(l.name) || !finite(l.lat) || !finite(l.lng)) return;
        named.add(l.name);
        L.marker([l.lat, l.lng], { pane: 'hmLabels', interactive: false, keyboard: false,
          icon: L.divIcon({ className: 'hm-lake', html: `<span>${esc(l.name)}</span>`, iconSize: [0, 0] }) }).addTo(map);
      });
      geo = 'ready'; box.classList.add('hm-geo-ready');
    } catch (e) { geoFailed(e); }
  }

  // ---------- view: home, flights, stylized <-> satellite ----------
  function homeView() {
    const b = L.latLngBounds(TX), keep = map.options.minZoom;
    map.options.minZoom = 3;   // getBoundsZoom clamps to the current limits, so lift them while measuring
    let z; try { z = map.getBoundsZoom(b, false, L.point(HOME_PAD * 2, HOME_PAD * 2)); } finally { map.options.minZoom = keep; }
    if (!finite(z)) z = 5;
    const c = map.project(b.getSouthWest(), z).add(map.project(b.getNorthEast(), z)).divideBy(2);
    return { z, c: map.unproject(c, z) };
  }
  function sized() { const s = map.getSize(); return s.x > 0 && s.y > 0; }
  // Lock the map to Texas: the state view is as far out as it goes.
  function fitHome() {
    if (!sized()) return false;
    const h = homeView();
    minHome = h.z; map.setMinZoom(h.z);
    map.setView(h.c, h.z, { animate: false });
    fitted = true;
    return true;
  }
  function onResize() {
    if (!sized()) return;
    if (!fitted || (!sel && !fly && map.getZoom() <= minHome + 0.3)) { fitHome(); return; }
    const h = homeView(); minHome = h.z;
    if (map.getZoom() >= h.z) map.setMinZoom(h.z);
  }

  function applyMode() {
    if (!map) return;
    const z = map.getZoom();
    let want;
    if (geo === 'failed') want = true;
    else if (fly && fly.dir === 'in') want = z >= Math.min(fly.from + 1.5, SAT_ZOOM);   // the drawn map only scales so far before it looks rough
    else if (fly && fly.dir === 'out') want = true;                                      // it comes back once the flight lands
    else want = z >= SAT_ZOOM;
    // Tiles also load (unseen) at the state view, so a flight to a pin has imagery to zoom into.
    const need = want || !!fly || z >= SAT_PRELOAD || z <= minHome + 0.5;
    if (sat && need && !satOn) { clearTimeout(satTimer); satTimer = null; sat.addTo(map); satOn = true; }
    if (sat && !need && satOn && !satTimer) satTimer = setTimeout(() => {   // drop the tiles after the fade
      satTimer = null;
      if (satOn && satMode === false && !fly && map.getZoom() < SAT_PRELOAD && map.getZoom() > minHome + 0.5) { map.removeLayer(sat); satOn = false; }
    }, 700);
    if (want === satMode) return;
    satMode = want;
    box.classList.toggle('hm-sat', want);
    clearTimeout(hideTimer);
    if (want) hideTimer = setTimeout(() => box.classList.add('hm-sat-done'), 600);   // stop animating what can't be seen
    else box.classList.remove('hm-sat-done');
  }
  function zoomClass() { if (map) box.classList.toggle('hm-zin', map.getZoom() >= LABEL_ZOOM); }

  function cancelFly() {
    if (!fly) return;
    clearTimeout(fly.timer); if (fly.onEnd) map.off('moveend', fly.onEnd);
    fly = null;
  }
  function flyTo(center, zoom, dir, done) {
    cancelFly();
    try { map.stop(); } catch (e) {}   // settle any pan still coasting first, so its moveend isn't mistaken for ours
    const me = fly = { dir, from: map.getZoom(), done };
    applyMode();
    if (reduceMotion() || !sized()) { map.setView(center, zoom, { animate: false }); return endFly(me, false); }
    const duration = dir === 'in' ? 1.7 : 1.2;
    me.onEnd = () => endFly(me, false);
    map.once('moveend', me.onEnd);
    me.timer = setTimeout(() => endFly(me, true), duration * 1000 + 700);   // a touch mid-flight can swallow moveend
    map.flyTo(center, zoom, { duration, easeLinearity: 0.2 });
  }
  function endFly(me, late) {
    if (fly !== me) return;
    clearTimeout(me.timer); if (me.onEnd) map.off('moveend', me.onEnd);
    fly = null;
    if (late) { try { map.setView(map.getCenter(), map.getZoom(), { animate: false, reset: true }); } catch (e) {} }
    applyMode(); zoomClass(); relayout();
    if (me.done) me.done();
  }
  function flyHome() {
    if (!map) return;
    if (!sized()) { cancelFly(); fitted = false; return; }
    const h = homeView();
    flyTo(h.c, h.z, 'out', null);
  }
  function onMoveEnd() {
    if (fly) return;   // the flight's own handler takes it from here
    applyMode(); zoomClass(); relayout();
    if (sel && sel.phase === 'open' && map.getZoom() < EXIT_ZOOM) setTimeout(() => {
      if (sel && sel.phase === 'open' && !fly && map.getZoom() < EXIT_ZOOM) closeSpot(true);
    }, 0);
  }

  // ---------- pins ----------
  function iconHtml(r, pop) {
    const s = r.size, fs = Math.round(s * (String(r.total).length > 2 ? 0.3 : 0.38));
    const delay = pop ? `;animation-delay:${Math.min(popped++, 12) * 70}ms` : '';
    return `<i class="hm-lead"></i><i class="hm-dot"></i>` +
      `<div class="hm-badge" style="width:${s}px;height:${s}px;margin:${-s / 2}px 0 0 ${-s / 2}px;transform:translate(${r.dx}px,${r.dy}px)">` +
      `<div class="hm-bub${pop ? ' hm-pop' : ''}${r.total ? '' : ' hm-zero'}" style="font-size:${fs}px${delay}"><b>${r.total}</b></div></div>`;
  }
  const makeIcon = (r, pop) => L.divIcon({ className: 'hm-spot', html: iconHtml(r, pop), iconSize: [0, 0] });
  function paint(r) {   // push a record's nudge and selection onto its element
    const el = r.marker && r.marker.getElement(); if (!el) return;
    const badge = el.querySelector('.hm-badge'), lead = el.querySelector('.hm-lead');
    const d = Math.hypot(r.dx, r.dy);
    if (badge) badge.style.transform = `translate(${r.dx}px,${r.dy}px)`;
    if (lead) { lead.style.width = d.toFixed(1) + 'px'; lead.style.transform = `rotate(${Math.atan2(r.dy, r.dx).toFixed(4)}rad)`; }
    el.classList.toggle('hm-moved', d > 5);
    el.classList.toggle('hm-on', !!sel && sel.id === r.id);
  }
  function relayout(zoom) {
    if (!map || !recs.size) return;
    const z = finite(zoom) ? zoom : map.getZoom(), list = [...recs.values()];
    const items = list.map(r => { const p = map.project([r.lat, r.lng], z); return { x: p.x, y: p.y, r: r.size / 2 }; });
    let rect = null;
    if (!finite(zoom) && !fly && sized() && z <= minHome + 0.5) {   // at the state view nothing may hang off the edge
      const c = map.project(map.getCenter(), z), s = map.getSize();
      rect = { x0: c.x - s.x / 2 + 3, y0: c.y - s.y / 2 + 3, x1: c.x + s.x / 2 - 3, y1: c.y + s.y / 2 - 3 };
    }
    const out = layout(items, PIN_GAP, rect);
    list.forEach((r, i) => {
      const dx = Math.round(out[i].x - items[i].x), dy = Math.round(out[i].y - items[i].y);
      r.dx = finite(dx) ? dx : 0; r.dy = finite(dy) ? dy : 0;
      paint(r);
    });
    // City names sit above the pins and move to whichever side of their dot is clear of them.
    cityMarkers.forEach(m => {
      const el = m.getElement(), sp = el && el.querySelector('span'); if (!sp) return;
      const c = map.project(m.getLatLng(), z), w = (sp.offsetWidth || 60) + 2, home = m.options.hmSide || 'r';
      const boxes = { r: [c.x + 5, c.y - 9, c.x + 10 + w, c.y + 9], l: [c.x - 10 - w, c.y - 9, c.x - 5, c.y + 9],
        t: [c.x - w / 2, c.y - 27, c.x + w / 2, c.y - 8], b: [c.x - w / 2, c.y + 8, c.x + w / 2, c.y + 27] };
      // clearance = how far the label box stays from the nearest pin (negative when it sits on one)
      const clear = ([x0, y0, x1, y1]) => Math.min(99, ...list.map((r, i) => { const px = out[i].x, py = out[i].y;
        const nx = Math.max(x0, Math.min(px, x1)), ny = Math.max(y0, Math.min(py, y1));
        return Math.hypot(px - nx, py - ny) - r.size / 2 - 2; }));
      const order = [home, ...['r', 'l', 't', 'b'].filter(k => k !== home)];
      const side = order.find(k => clear(boxes[k]) >= 0) || order.slice().sort((p, q) => clear(boxes[q]) - clear(boxes[p]))[0];
      ['r', 'l', 't', 'b'].forEach(k => el.classList.toggle('hm-city-' + k, k === side));
    });
  }

  function setHint() {
    const el = $('map-hint'); if (!el) return;
    el.textContent = !state.spots.length ? 'No spots yet. Tap “Add a spot” to pin your lake or pond.'
      : sel ? 'Close the panel or zoom out to go back to Texas.'
      : 'Tap a pin to fly to that spot and see its hunts.';
  }

  function render() {
    setHint();
    if (!map) return;
    const hunts = visibleHunts(), by = new Map();
    hunts.forEach(h => { if (!h.spotId) return; let a = by.get(h.spotId); if (!a) by.set(h.spotId, a = []); a.push(h); });
    const live = new Set(), tot = a => a.reduce((n, h) => n + sum(h.species || {}), 0);
    const top = Math.max(0, ...state.spots.map(s => (s && by.get(s.id) ? tot(by.get(s.id)) : 0)));
    state.spots.forEach(s => {
      if (!s || !s.id || !finite(s.lat) || !finite(s.lng)) return;
      live.add(s.id);
      const here = by.get(s.id) || [], total = tot(here);
      const size = pinSize(total, top), key = `${size}|${total}`;
      let r = recs.get(s.id);
      if (!r) {
        r = { id: s.id, lat: s.lat, lng: s.lng, name: s.name, total, count: here.length, size, dx: 0, dy: 0, key };
        r.marker = L.marker([s.lat, s.lng], { icon: makeIcon(r, true), title: s.name, riseOnHover: true }).addTo(map);
        r.marker.on('click', () => select(s.id));
        recs.set(s.id, r);
        return;
      }
      if (r.lat !== s.lat || r.lng !== s.lng) { r.lat = s.lat; r.lng = s.lng; r.marker.setLatLng([s.lat, s.lng]); }
      r.count = here.length;
      if (r.name !== s.name) { r.name = s.name; const el = r.marker.getElement(); if (el) el.title = s.name; r.marker.options.title = s.name; }
      if (r.key !== key) { r.key = key; r.total = total; r.size = size; r.marker.setIcon(makeIcon(r, false)); }
    });
    recs.forEach((r, id) => { if (!live.has(id)) { map.removeLayer(r.marker); recs.delete(id); } });
    popped = 0;
    relayout(sel && sel.phase === 'fly' && fly ? SPOT_ZOOM : undefined);
    if (sel) { if (recs.has(sel.id)) fillSheet(); else closeSpot(true); }
  }

  // ---------- spot sheet ----------
  function buildSheet() {
    sheet = document.createElement('div');
    sheet.className = 'hm-sheet';
    sheet.setAttribute('role', 'dialog');
    box.appendChild(sheet);
    L.DomEvent.disableClickPropagation(sheet);
    L.DomEvent.disableScrollPropagation(sheet);
    sheet.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b || !sel) return;
      const spot = state.spots.find(s => s.id === sel.id);
      if (b.dataset.hmHunt) return openHunt(b.dataset.hmHunt, 'home');
      const act = b.dataset.hm;
      if (act === 'close') return closeSpot(true);
      if (!spot) return closeSpot(true);
      if (act === 'log') openForm(spot.id);
      else if (act === 'edit') openSpotPicker(spot);
      else if (act === 'del') deleteSpot(spot.id);   // render() closes the sheet once the spot is gone
    });
  }
  function seasonText() {
    try { const s = HL.season(); return s === 'all' ? 'all time' : seasonLabel(s) + ' season'; } catch (e) { return ''; }
  }
  function fillSheet() {
    if (!sheet || !sel) return;
    const spot = state.spots.find(s => s.id === sel.id); if (!spot) return;
    const hunts = visibleHunts().filter(h => h.spotId === spot.id);
    const total = hunts.reduce((a, h) => a + sum(h.species || {}), 0), season = seasonText();
    const old = sheet.querySelector('.hm-list'), top = old ? old.scrollTop : 0;
    const rows = hunts.map(h => {
      const crew = HL.crewOf(h), n = sum(h.species || {});
      const who = crew.length ? crew.map(esc).join(', ') : h.hunters ? plural(h.hunters, 'hunter') : 'Crew not logged';
      return `<button type="button" class="hm-row" data-hm-hunt="${esc(h.id)}"><span class="hm-when">${esc(fmtDate(h.date))}</span>` +
        `<span class="hm-who">${who}</span><span class="hm-n"><b>${n}</b> ${n === 1 ? 'duck' : 'ducks'}</span></button>`;
    }).join('');
    sheet.setAttribute('aria-label', spot.name);
    sheet.innerHTML =
      `<div class="hm-head"><div class="hm-title"><b>${esc(spot.name)}</b>` +
      `<span>${plural(hunts.length, 'hunt')}${season ? ' · ' + esc(season) : ''}</span></div>` +
      `<div class="hm-total"><b>${total}</b><span>${total === 1 ? 'duck' : 'ducks'}</span></div>` +
      `<button type="button" class="hm-x" data-hm="close" aria-label="Close and go back to Texas">×</button></div>` +
      `<div class="hm-list">${rows || `<div class="hm-none">No hunts here${season ? ' for ' + esc(season) : ''} yet.</div>`}</div>` +
      `<div class="hm-actions"><button type="button" class="go" data-hm="log">Log hunt here</button>` +
      `<button type="button" data-hm="edit">Edit</button><button type="button" class="danger" data-hm="del">Delete</button></div>`;
    const list = sheet.querySelector('.hm-list'); if (list && top) list.scrollTop = top;
  }
  function select(id) {
    if (!map) return;
    const spot = state.spots.find(s => s.id === id), r = recs.get(id);
    if (!spot || !r) return;
    if (sel && sel.id === id && sel.phase === 'open') return;
    sel = { id, phase: 'fly' };
    sheet.classList.remove('open'); box.classList.remove('hm-open');
    fillSheet(); setHint();
    recs.forEach(x => { x.marker.setZIndexOffset(x.id === id ? 1000 : 0); });
    const z = Math.max(SPOT_ZOOM, Math.min(map.getZoom(), 17));
    // Centre the spot in the part of the map the sheet leaves uncovered.
    const lift = sized() ? Math.min(sheet.offsetHeight || 0, map.getSize().y * 0.62) / 2 : 0;
    const center = map.unproject(map.project([r.lat, r.lng], z).add([0, lift]), z);
    flyTo(center, z, 'in', () => {
      if (!sel || sel.id !== id) return;
      if (sized() && map.getZoom() < EXIT_ZOOM) { sel = null; paintAll(); setHint(); return; }   // the flight was interrupted
      sel.phase = 'open';
      sheet.classList.add('open'); box.classList.add('hm-open');
    });
    if (fly) relayout(z);   // nudged pins glide onto their real positions while the map flies in
  }
  function paintAll() { recs.forEach(r => { if (!sel) r.marker.setZIndexOffset(0); paint(r); }); }
  function closeSpot(goHome) {
    sel = null;
    if (sheet) sheet.classList.remove('open');
    box.classList.remove('hm-open');
    paintAll(); setHint();
    if (goHome) flyHome();
  }

  HL.homeMap = {
    init, render,
    resize() {
      if (!map) return;
      map.invalidateSize();
      if (!fitted && fitHome()) { applyMode(); zoomClass(); relayout(); }
    },
    // Called after a spot is saved from the picker: show it.
    focusSpot(spot) {
      if (!map || !spot) return;
      map.invalidateSize();
      if (!fitted) fitHome();
      if (!recs.has(spot.id)) render();
      if (sel && sel.id === spot.id) sel.phase = 'fly';   // it may have moved: fly again
      select(spot.id);
    },
    _layout: layout, _pinSize: pinSize, _decode: decode,   // exposed for tests
  };
})();
