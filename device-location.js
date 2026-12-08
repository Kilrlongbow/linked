// Live locatie van dit apparaat via de Geolocation API van de browser.
// De browser vraagt zelf om toestemming. Zonder toestemming (of zonder
// GPS) blijft de pagina de gesimuleerde demolocatie gebruiken.
//
// Er gaat alleen een nieuwe positie door als het apparaat minstens
// minDistance meter is verplaatst of als minInterval ms voorbij is;
// zo blijft het aantal serververzoeken klein.
((global) => {
  const defaults = { minDistance: 10, minInterval: 15000 };

  // onPosition({ latitude, longitude, accuracy })
  // onState("waiting" | "tracking" | "denied" | "unavailable" | "off")
  function createTracker({
    onPosition,
    onState = () => {},
    geolocation = global.navigator?.geolocation,
    now = () => Date.now(),
    distanceMeters = (a, b) => global.LinkedGeo.distanceMeters(a, b),
    minDistance = defaults.minDistance,
    minInterval = defaults.minInterval,
  } = {}) {
    let watchId = null;
    let state = "off";
    let latest = null;
    let lastSent = null;
    let lastSentAt = -Infinity;

    function setState(next) {
      if (next === state) return;
      state = next;
      onState(next);
    }

    function send(position) {
      lastSent = position;
      lastSentAt = now();
      onPosition(position);
    }

    function handlePosition(raw) {
      const coords = raw?.coords;
      if (!coords || !Number.isFinite(coords.latitude) || !Number.isFinite(coords.longitude)) {
        return;
      }
      latest = {
        latitude: coords.latitude,
        longitude: coords.longitude,
        accuracy: Number.isFinite(coords.accuracy)
          ? Math.min(Math.round(coords.accuracy), 10000)
          : null,
      };
      setState("tracking");
      if (
        lastSent === null ||
        distanceMeters(lastSent, latest) >= minDistance ||
        now() - lastSentAt >= minInterval
      ) {
        send(latest);
      }
    }

    function handleError(error) {
      // 1 = PERMISSION_DENIED. Dan houdt de browser er zelf mee op.
      if (error?.code === 1) {
        stop("denied");
        return;
      }
      if (state !== "tracking") setState("unavailable");
    }

    function start() {
      if (watchId !== null) return;
      if (!geolocation || typeof geolocation.watchPosition !== "function") {
        setState("unavailable");
        return;
      }
      // Eerst het id bewaren, dan pas melden: onState mag start() opnieuw
      // aanroepen zonder een tweede watch te openen.
      const id = geolocation.watchPosition(handlePosition, handleError, {
        enableHighAccuracy: true,
        maximumAge: 5000,
        timeout: 20000,
      });
      if (state === "denied") {
        // Meteen geweigerd (binnen watchPosition zelf).
        geolocation.clearWatch(id);
        return;
      }
      watchId = id;
      if (state === "off") setState("waiting");
    }

    function stop(finalState = "off") {
      if (watchId !== null) geolocation.clearWatch(watchId);
      watchId = null;
      latest = null;
      lastSent = null;
      lastSentAt = -Infinity;
      setState(finalState);
    }

    // Stilstaan geeft geen nieuwe posities. Roep tick() regelmatig aan:
    // dan gaat de laatste positie opnieuw mee en wordt hij niet "oud".
    function tick() {
      if (latest !== null && now() - lastSentAt >= minInterval) send(latest);
    }

    return Object.freeze({
      start,
      stop: () => stop("off"),
      tick,
      get state() {
        return state;
      },
      get position() {
        return latest;
      },
    });
  }

  global.LinkedDeviceLocation = Object.freeze({ createTracker });
})(globalThis);
