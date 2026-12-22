// Conditions: Texas duck season countdown (Home), weather for each hunt (hunt page), and
// "conditions on the best hunts" (Stats).
(function () {
  /* =====================================================================================
     TEXAS DUCK SEASON DATES: UPDATE THIS BLOCK EACH YEAR (usually published by TPWD in August).
     Source: Texas Parks & Wildlife, Outdoor Annual, "Duck 2026-2027 Seasons & Regulations"
       https://tpwd.texas.gov/regulations/outdoor-annual/regs/animals/duck
     Read on 2026-12-21. "Regular Season" rows, copied as printed:
       High Plains Mallard Management Unit   Oct. 24 - 25, 2026    Oct. 30, 2026 - Jan. 31, 2027
       North Zone                            Nov. 14 - 29, 2026    Dec. 5, 2026 - Jan. 31, 2027
       South Zone                            Nov. 7 - 29, 2026     Dec. 12, 2026 - Jan. 31, 2027
     Youth-only, veteran/active-duty days and the "dusky" duck delay are not included.
     Each segment is [first day, last day], both inclusive. Leave segments: [] for a zone whose
     dates are not confirmed and the app shows "dates not set".
     startYear is the year the season opens in (2026 for 2026-27).
     ===================================================================================== */
  const DUCK_SEASONS = {
    startYear: 2026,
    source: 'https://tpwd.texas.gov/regulations/outdoor-annual/regs/animals/duck',
    zones: [
      { name: 'High Plains MMU', full: 'High Plains Mallard Management Unit',
        segments: [['2026-10-24', '2026-10-25'], ['2026-10-30', '2027-01-31']] },
      { name: 'North Zone', full: 'North Zone',
        segments: [['2026-11-14', '2026-11-29'], ['2026-12-05', '2027-01-31']] },
      { name: 'South Zone', full: 'South Zone',
        segments: [['2026-11-07', '2026-11-29'], ['2026-12-12', '2027-01-31']] },
    ],
  };
  /* ===================================================================================== */

  // ---------- weather settings ----------
  // Open-Meteo, free, no key. The archive (reanalysis) trails real time by about 5 days, so recent
  // hunts are read from the forecast API, which serves the last ~3 months of model data.
  const ARCHIVE_URL = 'https://archive-api.open-meteo.com/v1/archive';
  const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
  const ARCHIVE_DELAY_DAYS = 6;   // newer than this: ask the forecast API first
  const FORECAST_MAX_AGE = 85;    // the forecast API refuses dates older than ~3 months
  const MORNING_HOURS = 5;        // hourly readings used, starting at the sunrise hour
  const READY_HOUR = 11;          // today's hunt is fetched once the morning is over (Texas time)
  const CONCURRENCY = 2, BATCH = 3, BATCH_GAP_MS = 1500, TIMEOUT_MS = 12000;
  const MAX_REQUESTS = 150;       // per page load, a hard stop against runaway loops
  const MAX_FAILS_IN_A_ROW = 3;   // then weather stops for this page load

  // ---------- pure helpers (also exported for node tests) ----------
  const dayNum = d => { const [y, m, dd] = String(d).split('-').map(Number); return Math.round(Date.UTC(y, m - 1, dd) / 864e5); };
  const daysBetween = (a, b) => dayNum(b) - dayNum(a);
  const validDate = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) && !isNaN(dayNum(d));
  const POINTS16 = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  const compass = deg => POINTS16[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];
  const compass8 = deg => POINTS16[(Math.round((((deg % 360) + 360) % 360) / 45) % 8) * 2];
  const round1 = n => (Math.round(n * 10) / 10).toFixed(1);
  const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
  const isNum = v => typeof v === 'number' && isFinite(v);
  function skyWord(pct) { return pct < 15 ? 'Clear' : pct < 45 ? 'Mostly clear' : pct < 75 ? 'Partly cloudy' : pct < 92 ? 'Mostly cloudy' : 'Overcast'; }

  // What is the next opening or closing day for a zone? today is 'YYYY-MM-DD'.
  function zoneStatus(zone, today) {
    const segs = ((zone && zone.segments) || []).filter(s => Array.isArray(s) && validDate(s[0]) && validDate(s[1]) && s[0] <= s[1])
      .slice().sort((a, b) => a[0].localeCompare(b[0]));
    if (!segs.length) return { state: 'unset', text: 'Dates not set' };
    for (let i = 0; i < segs.length; i++) {
      const [start, end] = segs[i], next = segs[i + 1];
      if (today < start) {
        const n = daysBetween(today, start);
        return { state: 'waiting', days: n, date: start, until: end,
          text: `${i ? 'Reopens' : 'Opens'} ${n === 1 ? 'tomorrow' : `in ${n} days`}` };
      }
      if (today <= end) {
        const n = daysBetween(today, end);
        return { state: 'open', days: n, date: end, next: next ? next[0] : null,
          text: n === 0 ? 'Closes today' : n === 1 ? 'Closes tomorrow' : `Closes in ${n} days` };
      }
    }
    return { state: 'closed', date: segs[segs.length - 1][1], text: 'Closed for the season' };
  }

  // Private spots: only a 1-decimal (about 7 mile) position ever leaves the phone.
  function weatherKey(date, lat, lng) { return `${date}@${round1(lat)},${round1(lng)}`; }
  function weatherUrl(src, date, lat, lng) {
    const q = `latitude=${round1(lat)}&longitude=${round1(lng)}&start_date=${date}&end_date=${date}` +
      '&hourly=temperature_2m,wind_speed_10m,wind_direction_10m,cloud_cover&daily=sunrise' +
      '&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=America%2FChicago';
    return (src === 'archive' ? ARCHIVE_URL : FORECAST_URL) + '?' + q;
  }
  function sourceOrder(date, today) {
    const age = daysBetween(date, today);
    if (age < 0) return [];
    if (age > FORECAST_MAX_AGE) return ['archive'];
    return age > ARCHIVE_DELAY_DAYS ? ['archive', 'forecast'] : ['forecast', 'archive'];
  }
  // Boil one day of hourly data down to the morning hunt: sunrise hour through mid-morning.
  function summarize(data, date) {
    const h = data && data.hourly;
    if (!h || !Array.isArray(h.time)) return null;
    let first = 6;
    const sr = data.daily && Array.isArray(data.daily.sunrise) && data.daily.sunrise[0];
    const m = typeof sr === 'string' && /T(\d{2}):/.exec(sr);
    if (m && +m[1] >= 4 && +m[1] <= 9) first = +m[1];
    const temps = [], speeds = [], clouds = []; let u = 0, v = 0, dirs = 0;
    h.time.forEach((t, i) => {
      if (typeof t !== 'string' || t.slice(0, 10) !== date) return;
      const hr = +t.slice(11, 13);
      if (hr < first || hr >= first + MORNING_HOURS) return;
      const T = h.temperature_2m && h.temperature_2m[i], S = h.wind_speed_10m && h.wind_speed_10m[i],
        D = h.wind_direction_10m && h.wind_direction_10m[i], C = h.cloud_cover && h.cloud_cover[i];
      if (isNum(T)) temps.push(T);
      if (isNum(S)) speeds.push(S);
      if (isNum(C)) clouds.push(C);
      if (isNum(D)) { const w = isNum(S) ? Math.max(S, 0.1) : 1, r = D * Math.PI / 180; u += w * Math.sin(r); v += w * Math.cos(r); dirs++; }
    });
    if (temps.length < 3 || speeds.length < 3 || !dirs || clouds.length < 3) return null;
    const deg = Math.round(((Math.atan2(u, v) * 180 / Math.PI) + 360) % 360) % 360;
    return { temp: Math.round(mean(temps)), wind: Math.round(mean(speeds)), dir: compass(deg), deg, cloud: Math.round(mean(clouds)) };
  }
  function usable(w) { return !!w && isNum(w.temp) && isNum(w.wind) && isNum(w.cloud) && typeof w.dir === 'string'; }

  // rows: [{ birds, w }] where w is a usable weather object. Top third by birds against the rest.
  function profile(rows) {
    if (!rows.length) return null;
    const freq = {};
    rows.forEach(r => { const d = isNum(r.w.deg) ? compass8(r.w.deg) : r.w.dir; freq[d] = (freq[d] || 0) + 1; });
    const top = Object.entries(freq).sort((a, b) => b[1] - a[1])[0];
    return { n: rows.length, temp: Math.round(mean(rows.map(r => r.w.temp))), wind: Math.round(mean(rows.map(r => r.w.wind))),
      cloud: Math.round(mean(rows.map(r => r.w.cloud))), dir: top[0], dirCount: top[1],
      birds: Math.round(mean(rows.map(r => r.birds)) * 10) / 10 };
  }
  function compare(rows) {
    const sorted = rows.slice().sort((a, b) => b.birds - a.birds);
    if (sorted.length < 4) return null;
    const k = Math.ceil(sorted.length / 3);
    const best = profile(sorted.slice(0, k)), rest = profile(sorted.slice(k));
    const bits = [];
    if (Math.abs(best.temp - rest.temp) >= 3) bits.push(`${best.temp < rest.temp ? 'colder' : 'warmer'} (${best.temp}° vs ${rest.temp}°)`);
    if (Math.abs(best.wind - rest.wind) >= 2) bits.push(`${best.wind > rest.wind ? 'windier' : 'calmer'} (${best.wind} vs ${rest.wind} mph)`);
    if (Math.abs(best.cloud - rest.cloud) >= 15) bits.push(`${best.cloud > rest.cloud ? 'cloudier' : 'clearer'} (${best.cloud}% vs ${rest.cloud}% cloud)`);
    let line = bits.length ? `The best days ran ${bits.join(', ')}.` : 'No big difference in temperature, wind speed or cloud cover yet.';
    if (best.dirCount >= 2 && best.dirCount / best.n >= 0.5) line += ` Wind was out of the ${best.dir} on ${best.dirCount} of the ${best.n} best days.`;
    return { best, rest, line };
  }

  const pure = { DUCK_SEASONS, zoneStatus, daysBetween, compass, compass8, weatherKey, weatherUrl, sourceOrder, summarize, usable, profile, compare, skyWord };
  if (typeof window === 'undefined' || !window.HL) { if (typeof module !== 'undefined' && module.exports) module.exports = pure; return; }

  // ---------- app glue ----------
  const HL = window.HL;
  const shortDate = d => new Date(d + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const birdsOf = h => { try { return sum(h.species || {}); } catch (e) { return 0; } };
  const spotOf = h => { const s = h && h.spotId && state.spots.find(x => x.id === h.spotId); return s && isNum(s.lat) && isNum(s.lng) ? s : null; };
  const keyOf = h => { const s = spotOf(h); return s && validDate(h.date) ? weatherKey(h.date, s.lat, s.lng) : null; };
  // Weather that belongs to this hunt's current date and spot (an edited hunt gets a fresh pull).
  function weatherOf(h) {
    const w = h && h.x && h.x.weather;
    if (!usable(w)) return null;
    const k = keyOf(h);
    return !w.k || !k || w.k === k ? w : null;
  }
  function texasHour() {
    try { return +new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour: 'numeric', hourCycle: 'h23' }).format(new Date()); }
    catch (e) { return new Date().getHours(); }
  }
  // Has the morning of this hunt already happened?
  function morningOver(date) {
    const t = today();
    return date < t || (date === t && texasHour() >= READY_HOUR);
  }

  // ---------- weather fetch queue ----------
  const inflight = new Set(), failed = new Set(), queue = [], got = new Map(), reapplied = new Set();
  let active = 0, failsInARow = 0, halted = false, requests = 0, batchTimer = null, lastDetailId = null;

  function canRun() {
    if (halted || requests >= MAX_REQUESTS) return false;
    if (typeof fetch !== 'function') return false;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
    if (typeof document !== 'undefined' && document.hidden) return false;
    return DEMO || !!state.member;   // never write from a phone that is not let in
  }
  function wants(h) {
    if (!h || !h.id || !validDate(h.date) || !spotOf(h) || weatherOf(h)) return false;
    return morningOver(h.date) && !inflight.has(h.id) && !failed.has(h.id);
  }
  function enqueue(h, front) {
    if (!wants(h) || queue.includes(h.id)) return;
    if (front) queue.unshift(h.id); else queue.push(h.id);
  }
  function pump() {
    while (active < CONCURRENCY && queue.length && canRun()) {
      const id = queue.shift();
      const h = state.hunts.find(x => x.id === id);
      if (!wants(h)) continue;
      const key = keyOf(h);
      // Already pulled this page load but lost again (another phone saved over it): put it back once, no network.
      if (got.has(key)) { if (!reapplied.has(id)) { reapplied.add(id); apply(id, key, got.get(key)); } else failed.add(id); continue; }
      inflight.add(id); active++;
      run(h, key).then(w => {
        if (w) { failsInARow = 0; got.set(key, w); apply(id, key, w); }
        else { failed.add(id); if (++failsInARow >= MAX_FAILS_IN_A_ROW) halted = true; }
      }).catch(() => { failed.add(id); }).then(() => {
        inflight.delete(id); active--;
        refresh(id);
        if (queue.length) pump(); else if (!active) scheduleBatch();
      });
    }
  }
  async function run(h, key) {
    const s = spotOf(h);
    for (const src of sourceOrder(h.date, today())) {
      if (requests >= MAX_REQUESTS) break;
      requests++;
      const ctl = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = ctl && setTimeout(() => ctl.abort(), TIMEOUT_MS);
      try {
        const res = await fetch(weatherUrl(src, h.date, s.lat, s.lng), ctl ? { signal: ctl.signal } : undefined);
        if (res.status === 429) { halted = true; return null; }   // rate limited: stop for this page load
        if (!res.ok) continue;
        const w = summarize(await res.json(), h.date);
        if (w) return { ...w, src, k: key };
      } catch (e) { /* offline or timed out: try the other source, then give up for now */ }
      finally { if (timer) clearTimeout(timer); }
    }
    return null;
  }
  function apply(id, key, w) {
    const h = state.hunts.find(x => x.id === id);   // sync may have replaced the object while we waited
    if (!h || keyOf(h) !== key || weatherOf(h)) return;
    h.x = h.x || {};
    h.x.weather = { ...w };
    try { HL.touch(h); } catch (e) { console.error('conditions: save failed', e); }
  }
  function backfill() {
    if (!canRun()) return;
    let n = queue.length + active;
    const list = state.hunts.filter(wants).sort((a, b) => b.date.localeCompare(a.date));
    for (const h of list) { if (n >= BATCH) break; if (!queue.includes(h.id)) { enqueue(h); n++; } }
    pump();
  }
  function scheduleBatch() {
    clearTimeout(batchTimer);
    batchTimer = setTimeout(backfill, BATCH_GAP_MS);
  }

  // ---------- hunt page ----------
  const arrow = deg => `<svg class="cd-arrow" viewBox="0 0 24 24" aria-hidden="true" style="transform:rotate(${(deg + 180) % 360}deg)"><path d="M12 3l6 9h-4v9h-4v-9H6z"/></svg>`;
  function weatherRow(w) {
    return `<div class="cd-wx">
      <div class="cd-cell"><div class="v">${w.temp}°</div><div class="k">Morning temp</div></div>
      <div class="cd-cell"><div class="v">${isNum(w.deg) ? arrow(w.deg) : ''}${w.wind}<small> mph</small></div><div class="k">Wind from ${esc(w.dir)}</div></div>
      <div class="cd-cell"><div class="v">${w.cloud}<small>%</small></div><div class="k">${skyWord(w.cloud)}</div></div>
    </div>`;
  }
  function renderDetail(h) {
    if (!document.getElementById('detail-extra')) return;
    const el = HL.slot('detail-extra', 'detail-conditions');
    if (!h) { el.innerHTML = ''; return; }
    const w = weatherOf(h);
    let body;
    if (w) body = weatherRow(w);
    else if (!spotOf(h)) body = '<div class="d-meta">No pin for this hunt, so no weather.</div>';
    else if (!validDate(h.date) || !morningOver(h.date)) body = '<div class="d-meta">Weather fills in after the morning of the hunt.</div>';
    else if (typeof navigator !== 'undefined' && navigator.onLine === false) body = '<div class="d-meta">Weather will load when you are back online.</div>';
    else if (inflight.has(h.id) || queue.includes(h.id)) body = '<div class="d-meta">Pulling the weather…</div>';
    else body = '<div class="d-meta">Weather is not available for this hunt right now.</div>';
    el.innerHTML = `<h2>Conditions</h2>${body}`;
  }

  // ---------- stats ----------
  function wxLine(w) {
    return `<span>${w.temp}°</span><span>${isNum(w.deg) ? arrow(w.deg) : ''}${esc(w.dir)} ${w.wind} mph</span><span>${skyWord(w.cloud)}</span>`;
  }
  function renderStats() {
    if (!document.getElementById('stats-extra')) return;
    const el = HL.slot('stats-extra', 'stats-conditions');
    let list = [];
    try { list = visibleHunts(); } catch (e) {}
    const ranked = list.map(h => ({ h, birds: birdsOf(h), w: weatherOf(h) })).filter(r => r.birds > 0)
      .sort((a, b) => b.birds - a.birds || b.h.date.localeCompare(a.h.date));
    let html = '<h2>Conditions on the best hunts</h2>';
    if (!ranked.length) { el.innerHTML = html + '<div class="empty">Log a hunt with birds and its weather shows up here.</div>'; return; }
    html += '<div class="cd-top">' + ranked.slice(0, 5).map(r => `
      <div class="cd-hunt" data-cd-hunt="${esc(r.h.id)}">
        <div class="cd-hunt-main"><div class="loc">${esc(r.h.location || 'Unknown spot')}</div>
          <div class="cd-line">${esc(shortDate(r.h.date))}${r.w ? wxLine(r.w) : `<span>${spotOf(r.h) ? 'weather pending' : 'no pin, no weather'}</span>`}</div></div>
        <div class="count">${r.birds}</div>
      </div>`).join('') + '</div>';
    const rows = ranked.filter(r => r.w), cmp = compare(rows);
    if (cmp) {
      const { best, rest } = cmp;
      html += `<table class="cd-cmp"><tr><th></th><th>Best ${best.n}</th><th>Other ${rest.n}</th></tr>
        <tr><td>Birds per hunt</td><td>${best.birds}</td><td>${rest.birds}</td></tr>
        <tr><td>Morning temp</td><td>${best.temp}°</td><td>${rest.temp}°</td></tr>
        <tr><td>Wind</td><td>${best.wind} mph</td><td>${rest.wind} mph</td></tr>
        <tr><td>Usual wind from</td><td>${esc(best.dir)}</td><td>${esc(rest.dir)}</td></tr>
        <tr><td>Cloud cover</td><td>${best.cloud}%</td><td>${rest.cloud}%</td></tr></table>
        <div class="cd-note"><b>${esc(cmp.line)}</b> Top third of ${rows.length} hunts by birds against the rest${rows.length < 12 ? ', so treat it as a hint, not a rule' : ''}.</div>`;
    } else if (rows.length) {
      const p = profile(rows);
      html += `<div class="cd-note">Across ${p.n} hunt${p.n === 1 ? '' : 's'} with weather: ${p.temp}° on average, ${p.wind} mph wind mostly from the ${esc(p.dir)}, ${p.cloud}% cloud. Four or more hunts are needed to compare the best days with the rest.</div>`;
    } else {
      html += '<div class="cd-note">No weather on these hunts yet. It fills in by itself for hunts that have a pin.</div>';
    }
    el.innerHTML = html;
  }

  // ---------- home: season countdown ----------
  function renderCountdown() {
    if (!document.getElementById('home-top')) return;
    const el = HL.slot('home-top', 'home-countdown');
    const t = today(), y = DUCK_SEASONS.startYear;
    const current = seasonOf(t) === y;
    const label = `${y}–${String((y + 1) % 100).padStart(2, '0')}`;
    const rows = DUCK_SEASONS.zones.map(z => {
      const st = current ? zoneStatus(z, t) : { state: 'unset', text: 'Dates not set' };
      let sub = '';
      if (st.state === 'open') sub = `Last day ${shortDate(st.date)}${st.next ? ` · reopens ${shortDate(st.next)}` : ''}`;
      else if (st.state === 'waiting') sub = `${shortDate(st.date)} to ${shortDate(st.until)}`;
      else if (st.state === 'closed') sub = `Ended ${shortDate(st.date)}`;
      return `<div class="cd-zone ${st.state}" title="${esc(z.full)}">
        <span class="dot"></span><span class="name">${esc(z.name)}</span>
        <span class="what"><b>${esc(st.text)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span></div>`;
    }).join('');
    el.innerHTML = `<div class="cd-season"><div class="cd-season-head"><span>Texas duck season</span><span class="yr">${current ? label : ''}</span></div>${rows}
      ${current ? '' : `<div class="cd-foot">The ${esc(label)} dates in the app are out of date.</div>`}</div>`;
  }

  // ---------- wiring ----------
  let refreshTimer = null;
  function refresh(id) {
    if (id && id === lastDetailId) { const h = state.hunts.find(x => x.id === id); if (h) safely(() => renderDetail(h)); }
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => safely(renderStats), 150);
  }
  function safely(fn) { try { fn(); } catch (e) { console.error('conditions', e); } }

  HL.on('render', () => { safely(renderCountdown); safely(renderStats); safely(backfill); });
  HL.on('detail', h => {
    lastDetailId = h && h.id;
    safely(() => { if (h && canRun()) { enqueue(h, true); pump(); } });
    safely(() => renderDetail(h));
  });
  HL.on('view', v => { if (v === 'home') safely(renderCountdown); if (v === 'stats') safely(renderStats); });
  document.addEventListener('click', e => {
    const row = e.target.closest && e.target.closest('[data-cd-hunt]');
    if (row && typeof openHunt === 'function') openHunt(row.dataset.cdHunt, 'stats');
  });
  window.addEventListener('online', () => { failed.clear(); failsInARow = 0; safely(backfill); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { safely(renderCountdown); safely(backfill); } });

  HL.conditions = { ...pure, weatherOf, renderCountdown, renderStats, renderDetail };
})();
