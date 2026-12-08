// Test van de live locatie (device-location.js).
//   node device-location.test.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const { createFakeGeolocation } = require("./test-fake-server.cjs");

const read = (name) => fs.readFileSync(path.join(__dirname, name), "utf8");
const context = vm.createContext({});
vm.runInContext(read("geo.js"), context);
vm.runInContext(read("device-location.js"), context);
const { createTracker } = context.LinkedDeviceLocation;

function setup(options = {}) {
  const geolocation = "geolocation" in options ? options.geolocation : createFakeGeolocation();
  const sent = [];
  const states = [];
  let clock = 0;
  const tracker = createTracker({
    geolocation,
    onPosition: (position) => sent.push(position),
    onState: (state) => states.push(state),
    now: () => clock,
  });
  return {
    geolocation,
    tracker,
    sent,
    states,
    advance: (ms) => {
      clock += ms;
    },
  };
}

// 1. Toestemming: eerste positie gaat meteen door.
const live = setup();
assert.equal(live.tracker.state, "off");
live.tracker.start();
live.tracker.start();
assert.equal(live.geolocation.watches.size, 1, "Eén watch, ook bij dubbel starten");
assert.equal(live.tracker.state, "waiting");
live.geolocation.move(51.4516, 5.4816, 12.4);
assert.equal(live.tracker.state, "tracking");
// Objecten uit de vm-context: vergelijken via JSON.
assert.equal(
  JSON.stringify(live.sent),
  JSON.stringify([{ latitude: 51.4516, longitude: 5.4816, accuracy: 12 }]),
);

// 2. Kleine beweging kort daarna: niet opnieuw sturen.
live.advance(2000);
live.geolocation.move(51.45161, 5.4816);
assert.equal(live.sent.length, 1, "~1 m bewogen: overgeslagen");
assert.equal(live.tracker.position.latitude, 51.45161, "Wel de nieuwste positie bewaard");

// 3. Echt verplaatst (~110 m): meteen sturen.
live.geolocation.move(51.4526, 5.4816);
assert.equal(live.sent.length, 2);

// 4. Stilstaan: tick() stuurt na 15 s de laatste positie opnieuw.
live.tracker.tick();
assert.equal(live.sent.length, 2, "Te vroeg voor een herhaling");
live.advance(15000);
live.tracker.tick();
assert.equal(live.sent.length, 3);
assert.equal(live.sent[2].latitude, 51.4526);

// 5. Stoppen: watch weg, geen positie meer.
live.tracker.stop();
assert.equal(live.geolocation.watches.size, 0);
assert.equal(live.tracker.state, "off");
assert.equal(live.tracker.position, null);
live.tracker.tick();
assert.equal(live.sent.length, 3);

// 6. Geweigerd: stopt en meldt "denied".
const denied = setup();
denied.tracker.start();
denied.geolocation.deny();
assert.equal(denied.tracker.state, "denied");
assert.equal(denied.geolocation.watches.size, 0);
assert.deepEqual(denied.states, ["waiting", "denied"]);

// 7. Geen GPS in de browser.
const none = setup({ geolocation: undefined });
none.tracker.start();
assert.equal(none.tracker.state, "unavailable");

// 8. Tijdelijke fout (geen signaal) voor de eerste positie.
const weak = setup();
weak.tracker.start();
for (const watch of weak.geolocation.watches.values()) watch.error({ code: 2 });
assert.equal(weak.tracker.state, "unavailable");
weak.geolocation.move(51.45, 5.48);
assert.equal(weak.tracker.state, "tracking", "Herstelt zodra er weer een positie is");

// 9. Onzin van de browser wordt genegeerd.
const junk = setup();
junk.tracker.start();
for (const watch of junk.geolocation.watches.values()) {
  watch.success({ coords: { latitude: NaN, longitude: 5 } });
}
assert.equal(junk.sent.length, 0);

// 10. onState mag start() opnieuw aanroepen zonder tweede watch.
const geolocation = createFakeGeolocation();
let reentrant;
reentrant = createTracker({
  geolocation,
  onPosition() {},
  onState: () => reentrant.start(),
});
reentrant.start();
assert.equal(geolocation.watches.size, 1);

console.log(
  "Passed: first position sent, small moves throttled, real moves sent, " +
    "heartbeat when still, stop, denied, no GPS, weak signal, junk ignored, re-entrant start.",
);
