// Memories: "On this day" cards on Home, and "Add a hunt from photos" (date + place read from the photos' EXIF).
(function () {
  'use strict';

  // ======================= pure logic (also run under node for tests) =======================

  const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };

  // Finds the TIFF block that holds EXIF. Returns { start, end } byte offsets or null.
  function findTiff(u8) {
    const len = u8.length;
    if (len < 12) return null;
    const isExifAt = p => p + 6 <= len && u8[p] === 0x45 && u8[p + 1] === 0x78 && u8[p + 2] === 0x69 && u8[p + 3] === 0x66 && u8[p + 4] === 0 && u8[p + 5] === 0;
    if (u8[0] === 0xFF && u8[1] === 0xD8) {            // JPEG: walk the segments up to the image data
      let off = 2, guard = 0;
      while (off + 4 <= len && guard++ < 2000) {
        if (u8[off] !== 0xFF) break;
        const m = u8[off + 1];
        if (m === 0xFF) { off++; continue; }           // fill byte
        if (m === 0x01 || (m >= 0xD0 && m <= 0xD8)) { off += 2; continue; }   // markers with no length
        if (m === 0xD9 || m === 0xDA) break;           // end of image / start of scan
        const size = (u8[off + 2] << 8) | u8[off + 3];
        if (size < 2) break;
        if (m === 0xE1 && size >= 8 && isExifAt(off + 4)) return { start: off + 10, end: Math.min(len, off + 2 + size) };
        off += 2 + size;
      }
      return null;
    }
    // Not a JPEG (HEIC, PNG, …): look for an "Exif\0\0" + TIFF header near the front. Best effort only.
    const max = Math.min(len - 14, 262144);
    for (let p = 0; p < max; p++) {
      if (u8[p] !== 0x45 || !isExifAt(p)) continue;
      const a = u8[p + 6], b = u8[p + 7], c = u8[p + 8], d = u8[p + 9];
      if ((a === 0x49 && b === 0x49 && c === 0x2A && d === 0) || (a === 0x4D && b === 0x4D && c === 0 && d === 0x2A)) return { start: p + 6, end: len };
    }
    return null;
  }

  // "2025:11:23 06:41:10" -> { date: '2025-11-23', time: '06:41:10' }
  function parseExifDate(s) {
    const m = /^\s*(\d{4})[:\-\/](\d{2})[:\-\/](\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(String(s || ''));
    if (!m) return null;
    const y = +m[1], mo = +m[2], d = +m[3];
    if (y < 1990 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    const dt = new Date(y, mo - 1, d);
    if (dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;          // e.g. Feb 31
    const out = { date: `${m[1]}-${m[2]}-${m[3]}` };
    if (m[4] !== undefined && +m[4] < 24 && +m[5] < 60) out.time = `${m[4]}:${m[5]}:${m[6] && +m[6] < 60 ? m[6] : '00'}`;
    return out;
  }

  // Reads capture date and GPS from image bytes (ArrayBuffer or Uint8Array).
  // Returns {} when there is nothing usable; never throws.
  function readExif(input) {
    const out = {};
    try {
      const u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
      const t = findTiff(u8);
      if (!t || t.end - t.start < 8) return out;
      const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
      const T = t.start, END = t.end;
      const bo = dv.getUint16(T, false);
      if (bo !== 0x4949 && bo !== 0x4D4D) return out;
      const le = bo === 0x4949;
      if (dv.getUint16(T + 2, le) !== 42) return out;
      const u16 = p => dv.getUint16(p, le), u32 = p => dv.getUint32(p, le);

      const readIFD = rel => {                         // tag -> { type, count, pos (absolute position of the data) }
        const tags = {}, p = T + rel;
        if (!(rel >= 8) || p + 2 > END) return tags;
        const n = u16(p);
        if (n > 1000) return tags;
        for (let i = 0; i < n; i++) {
          const e = p + 2 + i * 12;
          if (e + 12 > END) break;
          const type = u16(e + 2), count = u32(e + 4), size = TYPE_SIZE[type];
          if (!size || count > 65536) continue;
          const total = size * count;
          const pos = total <= 4 ? e + 8 : T + u32(e + 8);
          if (pos < T || pos + total > END) continue;
          const tag = u16(e);
          if (!(tag in tags)) tags[tag] = { type, count, pos };
        }
        return tags;
      };
      const ascii = e => {
        if (!e || (e.type !== 2 && e.type !== 7 && e.type !== 1)) return '';
        let s = '';
        for (let i = 0; i < e.count; i++) { const c = u8[e.pos + i]; if (!c) break; s += String.fromCharCode(c); }
        return s.trim();
      };
      const pointer = e => (e && e.count === 1 && (e.type === 4 || e.type === 3)) ? (e.type === 4 ? u32(e.pos) : u16(e.pos)) : 0;
      const dms = e => {                               // three rationals: degrees, minutes, seconds
        if (!e || (e.type !== 5 && e.type !== 10) || e.count < 1) return NaN;
        let v = 0;
        for (let i = 0; i < Math.min(3, e.count); i++) {
          const num = e.type === 5 ? u32(e.pos + i * 8) : dv.getInt32(e.pos + i * 8, le);
          const den = e.type === 5 ? u32(e.pos + i * 8 + 4) : dv.getInt32(e.pos + i * 8 + 4, le);
          if (den === 0) { if (num === 0) continue; return NaN; }
          v += (num / den) / [1, 60, 3600][i];
        }
        return v;
      };

      const ifd0 = readIFD(u32(T + 4));
      const exifAt = pointer(ifd0[0x8769]);
      const exif = exifAt ? readIFD(exifAt) : {};
      const when = parseExifDate(ascii(exif[0x9003])) || parseExifDate(ascii(exif[0x9004])) || parseExifDate(ascii(ifd0[0x0132]));
      if (when) { out.date = when.date; if (when.time) out.time = when.time; }

      const gpsAt = pointer(ifd0[0x8825]);
      if (gpsAt) {
        const g = readIFD(gpsAt);
        const latRef = ascii(g[1]).charAt(0).toUpperCase(), lngRef = ascii(g[3]).charAt(0).toUpperCase();
        let lat = dms(g[2]), lng = dms(g[4]);
        if ((latRef === 'N' || latRef === 'S') && (lngRef === 'E' || lngRef === 'W') && isFinite(lat) && isFinite(lng)) {
          if (latRef === 'S') lat = -lat;
          if (lngRef === 'W') lng = -lng;
          if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0)) { out.lat = lat; out.lng = lng; }
        }
      }
    } catch (e) { /* unexpected layout: report whatever was found so far */ }
    return out;
  }

  function distKm(a, b) {
    const R = 6371, rad = x => x * Math.PI / 180;
    const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  // Closest saved spot within maxKm of any of the photo positions, or null.
  function nearestSpot(spots, points, maxKm) {
    let best = null, bestD = Infinity;
    for (const s of spots || []) {
      if (!s || !isFinite(s.lat) || !isFinite(s.lng)) continue;
      for (const p of points || []) { const d = distKm(s, p); if (d < bestD) { bestD = d; best = s; } }
    }
    return best && bestD <= (maxKm == null ? 2 : maxKm) ? { spot: best, km: bestD } : null;
  }

  const localDate = ms => { const d = new Date(ms), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };

  // metas: [{ date?, time?, lat?, lng?, lastModified? }] one per photo.
  // -> { date, dateFrom: 'exif'|'file'|null, points: [{lat,lng}] earliest first }
  function summarize(metas) {
    const list = (metas || []).filter(Boolean);
    const key = m => (m.date ? m.date + ' ' + (m.time || '00:00:00') : '9999');
    const exif = list.filter(m => m.date).sort((a, b) => key(a).localeCompare(key(b)));
    const files = list.filter(m => isFinite(m.lastModified) && m.lastModified > 0).sort((a, b) => a.lastModified - b.lastModified);
    const res = { date: null, dateFrom: null, points: [] };
    if (exif.length) { res.date = exif[0].date; res.dateFrom = 'exif'; }
    else if (files.length) { res.date = localDate(files[0].lastModified); res.dateFrom = 'file'; }
    res.points = list.filter(m => isFinite(m.lat) && isFinite(m.lng))
      .sort((a, b) => key(a).localeCompare(key(b))).map(m => ({ lat: m.lat, lng: m.lng }));
    return res;
  }

  // Past hunts on the same month and day as todayStr ('YYYY-MM-DD'), newest first.
  function onThisDay(hunts, todayStr) {
    const md = todayStr.slice(5), yr = todayStr.slice(0, 4);
    return (hunts || []).filter(h => h && typeof h.date === 'string' && h.date.slice(5) === md && h.date.slice(0, 4) < yr)
      .sort((a, b) => b.date.localeCompare(a.date) || String(b.id).localeCompare(String(a.id)));
  }

  const api = { readExif, parseExifDate, findTiff, distKm, nearestSpot, summarize, onThisDay, localDate };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window === 'undefined' || typeof document === 'undefined' || !window.HL) return;

  // ======================= app wiring =======================

  const HL = window.HL;
  HL.memories = api;
  const DEMO_MODE = /[?&]demo=1/.test(location.search);
  const DISMISS_KEY = DEMO_MODE ? 'huntlog.demo.memories' : 'huntlog.memories';
  const NEAR_KM = 2, HEAD_BYTES = 524288, MAX_CARDS = 3;
  const maxPhotos = () => (typeof MAX_PHOTOS === 'number' ? MAX_PHOTOS : 5);
  const say = msg => { try { toast(msg); } catch (e) {} };

  // ---------- On this day ----------
  function todayStr() {
    // ?demo=1&memday=MM-DD pretends today is that day, to preview the card on sample data.
    const m = DEMO_MODE && /[?&]memday=(\d{2}-\d{2})\b/.exec(location.search);
    const t = today();
    return m ? t.slice(0, 5) + m[1] : t;
  }
  function dismissed(day) {
    try { const d = JSON.parse(localStorage.getItem(DISMISS_KEY)); if (d && d.day === day && Array.isArray(d.ids)) return d.ids; } catch (e) {}
    return [];
  }
  function dismiss(day, id) {
    try { localStorage.setItem(DISMISS_KEY, JSON.stringify({ day, ids: [...new Set([...dismissed(day), id])] })); } catch (e) {}
  }

  let lastHtml = null;
  function renderMemories() {
    const box = HL.slot('home-top', 'memories');
    const day = todayStr(), hidden = dismissed(day);
    const list = onThisDay(state.hunts, day).filter(h => !hidden.includes(h.id)).slice(0, MAX_CARDS);
    const html = list.map(h => {
      const year = Number(h.date.slice(0, 4)), ago = Number(day.slice(0, 4)) - year;
      const birds = sum(h.species || {}), crew = HL.crewOf(h);
      const top = Object.entries(h.species || {}).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([s, n]) => `${n} ${esc(s)}`).join(', ');
      const who = crew.length ? crew.map(esc).join(', ') : h.hunters ? `${h.hunters} hunter${h.hunters > 1 ? 's' : ''}` : '';
      const photo = (h.photos || [])[0];
      return `<div class="card mem-card" data-mem="${esc(h.id)}" role="button" tabindex="0">
        <button type="button" class="mem-x" data-mem-x="${esc(h.id)}" aria-label="Hide this memory for today">×</button>
        <div class="mem-kicker">On this day, ${year}<span> · ${ago} year${ago === 1 ? '' : 's'} ago</span></div>
        <div class="mem-row">
          ${photo ? `<img class="mem-photo" data-photo="${esc(photo)}" alt="Photo from this hunt">` : ''}
          <div class="mem-body">
            <div class="loc">${esc(h.location || 'A hunt')}</div>
            <div class="meta">${birds} bird${birds === 1 ? '' : 's'}${who ? ' · ' + who : ''}</div>
            ${top ? `<div class="meta mem-species">${top}</div>` : ''}
            <div class="more">View hunt ›</div>
          </div>
        </div>
      </div>`;
    }).join('');
    if (html === lastHtml && box.childElementCount === list.length) return;
    lastHtml = html; box.innerHTML = html;
    if (list.length) { try { hydratePhotos(box); } catch (e) {} }
  }
  function memClick(e) {
    if (e.type === 'keydown' && !(e.target.matches && e.target.matches('[data-mem]'))) return;   // buttons handle their own keys
    const x = e.target.closest('[data-mem-x]');
    if (x) { e.stopPropagation(); dismiss(todayStr(), x.dataset.memX); lastHtml = null; renderMemories(); return; }
    const card = e.target.closest('[data-mem]'); if (!card) return;
    if (e.type === 'keydown') { if (e.key !== 'Enter' && e.key !== ' ') return; e.preventDefault(); }
    e.stopPropagation();   // a tap on the photo opens the hunt, not the full-screen photo
    if (state.hunts.some(h => h.id === card.dataset.mem)) openHunt(card.dataset.mem, 'home');
  }

  // ---------- Add from photos ----------
  let fromPhotos = null;   // set just before our own openForm() so the formOpen handler knows it is ours
  let busy = false;

  function renderAddButton() {
    HL.slot('home-top', 'memories');   // keep the memory cards above the button
    const box = HL.slot('home-top', 'add-from-photos');
    if (box.dataset.ready) return;
    box.dataset.ready = '1';
    box.innerHTML = `<button type="button" class="afp-btn">＋ Add a hunt from photos</button>
      <input type="file" class="afp-file hidden" accept="image/*" multiple>`;
    const btn = box.querySelector('.afp-btn'), input = box.querySelector('.afp-file');
    btn.addEventListener('click', () => { if (!busy) input.click(); });
    input.addEventListener('change', async () => {
      const files = [...(input.files || [])];
      input.value = '';
      if (!files.length || busy) return;
      busy = true; btn.disabled = true; btn.textContent = 'Reading photos…';
      try { await startFromPhotos(files); }
      catch (e) { console.error('add from photos', e); say('Could not read those photos'); }
      finally { busy = false; btn.disabled = false; btn.textContent = '＋ Add a hunt from photos'; }
    });
  }

  async function readMeta(file) {
    const meta = { lastModified: Number(file.lastModified) || 0 };
    try {
      const buf = await file.slice(0, HEAD_BYTES).arrayBuffer();
      Object.assign(meta, readExif(buf));
    } catch (e) { /* unreadable: fall back to the file date */ }
    return meta;
  }

  async function startFromPhotos(all) {
    const files = all.filter(f => !f.type || /^image\//.test(f.type)).slice(0, maxPhotos());
    if (!files.length) return;
    const dropped = all.length - files.length;
    // Read the originals first: the app's shrink step re-encodes photos and drops their metadata.
    const info = summarize(await Promise.all(files.map(readMeta)));
    const todayIs = today();
    if (info.date && info.date > todayIs) { info.date = null; info.dateFrom = null; }
    const near = info.points.length ? nearestSpot(state.spots, info.points, NEAR_KM) : null;
    info.spot = near ? near.spot : null;
    info.at = !near && info.points.length ? info.points[0] : null;
    info.dropped = dropped;

    fromPhotos = info;
    try { openForm(); } finally { fromPhotos = null; }
    if (info.date) $('f-date').value = info.date;
    if (info.spot) renderSpotSelect(info.spot.id);
    else if (info.at) renderSpotSelect('');           // the photos were somewhere else: do not keep a default spot
    renderFormNote(info);
    await addPhotos(files);
    if (dropped > 0) say(`Only ${maxPhotos()} photos per hunt`);
  }

  function clearFormNote() {
    const box = document.getElementById('form-fromphotos');
    if (box) box.innerHTML = '';
  }
  function renderFormNote(info) {
    const box = HL.slot('form-extra', 'form-fromphotos');
    const got = [];
    if (info.dateFrom === 'exif') got.push('Date');
    if (info.spot) got.push('location');
    let note;
    if (got.length) note = `${got.join(' and ')} filled in from your photos. Check ${got.length > 1 ? 'them' : 'it'} before saving.`;
    else note = 'Photos added.';
    if (info.dateFrom === 'file') note += ' The photos had no capture date, so the date is a guess from the files. Check it.';
    else if (!info.date) note += ' The photos had no date, so set it by hand.';
    if (!info.spot && !info.at) note += ' The photos had no location saved in them, so pick the spot yourself.';
    const dup = info.date ? state.hunts.filter(h => h.date === info.date) : [];
    if (dup.length) note += ` Heads up: ${dup.length === 1 ? 'a hunt is' : dup.length + ' hunts are'} already logged on this date.`;
    box.innerHTML = `<div class="afp-note">
        <div class="afp-text">📷 ${esc(note)}</div>
        ${info.at ? `<div class="afp-pin"><span>These photos were taken at a new place. Pin it?</span>
          <button type="button" class="afp-pin-btn">📍 Pin this spot</button></div>` : ''}
      </div>`;
    const pin = box.querySelector('.afp-pin-btn');
    if (pin) pin.addEventListener('click', () => {
      openSpotPicker(null, spot => {
        renderSpotSelect(spot.id);
        const row = box.querySelector('.afp-pin');
        if (row) row.innerHTML = `<span>Pinned as ${esc(spot.name)}.</span>`;
      }, { lat: info.at.lat, lng: info.at.lng });
    });
  }

  // ---------- hooks ----------
  HL.on('render', () => { renderMemories(); renderAddButton(); });
  HL.on('view', v => { if (v === 'home') renderMemories(); });
  HL.on('formOpen', () => { if (!fromPhotos) clearFormNote(); });
  HL.on('saved', clearFormNote);

  const box = HL.slot('home-top', 'memories');
  box.addEventListener('click', memClick);
  box.addEventListener('keydown', memClick);
})();
