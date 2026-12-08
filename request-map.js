((global) => {
  // Zelfde Leaflet- en OpenStreetMap-opzet als de locatiekaart van US10.
  const tiles = "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
  const attribution =
    '&copy; <a href="https://www.openstreetmap.org/copyright">' +
    "OpenStreetMap contributors</a>";
  const colors = {
    volunteer: "#6847f5",
    pending: "#e59a1a",
    closest: "#d93a40",
    accepted: "#7fb800",
    team: "#2f9ec4",
  };

  let state = null;

  function showUnavailable(element) {
    element.textContent =
      "Map unavailable. Map tiles need an internet connection.";
    element.dataset.mapState = "unavailable";
  }

  function createMap(leaflet, element, volunteer) {
    element.replaceChildren();
    const map = leaflet.map(element, { scrollWheelZoom: false });
    map.setView([volunteer.latitude, volunteer.longitude], 13);
    // OpenStreetMap weigert tegels zonder Referer; de server stuurt overal
    // no-referrer mee. Alleen de herkomst (geen pad of token) is genoeg.
    leaflet
      .tileLayer(tiles, {
        attribution,
        maxZoom: 19,
        referrerPolicy: "strict-origin-when-cross-origin",
      })
      .addTo(map);
    const self = leaflet
      .circleMarker([volunteer.latitude, volunteer.longitude], {
        radius: 10,
        color: "white",
        weight: 3,
        fillColor: colors.volunteer,
        fillOpacity: 1,
      })
      .bindTooltip(volunteer.label)
      .addTo(map);

    const layer = leaflet.layerGroup().addTo(map);
    const team = leaflet.layerGroup().addTo(map);
    if (typeof global.ResizeObserver === "function") {
      new global.ResizeObserver(() => map.invalidateSize()).observe(element);
    }
    return { map, layer, team, self, fitKey: null };
  }

  // requests: gesorteerd op afstand, met distanceMeters en label.
  // others: andere vrijwilligers met een live positie ({ name, location }).
  function update(element, volunteer, requests, onSelect, selectedId, others = []) {
    const leaflet = global.L;
    if (!leaflet) {
      showUnavailable(element);
      return;
    }

    if (!state) {
      state = createMap(leaflet, element, volunteer);
    }

    // De eigen positie kan live veranderen.
    state.self.setLatLng?.([volunteer.latitude, volunteer.longitude]);
    state.self.setTooltipContent?.(volunteer.label);

    state.layer.clearLayers();
    state.team.clearLayers();
    const points = [[volunteer.latitude, volunteer.longitude]];
    requests.forEach((request, index) => {
      const isClosest = index === 0 && request.status === "pending";
      const color =
        request.status === "accepted"
          ? colors.accepted
          : isClosest
            ? colors.closest
            : colors.pending;
      const position = [request.location.latitude, request.location.longitude];
      const marker = leaflet
        .circleMarker(position, {
          radius: isClosest ? 11 : 8,
          color: "white",
          weight: 2,
          fillColor: color,
          fillOpacity: 0.95,
        })
        .bindTooltip(
          request.label +
            (request.location.source === "device" ? " · live location" : " · approximate"),
        )
        .addTo(state.layer);
      if (leaflet.marker && leaflet.divIcon && request.number) {
        const numbered = leaflet.marker(position, {
          icon: leaflet.divIcon({className: "numbered-marker" + (request.id === selectedId ? " is-selected" : ""), html: String(request.number), iconSize: [34,34], iconAnchor: [17,17]}),
          title: request.label + ". View details", keyboard: true,
          zIndexOffset: request.id === selectedId ? 1000 : 0,
        }).addTo(state.layer);
        numbered.on("click", () => onSelect?.(request.id));
      } else if (marker.on) marker.on("click", () => onSelect?.(request.id));
      points.push(position);
    });

    others.forEach((other) => {
      const position = [other.location.latitude, other.location.longitude];
      leaflet
        .circleMarker(position, {
          radius: 8,
          color: "white",
          weight: 2,
          fillColor: colors.team,
          fillOpacity: 0.95,
        })
        .bindTooltip(`${other.name} (volunteer, live)`)
        .addTo(state.team);
      points.push(position);
    });

    element.dataset.mapState = "ready";
    state.map.invalidateSize();
    // Alleen opnieuw inzoomen als er punten bijkomen of wegvallen; anders
    // springt de kaart bij elke live positie.
    const fitKey = JSON.stringify([
      requests.map((request) => request.id),
      others.map((other) => other.name),
    ]);
    if (fitKey === state.fitKey) return;
    state.fitKey = fitKey;
    if (points.length > 1) {
      state.map.fitBounds(points, { padding: [28, 28], maxZoom: 15 });
    } else {
      state.map.setView(points[0], 14);
    }
  }

  global.LinkedRequestMap = Object.freeze({ update });
})(globalThis);
