// Lokaal geheugen van dit apparaat. De aanvraag zelf staat op de server
// (zie server/help_requests.py); hier staat alleen welke aanvraag van deze
// aanvrager is, met het geheim om de status te volgen of te annuleren.
// Daarnaast de beschikbaarheid van de vrijwilliger op dit apparaat.
((global) => {
  const storageKey = "linked.help-request.v2";
  const availabilityKey = "linked.volunteer-availability.v1";
  // Naam, geslacht en leeftijd van de vrijwilliger op dit apparaat, zodat
  // die ze niet bij elke acceptatie opnieuw hoeft in te vullen. Kleding
  // hoort er bewust niet bij: die is elke keer anders.
  const profileKey = "linked.volunteer-profile.v1";
  const validGenders = new Set(["woman", "man", "non_binary", "not_shared"]);
  const validStatuses = new Set(["pending", "accepted", "cancelled"]);
  const validAvailability = new Set(["available", "unavailable"]);

  function getAvailability() {
    let status;
    try {
      status = global.localStorage.getItem(availabilityKey);
    } catch (error) {
      console.error("Could not read the saved volunteer availability.", error);
      return "available";
    }

    return validAvailability.has(status) ? status : "available";
  }

  function setAvailability(status) {
    if (!validAvailability.has(status)) {
      return null;
    }

    global.localStorage.setItem(availabilityKey, status);
    return status;
  }

  function getProfile() {
    let profile;
    try {
      profile = JSON.parse(global.localStorage.getItem(profileKey));
    } catch (error) {
      console.error("Could not read the saved volunteer profile.", error);
      return null;
    }
    if (profile === null || typeof profile !== "object") {
      return null;
    }
    return {
      name: typeof profile.name === "string" ? profile.name.slice(0, 40) : "",
      gender: validGenders.has(profile.gender) ? profile.gender : "",
      age: Number.isInteger(profile.age) ? profile.age : null,
    };
  }

  // Opslaan mag mislukken (privémodus, volle opslag): dan typt men opnieuw.
  function saveProfile({ name, gender, age }) {
    try {
      global.localStorage.setItem(profileKey, JSON.stringify({ name, gender, age }));
      return true;
    } catch (error) {
      console.error("Could not save the volunteer profile.", error);
      return false;
    }
  }

  function clearProfile() {
    try {
      global.localStorage.removeItem(profileKey);
    } catch (error) {
      console.error("Could not clear the volunteer profile.", error);
    }
  }

  function isValidRequest(request) {
    return (
      request !== null &&
      typeof request === "object" &&
      typeof request.id === "string" &&
      typeof request.secret === "string" &&
      validStatuses.has(request.status)
    );
  }

  function getRequest() {
    let stored;
    try {
      stored = global.localStorage.getItem(storageKey);
    } catch (error) {
      console.error("Could not read the saved help request.", error);
      return null;
    }
    if (stored === null) {
      return null;
    }

    let request;
    try {
      request = JSON.parse(stored);
    } catch (error) {
      console.error("Could not read the saved help request.", error);
      return null;
    }

    if (!isValidRequest(request)) {
      console.error("The saved help request has an invalid format.");
      return null;
    }

    return request;
  }

  // serverRequest: { id, status, createdAt, acceptedAt } van de API.
  function saveRequest(serverRequest, secret) {
    const request = {
      id: serverRequest.id,
      secret,
      status: serverRequest.status,
      createdAt: serverRequest.createdAt ?? null,
      acceptedAt: serverRequest.acceptedAt ?? null,
    };
    if (!isValidRequest(request)) {
      return null;
    }
    global.localStorage.setItem(storageKey, JSON.stringify(request));
    return request;
  }

  function clearRequest() {
    global.localStorage.removeItem(storageKey);
  }

  global.LinkedRequestStore = Object.freeze({
    storageKey,
    availabilityKey,
    getRequest,
    saveRequest,
    clearRequest,
    getAvailability,
    setAvailability,
    getProfile,
    saveProfile,
    clearProfile,
  });
})(globalThis);