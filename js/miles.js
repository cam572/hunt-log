// Miles driven: rough round-trip road miles from each hunter's home city to the hunt's spot.
// Estimate = straight-line distance x 1.2 (roads are never straight) x 2 (there and back).
//   HL.milesFor(hunt)     -> { Cam: 456, ... }   only people who went and whose trip is > 0
//   HL.homeFor(person, hunt) -> { home, lat, lng }  that hunter's home in the hunt's season (HUNTERS[].past)
//   HL.milesTotals(hunts) -> { perPerson: { Cam, Lyno, Tanner }, group }
(function () {
  const ROAD_FACTOR = 1.2, EARTH_MI = 3958.8;
  const rad = d => d * Math.PI / 180;
  const num = v => (typeof v === 'number' && isFinite(v)) ? v : (typeof v === 'string' && v.trim() !== '' && isFinite(+v) ? +v : null);

  function straightMiles(lat1, lng1, lat2, lng2) {
    const dLat = rad(lat2 - lat1), dLng = rad(lng2 - lng1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
    return 2 * EARTH_MI * Math.asin(Math.min(1, Math.sqrt(a)));
  }
  function hunters() { try { return Array.isArray(HUNTERS) ? HUNTERS : []; } catch (e) { return []; } }
  function spotOf(h) {
    try {
      if (!h || !h.spotId) return null;
      const s = (state.spots || []).find(s => s.id === h.spotId);
      if (!s) return null;
      const lat = num(s.lat), lng = num(s.lng);
      return lat === null || lng === null ? null : { lat, lng };
    } catch (e) { return null; }
  }
  function crewOf(h) {
    try { const c = HL.crewOf(h); return Array.isArray(c) ? c : []; } catch (e) { return []; }
  }
  // Home base for the hunt's season: the first `past` entry whose `through` season covers it, else the current home.
  function homeFor(p, h) {
    try {
      const y = seasonOf(h.date);
      const old = isFinite(y) && (p.past || []).filter(o => y <= o.through).sort((a, b) => a.through - b.through)[0];
      if (old) return { home: old.home, lat: old.lat, lng: old.lng };
    } catch (e) {}
    return { home: p.home, lat: p.lat, lng: p.lng };
  }

  function milesFor(h) {
    const out = {}, spot = spotOf(h);
    if (!spot) return out;
    const crew = crewOf(h);
    for (const p of hunters()) {
      if (!crew.includes(p.name)) continue;
      const home = homeFor(p, h), lat = num(home.lat), lng = num(home.lng);
      if (lat === null || lng === null) continue;
      const mi = Math.round(straightMiles(lat, lng, spot.lat, spot.lng) * ROAD_FACTOR * 2);
      if (mi > 0) out[p.name] = mi;
    }
    return out;
  }
  function milesTotals(hunts) {
    const perPerson = {};
    for (const p of hunters()) perPerson[p.name] = 0;
    let group = 0;
    for (const h of (Array.isArray(hunts) ? hunts : [])) {
      const m = milesFor(h);
      for (const k in m) { perPerson[k] = (perPerson[k] || 0) + m[k]; group += m[k]; }
    }
    return { perPerson, group };
  }
  const fmt = n => Math.round(Number(n) || 0).toLocaleString('en-US');

  HL.milesFor = milesFor;
  HL.homeFor = homeFor;
  HL.milesTotals = milesTotals;
  HL.milesFmt = fmt;

  // ---------- UI ----------
  function renderStats() {
    HL.slot('stats-extra', 'lb-stats');           // reserve the leaderboard's place above this block
    const el = HL.slot('stats-extra', 'miles-stats');
    const hunts = visibleHunts(), t = milesTotals(hunts);
    const people = hunters();
    const trips = hunts.filter(h => Object.keys(milesFor(h)).length).length;
    const homes = new Set();                      // only the cities someone actually drove from in these hunts
    for (const h of hunts) { const m = milesFor(h); for (const p of people) if (m[p.name]) homes.add(homeFor(p, h).home); }
    el.innerHTML = `<h2>Miles driven</h2>` + (t.group
      ? `<div class="tiles mi-tiles">${people.map(p =>
          `<div class="tile"><div class="v">${fmt(t.perPerson[p.name])}</div><div class="k">${esc(p.name)}</div></div>`).join('')}</div>
         <div class="mi-group"><span>Whole crew</span><b>${fmt(t.group)} mi</b></div>
         <div class="mi-note">Rough round trips from home (${esc([...homes].sort().join(', '))}) over ${trips} hunt${trips === 1 ? '' : 's'}.</div>`
      : `<div class="mi-note">${hunts.length ? 'No miles yet. Pick a spot and who went when you log a hunt.' : 'No hunts this season yet.'}</div>`);
  }
  function renderDetail(h) {
    const el = HL.slot('detail-extra', 'detail-miles');
    const m = h ? milesFor(h) : {}, names = Object.keys(m);
    if (!names.length) { el.innerHTML = ''; return; }
    const total = names.reduce((a, n) => a + m[n], 0);
    el.innerHTML = `<div class="mi-line"><span class="mi-ico" aria-hidden="true">🛻</span><span><b>${fmt(total)} mi driven</b> round trip (est.)` +
      `<br><span class="mi-who">${names.map(n => `${esc(n)} ${fmt(m[n])}`).join(' · ')}</span></span></div>`;
  }
  HL.on('render', renderStats);
  HL.on('detail', renderDetail);
})();
