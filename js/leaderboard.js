// Leaderboard: who shot the most birds this season. Group birds are a team total, not ranked.
//   HL.leaderboard(hunts) -> { people: [{ name, birds, species, hunts, miles, rank, tied }], group: { birds, species }, total, hunts }
// Compact card on Home (slot lb-home), full version in Stats (slot lb-stats).
(function () {
  const open = { home: null, stats: null };   // which row is expanded in each copy
  const n0 = v => { v = Number(v); return isFinite(v) && v > 0 ? v : 0; };
  const names = () => { try { return HUNTERS.map(h => h.name); } catch (e) { return []; } };
  const fmt = n => Math.round(Number(n) || 0).toLocaleString('en-US');

  function compute(hunts) {
    hunts = Array.isArray(hunts) ? hunts : [];
    const order = names();
    const by = {}; order.forEach(n => by[n] = { name: n, birds: 0, species: {}, hunts: 0, miles: 0 });
    const group = { birds: 0, species: {} };
    for (const h of hunts) {
      let shots = {}, crew = [];
      try { shots = HL.shotsOf(h) || {}; } catch (e) {}
      try { crew = HL.crewOf(h) || []; } catch (e) {}
      crew.forEach(n => { if (by[n]) by[n].hunts++; });
      for (const who of Object.keys(shots)) {
        const t = by[who] || group;   // 'Group' and any name we don't know count for the team
        const o = shots[who] || {};
        for (const s of Object.keys(o)) {
          const n = n0(o[s]); if (!n) continue;
          t.species[s] = (t.species[s] || 0) + n; t.birds += n;
        }
      }
    }
    let miles = null;
    try { if (HL.milesTotals) miles = HL.milesTotals(hunts); } catch (e) {}
    const people = order.map((n, i) => ({ ...by[n], miles: miles ? n0(miles.perPerson[n]) : 0, i }))
      .sort((a, b) => b.birds - a.birds || a.i - b.i);
    people.forEach((p, i) => {
      p.rank = i && people[i - 1].birds === p.birds ? people[i - 1].rank : i + 1;
      delete p.i;
    });
    people.forEach(p => { p.tied = people.filter(q => q.rank === p.rank).length > 1; });
    const solo = people.reduce((a, p) => a + p.birds, 0);
    return { people, group, solo, total: solo + group.birds, hunts: hunts.length, groupMiles: miles ? n0(miles.group) : 0, hasMiles: !!miles };
  }
  HL.leaderboard = compute;

  // ---------- UI ----------
  function bars(species, limit) {
    const sp = Object.entries(species).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    if (!sp.length) return '<div class="lb-none">No birds tagged yet.</div>';
    const max = sp[0][1], shown = limit ? sp.slice(0, limit) : sp, rest = sp.length - shown.length;
    return shown.map(([s, n]) =>
      `<div class="bar-row"><span>${esc(s)}</span><span class="track"><span class="fill" style="width:${(n / max * 100).toFixed(1)}%"></span></span><span class="num">${n}</span></div>`
    ).join('') + (rest > 0 ? `<div class="lb-none">+ ${rest} more in Stats</div>` : '');
  }
  function row(key, where, o) {
    const isOpen = open[where] === key, id = `lb-${where}-${key.replace(/\W/g, '')}`;
    return `<div class="lb-item${o.cls ? ' ' + o.cls : ''}${isOpen ? ' open' : ''}">
      <button type="button" class="lb-row" data-lb="${esc(key)}" aria-expanded="${isOpen}" aria-controls="${id}">
        <span class="lb-rank">${o.rank}</span>
        <span class="lb-who"><span class="lb-name">${esc(o.name)}</span><span class="lb-sub">${o.sub}</span></span>
        <span class="lb-birds">${o.birds}<small>bird${o.birds === 1 ? '' : 's'}</small></span>
        <span class="lb-chev" aria-hidden="true">▾</span>
      </button>
      <span class="lb-meter"><span style="width:${o.pct.toFixed(1)}%"></span></span>
      ${isOpen ? `<div class="lb-detail" id="${id}">${o.detail}</div>` : ''}
    </div>`;
  }
  function draw(where) {
    const compact = where === 'home';
    const el = HL.slot(compact ? 'home-extra' : 'stats-extra', 'lb-' + where);
    if (!el.dataset.lbBound) {
      el.dataset.lbBound = '1';
      el.classList.add('lb', compact ? 'lb-compact' : 'lb-full');
      el.addEventListener('click', e => {
        const b = e.target.closest('[data-lb]'); if (!b || !el.contains(b)) return;
        open[where] = open[where] === b.dataset.lb ? null : b.dataset.lb;
        draw(where);
      });
    }
    const d = compute(visibleHunts());
    let html = `<h2>Leaderboard</h2>`;
    if (!d.hunts) { el.innerHTML = html + `<div class="lb-empty">No hunts this season yet. Log one and the race is on.</div>`; return; }
    const top = d.people.length ? d.people[0].birds : 0;
    html += `<div class="lb-list">` + d.people.map(p => {
      const medal = !p.birds ? '–' : (p.tied ? 'T' : '') + p.rank;
      const parts = [];
      if (d.hasMiles) parts.push(`${fmt(p.miles)} mi`);
      if (!compact) { parts.push(`${p.hunts} hunt${p.hunts === 1 ? '' : 's'}`); if (p.hunts && p.birds) parts.push(`${(p.birds / p.hunts).toFixed(1)}/hunt`); }
      return row(p.name, where, {
        cls: p.birds && p.rank === 1 ? 'lead' : '', rank: medal, name: p.name, sub: parts.join(' · '),
        birds: p.birds, pct: top ? p.birds / top * 100 : 0, detail: bars(p.species, compact ? 4 : 0),
      });
    }).join('') + `</div>`;
    if (!d.solo) html += `<div class="lb-hint">Nobody has birds to their name yet. Pick who shot each bird when you log a hunt.</div>`;
    if (d.group.birds || !compact) {
      const sub = (compact ? 'Shot as a team' : 'Shot as a team, not ranked') + (d.hasMiles && !compact ? ` · ${fmt(d.groupMiles)} mi crew total` : '');
      html += `<div class="lb-list lb-team">` + row('Group', where, {
        cls: 'team', rank: '★', name: 'Group', sub, birds: d.group.birds, pct: 0, detail: bars(d.group.species, compact ? 4 : 0),
      }) + `</div>`;
    }
    if (!compact) html += `<div class="lb-foot">${d.total} bird${d.total === 1 ? '' : 's'} in all: ${d.solo} tagged to a shooter, ${d.group.birds} to the group.</div>`;
    el.innerHTML = html;
  }
  HL.on('render', () => { draw('home'); draw('stats'); });
})();
