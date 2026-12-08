// Kaart voor de aanvrager: de eigen live positie en de vrijwilliger die
// onderweg is. Zelfde Leaflet- en OpenStreetMap-opzet als request-map.js.
((global) => {
  const tiles = "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
  const attribution =
    '&copy; <a href="https://www.openstreetmap.org/copyright">' +
    "OpenStreetMap contributors</a>";
  const colors = { you: "#e59a1a", volunteer: "#6847f5" };
  const maps = new WeakMap();

  function remove(element) {
    const state = maps.get(element);
    if (state) {
      state.resizeObserver?.disconnect();
      state.map.remove();
      maps.delete(element);
    }
    element.replaceChildren?.();
    delete element.dataset.mapState;
  }

  function create(leaflet, element) {
    element.replaceChildren?.();
    const map = leaflet.map(element, { scrollWheelZoom: false });
    // index.html stuurt geen referrer mee; OpenStreetMap heeft wel de
    // herkomst nodig (zonder pad of token).
    leaflet
      .tileLayer(tiles, {
        attribution,
        maxZoom: 19,
        referrerPolicy: "strict-origin-when-cross-origin",
      })
      .addTo(map);
    const state = { map, markers: {}, shown: "" };
    if (typeof global.ResizeObserver === "function") {
      state.resizeObserver = new global.ResizeObserver(() => map.invalidateSize());
      state.resizeObserver.observe(element);
    }
    maps.set(element, state);
    return state;
  }

  function place(leaflet, state, name, point, label) {
    const existing = state.markers[name];
    if (!point) {
      if (existing) {
        existing.remove();
        delete state.markers[name];
      }
      return;
    }
    const position = [point.latitude, point.longitude];
    if (existing) {
      existing.setLatLng(position);
      existing.setTooltipContent?.(label);
      return;
    }
    state.markers[name] = leaflet
      .circleMarker(position, {
        radius: 10,
        color: "white",
        weight: 3,
        fillColor: colors[name],
        fillOpacity: 1,
      })
      .bindTooltip(label)
      .addTo(state.map);
  }

  // points: { you?: {latitude, longitude}, volunteer?: {...} }
  // labels: { you, volunteer } voor de tooltips.
  function update(element, points, labels = {}) {
    const leaflet = global.L;
    if (!points || (!points.you && !points.volunteer)) {
      remove(element);
      return;
    }
    if (!leaflet) {
      element.textContent = labels.unavailable ?? "Map unavailable.";
      element.dataset.mapState = "unavailable";
      return;
    }

    const state = maps.get(element) ?? create(leaflet, element);
    place(leaflet, state, "you", points.you, labels.you ?? "You");
    place(leaflet, state, "volunteer", points.volunteer, labels.volunteer ?? "Volunteer");
    element.dataset.mapState = "ready";
    state.map.invalidateSize();

    // Alleen opnieuw inzoomen als er een punt bijkomt of wegvalt; anders
    // springt de kaart bij elke update.
    const shown = Object.keys(state.markers).sort().join(",");
    if (shown !== state.shown) {
      state.shown = shown;
      const all = Object.values(state.markers).map((marker) => marker.getLatLng());
      if (all.length > 1) state.map.fitBounds(all, { padding: [28, 28], maxZoom: 17 });
      else state.map.setView(all[0], 16);
    }
  }

  global.LinkedLiveMap = Object.freeze({ update, remove });
})(globalThis);
