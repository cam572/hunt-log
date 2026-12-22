// Season Recap: tap-through story cards for a finished (or in-progress) season, with a per-card
// soundtrack, a shareable summary image, and the "Season soundtrack" upload screen.
//   Pops up once per device per season after the season ends; always available in Stats.
//   Songs: private Supabase Storage bucket 'music', path '<seasonYear>/<cardKey>-<uid>.mp3';
//          metadata in HL.meta('songs:' + seasonYear) = { [cardKey]: { title, artist, path } }.
//   HL.recap = { open(year), openMusic(year), computeRecap, seasonEnded }
(function () {
  'use strict';

  /* ================================ pure stats (node-testable) ================================ */
  const PEOPLE = ['Cammy', 'Lyno', 'TC'];
  const yearOf = date => { const p = String(date).split('-').map(Number); return p[1] >= 7 ? p[0] : p[0] - 1; };
  const labelOf = y => `${y}–${String((y + 1) % 100).padStart(2, '0')}`;
  const num = v => (typeof v === 'number' && isFinite(v) && v > 0 ? v : 0);
  const birdsOf = h => Object.values(h.species || {}).reduce((a, n) => a + num(n), 0);
  const validHunt = h => h && typeof h.date === 'string' && /^\d{4}-\d{2}/.test(h.date);
  function defShotsOf(h) {
    const sh = h.x && h.x.shots, sp = h.species || {}, t = {};
    if (sh) for (const o of Object.values(sh)) for (const [s, n] of Object.entries(o || {})) t[s] = (t[s] || 0) + n;
    const same = sh && Object.keys({ ...t, ...sp }).every(s => (t[s] || 0) === (sp[s] || 0));
    return same ? sh : { Group: { ...sp } };
  }
  const defCrewOf = h => (h.x && h.x.crew) || [];
  const pad = n => String(n).padStart(2, '0');
  const leap = y => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

  // A season (start year y) has ended once today is past the last day of February of y+1, or a newer
  // season has started (by the calendar, or because somebody already logged a hunt in one).
  function seasonEnded(year, todayStr, hunts) {
    const lastFeb = `${year + 1}-02-${leap(year + 1) ? 29 : 28}`;
    if (String(todayStr) > lastFeb) return true;
    return (hunts || []).some(h => validHunt(h) && yearOf(h.date) > year);
  }

  // Everything the recap cards show, for one season. opts (all optional): { shotsOf, crewOf,
  // milesTotals(hunts) -> { perPerson, group }, people: [names] }.
  function computeRecap(allHunts, seasonYear, spots, opts) {
    opts = opts || {};
    const shotsOf = opts.shotsOf || defShotsOf, crewOf = opts.crewOf || defCrewOf;
    const people = opts.people || PEOPLE;
    const year = Number(seasonYear);
    const all = (allHunts || []).filter(validHunt);
    const spotById = new Map(), spotByName = new Map();
    (spots || []).forEach(s => { if (s && s.id) { spotById.set(s.id, s); if (s.name) spotByName.set(String(s.name).trim().toLowerCase(), s); } });
    const placeOf = h => {
      const name = String(h.location || '').trim();
      const spot = spotById.get(h.spotId) || (!h.spotId && spotByName.get(name.toLowerCase())) || null;
      if (spot) return { key: 's:' + spot.id, name: spot.name || name || 'Unknown spot' };
      if (h.spotId) return { key: 's:' + h.spotId, name: name || 'Unknown spot' };
      return { key: 'n:' + name.toLowerCase(), name: name || 'Unknown spot' };
    };
    const byDate = (a, b) => a.date.localeCompare(b.date) || String(a.id).localeCompare(String(b.id));
    const cur = all.filter(h => yearOf(h.date) === year).sort(byDate);
    const earlier = all.filter(h => yearOf(h.date) < year);
    const prevYear = earlier.length ? Math.max(...earlier.map(h => yearOf(h.date))) : null;
    const prev = prevYear === null ? [] : earlier.filter(h => yearOf(h.date) === prevYear);

    function miles(list) {
      if (typeof opts.milesTotals !== 'function' || !list.length) return null;
      try {
        const r = opts.milesTotals(list); if (!r) return null;
        const per = {}; let s = 0, any = false;
        for (const [k, v] of Object.entries(r.perPerson || {})) { const n = Number(v); if (isFinite(n)) { per[k] = n; s += n; any = true; } }
        const g = Number(r.group);
        if (!any && !isFinite(g)) return null;
        return { crew: r.group != null && isFinite(g) ? g : s, perPerson: per };
      } catch (e) { return null; }
    }
    function summarize(list) {
      const species = {}, perPerson = {}, attended = {}, places = new Map(), days = new Set();
      people.forEach(p => { perPerson[p] = 0; attended[p] = 0; });
      let ducks = 0, group = 0;
      for (const h of list) {
        const n = birdsOf(h); ducks += n; days.add(h.date);
        for (const [s, c] of Object.entries(h.species || {})) if (num(c)) species[s] = (species[s] || 0) + c;
        let shots; try { shots = shotsOf(h) || {}; } catch (e) { shots = { Group: h.species || {} }; }
        for (const [who, o] of Object.entries(shots)) {
          const c = Object.values(o || {}).reduce((a, v) => a + num(v), 0);
          if (who === 'Group') group += c; else perPerson[who] = (perPerson[who] || 0) + c;
        }
        let crew; try { crew = crewOf(h) || []; } catch (e) { crew = []; }
        crew.forEach(p => { attended[p] = (attended[p] || 0) + 1; });
        const pl = placeOf(h), rec = places.get(pl.key) || { key: pl.key, name: pl.name, hunts: 0, ducks: 0 };
        rec.hunts++; rec.ducks += n; places.set(pl.key, rec);
      }
      return { hunts: list.length, ducks, species, speciesCount: Object.keys(species).length, days: days.size,
        perPerson, attended, group, places, miles: miles(list) };
    }

    const c = summarize(cur), p = prev.length ? summarize(prev) : null;
    const topSpecies = Object.entries(c.species).map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    const spotList = [...c.places.values()].sort((a, b) => b.ducks - a.ducks || b.hunts - a.hunts || a.name.localeCompare(b.name));
    let best = null;
    for (const h of cur) if (!best || birdsOf(h) >= birdsOf(best)) best = h;   // ties go to the later hunt
    const bestHunt = best && {
      id: best.id, date: best.date, location: placeOf(best).name, ducks: birdsOf(best), crew: [...(defCrewOf(best))],
      species: Object.entries(best.species || {}).filter(([, n]) => num(n)).map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    };
    const ranked = Object.keys(c.perPerson).map(name => ({ name, ducks: c.perPerson[name], hunts: c.attended[name] || 0 }))
      .sort((a, b) => b.ducks - a.ducks || b.hunts - a.hunts || a.name.localeCompare(b.name));
    ranked.forEach((r, i) => { r.rank = i && ranked[i - 1].ducks === r.ducks ? ranked[i - 1].rank : i + 1; });
    const topDucks = ranked.length ? ranked[0].ducks : 0;
    const winners = topDucks > 0 ? ranked.filter(r => r.ducks === topDucks).map(r => r.name) : [];
    const bands = [];
    for (const h of cur) for (const b of (h.x && Array.isArray(h.x.bands) ? h.x.bands : [])) {
      if (b) bands.push({ species: b.species || '', by: b.by || '', number: b.number || '', date: h.date, location: placeOf(h).name, huntId: h.id });
    }

    const oldPlaces = new Set(earlier.map(h => placeOf(h).key));
    const oldSpecies = new Set();
    earlier.forEach(h => Object.entries(h.species || {}).forEach(([s, n]) => { if (num(n)) oldSpecies.add(s); }));
    const firstSeen = [...c.places.values()];   // keeps first-hunted order
    const newPlaces = firstSeen.filter(x => !oldPlaces.has(x.key)).map(x => x.name);
    const returningPlaces = firstSeen.filter(x => oldPlaces.has(x.key)).map(x => x.name);
    const newSpecies = topSpecies.filter(s => !oldSpecies.has(s.name)).map(s => s.name);

    let compare = null;
    if (p) {
      const names = [...new Set([...people, ...Object.keys(c.perPerson), ...Object.keys(p.perPerson)])];
      compare = {
        prevYear, prevLabel: labelOf(prevYear),
        hunts: { cur: c.hunts, prev: p.hunts }, ducks: { cur: c.ducks, prev: p.ducks },
        species: { cur: c.speciesCount, prev: p.speciesCount }, days: { cur: c.days, prev: p.days },
        group: { cur: c.group, prev: p.group },
        perPerson: names.map(name => ({ name, cur: c.perPerson[name] || 0, prev: p.perPerson[name] || 0 })),
        miles: c.miles && p.miles ? {
          cur: c.miles.crew, prev: p.miles.crew,
          perPerson: names.filter(n => n in c.miles.perPerson || n in p.miles.perPerson)
            .map(name => ({ name, cur: c.miles.perPerson[name] || 0, prev: p.miles.perPerson[name] || 0 })),
        } : null,
      };
    }
    return {
      year, label: labelOf(year), empty: !cur.length,
      totals: { hunts: c.hunts, ducks: c.ducks, species: c.speciesCount, days: c.days, perHunt: c.hunts ? c.ducks / c.hunts : 0 },
      firstDate: cur.length ? cur[0].date : null, lastDate: cur.length ? cur[cur.length - 1].date : null,
      spots: spotList, bestSpot: spotList[0] || null, bestHunt,
      topSpecies,
      leaderboard: { ranked, winners, group: c.group, individual: c.ducks - c.group },
      bands,
      miles: c.miles,
      hasEarlier: earlier.length > 0, newPlaces, returningPlaces, newSpecies,
      compare,
    };
  }

  // The story cards, in order. key doubles as the song slot (cardKey) for the soundtrack.
  const CARD_DEFS = [
    { key: 'intro', name: 'Opening card', song: false },
    { key: 'totals', name: 'Season totals', song: true },
    { key: 'spots', name: 'Best spot & best hunt', song: true },
    { key: 'species', name: 'Top species', song: true },
    { key: 'leaders', name: 'Leaderboard', song: true },
    { key: 'bands', name: 'Banded birds', song: true },
    { key: 'compare', name: 'This season vs last', song: true },
    { key: 'soundtrack', name: 'Season soundtrack', song: true },
    { key: 'share', name: 'Closing card', song: true },
  ];
  function cardKeys(r) {
    return CARD_DEFS.map(c => c.key).filter(k => !(k === 'bands' && !r.bands.length));
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { computeRecap, seasonEnded, cardKeys, CARD_DEFS };
  if (typeof window === 'undefined' || !window.HL || typeof document === 'undefined') return;

  /* ====================================== browser part ====================================== */
  const HL = window.HL;
  const SONG_CARDS = CARD_DEFS.filter(c => c.song);
  const MAX_MP3 = 15 * 1024 * 1024;
  const BUCKET = 'music';
  const NOT_SETUP = "Music storage isn't set up yet.";
  const FADE_MS = 1800, FADE_FAST = 320;   // card-to-card crossfade; short one when taps come faster than a fade
  const el = id => document.getElementById(id);
  const h = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = n => Math.round(n).toLocaleString();
  const plural = (n, one, many) => `${fmt(n)} ${n === 1 ? one : many || one + 's'}`;
  const shortDate = d => { try { return new Date(d + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }); } catch (e) { return d; } };
  const reduced = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } };
  const hasSb = () => { try { return !!sb; } catch (e) { return false; } };
  const isDemo = () => { try { return !!DEMO; } catch (e) { return false; } };
  const nowDay = () => { try { return today(); } catch (e) { return new Date().toISOString().slice(0, 10); } };
  const newId = () => { try { return uid(); } catch (e) { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); } };
  const say = msg => { try { toast(msg); } catch (e) {} };
  const people = () => { try { return HUNTERS.map(x => x.name); } catch (e) { return PEOPLE; } };
  const hunts = () => { try { return state.hunts || []; } catch (e) { return []; } };

  // ---------- per-device memory ----------
  const LS = (() => { try { return KEY; } catch (e) { return 'huntlog.v1'; } })();
  const mem = {};
  function lsGet(k) { try { const v = localStorage.getItem(LS + k); if (v !== null) return v; } catch (e) {} return k in mem ? mem[k] : null; }
  function lsSet(k, v) { mem[k] = v; try { localStorage.setItem(LS + k, v); } catch (e) {} }
  function shownMap() { try { return JSON.parse(lsGet('.recapShown') || '{}') || {}; } catch (e) { return {}; } }
  function markShown(y) { const m = shownMap(); m[y] = 1; lsSet('.recapShown', JSON.stringify(m)); }

  // ---------- seasons ----------
  function seasonYears() { return [...new Set(hunts().filter(validHunt).map(x => yearOf(x.date)))].sort((a, b) => b - a); }
  const ended = y => seasonEnded(y, nowDay(), hunts());
  function recapFor(y) {
    return computeRecap(hunts(), y, (() => { try { return state.spots; } catch (e) { return []; } })(), {
      shotsOf: x => HL.shotsOf(x), crewOf: x => HL.crewOf(x), people: people(),
      milesTotals: typeof HL.milesTotals === 'function' ? list => HL.milesTotals(list) : null,
    });
  }

  /* ---------------------------------------- songs ---------------------------------------- */
  const demoSongs = {};   // year -> { cardKey: { title, artist, path } }  (demo mode: this session only)
  const urlCache = {};    // path -> object URL
  const loading = {};     // path -> Promise<url|null>
  let musicIssue = '';
  function songsFor(y) {
    const out = {};
    let meta; try { meta = HL.meta('songs:' + y); } catch (e) { meta = null; }
    for (const src of [meta, demoSongs[y]]) {
      if (src && typeof src === 'object') for (const c of SONG_CARDS) {
        const s = src[c.key];
        if (s && typeof s === 'object' && s.path) {
          out[c.key] = { title: String(s.title || 'Untitled'), artist: String(s.artist || ''), path: String(s.path) };
          if (typeof s.start === 'number' && s.start >= 0) out[c.key].start = s.start;   // optional: seconds in to start from
        }
      }
    }
    return out;
  }
  const errText = e => (e ? [e.message, e.error, e.statusCode, e.status, e.name].filter(Boolean).join(' ') : '');
  const looksUnset = e => /bucket.{0,12}not.{0,4}found|row-level security|violates|not authorized|unauthorized|\b40[0134]\b/i.test(errText(e));
  function loadSong(path) {
    if (urlCache[path]) return Promise.resolve(urlCache[path]);
    if (loading[path]) return loading[path];
    if (!hasSb()) return Promise.resolve(null);
    const p = (async () => {
      try {
        const { data, error } = await sb.storage.from(BUCKET).download(path);
        if (error || !data) { musicIssue = navigator.onLine === false ? 'Music needs a connection.' : /bucket/i.test(errText(error)) ? NOT_SETUP : "Couldn't load this song."; return null; }
        musicIssue = '';
        return (urlCache[path] = URL.createObjectURL(data));
      } catch (e) { musicIssue = 'Music needs a connection.'; return null; }
      finally { delete loading[path]; }
    })();
    return (loading[path] = p);
  }

  // Two audio elements crossfaded with equal-power volume ramps. Where the element volume can't be set
  // (iPhone), the ramps are scheduled on Web Audio gain nodes instead.
  const audio = { els: [], gains: null, master: null, ctx: null, unlocked: false, active: -1, curId: null, timers: [null, null], fx: [null, null], busyUntil: 0, want: undefined };
  const isMuted = () => lsGet('.recapMute') === '1';
  function silentUrl() {
    const n = 800, b = new Uint8Array(44 + n), v = new DataView(b.buffer);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i); };
    w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); w(36, 'data'); v.setUint32(40, n, true);
    b.fill(128, 44);
    return URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
  }
  // Must run inside the tap on the opener card so later, timer-driven play() calls are allowed.
  function unlockAudio() {
    if (audio.unlocked) { if (audio.ctx && audio.ctx.state === 'suspended') audio.ctx.resume().catch(() => {}); return; }
    audio.unlocked = true;
    try {
      audio.els = [new Audio(), new Audio()];
      audio.els.forEach(a => { a.preload = 'auto'; a.setAttribute('playsinline', ''); });
      const probe = audio.els[0]; probe.volume = 0.5;
      const canVol = Math.abs(probe.volume - 0.5) < 0.01; probe.volume = 1;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!canVol && AC) {
        try {
          const ctx = new AC(), master = ctx.createGain(); master.connect(ctx.destination);
          audio.gains = audio.els.map(a => { const g = ctx.createGain(); g.gain.value = 0; ctx.createMediaElementSource(a).connect(g); g.connect(master); return g; });
          audio.ctx = ctx; audio.master = master; if (ctx.state === 'suspended') ctx.resume().catch(() => {});
        } catch (e) { audio.gains = null; audio.ctx = null; audio.master = null; }
      }
      const s = silentUrl();
      audio.els.forEach(a => { a.src = s; const p = a.play(); if (p && p.catch) p.catch(() => {}); });
      applyMute();
    } catch (e) { audio.els = []; }
  }
  function applyMute() {
    const m = isMuted();
    audio.els.forEach(a => { a.muted = m; });
    if (audio.master) audio.master.gain.value = m ? 0 : 1;
    const b = el('rc-mute'); if (b) { b.textContent = m ? '🔇' : '🔊'; b.setAttribute('aria-label', m ? 'Turn music on' : 'Mute music'); b.setAttribute('aria-pressed', String(m)); }
  }
  function setLevel(i, v) {
    v = Math.max(0, Math.min(1, v));
    try { if (audio.gains) audio.gains[i].gain.value = v; else audio.els[i].volume = v; } catch (e) {}
  }
  function getLevel(i) { try { return audio.gains ? audio.gains[i].gain.value : audio.els[i].volume; } catch (e) { return 0; } }
  // Equal-power: up on a sine, down on a cosine, so two crossing ramps keep the same loudness in the middle.
  const curveAt = (from, to, k) => (to > from ? from + (to - from) * Math.sin(k * Math.PI / 2) : to + (from - to) * Math.cos(k * Math.PI / 2));
  // Where a ramp is right now. Worked out from our own clock: a gain's .value isn't reliable mid-automation.
  function levelNow(i) { const f = audio.fx[i]; return f ? curveAt(f.from, f.to, Math.min(1, (Date.now() - f.t0) / f.ms)) : getLevel(i); }
  function hold(i, v) {
    if (audio.gains && audio.ctx) { try { audio.gains[i].gain.cancelScheduledValues(audio.ctx.currentTime); } catch (e) {} }
    setLevel(i, v);
  }
  // Stops any ramp on i (timer and scheduled gain) and leaves it at the level it had reached.
  function cancelRamp(i) {
    const v = levelNow(i);
    clearInterval(audio.timers[i]); clearTimeout(audio.timers[i]); audio.timers[i] = null; audio.fx[i] = null;
    hold(i, v);
    return v;
  }
  function ramp(i, to, ms, done) {
    const from = cancelRamp(i);
    if (!(ms > 0) || from === to) { setLevel(i, to); if (done) done(); return; }
    const fin = () => { audio.timers[i] = null; audio.fx[i] = null; hold(i, to); if (done) done(); };
    audio.fx[i] = { from, to, t0: Date.now(), ms };
    if (audio.gains && audio.ctx && audio.ctx.state === 'running') {
      try {
        const n = 33, c = new Float32Array(n); for (let j = 0; j < n; j++) c[j] = curveAt(from, to, j / (n - 1));
        audio.gains[i].gain.setValueCurveAtTime(c, audio.ctx.currentTime, ms / 1000);
        audio.timers[i] = setTimeout(fin, ms + 40);
        return;
      } catch (e) { hold(i, from); }
    }
    const t0 = Date.now();
    audio.timers[i] = setInterval(() => {
      const k = Math.min(1, (Date.now() - t0) / ms);
      setLevel(i, curveAt(from, to, k));
      if (k >= 1) { clearInterval(audio.timers[i]); fin(); }
    }, 40);
  }
  // Skip the quiet intro: the song's own `start` seconds, else a little way in. Only once the length is known.
  function seekIn(a, song) {
    const go = () => {
      if (a._rcId !== song.id) return;
      const d = a.duration, t = typeof song.start === 'number' ? song.start : (isFinite(d) ? Math.min(12, d * 0.12) : 0);
      if (t > 0 && isFinite(d) && t < d - 5) { try { a.currentTime = t; } catch (e) {} }
    };
    a.addEventListener('loadedmetadata', go, { once: true });   // always after the src change, never on stale metadata
  }
  // song = { id, url, start? } or null (silence). Same id as what's playing: keep playing.
  function setSong(song, fast) {
    audio.want = song;
    if (!audio.unlocked || !audio.els.length) return;
    const id = song ? song.id : null;
    if (id === audio.curId) return;
    const now = Date.now(), ms = fast || now < audio.busyUntil ? FADE_FAST : FADE_MS, old = audio.active;
    if (old >= 0) { const a = audio.els[old]; ramp(old, 0, ms, () => { try { a.pause(); } catch (e) {} }); }
    audio.curId = id; audio.active = -1; audio.busyUntil = now + ms;
    if (!song) return;
    const n = old === 0 ? 1 : 0, a = audio.els[n];
    cancelRamp(n);
    try {
      a.pause(); setLevel(n, 0); a.loop = true; a._rcId = song.id; a.src = song.url;
      seekIn(a, song);
      const p = a.play(); if (p && p.catch) p.catch(() => {});
      ramp(n, 1, ms); audio.active = n;
    } catch (e) { audio.curId = null; }
  }
  function stopAudio() {
    audio.want = null; audio.curId = null; audio.active = -1; audio.busyUntil = 0;
    audio.els.forEach((a, i) => { a._rcId = null; ramp(i, 0, 200, () => { try { a.pause(); } catch (e) {} }); });
  }
  function pauseAudio(on) {
    // Going to the background: cut a song that was still fading out (timers are throttled there).
    if (on) audio.els.forEach((x, i) => { if (i !== audio.active) { ramp(i, 0, 0); try { x.pause(); } catch (e) {} } });
    else if (audio.ctx && audio.ctx.state !== 'running') { try { const p = audio.ctx.resume(); if (p && p.catch) p.catch(() => {}); } catch (e) {} }
    const a = audio.els[audio.active]; if (!a) return;
    try { if (on) a.pause(); else { const p = a.play(); if (p && p.catch) p.catch(() => {}); } } catch (e) {}
  }

  /* ------------------------------------- the story ------------------------------------- */
  const DUR = { totals: 9000, spots: 10000, species: 9000, leaders: 9000, bands: 8000, compare: 13000, soundtrack: 8000 };   // intro + share wait for a tap
  let S = null;   // open recap: { year, recap, cards, idx, elapsed, paused, held, raf, last, songs, shareBlob, shareUrl }
  let root = null;

  function build() {
    if (root) return root;
    root = document.createElement('div');
    root.id = 'recap'; root.className = 'rc-hidden';
    root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', 'Season Recap');
    root.innerHTML = `<div class="rc-phone">
        <div class="rc-top">
          <div class="rc-bars" id="rc-bars"></div>
          <div class="rc-tools">
            <span class="rc-brand" id="rc-brand"></span>
            <button type="button" id="rc-mute" class="rc-ic" aria-label="Mute music">🔊</button>
            <button type="button" id="rc-close" class="rc-ic" aria-label="Close recap">✕</button>
          </div>
        </div>
        <div class="rc-stage" id="rc-stage"></div>
        <div class="rc-foot"><div class="rc-song" id="rc-song" aria-live="polite"></div></div>
      </div>`;
    document.body.appendChild(root);
    el('rc-close').addEventListener('click', e => { e.stopPropagation(); closeRecap(); });
    el('rc-mute').addEventListener('click', e => { e.stopPropagation(); lsSet('.recapMute', isMuted() ? '0' : '1'); applyMute(); });
    const stage = el('rc-stage');
    let holdT = null;
    const release = () => { clearTimeout(holdT); if (S && S.held) setPaused(false); };
    stage.addEventListener('pointerdown', e => {
      if (!S || e.target.closest('button, a, input, .rc-free')) return;
      S.held = false; clearTimeout(holdT);
      holdT = setTimeout(() => { if (S) { S.held = true; setPaused(true); } }, 260);
    });
    stage.addEventListener('pointerup', release);
    stage.addEventListener('pointercancel', release);
    stage.addEventListener('pointerleave', release);
    stage.addEventListener('contextmenu', e => { if (!e.target.closest('.rc-free')) e.preventDefault(); });
    stage.addEventListener('click', e => {
      if (!S) return;
      const b = e.target.closest('button[data-rc]');
      if (b) return act(b.dataset.rc);
      if (e.target.closest('button, a, input, .rc-free')) return;
      if (S.held) { S.held = false; return; }   // that was a hold-to-pause, not a tap
      if (S.cards[S.idx] === 'intro') { unlockAudio(); return go(1); }
      const r = stage.getBoundingClientRect();
      go(e.clientX - r.left < r.width / 2 ? -1 : 1);
    });
    document.addEventListener('keydown', e => {
      if (!S) return;
      if (e.key === 'Escape') closeRecap();
      else if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'Enter') {
        if (e.target.closest && e.target.closest('#recap button')) return;
        e.preventDefault(); if (S.cards[S.idx] === 'intro') unlockAudio(); go(1);
      } else if (e.key === 'ArrowLeft') go(-1);
    });
    document.addEventListener('visibilitychange', () => {
      if (!S) return;
      if (document.hidden) { S.hiddenPause = true; pauseAudio(true); }
      else if (S.hiddenPause) { S.hiddenPause = false; S.last = 0; pauseAudio(false); }
    });
    return root;
  }

  const ins = (i, cls, html, tag) => `<${tag || 'div'} class="rc-in ${cls || ''}" style="--i:${i}">${html}</${tag || 'div'}>`;
  const big = n => `<span data-count="${Math.round(n)}">${fmt(n)}</span>`;
  const delta = (cur, prev, unit) => {
    const d = Math.round(cur - prev);
    return d === 0 ? '<span class="rc-d">same</span>' : `<span class="rc-d ${d > 0 ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'} ${fmt(Math.abs(d))}${unit || ''}</span>`;
  };
  const listNames = (a, max) => a.length <= max ? a.map(h).join(', ') : a.slice(0, max).map(h).join(', ') + ` +${a.length - max} more`;

  function cardHtml(key, r, soFar, songs, cards) {
    const t = r.totals;
    if (key === 'intro') {
      return `<img class="rc-logo rc-in" style="--i:0" src="logo.webp" alt="Baited Waters Co." draggable="false">
        ${ins(1, 'rc-kicker', 'Baited Waters Co.')}
        ${ins(2, 'rc-season', h(r.label))}
        ${ins(3, 'rc-title', 'Season Recap')}
        ${soFar ? ins(4, 'rc-tag', 'So far') : ''}
        ${ins(5, 'rc-tap', 'Tap to start')}
        ${ins(6, 'rc-hint', Object.keys(songs).length ? 'Sound on for the soundtrack 🔊' : 'Tap right for next · left to go back · hold to pause')}`;
    }
    if (key === 'totals') {
      return `${ins(0, 'rc-kicker', soFar ? 'The season so far' : 'The season in numbers')}
        ${ins(1, 'rc-huge', big(t.ducks))}
        ${ins(2, 'rc-sub', t.ducks === 1 ? 'duck on the strap' : 'ducks on the strap')}
        <div class="rc-grid3">
          ${ins(3, 'rc-stat', `<b>${big(t.hunts)}</b><span>${t.hunts === 1 ? 'Hunt' : 'Hunts'}</span>`)}
          ${ins(4, 'rc-stat', `<b>${big(t.species)}</b><span>Species</span>`)}
          ${ins(5, 'rc-stat', `<b>${big(t.days)}</b><span>${t.days === 1 ? 'Day hunted' : 'Days hunted'}</span>`)}
        </div>
        ${ins(6, 'rc-note', `${t.perHunt.toFixed(1)} birds per hunt${r.firstDate ? ` · ${h(shortDate(r.firstDate))} to ${h(shortDate(r.lastDate))}` : ''}`)}`;
    }
    if (key === 'spots') {
      const s = r.bestSpot, b = r.bestHunt;
      return `${ins(0, 'rc-kicker', 'Best spot')}
        ${ins(1, 'rc-name', s ? h(s.name) : 'No spots yet')}
        ${s ? ins(2, 'rc-sub', `${plural(s.ducks, 'duck')} over ${plural(s.hunts, 'hunt')}`) : ''}
        ${r.spots.length > 1 ? ins(3, 'rc-note', 'Then ' + r.spots.slice(1, 3).map(x => `${h(x.name)} (${fmt(x.ducks)})`).join(' and ')) : ''}
        <div class="rc-rule rc-in" style="--i:4"></div>
        ${ins(5, 'rc-kicker', 'Best single hunt')}
        ${b ? ins(6, 'rc-panel', `<div class="rc-panel-n">${big(b.ducks)}<small>${b.ducks === 1 ? 'duck' : 'ducks'}</small></div>
            <div class="rc-panel-t"><b>${h(b.location)}</b><span>${h(shortDate(b.date))}${b.crew.length ? ' · ' + b.crew.map(h).join(', ') : ''}</span>
            <span class="rc-chips">${b.species.slice(0, 4).map(x => `<i>${fmt(x.count)} ${h(x.name)}</i>`).join('')}</span></div>`) : ins(6, 'rc-note', 'No hunts logged.')}`;
    }
    if (key === 'species') {
      const top = r.topSpecies, first = top[0], max = first ? first.count : 1;
      return `${ins(0, 'rc-kicker', 'Top bird')}
        ${ins(1, 'rc-name', first ? h(first.name) : 'No birds yet')}
        ${first ? ins(2, 'rc-sub', `${plural(first.count, 'bird')} · ${Math.round(first.count / Math.max(1, t.ducks) * 100)}% of the bag`) : ''}
        <div class="rc-rows">${top.slice(0, 6).map((x, i) => ins(3 + i, 'rc-bar', `<span class="rc-bar-k">${i + 1}. ${h(x.name)}</span>
          <span class="rc-bar-t"><span style="width:${(x.count / max * 100).toFixed(1)}%"></span></span><b>${fmt(x.count)}</b>`)).join('')}</div>
        ${top.length > 6 ? ins(9, 'rc-note', `plus ${plural(top.length - 6, 'more species', 'more species')}`) : ''}`;
    }
    if (key === 'leaders') {
      const L = r.leaderboard, w = L.winners;
      const head = w.length ? `${ins(0, 'rc-kicker', w.length > 1 ? 'Top guns' : 'Top gun')}
          ${ins(1, 'rc-name rc-crown', w.map(h).join(' &amp; '))}
          ${ins(2, 'rc-sub', `${plural(L.ranked[0].ducks, 'duck')}${w.length > 1 ? ' each' : ''}, the most in the crew`)}`
        : `${ins(0, 'rc-kicker', 'Leaderboard')}${ins(1, 'rc-name', 'A team season')}${ins(2, 'rc-sub', 'Every bird was logged as a group bird')}`;
      return `${head}
        <div class="rc-rows">${L.ranked.map((x, i) => ins(3 + i, 'rc-rank' + (x.rank === 1 && x.ducks ? ' is-top' : ''),
          `<span class="rc-rank-n">${x.rank}</span><span class="rc-rank-k">${h(x.name)}<small>${plural(x.hunts, 'hunt')}</small></span><b>${fmt(x.ducks)}</b>`)).join('')}
          ${ins(3 + L.ranked.length, 'rc-rank is-team', `<span class="rc-rank-n">＋</span><span class="rc-rank-k">Group birds<small>shot as a team</small></span><b>${fmt(L.group)}</b>`)}
        </div>
        ${ins(8, 'rc-note', `${fmt(t.ducks)} total for the crew`)}`;
    }
    if (key === 'bands') {
      return `${ins(0, 'rc-kicker', 'Jewelry')}
        ${ins(1, 'rc-huge', big(r.bands.length))}
        ${ins(2, 'rc-sub', r.bands.length === 1 ? 'banded bird' : 'banded birds')}
        <div class="rc-rows">${r.bands.slice(0, 5).map((b, i) => ins(3 + i, 'rc-band', `<b>${h(b.species || 'Banded bird')}${b.by ? ` · ${h(b.by)}` : ''}</b>
          <span>${b.number ? `Band ${h(b.number)} · ` : ''}${h(b.location)} · ${h(shortDate(b.date))}</span>`)).join('')}</div>
        ${r.bands.length > 5 ? ins(8, 'rc-note', `and ${fmt(r.bands.length - 5)} more`) : ''}`;
    }
    if (key === 'compare') {
      const c = r.compare;
      const facts = `${ins(9, 'rc-fact', `<b>${fmt(r.newPlaces.length)}</b><span>new ${r.newPlaces.length === 1 ? 'place' : 'places'} on the map${r.newPlaces.length ? `<small>${listNames(r.newPlaces, 3)}</small>` : ''}</span>`)}
        ${r.hasEarlier ? ins(10, 'rc-fact', `<b>${fmt(r.returningPlaces.length)}</b><span>${r.returningPlaces.length === 1 ? 'place' : 'places'} hunted again${r.returningPlaces.length ? `<small>${listNames(r.returningPlaces, 3)}</small>` : ''}</span>`) : ''}
        ${ins(11, 'rc-fact', `<b>${fmt(r.newSpecies.length)}</b><span>new species unlocked${r.newSpecies.length ? `<small>${listNames(r.newSpecies, 4)}</small>` : ''}</span>`)}`;
      if (!c) {
        return `${ins(0, 'rc-kicker', 'Season one')}
          ${ins(1, 'rc-name', 'The first one on the books')}
          ${ins(2, 'rc-sub', 'Next year this card shows how the season stacked up against this one.')}
          <div class="rc-facts">${r.miles ? ins(8, 'rc-fact', `<b>${fmt(r.miles.crew)}</b><span>miles driven by the crew</span>`) : ''}${facts}</div>`;
      }
      const row = (i, k, cur, prev, cls) => ins(i, 'rc-vs ' + (cls || ''), `<span class="rc-vs-k">${k}</span><span class="rc-vs-p">${fmt(prev)}</span><span class="rc-vs-c">${fmt(cur)}</span>${delta(cur, prev)}`);
      return `${ins(0, 'rc-kicker', soFar ? 'This season so far vs last' : 'This season vs last season')}
        <div class="rc-table">
          ${ins(1, 'rc-vs rc-vs-head', `<span class="rc-vs-k"></span><span class="rc-vs-p">${h(c.prevLabel)}</span><span class="rc-vs-c">${h(r.label)}</span><span class="rc-d"></span>`)}
          ${row(2, 'Ducks', c.ducks.cur, c.ducks.prev, 'is-main')}
          ${c.perPerson.map((p, i) => row(3 + i, h(p.name), p.cur, p.prev, 'is-sub')).join('')}
          ${row(6, 'Species', c.species.cur, c.species.prev)}
          ${row(7, 'Hunts', c.hunts.cur, c.hunts.prev)}
          ${c.miles ? row(8, 'Miles driven', c.miles.cur, c.miles.prev) : ''}
        </div>
        <div class="rc-facts">${facts}</div>`;
    }
    if (key === 'soundtrack') {
      const list = SONG_CARDS.filter(c => songs[c.key] && cards.includes(c.key));
      return `${ins(0, 'rc-kicker', 'The season soundtrack')}
        ${ins(1, 'rc-name', list.length ? plural(list.length, 'song') : 'No songs yet')}
        ${list.length ? `<div class="rc-rows">${list.map((c, i) => ins(2 + i, 'rc-track', `<span class="rc-track-n">${i + 1}</span>
          <span class="rc-track-t"><b>${h(songs[c.key].title)}</b><small>${h(songs[c.key].artist || 'Unknown artist')} · ${h(c.name)}</small></span>`)).join('')}</div>`
          : ins(2, 'rc-sub', 'Give each card its own song: Stats, then “Season soundtrack”.')}`;
    }
    // share
    return `<img class="rc-logo rc-logo-sm rc-in" style="--i:0" src="logo.webp" alt="Baited Waters Co." draggable="false">
      ${ins(1, 'rc-kicker', soFar ? `${h(r.label)} so far` : `That was ${h(r.label)}`)}
      <div class="rc-share rc-in rc-free" style="--i:2" id="rc-share-box"><div class="rc-share-wait">Drawing your card…</div></div>
      <div class="rc-btns rc-in" style="--i:3">
        <button type="button" data-rc="share" id="rc-share-btn" class="rc-btn rc-btn-main" disabled>Share</button>
        <button type="button" data-rc="save" id="rc-save-btn" class="rc-btn" disabled>Save image</button>
      </div>
      <div class="rc-btns rc-in" style="--i:4">
        <button type="button" data-rc="again" class="rc-btn rc-btn-ghost">Watch again</button>
        <button type="button" data-rc="close" class="rc-btn rc-btn-ghost">Done</button>
      </div>`;
  }

  function openRecap(year, o) {
    year = Number(year);
    let r; try { r = recapFor(year); } catch (e) { console.error('recap', e); return false; }
    if (!r || r.empty) { if (!(o && o.auto)) say('No hunts logged for that season yet'); return false; }
    closeMusic();
    build();
    if (S) teardown();
    const soFar = !ended(year);
    S = { year, recap: r, soFar, cards: cardKeys(r), idx: 0, elapsed: 0, paused: false, held: false, raf: 0, last: 0, songs: songsFor(year), token: {} };
    if (!soFar || (o && o.auto)) markShown(year);
    el('rc-brand').textContent = `${r.label}${soFar ? ' so far' : ''}`;
    el('rc-bars').innerHTML = S.cards.map(() => '<i><b></b></i>').join('');
    el('rc-stage').innerHTML = S.cards.map(k => `<section class="rc-card" data-card="${k}" aria-hidden="true"><div class="rc-glow"></div><div class="rc-body">${cardHtml(k, r, soFar, S.songs, S.cards)}</div></section>`).join('');
    root.classList.remove('rc-hidden');
    document.documentElement.classList.add('rc-lock');
    applyMute();
    showCard(0);
    S.raf = requestAnimationFrame(tick);
    // Fetch the songs now (the app is already unlocked by this point), in card order.
    const tok = S.token;
    (async () => { for (const k of S.cards) { if (!S || S.token !== tok) return; const s = S.songs[k]; if (s) await loadSong(s.path); } })();
    makeShare(tok);
    try { root.tabIndex = -1; root.focus({ preventScroll: true }); } catch (e) {}
    return true;
  }
  function teardown() {
    if (!S) return;
    cancelAnimationFrame(S.raf);
    if (S.shareUrl) { try { URL.revokeObjectURL(S.shareUrl); } catch (e) {} }
    S = null;
  }
  function closeRecap() {
    if (!S) return;
    teardown(); stopAudio();
    root.classList.add('rc-hidden');
    document.documentElement.classList.remove('rc-lock');
    el('rc-stage').innerHTML = '';
    renderList();
  }
  function setPaused(on) {
    if (!S) return;
    S.paused = on; S.last = 0;
    root.classList.toggle('rc-paused', on);
  }
  function go(d) {
    if (!S) return;
    const n = S.idx + d;
    if (n < 0) { S.elapsed = 0; return paintBars(); }
    if (n >= S.cards.length) return;
    showCard(n);
  }
  function act(what) {
    if (!S) return;
    if (what === 'close') return closeRecap();
    if (what === 'again') return showCard(S.cards.length > 1 ? 1 : 0);
    if (what === 'share') return shareImage();
    if (what === 'save') return saveImage();
  }
  function paintBars() {
    if (!S) return;
    const bars = el('rc-bars').children, key = S.cards[S.idx], dur = DUR[key] || 0;
    for (let i = 0; i < bars.length; i++) {
      const k = i < S.idx ? 1 : i > S.idx ? 0 : dur ? Math.min(1, S.elapsed / dur) : key === 'share' ? 1 : 0;
      bars[i].firstChild.style.transform = `scaleX(${k})`;
    }
  }
  function tick(ts) {
    if (!S) return;
    const dur = DUR[S.cards[S.idx]] || 0;
    if (dur && !S.paused && !document.hidden) {
      if (S.last) S.elapsed += Math.min(250, ts - S.last);
      S.last = ts;
      if (S.elapsed >= dur) { if (S.idx < S.cards.length - 1) showCard(S.idx + 1); else S.elapsed = dur; }
      else paintBars();
    } else S.last = 0;
    if (S) S.raf = requestAnimationFrame(tick);
  }
  function countUp(card) {
    if (reduced()) return;
    card.querySelectorAll('[data-count]').forEach(node => {
      const to = Number(node.dataset.count) || 0; if (to < 2) return;
      const t0 = performance.now(), ms = 900, tok = S && S.token, at = S && S.idx;
      node.textContent = '0';
      const step = now => {
        const k = Math.min(1, (now - t0) / ms);
        node.textContent = fmt(to * (1 - Math.pow(1 - k, 3)));
        if (k < 1 && S && S.token === tok && S.idx === at) requestAnimationFrame(step); else node.textContent = fmt(to);
      };
      requestAnimationFrame(step);
    });
  }
  function showCard(i) {
    if (!S) return;
    S.idx = i; S.elapsed = 0; S.last = 0;
    const key = S.cards[i];
    [...el('rc-stage').children].forEach((c, n) => { c.classList.toggle('is-on', n === i); c.setAttribute('aria-hidden', String(n !== i)); });
    root.dataset.card = key;
    paintBars();
    countUp(el('rc-stage').children[i]);
    playFor(key);
  }
  // The song a card plays: its own, else the one carried over from the nearest earlier card (never across the opener).
  function songAt(i) {
    for (; i >= 0 && S.cards[i] !== 'intro'; i--) { const s = S.songs[S.cards[i]]; if (s) return s; }
    return null;
  }
  function playFor(key) {
    const own = S.songs[key], s = own || songAt(S.idx), box = el('rc-song');
    const paint = note => { box.innerHTML = `<span class="rc-eq" aria-hidden="true"><i></i><i></i><i></i></span><span class="rc-song-t"><b>${h(s.title)}</b>${s.artist ? ` · ${h(s.artist)}` : ''}${note ? `<small>${h(note)}</small>` : ''}</span>`; };
    if (own) paint(''); else box.innerHTML = '';
    if (!s) return setSong(null);
    const song = url => ({ id: s.path, url, start: s.start });
    if (urlCache[s.path]) return setSong(song(urlCache[s.path]));
    // Not downloaded yet: whatever is playing keeps playing, and the crossfade happens when this one is ready.
    const tok = S.token, at = S.idx;
    loadSong(s.path).then(url => {
      if (!S || S.token !== tok || S.idx !== at) return;
      if (url) return setSong(song(url));
      setSong(null);
      if (own) paint(musicIssue || (hasSb() ? "Couldn't load this song." : 'Music needs a connection.'));
    });
  }

  /* ------------------------------------ share image ------------------------------------ */
  const cssVar = (name, fb) => { try { return getComputedStyle(root).getPropertyValue(name).trim() || fb; } catch (e) { return fb; } };
  const loadImg = src => new Promise(res => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src; });
  function drawShare(r, soFar, logo) {
    const W = 1080, H = 1920, c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d');
    const accent = cssVar('--rc-accent', '#f47a1f'), ink = cssVar('--rc-ink', '#f4f1ea'), dim = cssVar('--rc-dim', '#9c978d'), bg = cssVar('--rc-bg', '#0c0c0c');
    const head = cssVar('--rc-head', '"Oswald", "Arial Narrow", Impact, sans-serif');
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    let gr = g.createRadialGradient(W * 0.85, 0, 0, W * 0.85, 0, H * 0.62); gr.addColorStop(0, accent); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalAlpha = 0.5; g.fillStyle = gr; g.fillRect(0, 0, W, H);
    gr = g.createRadialGradient(0, H, 0, 0, H, H * 0.5); gr.addColorStop(0, accent); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalAlpha = 0.22; g.fillStyle = gr; g.fillRect(0, 0, W, H); g.globalAlpha = 1;
    g.strokeStyle = accent; g.lineWidth = 10; g.strokeRect(36, 36, W - 72, H - 72);
    g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    const text = (s, x, y, size, color, weight, maxW) => {
      let px = size; g.font = `${weight || 700} ${px}px ${head}`;
      while (maxW && g.measureText(s).width > maxW && px > 24) { px -= 4; g.font = `${weight || 700} ${px}px ${head}`; }
      g.fillStyle = color; g.fillText(s, x, y);
    };
    // Everything is placed top to bottom from one running y so no two rows can land on each other.
    let y = 90;
    if (logo) { const w = 480, hh = w * (logo.naturalHeight / logo.naturalWidth || 2 / 3); g.drawImage(logo, (W - w) / 2, y, w, hh); y += hh; }
    else { text('BAITED WATERS CO.', W / 2, y + 190, 96, ink, 700, W - 200); y += 320; }
    y += 140; text(r.label, W / 2, y, 160, accent, 700);
    y += 78; text(soFar ? 'SEASON RECAP · SO FAR' : 'SEASON RECAP', W / 2, y, 58, ink, 500, W - 200);
    y += 290; text(fmt(r.totals.ducks), W / 2, y, 300, ink, 700, W - 200);
    y += 78; text(r.totals.ducks === 1 ? 'DUCK' : 'DUCKS', W / 2, y, 60, accent, 500);
    const cols = [[r.totals.hunts, r.totals.hunts === 1 ? 'HUNT' : 'HUNTS'], [r.totals.species, 'SPECIES'], [r.totals.days, r.totals.days === 1 ? 'DAY' : 'DAYS']];
    y += 170; cols.forEach(([n, k], i) => { const x = W / 2 + (i - 1) * 300; text(fmt(n), x, y, 120, ink, 700); text(k, x, y + 54, 36, dim, 500); });
    y += 110; g.fillStyle = accent; g.fillRect(W / 2 - 60, y, 120, 6);
    const lines = [];
    if (r.topSpecies[0]) lines.push(['TOP BIRD', `${r.topSpecies[0].name} · ${fmt(r.topSpecies[0].count)}`]);
    if (r.bestSpot) lines.push(['BEST SPOT', `${r.bestSpot.name} · ${fmt(r.bestSpot.ducks)}`]);
    if (r.leaderboard.winners.length) lines.push([r.leaderboard.winners.length > 1 ? 'TOP GUNS' : 'TOP GUN', `${r.leaderboard.winners.join(' & ')} · ${fmt(r.leaderboard.ranked[0].ducks)}`]);
    else if (r.bestHunt) lines.push(['BEST HUNT', `${fmt(r.bestHunt.ducks)} at ${r.bestHunt.location}`]);
    const step = Math.min(132, (H - 150 - (y + 80)) / Math.max(1, lines.length));
    let ly = y + 80;
    lines.forEach(([k, v]) => { text(k, W / 2, ly, 32, accent, 500); text(v, W / 2, ly + 60, 56, ink, 700, W - 200); ly += step; });
    text('BAITED WATERS CO. HUNT LOG', W / 2, H - 84, 34, dim, 500);
    return c;
  }
  const toBlob = c => new Promise((res, rej) => { try { c.toBlob(b => (b ? res(b) : rej(new Error('no image'))), 'image/png'); } catch (e) { rej(e); } });
  async function makeShare(tok) {
    const r = S.recap, soFar = S.soFar;
    try { if (document.fonts && document.fonts.load) await Promise.race([document.fonts.load('700 100px Oswald'), new Promise(x => setTimeout(x, 1500))]); } catch (e) {}
    const logo = await loadImg('logo.webp');
    let blob = null;
    try { blob = await toBlob(drawShare(r, soFar, logo)); }
    catch (e) { try { blob = await toBlob(drawShare(r, soFar, null)); } catch (e2) { blob = null; } }   // e.g. logo blocked the canvas
    if (!S || S.token !== tok) return;
    const box = el('rc-share-box'); if (!box) return;
    if (!blob) { box.innerHTML = '<div class="rc-share-wait">Couldn’t draw the image on this device.</div>'; return; }
    S.shareBlob = blob; S.shareUrl = URL.createObjectURL(blob);
    box.innerHTML = `<img src="${S.shareUrl}" alt="${h(r.label)} season summary card">`;
    const file = shareFile();
    const canShare = !!(file && navigator.canShare && navigator.share && (() => { try { return navigator.canShare({ files: [file] }); } catch (e) { return false; } })());
    const sb1 = el('rc-share-btn'), sv = el('rc-save-btn');
    if (sb1) { sb1.disabled = false; sb1.classList.toggle('rc-none', !canShare); }
    if (sv) { sv.disabled = false; sv.classList.toggle('rc-btn-main', !canShare); }
  }
  const shareName = () => `baited-waters-${S.recap.label.replace('–', '-')}-recap.png`;
  function shareFile() { try { return new File([S.shareBlob], shareName(), { type: 'image/png' }); } catch (e) { return null; } }
  async function shareImage() {
    if (!S || !S.shareBlob) return;
    const file = shareFile();
    try { await navigator.share({ files: [file], title: `Baited Waters Co. ${S.recap.label} Season Recap` }); }
    catch (e) { if (!e || e.name !== 'AbortError') saveImage(); }
  }
  function saveImage() {
    if (!S || !S.shareUrl) return;
    try {
      const a = document.createElement('a'); a.href = S.shareUrl; a.download = shareName();
      document.body.appendChild(a); a.click(); a.remove(); say('Image saved');
    } catch (e) { say('Press and hold the picture to save it'); }
  }

  /* ---------------------------- Stats: recap list + auto pop-up ---------------------------- */
  let listHtml = null;
  function renderList() {
    let slot; try { slot = HL.slot('stats-extra', 'recap-list'); } catch (e) { return; }
    // Only finished seasons get a recap; the one in progress stays hidden until it ends.
    const years = seasonYears().filter(ended), live = seasonYears().filter(y => !ended(y));
    const html = `<h2>Season Recap</h2>` + (years.length
      ? `<div class="rc-list">${years.map(y => { const n = Object.keys(songsFor(y)).length;
        return `<button type="button" class="rc-list-btn" data-recap="${y}"><span class="rc-list-play" aria-hidden="true">▶</span>
          <span class="rc-list-t"><b>${h(labelOf(y))} Season Recap</b>
          <small>The whole season, card by card${n ? ` · ${plural(n, 'song')}` : ''}</small></span></button>`; }).join('')}
        </div>` : '')
      + (live.length ? `<div class="empty">The ${h(labelOf(live[0]))} recap unlocks when the season ends.</div>` : '')
      + `<button type="button" class="rc-list-music" data-recap-music="1">♪ Season soundtrack</button>`;
    if (html === listHtml && slot.firstChild) return;
    listHtml = html; slot.innerHTML = html;
    if (!slot.dataset.wired) {
      slot.dataset.wired = '1';
      slot.addEventListener('click', e => {
        const b = e.target.closest('button'); if (!b) return;
        if (b.dataset.recap) openRecap(b.dataset.recap);
        else if (b.dataset.recapMusic) openMusic();
      });
    }
  }
  const visible = id => { const n = el(id); return !!n && !n.classList.contains('hidden'); };
  function dueSeason() {
    const done = seasonYears().filter(ended);   // newest first
    return done.length && !shownMap()[done[0]] ? done[0] : null;
  }
  let popT = null;
  function maybePop() {
    if (popT || S || dueSeason() === null) return;
    popT = setTimeout(() => {
      popT = null;
      let member; try { member = state.member; } catch (e) { member = null; }
      if (document.querySelector('.trp-ov')) return setTimeout(maybePop, 1500);   // an unlock card is up: wait for it
      if (S || !member || visible('who') || visible('gate') || visible('view-log') || visible('spot-modal') || visible('lightbox') || musicOpen()) return;   // retried on the next render / view change
      const y = dueSeason(); if (y === null) return;
      openRecap(y, { auto: true });
    }, 900);
  }

  /* --------------------------------- Season soundtrack screen --------------------------------- */
  let mroot = null, mYear = null;
  const musicOpen = () => !!mroot && !mroot.classList.contains('rc-hidden');
  function closeMusic() {
    if (!musicOpen()) return;
    mroot.classList.add('rc-hidden'); document.documentElement.classList.remove('rc-lock');
    const p = el('rcm-preview'); if (p) { try { p.pause(); } catch (e) {} }
    renderList();
  }
  function musicYears() { return [...new Set([yearOf(nowDay()), ...seasonYears()])].sort((a, b) => b - a); }
  function openMusic(year) {
    if (S) closeRecap();
    if (!mroot) {
      mroot = document.createElement('div'); mroot.id = 'recap-music'; mroot.className = 'rc-hidden';
      mroot.setAttribute('role', 'dialog'); mroot.setAttribute('aria-modal', 'true'); mroot.setAttribute('aria-label', 'Season soundtrack');
      mroot.innerHTML = `<div class="rcm-box">
        <div class="rcm-head"><h2>Season soundtrack</h2><button type="button" id="rcm-close">Close</button></div>
        <p class="rcm-lede">Give each Season Recap card its own song. Songs are private to the crew and only load when a recap is opened.</p>
        <div class="rcm-msg rc-none" id="rcm-msg" role="status"></div>
        <label for="rcm-year">Season</label><select id="rcm-year"></select>
        <label for="rcm-card">Card</label><select id="rcm-card"></select>
        <label for="rcm-file">MP3 file (up to 15 MB)</label><input type="file" id="rcm-file" accept="audio/mpeg,audio/mp3,.mp3">
        <div class="row"><div><label for="rcm-title">Song title</label><input id="rcm-title" maxlength="80" autocomplete="off"></div>
          <div><label for="rcm-artist">Artist</label><input id="rcm-artist" maxlength="80" autocomplete="off"></div></div>
        <button type="button" class="primary" id="rcm-up">Upload song</button>
        <h2 id="rcm-list-h">Songs</h2>
        <div id="rcm-list"></div>
        <audio id="rcm-preview" class="rc-none"></audio>
      </div>`;
      document.body.appendChild(mroot);
      el('rcm-close').addEventListener('click', closeMusic);
      el('rcm-year').addEventListener('change', e => { mYear = Number(e.target.value); musicMsg(''); renderMusic(); });
      el('rcm-card').addEventListener('change', fillFromCard);
      el('rcm-file').addEventListener('change', e => {
        const f = e.target.files[0]; if (!f) return;
        const bad = checkFile(f); musicMsg(bad || '', !!bad);
        if (!el('rcm-title').value.trim()) el('rcm-title').value = f.name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').slice(0, 80);
      });
      el('rcm-up').addEventListener('click', upload);
      el('rcm-list').addEventListener('click', e => {
        const b = e.target.closest('button'); if (!b) return;
        if (b.dataset.rep) { el('rcm-card').value = b.dataset.rep; fillFromCard(); el('rcm-file').value = ''; try { el('rcm-file').focus(); el('rcm-file').scrollIntoView({ block: 'center' }); } catch (e2) {} musicMsg('Pick the new MP3, then tap Upload song.'); }
        else if (b.dataset.rm) removeSong(b.dataset.rm);
        else if (b.dataset.play) preview(b.dataset.play, b);
      });
      document.addEventListener('keydown', e => { if (e.key === 'Escape' && musicOpen()) closeMusic(); });
    }
    const years = musicYears();
    mYear = years.includes(Number(year)) ? Number(year) : (years.includes(mYear) ? mYear : years[0]);
    el('rcm-year').innerHTML = years.map(y => `<option value="${y}">${h(labelOf(y))} Season</option>`).join('');
    el('rcm-year').value = String(mYear);
    el('rcm-card').innerHTML = SONG_CARDS.map(c => `<option value="${c.key}">${h(c.name)}</option>`).join('');
    el('rcm-file').value = ''; el('rcm-title').value = ''; el('rcm-artist').value = '';
    musicMsg(isDemo() ? 'Demo mode: a song you pick here plays for this session only and is not uploaded.' : !hasSb() ? 'You need a connection to upload music.' : '');
    renderMusic();
    mroot.classList.remove('rc-hidden'); document.documentElement.classList.add('rc-lock');
    mroot.scrollTop = 0;
  }
  function musicMsg(text, bad) {
    const m = el('rcm-msg'); if (!m) return;
    m.textContent = text || ''; m.classList.toggle('rc-none', !text); m.classList.toggle('is-bad', !!bad);
  }
  function fillFromCard() {
    const s = songsFor(mYear)[el('rcm-card').value];
    el('rcm-title').value = s ? s.title : ''; el('rcm-artist').value = s ? s.artist : '';
    el('rcm-up').textContent = s ? 'Replace song' : 'Upload song';
  }
  function renderMusic() {
    const songs = songsFor(mYear);
    el('rcm-list-h').textContent = `Songs for ${labelOf(mYear)}`;
    el('rcm-list').innerHTML = SONG_CARDS.map(c => {
      const s = songs[c.key];
      return `<div class="rcm-row${s ? ' has' : ''}"><div class="rcm-row-t"><small>${h(c.name)}</small>
          ${s ? `<b>${h(s.title)}</b><span>${h(s.artist || 'Unknown artist')}</span>` : '<span class="rcm-none">No song: this card is silent</span>'}</div>
        <div class="rcm-row-b">${s ? `<button type="button" data-play="${c.key}" aria-label="Play ${h(s.title)}">▶</button>
          <button type="button" data-rep="${c.key}">Replace</button><button type="button" class="danger" data-rm="${c.key}">Remove</button>`
          : `<button type="button" data-rep="${c.key}">Add</button>`}</div></div>`;
    }).join('');
    fillFromCard();
  }
  function checkFile(f) {
    const type = (f.type || '').toLowerCase(), isMp3 = type === 'audio/mpeg' || type === 'audio/mp3' || (!type && /\.mp3$/i.test(f.name || ''));
    if (!isMp3) return 'That file is not an MP3. Pick an .mp3 file.';
    if (f.size > MAX_MP3) return `That file is ${(f.size / 1048576).toFixed(1)} MB. The limit is 15 MB.`;
    if (!f.size) return 'That file is empty.';
    return '';
  }
  function saveSongs(y, songs) {
    const clean = {};
    for (const [k, s] of Object.entries(songs)) clean[k] = { title: s.title, artist: s.artist, path: s.path };
    HL.setMeta('songs:' + y, clean);
  }
  let busy = false;
  async function upload() {
    if (busy) return;
    const y = mYear, card = el('rcm-card').value, f = el('rcm-file').files[0];
    const title = el('rcm-title').value.trim(), artist = el('rcm-artist').value.trim();
    const existing = songsFor(y)[card];
    if (!f) {
      // No new file: allow fixing the title / artist of a song that's already there.
      if (existing && title && (title !== existing.title || artist !== existing.artist)) {
        if (demoSongs[y] && demoSongs[y][card]) Object.assign(demoSongs[y][card], { title, artist });
        else saveSongs(y, { ...songsFor(y), [card]: { ...existing, title, artist } });
        musicMsg('Song details updated.'); return renderMusic();
      }
      return musicMsg('Choose an MP3 file first.', true);
    }
    const bad = checkFile(f); if (bad) return musicMsg(bad, true);
    if (!title) { musicMsg('Enter the song title.', true); try { el('rcm-title').focus(); } catch (e) {} return; }
    const path = `${y}/${card}-${newId()}.mp3`;
    if (isDemo()) {
      urlCache[path] = URL.createObjectURL(f);
      (demoSongs[y] ||= {})[card] = { title, artist, path };
      el('rcm-file').value = ''; musicMsg('Song added for this session (demo mode: nothing was uploaded).'); return renderMusic();
    }
    let member; try { member = state.member; } catch (e) { member = null; }
    if (!hasSb() || !member || navigator.onLine === false) return musicMsg('You need a connection to upload music.', true);
    busy = true; el('rcm-up').disabled = true; musicMsg('Uploading…');
    try {
      const { error } = await sb.storage.from(BUCKET).upload(path, f, { contentType: 'audio/mpeg', cacheControl: '3600', upsert: false });
      if (error) throw error;
      urlCache[path] = URL.createObjectURL(f);
      const meta = {}; for (const [k, s] of Object.entries(songsFor(y))) if (!(demoSongs[y] && demoSongs[y][k])) meta[k] = s;
      meta[card] = { title, artist, path };
      saveSongs(y, meta);
      if (existing && existing.path !== path) sb.storage.from(BUCKET).remove([existing.path]).then(() => {}, () => {});
      el('rcm-file').value = ''; musicMsg('Song uploaded.'); renderMusic();
    } catch (e) {
      musicMsg(looksUnset(e) ? `${NOT_SETUP} The private “music” storage bucket still has to be created. The recap works fine without music until then.`
        : `Upload failed${errText(e) ? ': ' + String(e.message || 'try again') : ''}. Check your signal and try again.`, true);
    } finally { busy = false; el('rcm-up').disabled = false; }
  }
  async function removeSong(card) {
    const y = mYear, s = songsFor(y)[card]; if (!s) return;
    if (!confirm(`Remove “${s.title}” from the ${labelOf(y)} recap?`)) return;
    if (demoSongs[y] && demoSongs[y][card]) delete demoSongs[y][card];
    else {
      const meta = { ...songsFor(y) }; delete meta[card];
      for (const k of Object.keys(meta)) if (demoSongs[y] && demoSongs[y][k]) delete meta[k];
      saveSongs(y, meta);
      if (hasSb()) sb.storage.from(BUCKET).remove([s.path]).then(() => {}, () => {});
    }
    if (urlCache[s.path]) { try { URL.revokeObjectURL(urlCache[s.path]); } catch (e) {} delete urlCache[s.path]; }
    musicMsg('Song removed.'); renderMusic();
  }
  async function preview(card, btn) {
    const s = songsFor(mYear)[card], a = el('rcm-preview'); if (!s || !a) return;
    if (a.dataset.card === card && !a.paused) { a.pause(); btn.textContent = '▶'; return; }
    el('rcm-list').querySelectorAll('button[data-play]').forEach(b => { b.textContent = '▶'; });
    a.dataset.card = card; btn.textContent = '…';
    const url = await loadSong(s.path);
    if (!musicOpen() || a.dataset.card !== card) return;
    if (!url) { btn.textContent = '▶'; return musicMsg(musicIssue || 'Music needs a connection.', true); }
    a.src = url; a.onended = () => { btn.textContent = '▶'; };
    try { await a.play(); btn.textContent = '❚❚'; } catch (e) { btn.textContent = '▶'; }
  }

  /* --------------------------------------- wiring --------------------------------------- */
  HL.recap = { open: openRecap, close: closeRecap, openMusic, computeRecap, seasonEnded, _cardHtml: cardHtml, _recapFor: recapFor };
  HL.on('render', () => { try { renderList(); maybePop(); } catch (e) { console.error('recap', e); } });
  HL.on('view', () => { try { maybePop(); } catch (e) {} });
})();
