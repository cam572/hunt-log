// Sample data for ?demo=1 so features can be tried without touching the real log.
(function () {
  HL.seedDemo = function () {
    const spots = [
      { id: 'd-pal', name: 'Lake Palestine', lat: 32.058, lng: -95.439 },
      { id: 'd-fork', name: 'Lake Fork', lat: 32.836, lng: -95.577 },
      { id: 'd-pond', name: 'Our Pond', lat: 32.402, lng: -95.198 },
      { id: 'd-gran', name: 'Granger Lake', lat: 30.703, lng: -97.349 },
      { id: 'd-rich', name: 'Richland Chambers', lat: 31.955, lng: -96.142 },
    ];
    const H = (id, date, spot, crew, shots, notes, extra) => {
      const species = {};
      for (const o of Object.values(shots)) for (const [s, n] of Object.entries(o)) species[s] = (species[s] || 0) + n;
      return { id, date, spotId: spot.id, location: spot.name, hunters: crew.length, species, notes: notes || '', photos: [],
        by: crew[crew.length - 1], x: { crew, shots, ...(extra || {}) } };
    };
    const [pal, fork, pond, gran, rich] = spots;
    const y = seasonOf(today()), d = (yr, md) => `${yr}-${md}`;
    state.spots = spots;
    state.hunts = [
      // last season
      H('d1', d(y - 1, '11-09'), pal, ['Jaren', 'Tanner'], { Group: { Gadwall: 4, Mallard: 2 } }, 'Opening weekend. Slow till 8.'),
      H('d2', d(y - 1, '11-23'), pond, ['Cam', 'Jaren', 'Tanner'], { Cam: { 'Wood Duck': 2 }, Jaren: { Mallard: 3 }, Group: { 'Green-winged Teal': 5 } }, 'North wind, woodies at first light.'),
      H('d3', d(y - 1, '12-14'), fork, ['Jaren', 'Tanner'], { Tanner: { Gadwall: 3, Wigeon: 1 }, Jaren: { Gadwall: 2 } }, ''),
      H('d4', d(y, '01-04'), pal, ['Jaren', 'Tanner'], { Group: { Gadwall: 6, Shoveler: 2 } }, 'Fog. Birds worked great.'),
      H('d5', d(y, '01-18'), gran, ['Cam'], { Cam: { 'Ring-necked Duck': 3, Scaup: 1 } }, 'Solo divers.'),
      // this season
      H('d6', d(y, '11-08'), pal, ['Jaren', 'Tanner'], { Jaren: { Mallard: 2, Gadwall: 2 }, Tanner: { Gadwall: 3 } }, 'Opener.'),
      H('d7', d(y, '11-15'), pal, ['Cam', 'Jaren', 'Tanner'], { Group: { Gadwall: 8, Wigeon: 3 }, Cam: { Pintail: 1 } }, 'First pintail!'),
      H('d8', d(y, '11-22'), pal, ['Jaren', 'Tanner'], { Tanner: { Mallard: 4 }, Jaren: { 'Green-winged Teal': 4 } }, 'Three weeks running on Palestine.'),
      H('d9', d(y, '11-29'), pond, ['Cam', 'Tanner'], { Cam: { 'Wood Duck': 3 }, Tanner: { 'Wood Duck': 2, Mallard: 1 } }, ''),
      H('d10', d(y, '12-06'), rich, ['Jaren', 'Tanner'], { Group: { Redhead: 2, Canvasback: 1, Scaup: 4 } }, 'New lake. Big water.'),
      H('d11', d(y, '12-13'), fork, ['Cam', 'Jaren', 'Tanner'], { Jaren: { Mallard: 5 }, Cam: { Gadwall: 2 }, Tanner: { Gadwall: 2, Shoveler: 1 } },
        'Jaren banded greenhead!', { bands: [{ id: 'b1', species: 'Mallard', by: 'Jaren', number: '2187-44519', photo: null }] }),
      H('d12', d(y, '12-20'), pal, ['Jaren', 'Tanner'], { Group: { Gadwall: 5, 'Bufflehead': 1 } }, ''),
    ].filter(h => h.date <= today());
    state.meta = {};
  };
})();
