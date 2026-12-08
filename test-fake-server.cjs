// Nep-backend voor de browsertests: zelfde regels als server/help_requests.py,
// met één gedeelde toestand voor meerdere "apparaten". Elk apparaat krijgt
// een eigen fetch met een eigen sessie, net als losse browsers.
const users = {
  helper: { username: "helper", role: "volunteer" },
  helper2: { username: "helper2", role: "volunteer" },
  admin: { username: "admin", role: "admin" },
};
const PASSWORD = "correct horse battery";

function createFakeServer() {
  const state = {
    requests: [],
    online: true,
    calls: [],
    nextId: 1,
    nextPoint: 0,
    // Live posities van vrijwilligers, per gebruikersnaam.
    volunteerLocations: {},
  };
  // Vaste punten op 0,3–3 km van de vrijwilliger (in volgorde uitgedeeld).
  const points = [
    { latitude: 51.4606, longitude: 5.4816 }, // ~1,0 km
    { latitude: 51.4546, longitude: 5.4816 }, // ~0,33 km
    { latitude: 51.4716, longitude: 5.4816 }, // ~2,2 km
  ];

  function reply(status, body) {
    return { ok: status < 400, status, json: async () => body };
  }

  // Zelfde regels als validate_volunteer_details in server/help_requests.py.
  const GENDERS = ["woman", "man", "non_binary", "not_shared"];
  function checkDetails(details) {
    const text = (value) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : null);
    const name = text(details.name);
    const clothing = text(details.clothing);
    if (name === null || name.length < 1 || name.length > 40) return { field: "name" };
    if (!GENDERS.includes(details.gender)) return { field: "gender" };
    const age = details.age;
    if (!Number.isInteger(age) || age < 18 || age > 99) return { field: "age" };
    if (clothing === null || clothing.length < 3 || clothing.length > 200) {
      return { field: "clothing" };
    }
    return { value: { name, gender: details.gender, age, clothing } };
  }

  // Andere vrijwilligers zien de gegevens van de vrijwilliger nooit.
  function forVolunteer(request, session) {
    const { secret, volunteer, ...rest } = request;
    return { ...rest, acceptedByMe: request.acceptedBy === session.user?.username };
  }

  function forRequester(request) {
    const result = {
      id: request.id,
      status: request.status,
      createdAt: request.createdAt,
      acceptedAt: request.acceptedAt,
      locationSource: request.location.source ?? "simulated",
      volunteer: request.status === "accepted" ? (request.volunteer ?? null) : null,
    };
    // Alleen de vrijwilliger die accepteerde.
    if (request.status === "accepted") {
      const location = state.volunteerLocations[request.acceptedBy];
      if (location) {
        result.volunteer = { ...(result.volunteer ?? { name: request.acceptedBy }), location };
      }
    }
    return result;
  }

  function validLocation(body) {
    return (
      typeof body.latitude === "number" &&
      typeof body.longitude === "number" &&
      Math.abs(body.latitude) <= 90 &&
      Math.abs(body.longitude) <= 180
    );
  }

  function device() {
    const session = { user: null };
    async function fetch(path, init = {}) {
      const method = init.method ?? "GET";
      const body = init.body ? JSON.parse(init.body) : {};
      const headers = init.headers ?? {};
      state.calls.push({ method, path, body, headers });
      if (!state.online) throw new TypeError("Failed to fetch");
      if (method !== "GET" && headers["X-Linked-Request"] !== "1") {
        return reply(403, { ok: false, error: "CSRF_HEADER_MISSING" });
      }
      const isVolunteer = () => ["volunteer", "admin"].includes(session.user?.role);
      const needVolunteer = () =>
        session.user === null
          ? reply(401, { ok: false, error: "NOT_SIGNED_IN" })
          : reply(403, { ok: false, error: "FORBIDDEN" });

      if (path === "/api/auth/me") {
        return session.user
          ? reply(200, { ok: true, user: session.user })
          : reply(401, { ok: false, error: "NOT_SIGNED_IN" });
      }
      if (path === "/api/auth/login") {
        const found = users[body.username];
        if (!found || body.password !== PASSWORD) {
          return reply(401, { ok: false, error: "INVALID_CREDENTIALS" });
        }
        session.user = found;
        return reply(200, { ok: true, user: found });
      }
      if (path === "/api/auth/logout") {
        if (session.user) delete state.volunteerLocations[session.user.username];
        session.user = null;
        return reply(200, { ok: true });
      }

      if (path === "/api/help-requests" && method === "POST") {
        if (body.tagUid !== undefined && !isVolunteer()) return needVolunteer();
        const id = `req-${state.nextId++}`;
        const request = {
          id,
          secret: `secret-${id}`,
          status: "pending",
          source: body.tagUid ? "reader" : body.token === "active-token" ? "wristband" : "app",
          wristbandLabel: body.token === "active-token" ? "WB-0001" : null,
          eventName: body.token === "active-token" ? "Glow" : null,
          tagUid: body.tagUid ?? null,
          location: { ...points[state.nextPoint++ % points.length], source: "simulated" },
          createdAt: new Date(Date.UTC(2026, 10, 26, 20, state.nextId)).toISOString(),
          acceptedAt: null,
          acceptedBy: null,
        };
        state.requests.push(request);
        return reply(201, { ok: true, request: forRequester(request), secret: request.secret });
      }
      if (path === "/api/help-requests" && method === "GET") {
        if (!isVolunteer()) return needVolunteer();
        const open = state.requests.filter((r) => r.status !== "cancelled");
        const volunteers = Object.entries(state.volunteerLocations).map(([name, location]) => ({
          name,
          isMe: name === session.user.username,
          location,
        }));
        return reply(200, {
          ok: true,
          requests: open.map((r) => forVolunteer(r, session)),
          volunteers,
        });
      }
      if (path === "/api/help-requests" && method === "DELETE") {
        if (session.user?.role !== "admin") return needVolunteer();
        const removed = state.requests.length;
        state.requests = [];
        state.volunteerLocations = {};
        return reply(200, { ok: true, removed });
      }

      if (path === "/api/volunteers/me/location") {
        if (!isVolunteer()) return needVolunteer();
        if (method === "DELETE") {
          delete state.volunteerLocations[session.user.username];
          return reply(200, { ok: true });
        }
        if (!validLocation(body)) return reply(400, { ok: false, error: "INVALID_LOCATION" });
        const location = { ...body, source: "device" };
        state.volunteerLocations[session.user.username] = location;
        return reply(200, { ok: true, location });
      }

      const match = path.match(/^\/api\/help-requests\/([^/]+)(\/accept|\/cancel|\/location)?$/);
      if (match) {
        const request = state.requests.find((r) => r.id === decodeURIComponent(match[1]));
        if (match[2] === "/accept") {
          if (!isVolunteer()) return needVolunteer();
          if (!request) return reply(404, { ok: false, error: "NOT_FOUND" });
          if (request.status === "cancelled") {
            return reply(409, { ok: false, error: "REQUEST_CANCELLED" });
          }
          const checked = checkDetails(body);
          if (checked.field) {
            return reply(400, { ok: false, error: "INVALID_VOLUNTEER_DETAILS", field: checked.field });
          }
          if (request.status === "accepted" && request.acceptedBy !== session.user.username) {
            return reply(409, { ok: false, error: "ALREADY_ACCEPTED" });
          }
          if (request.status !== "accepted") request.volunteer = checked.value;
          request.status = "accepted";
          request.acceptedBy = session.user.username;
          request.acceptedAt ??= "2026-11-26T21:00:00+00:00";
          return reply(200, { ok: true, request: forVolunteer(request, session) });
        }
        if (!request || headers["X-Linked-Secret"] !== request.secret) {
          return reply(404, { ok: false, error: "NOT_FOUND" });
        }
        if (match[2] === "/cancel") {
          request.status = "cancelled";
          request.volunteer = null;
        }
        if (match[2] === "/location") {
          if (!validLocation(body)) return reply(400, { ok: false, error: "INVALID_LOCATION" });
          if (request.status === "cancelled") {
            return reply(409, { ok: false, error: "REQUEST_CANCELLED" });
          }
          request.location = { ...body, source: "device" };
        }
        return reply(200, { ok: true, request: forRequester(request) });
      }
      return reply(404, { ok: false, error: "NOT_FOUND" });
    }
    return { fetch, session };
  }

  return { state, device, PASSWORD };
}

// Nep-GPS: de test bepaalt wanneer er een positie of een fout komt.
function createFakeGeolocation() {
  const watches = new Map();
  let nextId = 1;
  return {
    watches,
    watchPosition(success, error) {
      const id = nextId++;
      watches.set(id, { success, error });
      return id;
    },
    clearWatch(id) {
      watches.delete(id);
    },
    move(latitude, longitude, accuracy = 10) {
      for (const watch of [...watches.values()]) {
        watch.success({ coords: { latitude, longitude, accuracy } });
      }
    },
    deny() {
      for (const watch of [...watches.values()]) watch.error({ code: 1 });
    },
  };
}

module.exports = { createFakeServer, createFakeGeolocation };
