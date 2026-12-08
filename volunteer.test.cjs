// Test van de vrijwilligerspagina (volunteer.js) met meerdere apparaten
// tegen één gedeelde nep-backend.
//   node volunteer.test.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const { createFakeServer, createFakeGeolocation } = require("./test-fake-server.cjs");

const read = (name) => fs.readFileSync(path.join(__dirname, name), "utf8");
const source = read("volunteer.js");
const storeSource = read("request-store.js");
const apiSource = read("wristband-api.js");
const geoSource = read("geo.js");
const mapSource = read("request-map.js");
const trackerSource = read("device-location.js");
const html = read("volunteer.html");

const settle = async () => {
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve));
};

function createStorage() {
  const values = new Map();
  return {
    getItem: (key) => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}

function createElement() {
  return {
    textContent: "",
    hidden: false,
    disabled: false,
    focused: false,
    value: "",
    className: "",
    dataset: {},
    attributes: {},
    listeners: {},
    children: [],
    setAttribute(name, value) {
      this.attributes[name] = value;
    },
    addEventListener(name, callback) {
      this.listeners[name] = callback;
    },
    append(...children) {
      this.children.push(...children);
    },
    replaceChildren(...children) {
      this.children = children;
    },
    focus() {
      this.focused = true;
    },
  };
}

// Nep-Leaflet: onthoudt alleen de punten op de kaart.
function createLeaflet() {
  const markers = [];
  const chain = (target) => {
    target.addTo = () => target;
    target.bindTooltip = (text) => {
      target.tooltip = text;
      return target;
    };
    return target;
  };
  return {
    markers,
    map: () => ({ setView() {}, invalidateSize() {}, fitBounds() {} }),
    tileLayer: () => chain({}),
    layerGroup: () => chain({ clearLayers: () => (markers.length = 1) }),
    circleMarker(position, options) {
      const marker = chain({ position, options });
      marker.setLatLng = (next) => {
        marker.position = next;
      };
      marker.setTooltipContent = (text) => {
        marker.tooltip = text;
      };
      markers.push(marker);
      return marker;
    },
  };
}

const ids = [
  "page-message", "signed-in-as", "sign-out", "signin-card", "signin-form",
  "signin-username", "signin-password", "signin-error", "signin-submit",
  "volunteer-area", "availability-card", "availability-toggle", "availability-value",
  "availability-hint", "nearby-status", "requests-map", "tap-request-list",
  "clear-tap-requests", "tap-alert", "tap-alert-text", "dismiss-tap-alert",
  "reader-status", "location-chip",
  "accept-card", "accept-summary", "accept-form", "accept-name",
  "accept-gender", "accept-age", "accept-clothing", "accept-error", "accept-submit",
  "accept-cancel",
];

// Eén browser op één apparaat.
async function openPage(
  server,
  { hostname = "linked-mu-jet.vercel.app", bridge = null, geolocation = undefined } = {},
) {
  const elements = new Map();
  for (const id of ids) {
    assert.ok(html.includes(`id="${id}"`), `volunteer.html mist #${id}`);
    const element = createElement();
    element.hidden = ["signin-card", "volunteer-area", "tap-alert", "page-message", "accept-card", "accept-error"].includes(id);
    elements.set(id, element);
  }

  const device = server.device();
  const bridgeCalls = [];
  async function fetch(url, init) {
    if (String(url).startsWith("http://127.0.0.1:5001")) {
      bridgeCalls.push(url);
      if (!bridge) throw new TypeError("Failed to fetch");
      return { json: async () => bridge.shift() ?? { reader: "listening", taps: [], latest: 9 } };
    }
    return device.fetch(url, init);
  }

  const timers = [];
  const leaflet = createLeaflet();
  const document = {
    visibilityState: "visible",
    getElementById: (id) => {
      assert.ok(elements.has(id), `Onbekend element: #${id}`);
      return elements.get(id);
    },
    createElement,
    addEventListener() {},
  };
  const storage = createStorage();
  const context = vm.createContext({
    localStorage: storage,
    location: { hostname },
    navigator: geolocation ? { geolocation } : {},
    fetch,
    L: leaflet,
    document,
    console: { error: (...args) => String(args[0]).startsWith("Could not reach") || console.error(...args) },
    Intl,
    Date,
    addEventListener() {},
    setTimeout(callback, delay) {
      timers.push({ callback, delay });
      return timers.length;
    },
    clearTimeout() {},
  });
  vm.runInContext(storeSource, context);
  vm.runInContext(apiSource, context);
  vm.runInContext(geoSource, context);
  vm.runInContext(trackerSource, context);
  vm.runInContext(mapSource, context);
  vm.runInContext(source, context);
  await context.LinkedVolunteer.ready;

  const page = {
    elements,
    storage,
    leaflet,
    timers,
    bridgeCalls,
    session: device.session,
    get: (id) => elements.get(id),
    items: () => elements.get("tap-request-list").children,
    titles: () =>
      page.items().map((item) => item.children[0].children[0].textContent),
    states: () =>
      page.items().map((item) => item.children[0].children[0].children[0].textContent),
    acceptButton: (index) => page.items()[index].children[1],
    async signIn(username, password = server.PASSWORD) {
      elements.get("signin-username").value = username;
      elements.get("signin-password").value = password;
      await elements.get("signin-form").listeners.submit({ preventDefault() {} });
      await settle();
    },
    // De volgende ronde van het regelmatig opvragen.
    async poll() {
      const timer = timers.filter((t) => t.delay === 3000).at(-1);
      await timer.callback();
      await settle();
    },
    async click(id) {
      await elements.get(id).listeners.click();
      await settle();
    },
    // Accept-knop ingedrukt: het formulier opent, er is nog niets verstuurd.
    openAccept: async (index) => {
      await page.acceptButton(index).listeners.click();
      await settle();
    },
    fillAccept(values = {}) {
      const form = { name: "Sam", gender: "woman", age: "27", clothing: "Red jacket, black cap", ...values };
      for (const [field, value] of Object.entries(form)) {
        elements.get(`accept-${field}`).value = value;
      }
    },
    async submitAccept() {
      await elements.get("accept-form").listeners.submit({ preventDefault() {} });
      await settle();
    },
  };
  return page;
}

// Aanvrager op een eigen telefoon (zelfde API als app.js gebruikt).
async function askHelp(server, body = {}) {
  const phone = server.device();
  const response = await phone.fetch("/api/help-requests", {
    method: "POST",
    headers: { "X-Linked-Request": "1" },
    body: JSON.stringify(body),
  });
  return (await response.json()).request.id;
}

(async () => {
  const server = createFakeServer();

  // 1. Niet ingelogd: alleen het inlogformulier, geen aanvragen.
  const laptop = await openPage(server);
  assert.equal(laptop.get("signin-card").hidden, false);
  assert.equal(laptop.get("volunteer-area").hidden, true);
  assert.equal(laptop.get("reader-status").hidden, true, "Geen lezer op de gehoste site");
  assert.equal(laptop.bridgeCalls.length, 0, "Nooit naar 127.0.0.1 op de gehoste site");

  await laptop.signIn("helper", "wrong");
  assert.equal(laptop.get("signin-error").textContent, "Wrong username or password.");
  assert.equal(laptop.get("volunteer-area").hidden, true);

  await laptop.signIn("helper");
  assert.equal(laptop.get("signin-card").hidden, true);
  assert.equal(laptop.get("volunteer-area").hidden, false);
  assert.equal(laptop.get("signed-in-as").textContent, "Signed in as helper");
  assert.equal(
    laptop.get("nearby-status").textContent,
    "No requests right now. New requests appear here automatically.",
  );
  assert.equal(laptop.get("clear-tap-requests").hidden, true, "Alleen beheerders mogen leegmaken");

  // 2. Tweede vrijwilliger op een ander apparaat.
  const tablet = await openPage(server);
  await tablet.signIn("helper2");

  // 3. Iemand vraagt hulp op een telefoon: beide apparaten zien het.
  await askHelp(server);
  await askHelp(server, { token: "active-token" });
  await laptop.poll();
  await tablet.poll();
  for (const page of [laptop, tablet]) {
    // Gesorteerd op afstand: req-2 (~0,33 km) staat het dichtst bij.
    assert.deepEqual(page.titles(), ["Request 2", "Request 1"]);
    assert.deepEqual(page.states(), ["Closest", "Waiting"]);
    assert.equal(page.get("tap-alert").hidden, false, "Melding bij een nieuwe aanvraag");
    assert.ok(page.get("tap-alert-text").textContent.startsWith("Wristband WB-0001 asked for help"));
    assert.equal(page.get("nearby-status").textContent, "2 waiting. Closest: 330 m away.");
    assert.equal(page.leaflet.markers.length, 3, "Vrijwilliger + 2 aanvragen op de kaart");
  }
  // Niets veranderd: dezelfde knoppen blijven staan (focus blijft behouden).
  const before = laptop.items()[0];
  await laptop.poll();
  assert.equal(laptop.items()[0], before, "Lijst niet opnieuw opgebouwd zonder wijziging");
  const details = laptop.items()[0].children[0].children[1].textContent;
  assert.ok(details.includes("wristband WB-0001 at Glow"), details);
  assert.ok(laptop.items()[1].children[0].children[1].textContent.includes("via the Linked app"));

  // 4. Laptop drukt op Accept: eerst het formulier, pas daarna de acceptatie.
  const acceptsBefore = server.state.calls.filter((c) => c.path.endsWith("/accept")).length;
  await laptop.openAccept(0);
  assert.equal(laptop.get("accept-card").hidden, false, "Formulier opent bij Accept");
  assert.equal(laptop.get("accept-summary").textContent, "Request 2 · 330 m away");
  assert.equal(laptop.get("accept-name").value, "helper", "Naam vooraf: gebruikersnaam");
  assert.equal(laptop.get("accept-clothing").value, "", "Kleding nooit vooraf ingevuld");
  assert.equal(
    server.state.calls.filter((c) => c.path.endsWith("/accept")).length,
    acceptsBefore,
    "Nog niets naar de server gestuurd",
  );

  // Onvolledig: foutmelding bij het veld, niets verstuurd, invoer blijft.
  laptop.fillAccept({ name: "Sam", gender: "", age: "27", clothing: "Red jacket" });
  await laptop.submitAccept();
  assert.equal(laptop.get("accept-error").hidden, false);
  assert.equal(laptop.get("accept-error").textContent,
    "Choose an option for gender, or Prefer not to say.");
  assert.equal(laptop.get("accept-gender").focused, true, "Focus naar het veld met de fout");
  assert.equal(laptop.get("accept-gender").attributes["aria-invalid"], "true");
  assert.equal(laptop.get("accept-clothing").value, "Red jacket", "Invoer blijft staan");
  for (const [values, field, message] of [
    [{ name: "   " }, "name", "Enter your first name (up to 40 characters)."],
    [{ age: "17" }, "age", "Enter your age as a whole number from 18 to 99."],
    [{ age: "abc" }, "age", "Enter your age as a whole number from 18 to 99."],
    [{ age: "27.5" }, "age", "Enter your age as a whole number from 18 to 99."],
    [{ clothing: "ab" }, "clothing", "Describe what you are wearing (at least 3 characters)."],
  ]) {
    laptop.fillAccept(values);
    await laptop.submitAccept();
    assert.equal(laptop.get("accept-error").textContent, message, JSON.stringify(values));
    assert.equal(laptop.get(`accept-${field}`).focused, true);
  }
  assert.equal(
    server.state.calls.filter((c) => c.path.endsWith("/accept")).length,
    acceptsBefore,
    "Een ongeldig formulier verstuurt niets",
  );

  // Terug: formulier dicht, de aanvraag blijft wachten.
  await laptop.click("accept-cancel");
  assert.equal(laptop.get("accept-card").hidden, true);
  assert.equal(server.state.requests.find((r) => r.id === "req-2").status, "pending");

  // Geldig: nu gaat de acceptatie met de gegevens naar de server.
  await laptop.openAccept(0);
  laptop.fillAccept({ name: "  Sam  ", age: "27", clothing: "Red   jacket, black cap" });
  await laptop.submitAccept();
  const acceptCall = server.state.calls.filter((c) => c.path.endsWith("/accept")).at(-1);
  assert.deepEqual(acceptCall.body, {
    name: "Sam", gender: "woman", age: 27, clothing: "Red jacket, black cap",
  });
  assert.equal(laptop.get("accept-card").hidden, true, "Formulier dicht na acceptatie");
  assert.equal(laptop.states().filter((s) => s === "Accepted by you").length, 1);
  assert.equal(laptop.items().find((i) => i.dataset.status === "accepted").children.length, 1,
    "Geen knop meer bij een geaccepteerde aanvraag");
  // Wat de vrijwilliger deelde is voor de aanvrager; geen ander ziet het in de lijst.
  const other = server.device();
  await other.fetch("/api/auth/login", {
    method: "POST",
    headers: { "X-Linked-Request": "1" },
    body: JSON.stringify({ username: "helper2", password: server.PASSWORD }),
  });
  const otherList = JSON.stringify(await (await other.fetch("/api/help-requests")).json());
  assert.ok(!otherList.includes("Red jacket") && !otherList.includes('"clothing"'),
    "Andere vrijwilligers zien de gegevens niet");

  await tablet.poll();
  assert.ok(tablet.states().includes("Accepted by helper"));
  assert.equal(tablet.get("nearby-status").textContent, "1 waiting. Closest: 1.0 km away.");
  assert.equal(tablet.get("tap-alert").hidden, true, "Melding weg na acceptatie elders");

  // Tweede keer: naam, geslacht en leeftijd staan klaar, kleding niet.
  await tablet.openAccept(0);
  assert.equal(tablet.get("accept-name").value, "helper2", "Tablet kent het profiel van de laptop niet");
  await tablet.click("accept-cancel");
  await laptop.signIn("helper");
  await askHelp(server);
  await laptop.poll();
  await laptop.openAccept(0);
  assert.deepEqual(
    [laptop.get("accept-name").value, laptop.get("accept-gender").value, laptop.get("accept-age").value],
    ["Sam", "woman", 27],
    "Gegevens van vorige keer onthouden op dit apparaat",
  );
  assert.equal(laptop.get("accept-clothing").value, "");
  await laptop.click("accept-cancel");
  // Opruimen: dit extra verzoek hoort niet bij de rest van de test.
  server.state.requests.pop();
  await laptop.poll();

  // 5. Tablet drukt op een verouderde knop: te laat, duidelijke melding.
  await tablet.signIn("helper2");
  server.state.requests[0].status = "pending";
  await tablet.poll();
  server.state.requests[0].status = "accepted";
  server.state.requests[0].acceptedBy = "helper";
  const stale = tablet.items().find((item) => item.children[1]?.textContent === "Accept"
    && item.children[0].children[0].textContent.startsWith("Request 1"));
  await stale.children[1].listeners.click();
  await settle();
  assert.equal(tablet.get("accept-card").hidden, false, "Verouderde knop opent nog het formulier");
  tablet.fillAccept({ name: "Alex", clothing: "Green hat" });
  await tablet.submitAccept();
  assert.equal(tablet.get("page-message").textContent,
    "Another volunteer already accepted this request.");
  assert.equal(tablet.get("page-message").hidden, false);
  assert.equal(tablet.get("accept-card").hidden, true, "Te laat: formulier dicht");
  assert.ok(!tablet.states().includes("Waiting"));
  assert.equal(server.state.requests[0].volunteer, undefined,
    "De eerste vrijwilliger houdt zijn gegevens; die van de te late komen er niet bij");

  // 5b. Formulier staat open en een ander is sneller: bij de volgende ronde dicht.
  await askHelp(server);
  await tablet.poll();
  await tablet.openAccept(0);
  assert.equal(tablet.get("accept-card").hidden, false);
  const taken = server.state.requests.at(-1);
  taken.status = "accepted";
  taken.acceptedBy = "helper";
  await tablet.poll();
  assert.equal(tablet.get("accept-card").hidden, true, "Formulier dicht als een ander het nam");
  assert.equal(tablet.get("page-message").textContent, "This request is no longer available.");
  server.state.requests.pop();
  await tablet.poll();
  tablet.get("page-message").hidden = true;

  // 6. Onbeschikbaar: wachtende aanvragen verborgen, geaccepteerde zichtbaar.
  const sixthId = await askHelp(server);
  await tablet.poll();
  await tablet.click("availability-toggle");
  assert.equal(tablet.get("availability-value").textContent, "Unavailable");
  assert.ok(tablet.states().every((state) => state.startsWith("Accepted")));
  assert.equal(tablet.get("tap-alert").hidden, true);
  await tablet.click("availability-toggle");
  assert.ok(tablet.states().includes("Closest"));

  // 7. Aanvrager annuleert: verdwijnt overal.
  const phone = server.device();
  await phone.fetch(`/api/help-requests/${sixthId}/cancel`, {
    method: "POST",
    headers: { "X-Linked-Request": "1", "X-Linked-Secret": `secret-${sixthId}` },
  });
  await laptop.poll();
  assert.equal(laptop.items().length, 2);

  // 8. Verbinding weg: laatste lijst blijft staan met een melding.
  server.state.online = false;
  await laptop.poll();
  assert.equal(laptop.items().length, 2);
  assert.equal(laptop.get("nearby-status").textContent,
    "All requests have been accepted. Connection lost, trying again…");
  server.state.online = true;

  // 9. Uitloggen: terug naar het inlogformulier.
  const expired = await openPage(server);
  await expired.signIn("helper");
  await expired.click("sign-out");
  assert.equal(expired.get("signin-card").hidden, false);
  assert.equal(expired.get("volunteer-area").hidden, true);
  assert.equal(expired.get("sign-out").hidden, true);

  // 9b. Formulier: geen verbinding, onbeschikbaar en uitloggen op een gedeeld apparaat.
  const shared = await openPage(server);
  await shared.signIn("helper");
  await askHelp(server);
  await shared.poll();
  const open = () => shared.items().findIndex((item) => item.children[1]?.textContent === "Accept");
  await shared.openAccept(open());
  shared.fillAccept({ name: "Jo", gender: "not_shared", age: "41", clothing: "Blue coat" });
  server.state.online = false;
  await shared.submitAccept();
  assert.equal(shared.get("accept-card").hidden, false, "Offline: formulier blijft open");
  assert.equal(shared.get("accept-error").textContent,
    "Could not reach Linked. Check your internet connection.");
  assert.equal(shared.get("accept-clothing").value, "Blue coat", "Offline: invoer blijft");
  assert.equal(shared.get("accept-submit").disabled, false, "Offline: opnieuw proberen kan");
  server.state.online = true;
  // Onbeschikbaar terwijl het formulier openstaat: dicht, niets verstuurd.
  const sentBefore = server.state.calls.filter((c) => c.path.endsWith("/accept")).length;
  await shared.click("availability-toggle");
  assert.equal(shared.get("accept-card").hidden, true, "Onbeschikbaar sluit het formulier");
  await shared.click("availability-toggle");
  assert.equal(server.state.calls.filter((c) => c.path.endsWith("/accept")).length, sentBefore,
    "Onbeschikbaar worden verstuurt niets");

  await shared.openAccept(open());
  shared.fillAccept({ name: "Jo", gender: "not_shared", age: "41", clothing: "Blue coat" });
  await shared.submitAccept();
  assert.equal(shared.get("accept-card").hidden, true);
  assert.deepEqual(JSON.parse(shared.storage.getItem("linked.volunteer-profile.v1")),
    { name: "Jo", gender: "not_shared", age: 41 });
  assert.ok(!shared.storage.getItem("linked.volunteer-profile.v1").includes("Blue coat"),
    "Kleding wordt nooit bewaard");
  await shared.click("sign-out");
  assert.equal(shared.storage.getItem("linked.volunteer-profile.v1"), null,
    "Uitloggen wist het bewaarde profiel");

  // 10. Beheerder: mag alles leegmaken.
  const admin = await openPage(server);
  await admin.signIn("admin");
  assert.equal(admin.get("clear-tap-requests").hidden, false);
  await admin.click("clear-tap-requests");
  assert.equal(admin.items().length, 0);
  assert.equal(server.state.requests.length, 0);

  // 11. Op de computer met de lezer (localhost): een tik wordt een gedeelde aanvraag.
  const desk = await openPage(server, {
    hostname: "localhost",
    bridge: [
      { reader: "listening", taps: [], latest: 4 },
      { reader: "listening", taps: [{ id: 5, uid: "04A39B127C8091" }], latest: 5 },
    ],
  });
  assert.equal(desk.get("reader-status").hidden, false);
  await desk.signIn("helper");
  assert.equal(desk.get("reader-status").textContent, "Wristband reader: listening for taps.");
  const tapTimer = desk.timers.filter((t) => t.delay === 1500).at(-1);
  await tapTimer.callback();
  await settle();
  assert.equal(server.state.requests.length, 1);
  assert.equal(server.state.requests[0].tagUid, "04A39B127C8091");
  assert.ok(desk.items()[0].children[0].children[1].textContent.includes("(reader)"));
  await laptop.poll();
  assert.equal(laptop.items().length, 1, "Tik op de lezer is op elk apparaat zichtbaar");

  // 12. Rol ingetrokken of sessie verlopen: terug naar inloggen.
  const revoked = await openPage(server);
  await revoked.signIn("helper");
  revoked.session.user = { username: "helper", role: "guest" };
  await revoked.poll();
  assert.equal(revoked.get("volunteer-area").hidden, true);
  assert.equal(revoked.get("signin-card").hidden, false);
  assert.equal(revoked.get("page-message").textContent,
    "This account cannot see help requests. Sign in as a volunteer.");
  const lapsed = await openPage(server);
  await lapsed.signIn("helper");
  lapsed.session.user = null;
  await lapsed.poll();
  assert.equal(lapsed.get("signin-card").hidden, false);

  // 13. Live locatie: elk apparaat deelt zijn positie en ziet de anderen.
  const live = createFakeServer();
  const gpsA = createFakeGeolocation();
  const gpsB = createFakeGeolocation();
  const deviceA = await openPage(live, { geolocation: gpsA });
  const deviceB = await openPage(live, { geolocation: gpsB });
  assert.equal(gpsA.watches.size, 0, "Niet ingelogd: geen locatie");
  await deviceA.signIn("helper");
  await deviceB.signIn("helper2");
  assert.equal(gpsA.watches.size, 1);
  assert.equal(deviceA.get("location-chip").textContent, "Finding your location…");
  gpsA.move(51.4606, 5.4816); // precies op de eerste aanvraag
  gpsB.move(51.4516, 5.4816);
  await settle();
  assert.equal(deviceA.get("location-chip").dataset.state, "tracking");
  assert.ok(deviceA.get("location-chip").textContent.startsWith("Live location on"));
  assert.deepEqual(Object.keys(live.state.volunteerLocations).sort(), ["helper", "helper2"]);

  await askHelp(live);
  await deviceA.poll();
  await deviceB.poll();
  assert.equal(deviceA.get("nearby-status").textContent, "1 waiting. Closest: 0 m away.",
    "Afstand vanaf de live positie");
  assert.equal(deviceB.get("nearby-status").textContent, "1 waiting. Closest: 1.0 km away.");
  const teammate = deviceB.leaflet.markers.find((m) => m.tooltip === "helper (volunteer, live)");
  assert.ok(teammate, "Collega op de kaart");
  assert.deepEqual([...teammate.position], [51.4606, 5.4816]);
  assert.equal(deviceB.leaflet.markers[0].tooltip, "You (helper2, live)");
  assert.ok(!deviceB.leaflet.markers.some((m) => m.tooltip === "helper2 (volunteer, live)"),
    "Zichzelf niet dubbel");

  // De aanvrager deelt ook live: de vrijwilliger ziet dat.
  await live.device().fetch("/api/help-requests/req-1/location", {
    method: "POST",
    headers: { "X-Linked-Request": "1", "X-Linked-Secret": "secret-req-1" },
    body: JSON.stringify({ latitude: 51.4526, longitude: 5.4816 }),
  });
  const listBefore = deviceB.items()[0];
  await deviceB.poll();
  assert.equal(deviceB.items()[0], listBefore, "Bewegen bouwt de lijst niet opnieuw op");
  assert.ok(deviceB.items()[0].children[0].children[1].textContent
    .startsWith("110 m away · live location"));
  const requestMarker = deviceB.leaflet.markers.find((m) => m.tooltip?.startsWith("Request 1"));
  assert.equal(requestMarker.tooltip, "Request 1 · live location");

  // Onbeschikbaar: stoppen met delen en van de kaart van anderen af.
  await deviceA.click("availability-toggle");
  await settle();
  assert.equal(gpsA.watches.size, 0);
  assert.deepEqual(Object.keys(live.state.volunteerLocations), ["helper2"]);
  await deviceB.poll();
  assert.ok(!deviceB.leaflet.markers.some((m) => m.tooltip === "helper (volunteer, live)"));
  await deviceA.click("availability-toggle");
  assert.equal(gpsA.watches.size, 1, "Weer beschikbaar: weer delen");

  // Uitloggen: delen stopt, positie weg op de server.
  await deviceB.click("sign-out");
  assert.equal(gpsB.watches.size, 0);
  assert.ok(!("helper2" in live.state.volunteerLocations));

  // Geweigerd: demopositie, duidelijk gemeld.
  const blockedGps = createFakeGeolocation();
  const blocked = await openPage(live, { geolocation: blockedGps });
  await blocked.signIn("admin");
  blockedGps.deny();
  await settle();
  assert.equal(blocked.get("location-chip").textContent,
    "Location blocked · using demo position (Fontys)");
  assert.equal(blockedGps.watches.size, 0, "Niet blijven vragen");
  assert.equal(blocked.leaflet.markers[0].tooltip, "Your demo position (Fontys Rachelsmolen)");

  console.log(
    "Passed: sign-in gate, two volunteers on different devices see the same " +
      "requests, alert for new requests, accept asks how the requester recognises you " +
      "(validation, prefill, offline, too late, closes when unavailable or taken, profile wiped " +
      "on sign-out), accept shows on every device, stale accept refused, availability, cancel by requester, offline, sign out, admin clear, " +
      "reader taps only on localhost and shared with every device, role revoked.",
  );
})().catch((error) => {
  console.error(error);
  process.exit(1);
});