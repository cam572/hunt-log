// Duckdex: one card for every Texas duck (silhouette until the crew takes one), species pages,
// and species tags on hunt photos (h.x.photoTags) that feed the galleries.
//   h.x.photoTags = { [photoId]: { species: [canonical names], status: 'confirmed' | 'none' | 'unsure' } }
//   HL.meta('duckdexPhoto') = { [canonical species]: photoId | 'ref' }   which photo is on the card
//   HL.suggestSpecies (optional, added later by the private backend): async blob => ({ species, confident } | null)
// Public bits for other modules: HL.duckdex = { species, canon, isDuck, firstTaken, unlocked }.
(function () {
  'use strict';
  const HL = window.HL;
  if (!HL) return;

  // ---------- species ----------
  const IMG = 'img/duckdex/';
  // body: which silhouette to draw. credit: unused since the cards moved to illustrations (img/duckdex/<slug>-drake.webp, -hen.webp).
  const S = (name, slug, body, group, sci, credit, aliases, label) => ({ name, slug, body, group, sci, credit, aliases, label: label || name });
  const DUCKS = [
    S('Mallard', 'mallard', 'dabbler', 'Dabbler', 'Anas platyrhynchos', 'Richard Bartz · CC BY-SA 2.5',
      ['greenhead', 'green head', 'mallard duck', 'susie', 'suzie']),
    S('Gadwall', 'gadwall', 'dabbler', 'Dabbler', 'Mareca strepera', 'Andreas Trepte · CC BY-SA 2.5',
      ['gadwal', 'gaddy', 'gaddie', 'gad', 'gray duck', 'grey duck']),
    S('Green-winged Teal', 'green-winged-teal', 'dabbler', 'Dabbler', 'Anas crecca', 'Alan D. Wilson · CC BY-SA 2.5',
      ['green wing teal', 'greenwing', 'green winged', 'gwt', 'gw teal', 'green teal']),
    S('Blue-winged Teal', 'blue-winged-teal', 'dabbler', 'Dabbler', 'Spatula discors', 'Alan D. Wilson (naturespicsonline.com) · CC BY-SA 2.5',
      ['blue wing teal', 'bluewing', 'blue winged', 'bwt', 'bw teal', 'blue teal']),
    S('Wood Duck', 'wood-duck', 'dabbler', 'Perching duck', 'Aix sponsa', 'Chuck Homler (Focus On Wildlife) · CC BY-SA 4.0',
      ['woodie', 'woody', 'wood', 'woodrow', 'wooduck', 'summer duck']),
    S('Northern Pintail', 'northern-pintail', 'dabbler', 'Dabbler', 'Anas acuta', 'J.M.Garg · CC BY-SA 3.0',
      ['pintail', 'sprig', 'pinny', 'pinnie', 'pin tail']),
    S('American Wigeon', 'american-wigeon', 'dabbler', 'Dabbler', 'Mareca americana', 'Polinova · CC BY-SA 4.0',
      ['wigeon', 'widgeon', 'american widgeon', 'baldpate', 'bald pate']),
    S('Northern Shoveler', 'northern-shoveler', 'dabbler', 'Dabbler', 'Spatula clypeata', 'Charles J. Sharp · CC BY-SA 4.0',
      ['shoveler', 'shoveller', 'northern shoveller', 'spoonbill', 'spoony', 'spoonie', 'spoon', 'smiling mallard', 'hollywood mallard']),
    S('Mottled Duck', 'mottled-duck', 'dabbler', 'Dabbler', 'Anas fulvigula', 'JeffreyGammon · CC BY-SA 4.0',
      ['mottled', 'summer mallard', 'black mallard']),
    S('Cinnamon Teal', 'cinnamon-teal', 'dabbler', 'Dabbler', 'Spatula cyanoptera', 'Clément Bardot · CC BY-SA 4.0',
      ['cinnamon']),
    S('American Black Duck', 'american-black-duck', 'dabbler', 'Dabbler', 'Anas rubripes', 'Rhododendrites · CC BY-SA 4.0',
      ['black duck']),
    S('Mexican Duck', 'mexican-duck', 'dabbler', 'Dabbler', 'Anas diazi', 'Gary L. Clark · CC BY-SA 4.0',
      ['mexican mallard']),
    S('Black-bellied Whistling-Duck', 'black-bellied-whistling-duck', 'whistler', 'Whistling duck', 'Dendrocygna autumnalis',
      'Alan D. Wilson (naturespicsonline.com), edited by olegivvit · CC BY 3.0',
      ['black bellied whistler', 'black bellied whistling', 'black belly', 'black bellied', 'blackbelly whistler', 'whistling duck',
        'tree duck', 'black bellied tree duck', 'mexican squealer', 'squealer', 'bbwd']),
    S('Fulvous Whistling-Duck', 'fulvous-whistling-duck', 'whistler', 'Whistling duck', 'Dendrocygna bicolor', 'JeffreyGammon · CC BY 4.0',
      ['fulvous', 'fulvous whistler', 'fulvous tree duck', 'fulvous whistling']),
    S('Ring-necked Duck', 'ring-necked-duck', 'diver', 'Diver', 'Aythya collaris', 'Polinova · CC BY-SA 4.0',
      ['ringneck', 'ring neck', 'ring necked', 'ringneck duck', 'ringbill', 'ring bill', 'ring billed', 'ringer', 'blackjack', 'black jack']),
    S('Lesser Scaup', 'lesser-scaup', 'diver', 'Diver', 'Aythya affinis', 'Chuck Homler (Focus On Wildlife) · CC BY-SA 4.0',
      ['scaup', 'bluebill', 'blue bill', 'lesser bluebill', 'little bluebill', 'dos gris']),
    S('Greater Scaup', 'greater-scaup', 'diver', 'Diver', 'Aythya marila', 'Chuck Homler (Focus On Wildlife) · CC BY-SA 4.0',
      ['greater bluebill', 'big bluebill', 'broadbill']),
    S('Redhead', 'redhead', 'diver', 'Diver', 'Aythya americana', 'Judy Gallagher · CC BY 2.0',
      ['red head']),
    S('Canvasback', 'canvasback', 'diver', 'Diver', 'Aythya valisineria', 'Frank Schulenburg · CC BY-SA 3.0',
      ['canvas back', 'canvas', 'can', 'bull can']),
    S('Bufflehead', 'bufflehead', 'diver', 'Diver', 'Bucephala albeola', 'Chuck Homler (Focus On Wildlife) · CC BY-SA 4.0',
      ['buffle head', 'buffalohead', 'buffalo head', 'buffie', 'buffy', 'butterball', 'butter ball']),
    S('Common Goldeneye', 'common-goldeneye', 'diver', 'Diver', 'Bucephala clangula', 'sbern (Flickr) · CC BY 2.0',
      ['goldeneye', 'golden eye', 'whistler']),
    S('Ruddy Duck', 'ruddy-duck', 'diver', 'Stifftail', 'Oxyura jamaicensis', 'Dick Daniels (carolinabirds.org) · CC BY-SA 3.0',
      ['ruddy', 'stifftail', 'stiff tail']),
    S('Masked Duck', 'masked-duck', 'diver', 'Stifftail', 'Nomonyx dominicus', 'Charles J. Sharp · CC BY-SA 4.0',
      ['masked']),
    S('Hooded Merganser', 'hooded-merganser', 'merganser', 'Merganser', 'Lophodytes cucullatus', 'Rhododendrites · CC BY-SA 4.0',
      ['hooded', 'hoodie', 'hoody', 'hooded merg', 'hoodie merganser']),
    S('Red-breasted Merganser', 'red-breasted-merganser', 'merganser', 'Merganser', 'Mergus serrator', 'Needsmoreritalin · CC BY-SA 4.0',
      ['red breasted', 'redbreast merganser', 'red breasted merg', 'sawbill']),
    S('Common Merganser', 'common-merganser', 'merganser', 'Merganser', 'Mergus merganser', 'Bengt Nyman · CC BY 2.0',
      ['common merg', 'goosander']),
    S('Surf Scoter', 'surf-scoter', 'diver', 'Sea duck', 'Melanitta perspicillata', 'Chuck Homler (Focus On Wildlife) · CC BY-SA 4.0',
      ['skunkhead', 'skunk head']),
    S('White-winged Scoter', 'white-winged-scoter', 'diver', 'Sea duck', 'Melanitta deglandi', 'Len Blumin · CC BY 2.0',
      ['white wing scoter', 'whitewing scoter']),
    S('Black Scoter', 'black-scoter', 'diver', 'Sea duck', 'Melanitta americana', 'Don Faulkner · CC BY-SA 2.0',
      ['american scoter']),
    S('Long-tailed Duck', 'long-tailed-duck', 'diver', 'Sea duck', 'Clangula hyemalis', 'Wolfgang Wander · CC BY-SA 3.0',
      ['longtail', 'long tail', 'long tailed', 'oldsquaw', 'old squaw']),
  ];
  const GEESE = [
    S('Greater White-fronted Goose', 'white-fronted-goose', 'goose', 'Goose', 'Anser albifrons', 'Frank Schulenburg · CC BY-SA 4.0',
      ['specklebelly', 'speckle belly', 'speckled belly', 'specklebelly goose', 'speck', 'white fronted goose', 'white front', 'whitefront',
        'white fronted', 'greater white front'], 'Specklebelly'),
    S('Snow Goose', 'snow-goose', 'goose', 'Goose', 'Anser caerulescens', 'Rhododendrites · CC BY-SA 4.0',
      ['snow', 'blue goose', 'light goose', 'white goose']),
    S("Ross's Goose", 'rosss-goose', 'goose', 'Goose', 'Anser rossii', 'Andrew C · CC BY 2.0',
      ['ross goose', 'rosss', 'ross']),
    S('Canada Goose', 'canada-goose', 'goose', 'Goose', 'Branta canadensis', 'USFWS Mountain-Prairie · Public domain',
      ['canada', 'canadian goose', 'canadian', 'honker']),
    S('Cackling Goose', 'cackling-goose', 'goose', 'Goose', 'Branta hutchinsii', 'Paul Danese · CC BY-SA 4.0',
      ['cackler', 'cackling']),
  ];
  const ALL = [...DUCKS, ...GEESE];
  const BY_NAME = Object.fromEntries(ALL.map(s => [s.name, s]));

  // Logged names are informal ("Buffle Head", "greenheads", "GWT"): match them ignoring case, spaces and punctuation.
  const squash = s => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]+/g, '');
  const ALIAS = {};
  ALL.forEach(s => [s.name, s.label, ...s.aliases].forEach(a => { ALIAS[squash(a)] = s.name; }));
  const NOISE = new Set(['drake', 'drakes', 'hen', 'hens', 'male', 'female', 'banded', 'juvenile', 'juvie', 'young', 'adult', 'a', 'the']);
  // Canonical species name for anything the crew typed. Unknown names come back trimmed, unchanged.
  function canon(raw) {
    const txt = String(raw == null ? '' : raw).trim();
    if (!txt) return '';
    if (BY_NAME[txt]) return txt;
    const words = txt.toLowerCase().replace(/['’`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(w => w && !NOISE.has(w));
    const key = words.join('');
    if (!key) return txt;
    if (/greater|big|broad/.test(key) && /scaup|bluebill/.test(key)) return 'Greater Scaup';
    const tries = [key, key.replace(/s$/, ''), key.replace(/ducks?$/, ''), key.replace(/(geese|gooses?)$/, 'goose'), key.replace(/(geese|gooses?|goose)$/, '')];
    for (const k of tries) if (k && ALIAS[k]) return ALIAS[k];
    return txt;
  }
  const label = c => (BY_NAME[c] ? BY_NAME[c].label : c);
  const uniq = a => [...new Set(a)];

  // ---------- reading the log (always through these, so a missing core piece cannot break the tab) ----------
  const E = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const el = id => document.getElementById(id);
  const allHunts = () => { try { return Array.isArray(state.hunts) ? state.hunts : []; } catch (e) { return []; } };
  const seasonHunts = () => { try { return visibleHunts(); } catch (e) { return allHunts(); } };
  const findHunt = id => allHunts().find(h => h && h.id === id);
  const fmt = d => { try { return fmtDate(d); } catch (e) { return String(d || ''); } };
  const say = msg => { try { toast(msg); } catch (e) {} };
  const season = () => { try { return HL.season(); } catch (e) { return 'all'; } };
  const meta = key => { try { return HL.meta(key); } catch (e) { return undefined; } };
  const byDateAsc = (a, b) => String(a.date).localeCompare(String(b.date)) || String(a.id).localeCompare(String(b.id));
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

  // Canonical species -> count for one { name: count } object.
  function canonCounts(species) {
    const out = {};
    for (const [s, n] of Object.entries(species || {})) {
      const c = canon(s), k = Number(n) || 0;
      if (c && k > 0) out[c] = (out[c] || 0) + k;
    }
    return out;
  }
  // { canonical: { total, season, hunts, first: hunt } } over every hunt ever logged.
  function tally() {
    const inSeason = new Set(seasonHunts().map(h => h.id)), by = {};
    for (const h of [...allHunts()].sort(byDateAsc)) {
      for (const [c, k] of Object.entries(canonCounts(h.species))) {
        const r = by[c] || (by[c] = { total: 0, season: 0, hunts: 0, first: h, d: 0, h: 0 });
        r.total += k; r.hunts++;
        if (inSeason.has(h.id)) r.season += k;
      }
      // drakes and hens, where the hunt was logged with the split
      let sx = {}; try { sx = HL.sexOf(h) || {}; } catch (e) {}
      const pick = key => canonCounts(Object.fromEntries(Object.entries(sx).filter(([, v]) => v[key] > 0).map(([n, v]) => [n, v[key]])));
      for (const [c, k] of Object.entries(pick('d'))) if (by[c]) by[c].d += k;
      for (const [c, k] of Object.entries(pick('h'))) if (by[c]) by[c].h += k;
    }
    return by;
  }
  // Who put that species on the strap on that hunt: ['Cam'] or [] when it was only logged for the group.
  function shootersOf(h, c) {
    let shots = {};
    try { shots = HL.shotsOf(h) || {}; } catch (e) {}
    return Object.entries(shots).filter(([who, sp]) => who !== 'Group' && canonCounts(sp)[c]).map(([who]) => who);
  }
  function firstTaken(name) {
    const c = canon(name), r = tally()[c];
    if (!r) return null;
    const h = r.first;
    return { species: c, hunt: h, date: h.date, location: h.location || '', shooters: shootersOf(h, c), count: canonCounts(h.species)[c] || 0 };
  }

  // ---------- photo tags ----------
  const STATUSES = ['confirmed', 'none', 'unsure'];
  function tagOf(h, id) {
    const t = h && h.x && h.x.photoTags && h.x.photoTags[id];
    if (!t || typeof t !== 'object') return null;
    const species = uniq((Array.isArray(t.species) ? t.species : []).map(canon).filter(Boolean));
    let status = STATUSES.includes(t.status) ? t.status : 'unsure';
    if (status === 'confirmed' && !species.length) status = 'unsure';
    return { species, status };
  }
  // Every photo in the log, newest hunt first.
  function allPhotos() {
    const out = [];
    for (const h of [...allHunts()].sort((a, b) => byDateAsc(b, a))) for (const id of h.photos || []) out.push({ id, h, tag: tagOf(h, id) });
    return out;
  }
  const galleryOf = (c, photos) => (photos || allPhotos()).filter(p => p.tag && p.tag.status === 'confirmed' && p.tag.species.includes(c));
  // Without a vision model the only safe guess is "the one species logged on this hunt".
  function ruleSuggestion(species) {
    const names = Object.keys(canonCounts(species));
    return names.length === 1 ? names : null;
  }
  // Write one tag on a hunt (keeping the others, dropping tags of photos that are gone). Does not save.
  function writeTag(h, id, tag) {
    const old = (h.x && h.x.photoTags) || {}, tags = {};
    for (const pid of h.photos || []) if (old[pid]) tags[pid] = old[pid];
    tags[id] = { species: [...tag.species], status: tag.status };
    (h.x || (h.x = {})).photoTags = tags;
  }
  function saveTag(hid, id, tag) {
    const h = findHunt(hid);
    if (!h || !(h.photos || []).includes(id)) return false;
    writeTag(h, id, tag);
    try { HL.touch(h); } catch (e) { console.error('duckdex: could not save tag', e); }
    return true;
  }
  // Ask the vision backend, if one has been plugged in. Never throws; null means "no idea".
  async function aiSuggest(blob) {
    if (typeof HL.suggestSpecies !== 'function' || !blob) return null;
    try {
      const r = await Promise.race([HL.suggestSpecies(blob), new Promise(res => setTimeout(() => res(null), 25000))]);
      if (!r || !Array.isArray(r.species)) return null;
      const species = uniq(r.species.map(canon).filter(Boolean));
      return { species, confident: !!r.confident, none: !species.length };
    } catch (e) { return null; }
  }
  async function loadBlob(id) { try { return await getPhoto(id); } catch (e) { return null; } }

  // ---------- which photo is on a card ----------
  function cardChoice(c) { const m = meta('duckdexPhoto'); return m && typeof m === 'object' ? m[c] : undefined; }
  // The crew's photo for the card: their pick if it is still a confirmed photo of that bird, else their newest one.
  function cardPhoto(c, gallery) {
    const pick = cardChoice(c);
    if (pick === 'ref') return null;
    return pick && gallery.some(p => p.id === pick) ? pick : null;   // default: the illustration
  }
  function setCardPhoto(c, id) {
    const cur = meta('duckdexPhoto');
    try { HL.setMeta('duckdexPhoto', { ...(cur && typeof cur === 'object' ? cur : {}), [c]: id }); } catch (e) { console.error('duckdex: could not save card photo', e); }
  }

  // ---------- silhouettes (drawn for this app, one per body type) ----------
  const SHAPES = {
    dabbler: 'M6 38C14 40 20 44 28 44C42 38 58 38 70 44C74 38 74 28 78 22C82 12 98 12 101 22L114 25C117 26 116 30 112 30L100 30C98 36 92 40 92 48C94 58 86 66 70 66L36 66C22 66 10 54 6 38Z',
    diver: 'M10 58C16 54 22 50 32 46C46 40 62 40 72 46C74 40 74 32 78 26C82 14 98 16 100 27L112 31C115 32 114 35 111 35L99 35C97 40 94 44 94 50C96 60 88 66 72 66L30 66C22 66 14 62 10 58Z',
    whistler: 'M14 52C24 40 46 34 62 38C66 30 68 20 70 12C72 3 87 3 89 12L102 15C105 16 104 20 101 20L89 20C84 24 82 30 80 38C82 48 74 58 58 58L40 58C30 58 20 56 14 52ZM46 56h4v16l8 3v2h-12ZM58 56h4v16l8 3v2h-12Z',
    merganser: 'M6 56C14 54 22 50 32 48C46 43 64 43 76 48C78 42 78 36 80 30L70 28L78 25L70 20L80 21C84 14 96 15 98 24L116 28L116 30L98 31C96 38 94 42 94 50C96 60 88 66 74 66L28 66C20 66 10 62 6 56Z',
    goose: 'M4 44C12 44 18 46 26 46C40 38 58 38 68 46C72 38 76 28 78 18C80 6 94 6 96 15L108 19C110 20 110 23 107 23L96 23C92 26 90 32 88 40C88 46 90 50 90 54C90 62 82 68 68 68L32 68C18 68 8 58 4 44Z',
  };
  const shape = body => `<svg class="dx-sil" viewBox="0 0 120 80" aria-hidden="true" focusable="false"><path d="${SHAPES[body] || SHAPES.dabbler}"/></svg>`;

  // ---------- new-species reveal ----------
  // Species waiting for their flip animation, kept on this device until the grid is next shown.
  const REVEAL_KEY = (() => { try { return KEY + '.dxreveal'; } catch (e) { return 'huntlog.dxreveal'; } })();
  let reveal = new Set();
  try { reveal = new Set(JSON.parse(localStorage.getItem(REVEAL_KEY)) || []); } catch (e) {}
  const keepReveal = () => { try { localStorage.setItem(REVEAL_KEY, JSON.stringify([...reveal])); } catch (e) {} };
  function queueReveal(name) {
    const c = canon(name);
    if (!BY_NAME[c] || reveal.has(c)) return;
    reveal.add(c); keepReveal();
  }

  // ---------- the tag control (same one in the log form, Needs review and the galleries) ----------
  const edits = {};   // photoId -> { sel: [canonical], more: bool } while its species picker is open
  const names = list => list.map(c => E(label(c))).join(', ');
  const btn = (act, text, cls) => `<button type="button" data-dx-tag="${act}"${cls ? ` class="${cls}"` : ''}>${text}</button>`;
  // o = { id, hid, scope: 'form' | 'saved', where, tag, sug: { species, none } | null, pending, options, thumb }
  function tagRow(o) {
    const ed = edits[o.id], t = o.tag;
    let body;
    if (ed) {
      const opts = uniq([...(o.options || []), ...ed.sel, ...((o.sug && o.sug.species) || []), ...(ed.more ? ALL.map(s => s.name) : [])]);
      const chips = opts.map(c => `<button type="button" data-dx-sp="${E(c)}" class="${ed.sel.includes(c) ? 'on' : ''}" aria-pressed="${ed.sel.includes(c)}">${E(label(c))}</button>`).join('');
      body = `<div class="dx-tag-line">Which birds are in this photo?</div>
        <div class="chiprow dx-chips">${chips}${ed.more ? '' : btn('more', 'Other…', 'dx-more')}</div>
        <div class="dx-tag-btns">${btn('done', 'Done', 'dx-go')}${btn('none', 'No duck')}${btn('unsure', 'Not sure')}</div>`;
    } else if (t && t.status === 'confirmed' && t.species.length) {
      body = `<div class="dx-tag-line"><span class="dx-ok">✓</span> ${names(t.species)}</div><div class="dx-tag-btns">${btn('change', 'Change')}</div>`;
    } else if (t && t.status === 'none') {
      body = `<div class="dx-tag-line"><span class="dx-ok">✓</span> No duck in this one</div><div class="dx-tag-btns">${btn('change', 'Change')}</div>`;
    } else if (o.pending) {
      body = `<div class="dx-tag-line dx-dim">Checking the photo…</div><div class="dx-tag-btns">${btn('change', 'Tag it')}</div>`;
    } else if (o.sug && (o.sug.none || o.sug.species.length)) {
      body = `<div class="dx-tag-line">Looks like <b>${o.sug.none ? 'no duck' : names(o.sug.species)}</b></div>
        <div class="dx-tag-btns">${btn('confirm', 'Confirm', 'dx-go')}${btn('change', 'Change')}</div>`;
    } else {
      body = `<div class="dx-tag-line dx-dim">Not sure what is in this one</div><div class="dx-tag-btns">${btn('change', 'Tag it', 'dx-go')}</div>`;
    }
    return `<div class="dx-tag${o.thumb === false ? ' dx-tag-bare' : ''}" data-dx-photo="${E(o.id)}" data-dx-hunt="${E(o.hid || '')}" data-dx-scope="${o.scope}">
      ${o.thumb === false ? '' : `<img data-photo="${E(o.id)}" alt="Hunt photo">`}
      <div class="dx-tag-body">${o.where ? `<div class="dx-tag-meta">${o.where}</div>` : ''}${body}</div></div>`;
  }
  // What the control needs to know about a saved photo.
  function savedInfo(hid, id) {
    const h = findHunt(hid);
    if (!h || !(h.photos || []).includes(id)) return null;
    const tag = tagOf(h, id), rule = ruleSuggestion(h.species);
    const sug = tag && tag.status === 'unsure' && tag.species.length ? { species: tag.species } : rule ? { species: rule } : null;
    return { h, tag, sug, options: Object.keys(canonCounts(h.species)) };
  }
  const savedRow = (p, extra) => {
    const i = savedInfo(p.h.id, p.id);
    return i ? tagRow({ id: p.id, hid: p.h.id, scope: 'saved', tag: i.tag, sug: i.sug, options: i.options,
      where: `${E(fmt(p.h.date))} · ${E(p.h.location || 'Unknown spot')}`, ...(extra || {}) }) : '';
  };

  // ---------- log form: tag the draft's photos ----------
  let formTags = {};   // photoId -> { species, status, ai: { species, none } | null, pending }
  let formToken = 0;   // bumps when the form is reopened, so late AI answers for an old draft are dropped
  const draftList = () => { try { return Array.isArray(draftPhotos) ? draftPhotos : []; } catch (e) { return []; } };
  const draftSpecies = () => { try { return totals(); } catch (e) { return {}; } };
  const formEntry = id => formTags[id] || (formTags[id] = { species: [], status: 'unsure', ai: null, pending: false });
  function formInfo(id) {
    if (!draftList().some(p => p && p.id === id)) return null;
    const en = formEntry(id), sp = draftSpecies(), rule = ruleSuggestion(sp);
    return { tag: { species: en.species, status: en.status }, sug: en.ai || (rule ? { species: rule } : null),
      pending: en.pending, options: Object.keys(canonCounts(sp)) };
  }
  function formSlot() {
    let slot = null;
    try { slot = HL.slot('form-extra', 'form-phototags'); } catch (e) {}
    if (!slot) return null;
    // Sit right under the photo strip rather than above it, so the tags are next to the photos they describe.
    const bar = document.querySelector('#hunt-form .photobar');
    if (bar && bar.nextElementSibling !== slot) { try { bar.after(slot); } catch (e) {} }
    if (!slot.dataset.dxBound) {
      slot.dataset.dxBound = '1';
      slot.addEventListener('click', e => { tagClick(e); });
    }
    return slot;
  }
  function renderForm() {
    const slot = formSlot();
    if (!slot) return;
    const list = draftList().filter(p => p && p.id);
    if (!list.length) { slot.innerHTML = ''; return; }
    slot.innerHTML = `<div class="dx-formtags"><div class="dx-formtags-h">What is in each photo?</div>
      <div class="dx-hint">Tagged photos show up on that bird's Duckdex page.</div>
      ${list.map(p => { const i = formInfo(p.id); return i ? tagRow({ id: p.id, hid: '', scope: 'form', ...i }) : ''; }).join('')}</div>`;
    try { hydratePhotos(slot); } catch (e) {}
  }
  const laterForm = () => setTimeout(renderForm, 0);
  HL.on('formOpen', hunt => {
    formToken++; formTags = {};
    for (const id of (hunt && hunt.photos) || []) {
      delete edits[id];
      const t = tagOf(hunt, id);
      if (!t) continue;
      const guess = t.status === 'unsure' && t.species.length;
      formTags[id] = { species: guess ? [] : [...t.species], status: t.status, ai: guess ? { species: [...t.species], none: false } : null, pending: false };
    }
    renderForm();
  });
  HL.on('photosAdded', list => {
    (Array.isArray(list) ? list : []).forEach(p => {
      if (!p || !p.id) return;
      const en = formTags[p.id] = { species: [], status: 'unsure', ai: null, pending: false };
      if (typeof HL.suggestSpecies !== 'function' || !p.blob) return;
      en.pending = true;
      const token = formToken;
      aiSuggest(p.blob).then(s => {
        en.pending = false;
        if (s && (s.species.length || s.confident)) en.ai = { species: s.species, none: s.none };
        if (token === formToken) renderForm();
      });
    });
    renderForm();
  });
  HL.on('formCollect', (hunt, old) => {
    if (!hunt) return;
    const out = {};
    for (const id of hunt.photos || []) {
      const en = formTags[id];
      if (en && en.status === 'confirmed' && en.species.length) out[id] = { species: [...en.species], status: 'confirmed' };
      else if (en && en.status === 'none') out[id] = { species: [], status: 'none' };
      else out[id] = { species: en && en.ai && !en.ai.none ? [...en.ai.species] : [], status: 'unsure' };
    }
    const had = old && old.x && old.x.photoTags;
    if (Object.keys(out).length || had) (hunt.x || (hunt.x = {})).photoTags = out;
  });
  // The form has no "photo removed" or "birds changed" event, so follow the taps on those controls.
  [['f-photos', 'click'], ['species-list', 'click'], ['add-species', 'click']].forEach(([id, ev]) => { const n = el(id); if (n) n.addEventListener(ev, laterForm); });
  { const n = el('new-species'); if (n) n.addEventListener('keydown', e => { if (e.key === 'Enter') laterForm(); }); }

  // One click handler for every tag control. Returns true when the click was one of ours.
  function tagClick(e) {
    const b = e.target && e.target.closest ? e.target.closest('button') : null;
    const row = b && b.closest('.dx-tag');
    if (!row) return false;
    const id = row.dataset.dxPhoto, hid = row.dataset.dxHunt, scope = row.dataset.dxScope;
    const redraw = () => (scope === 'form' ? renderForm() : render());
    const cur = scope === 'form' ? formInfo(id) : savedInfo(hid, id);
    if (!cur) { delete edits[id]; redraw(); return true; }
    const apply = tag => {
      delete edits[id];
      if (scope === 'form') Object.assign(formEntry(id), { species: [...tag.species], status: tag.status });
      else saveTag(hid, id, tag);
    };
    const ed = edits[id];
    if (b.dataset.dxSp != null) {
      if (ed) { const c = b.dataset.dxSp; ed.sel = ed.sel.includes(c) ? ed.sel.filter(x => x !== c) : [...ed.sel, c]; }
    } else switch (b.dataset.dxTag) {
      case 'change': edits[id] = { sel: [...(cur.tag && cur.tag.species.length ? cur.tag.species : (cur.sug && cur.sug.species) || [])], more: false }; break;
      case 'more': if (ed) ed.more = true; break;
      case 'confirm': if (cur.sug) apply(cur.sug.none ? { species: [], status: 'none' } : { species: cur.sug.species, status: 'confirmed' }); break;
      case 'done': apply(ed && ed.sel.length ? { species: ed.sel, status: 'confirmed' } : { species: [], status: 'unsure' }); break;
      case 'none': apply({ species: [], status: 'none' }); break;
      case 'unsure': apply({ species: [], status: 'unsure' }); break;
      default: return false;
    }
    redraw();
    return true;
  }

  // ---------- "Tag old photos" ----------
  let tagging = null;   // { done, total } while the pass is running
  async function tagOld() {
    if (tagging) return;
    const jobs = allPhotos().filter(p => !p.tag).map(p => ({ id: p.id, hid: p.h.id }));
    if (!jobs.length) return say('Every photo already has a tag');
    const ai = typeof HL.suggestSpecies === 'function', touched = new Set();
    let sure = 0, unsure = 0;
    tagging = { done: 0, total: jobs.length };
    try {
      for (const j of jobs) {
        let tag = null;
        if (ai) {
          render();
          const s = await aiSuggest(await loadBlob(j.id));
          if (s) tag = s.confident ? { species: s.species, status: s.none ? 'none' : 'confirmed' } : { species: s.species, status: 'unsure' };
        }
        tagging.done++;
        const h = findHunt(j.hid);   // look it up again: a sync may have rebuilt the hunts while we waited
        if (!h || !(h.photos || []).includes(j.id) || tagOf(h, j.id)) continue;
        if (!tag) { const rule = ruleSuggestion(h.species); tag = rule ? { species: rule, status: 'confirmed' } : { species: [], status: 'unsure' }; }
        writeTag(h, j.id, tag);
        if (tag.status === 'unsure') unsure++; else sure++;
        if (ai) { try { HL.touch(h); } catch (e) {} } else touched.add(h.id);
      }
      touched.forEach(hid => { const h = findHunt(hid); if (h) { try { HL.touch(h); } catch (e) {} } });
    } finally { tagging = null; }
    render();
    say(unsure ? `Tagged ${sure} · ${unsure} left to review` : `Tagged ${plural(sure, 'photo')}`);
  }

  // ---------- the tab ----------
  let page = null;          // canonical species whose page is open, or null for the grid
  let gridScroll = 0;
  let reviewOpen = false, reviewLimit = 8;
  const visible = () => { const v = el('view-duckdex'); return !!v && !v.classList.contains('hidden'); };

  // Illustration for a species: drake or hen for ducks, one image for geese.
  const art = (s, sex) => IMG + s.slug + (s.body === 'goose' ? '' : '-' + (sex === 'h' ? 'hen' : 'drake')) + '.webp';
  const ghost = s => `<img class="dx-art dx-ghost" src="${art(s, 'd')}" alt="" loading="lazy">`;
  function card(s, i, st, photos, flip) {
    const r = st[s.name];
    if (!r) {
      return `<button type="button" class="dx-card dx-off" data-dx-locked="1" aria-label="Species ${i == null ? '' : '#' + (i + 1) + ' '}not taken yet">
        ${i == null ? '' : `<span class="dx-no">#${String(i + 1).padStart(2, '0')}</span>`}
        <span class="dx-pic">${ghost(s)}</span><span class="dx-name">???</span></button>`;
    }
    const mine = cardPhoto(s.name, galleryOf(s.name, photos));
    return `<button type="button" class="dx-card dx-on${flip ? ' dx-flip' : ''}" data-dx-open="${E(s.name)}"${flip ? ` style="--dx-d:${flip - 1}"` : ''}>
      ${i == null ? '' : `<span class="dx-no">#${String(i + 1).padStart(2, '0')}</span>`}
      <span class="dx-n">×${r.total}</span>
      <span class="dx-pic dx-lit"><img class="dx-art" src="${art(s, r.h && r.h === r.total ? 'h' : 'd')}" alt="" loading="lazy">${mine ? `<img data-photo="${E(mine)}" alt="">` : ''}</span>
      <span class="dx-name">${E(s.label)}</span>
      ${GEESE.includes(s) ? '' : `<span class="dx-sex"><i class="${r.d ? 'on' : ''}">${r.d ? `Drake ×${r.d}` : 'Drake ?'}</i><i class="${r.h ? 'on' : ''}">${r.h ? `Hen ×${r.h}` : 'Hen ?'}</i></span>`}
      ${flip ? `<span class="dx-lockface">${ghost(s)}<span>???</span></span>` : ''}</button>`;
  }

  function reviewBlock(photos) {
    const need = photos.filter(p => !p.tag || p.tag.status === 'unsure'), untagged = photos.filter(p => !p.tag).length;
    if (!need.length) return photos.length ? `<div class="dx-review dx-review-done"><span class="dx-ok">✓</span> All ${plural(photos.length, 'photo')} tagged</div>` : '';
    const shown = reviewOpen ? need.slice(0, reviewLimit) : [];
    return `<div class="dx-review">
      <div class="dx-review-head"><div><b>${plural(need.length, 'photo')}</b> ${need.length === 1 ? 'needs' : 'need'} a species tag</div>
        <button type="button" data-dx-act="toggle-review">${reviewOpen ? 'Hide' : 'Review'}</button></div>
      ${untagged ? `<div class="dx-review-old"><button type="button" class="dx-go" data-dx-act="tag-old"${tagging ? ' disabled' : ''}>${tagging ? `Tagging ${tagging.done} of ${tagging.total}…` : `Tag old photos (${untagged})`}</button>
        <span class="dx-hint">Tags the easy ones in one tap. Anything unclear stays here.</span></div>` : ''}
      ${shown.map(p => savedRow(p)).join('')}
      ${reviewOpen && need.length > shown.length ? `<button type="button" class="dx-wide" data-dx-act="more-review">Show ${Math.min(8, need.length - shown.length)} more</button>` : ''}
    </div>`;
  }

  function gridHtml(st, photos) {
    const got = DUCKS.filter(s => st[s.name]), gotGeese = GEESE.filter(s => st[s.name]);
    const inSeason = DUCKS.filter(s => st[s.name] && st[s.name].season > 0).length;
    let order = 0;
    const flipOf = s => (st[s.name] && reveal.has(s.name) ? ++order : 0);
    const y = season();
    return `<div class="dx">
      <div class="dx-top">
        <div class="dx-kicker">Duckdex</div>
        <div class="dx-count"><b>${got.length}</b> / ${DUCKS.length} <small>species</small></div>
        <div class="dx-bar"><span style="width:${(got.length / DUCKS.length * 100).toFixed(1)}%"></span></div>
        <div class="dx-sexline"><span><b>${DUCKS.filter(s => st[s.name] && st[s.name].d).length}</b> / ${DUCKS.length} drakes</span><span><b>${DUCKS.filter(s => st[s.name] && st[s.name].h).length}</b> / ${DUCKS.length} hens</span></div>
        <div class="dx-sub">${y === 'all' ? 'Every Texas duck, all time' : `${inSeason} taken in the season you are viewing`} · tap a card for its page</div>
      </div>
      ${reviewBlock(photos)}
      <h2>Ducks</h2>
      <div class="dx-grid">${DUCKS.map((s, i) => card(s, i, st, photos, flipOf(s))).join('')}</div>
      <h2>Geese <span class="dx-h2n">${gotGeese.length} / ${GEESE.length}</span></h2>
      <div class="dx-grid">${GEESE.map(s => card(s, null, st, photos, flipOf(s))).join('')}</div>
      <div class="dx-credits">Bird art is AI-generated illustration, not photos. Check field marks in a real guide before using it for ID.</div>
    </div>`;
  }

  function pageHtml(s, st, photos) {
    const r = st[s.name], c = s.name, gal = galleryOf(c, photos), mine = cardPhoto(c, gal), pick = cardChoice(c);
    const h = r.first, who = shootersOf(h, c), crew = (() => { try { return HL.crewOf(h) || []; } catch (e) { return []; } })();
    const firstN = canonCounts(h.species)[c] || 0;
    const y = season();
    let seasonName = 'This season';
    try { if (y !== 'all') seasonName = seasonLabel(y) + ' season'; } catch (e) {}
    const list = a => (a.length > 1 ? a.slice(0, -1).map(E).join(', ') + ' and ' + E(a[a.length - 1]) : E(a[0] || ''));
    const shotBy = who.length ? `Shot by ${list(who)}` : crew.length ? `Shot by the group (${list(crew)})` : 'Shot by the group';
    return `<div class="dx dx-page">
      <div class="formhead"><button type="button" data-dx-act="back">← Duckdex</button></div>
      ${(() => {
        if (s.body === 'goose') return `<div class="dx-hero dx-lit"><img class="dx-art" src="${art(s)}" alt="${E(s.name)}"></div>`;
        const unsplit = r.total > r.d + r.h;   // older hunts logged before drakes and hens were split
        const pane = (sex, n, word) => { const got = n > 0 || unsplit;
          return `<figure class="dx-duo-p${got ? ' dx-lit' : ' dx-dark'}"><img class="dx-art${got ? '' : ' dx-ghost'}" src="${art(s, sex)}" alt="${E(s.name)} ${word}">
            <figcaption><b>${word}</b>${n ? ` ×${n}` : got ? '' : ' · not taken yet'}</figcaption></figure>`; };
        return `<div class="dx-duo">${pane('d', r.d, 'Drake')}${pane('h', r.h, 'Hen')}</div>`;
      })()}
      <div class="dx-title">${E(s.label)}</div>
      <div class="dx-sci">${s.label !== s.name ? E(s.name) + ' · ' : ''}<i>${E(s.sci)}</i> · ${E(s.group)}</div>
      <div class="tiles dx-tiles">
        <div class="tile"><div class="v">${r.total}</div><div class="k">All time</div></div>
        ${y === 'all' ? '' : `<div class="tile"><div class="v">${r.season}</div><div class="k">${E(seasonName)}</div></div>`}
        <div class="tile"><div class="v">${r.hunts}</div><div class="k">${r.hunts === 1 ? 'Hunt' : 'Hunts'}</div></div>
      </div>
      ${GEESE.includes(s) ? '' : `<div class="tiles dx-tiles dx-sextiles">
        <div class="tile${r.d ? '' : ' dx-tile-off'}"><div class="v">${r.d || '?'}</div><div class="k">${r.d ? (r.d === 1 ? 'Drake' : 'Drakes') : 'Drake not taken yet'}</div></div>
        <div class="tile${r.h ? '' : ' dx-tile-off'}"><div class="v">${r.h || '?'}</div><div class="k">${r.h ? (r.h === 1 ? 'Hen' : 'Hens') : 'Hen not taken yet'}</div></div>
      </div>${r.total > r.d + r.h ? `<div class="dx-dim" style="margin-top:6px">${r.total - r.d - r.h} logged before drakes and hens were split. Edit those hunts to sort them.</div>` : ''}`}
      <h2>First taken</h2>
      <div class="dx-first">
        <div class="dx-first-date">${E(fmt(h.date))}</div>
        <div>${E(h.location || 'Unknown spot')}</div>
        <div class="dx-dim">${shotBy} · ${firstN} that day</div>
        <button type="button" data-dx-hunt-open="${E(h.id)}">View that hunt ›</button>
      </div>
      <h2>Our photos <span class="dx-h2n">${gal.length}</span></h2>
      ${gal.length ? `<div class="dx-gal">${gal.map(p => {
        const n = canonCounts(p.h.species)[c] || 0, isCard = p.id === mine;
        return `<figure class="dx-shot${isCard ? ' dx-shot-card' : ''}${edits[p.id] ? ' dx-shot-edit' : ''}">
          <button type="button" class="dx-shot-img" data-dx-hunt-open="${E(p.h.id)}" aria-label="Open the ${E(fmt(p.h.date))} hunt"><img data-photo="${E(p.id)}" alt="${E(s.name)}"></button>
          <figcaption><b>${E(fmt(p.h.date))}</b><br>${E(p.h.location || 'Unknown spot')}${n ? ` · ${n} that hunt` : ''}</figcaption>
          <div class="dx-shot-btns">${isCard ? '<span class="dx-ok">✓ Card photo</span>' : `<button type="button" data-dx-card="${E(p.id)}">Use as card photo</button>`}
            <button type="button" data-dx-retag="${E(p.id)}">Retag</button></div>
          ${edits[p.id] ? savedRow(p, { thumb: false, where: '' }) : ''}
        </figure>`; }).join('')}</div>
        ${mine ? `<button type="button" class="dx-wide" data-dx-card="ref">Use the illustration on the card instead</button>` : ''}`
        : `<div class="empty">No tagged photos of this bird yet. Tag them when you log a hunt, or under “need a species tag” on the Duckdex.</div>`}
    </div>`;
  }

  function render() {
    const root = el('duckdex-root');
    if (!root || !visible()) return;
    bind(root);
    const st = tally(), photos = allPhotos();
    if (page && !(BY_NAME[page] && st[page])) page = null;   // that bird was edited out of the log
    if (page) root.innerHTML = pageHtml(BY_NAME[page], st, photos);
    else {
      const flipped = ALL.filter(s => st[s.name] && reveal.has(s.name));
      root.innerHTML = gridHtml(st, photos);
      if (flipped.length) {   // shown once: the animation is in the markup we just wrote
        flipped.forEach(s => reveal.delete(s.name));
        keepReveal();
        try { root.querySelector('.dx-flip').scrollIntoView({ block: 'center' }); } catch (e) {}
      }
    }
    try { hydratePhotos(root); } catch (e) {}
  }

  function bind(root) {
    if (root.dataset.dxBound) return;
    root.dataset.dxBound = '1';
    // A reference photo that failed to load (offline) falls back to the coloured silhouette under it.
    root.addEventListener('error', e => { const t = e.target; if (t && t.tagName === 'IMG' && !t.dataset.photo) t.remove(); }, true);
    root.addEventListener('click', e => {
      if (tagClick(e)) return;
      const b = e.target && e.target.closest ? e.target.closest('button') : null;
      if (!b || !root.contains(b)) return;
      const d = b.dataset;
      if (d.dxOpen) { gridScroll = window.scrollY || 0; page = d.dxOpen; render(); window.scrollTo(0, 0); }
      else if (d.dxLocked) { say('Not on the strap yet'); b.classList.remove('dx-shake'); void b.offsetWidth; b.classList.add('dx-shake'); }
      else if (d.dxHuntOpen) { try { openHunt(d.dxHuntOpen, 'duckdex'); } catch (err) { console.error(err); } }
      else if (d.dxCard != null) { if (page) { setCardPhoto(page, d.dxCard); render(); say(d.dxCard && d.dxCard !== 'ref' ? 'Card photo set' : 'Card photo changed'); } }
      else if (d.dxRetag) {
        if (edits[d.dxRetag]) delete edits[d.dxRetag];
        else { const p = allPhotos().find(x => x.id === d.dxRetag); edits[d.dxRetag] = { sel: p && p.tag ? [...p.tag.species] : [], more: false }; }
        render();
      }
      else if (d.dxAct === 'back') { page = null; render(); window.scrollTo(0, gridScroll); }
      else if (d.dxAct === 'toggle-review') { reviewOpen = !reviewOpen; reviewLimit = 8; render(); }
      else if (d.dxAct === 'more-review') { reviewLimit += 8; render(); }
      else if (d.dxAct === 'tag-old') { tagOld(); render(); }
    });
  }

  HL.on('render', render);
  HL.on('view', v => { if (v === 'duckdex') render(); });
  // Tapping the Duckdex tab itself always lands on the grid; coming back from a hunt keeps the species page.
  document.addEventListener('click', e => {
    if (e.target && e.target.closest && e.target.closest('nav button[data-view="duckdex"]')) page = null;
  }, true);
  // New species: flip its card the next time the grid is shown. Works with or without the trophies module.
  HL.on('unlock', name => { queueReveal(name); });
  HL.on('saved', (hunt, info) => {
    if (!hunt) return;
    const before = new Set();
    try { (info && info.speciesBefore ? [...info.speciesBefore] : []).forEach(s => before.add(canon(s))); } catch (e) {}
    if (!info || !info.speciesBefore) allHunts().forEach(h => { if (h.id !== hunt.id) Object.keys(canonCounts(h.species)).forEach(c => before.add(c)); });
    Object.keys(canonCounts(hunt.species)).forEach(c => { if (!before.has(c)) queueReveal(c); });
  });

  HL.duckdex = {
    species: ALL.map(s => ({ name: s.name, label: s.label, group: s.group, goose: s.body === 'goose', image: art(s, 'd') })),
    canon,
    isDuck: name => { const s = BY_NAME[canon(name)]; return !!s && s.body !== 'goose'; },
    firstTaken,
    unlocked: () => Object.keys(tally()).filter(c => BY_NAME[c]),
    _test: { tally, tagOf, ruleSuggestion, writeTag, galleryOf, allPhotos, cardPhoto, shootersOf, canonCounts },
  };
})();
