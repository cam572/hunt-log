// Home map: one pin per spot with that season's bird total.
(function () {
  let map, pinLayer;
  function init() {
    if (!hasMap) { $('map').innerHTML = '<div class="empty">The map needs an internet connection.</div>'; return; }
    const layers = baseLayers();
    map = L.map('map', { layers: [layers.Satellite], zoomSnap: 0.25 }).fitBounds(TEXAS);
    L.control.layers(layers, null, { collapsed: false }).addTo(map);
    pinLayer = L.layerGroup().addTo(map);
    $('map').addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.log) { map.closePopup(); openForm(b.dataset.log); }
      if (b.dataset.editspot) { map.closePopup(); openSpotPicker(state.spots.find(s => s.id === b.dataset.editspot)); }
      if (b.dataset.delspot) deleteSpot(b.dataset.delspot);
    });
  }
  function render() {
    $('map-hint').textContent = state.spots.length ? 'Tap a pin to see that spot or log a hunt there.' : 'No spots yet. Tap “Add a spot” to pin your lake or pond.';
    if (!map) return;
    pinLayer.clearLayers();
    const hunts = visibleHunts();
    state.spots.forEach(s => {
      const here = hunts.filter(h => h.spotId === s.id);
      const birds = here.reduce((a, h) => a + sum(h.species), 0);
      L.marker([s.lat, s.lng], { icon: pinIcon(birds) }).addTo(pinLayer).bindPopup(
        `<div class="pop"><b>${esc(s.name)}</b>
          <div class="meta">${here.length} hunt${here.length === 1 ? '' : 's'} · ${birds} bird${birds === 1 ? '' : 's'}</div>
          <div class="btns"><button class="go" data-log="${s.id}">Log hunt here</button>
          <button data-editspot="${s.id}">Edit</button><button class="danger" data-delspot="${s.id}">Delete</button></div></div>`);
    });
  }
  HL.homeMap = {
    init, render,
    resize() { if (map) map.invalidateSize(); },
    focusSpot(spot) { if (map) { map.invalidateSize(); map.setView([spot.lat, spot.lng], Math.max(map.getZoom(), 9)); } },
  };
})();
