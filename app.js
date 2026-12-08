// Hulppagina van de aanvrager. De aanvraag gaat naar de server, zodat
// vrijwilligers hem op elk apparaat zien; deze pagina volgt de status.
const requestButton = document.querySelector("#request-button");
const requestButtonLabel = document.querySelector("#request-button-label");
const cancelButton = document.querySelector("#cancel-button");
const statusBanner = document.querySelector("#request-status");
const statusTitle = document.querySelector("#status-title");
const statusDescription = document.querySelector("#status-description");
const requestMap = document.querySelector("#request-map");
const locationStatus = document.querySelector("#location-status");
const liveMapElement = document.querySelector("#live-map");
const soundToggle = document.querySelector("#sound-toggle");
const soundToggleLabel = document.querySelector("#sound-toggle-label");
const volunteerCard = document.querySelector("#volunteer-card");
const volunteerInitial = document.querySelector("#volunteer-initial");
const volunteerName = document.querySelector("#volunteer-name");
const volunteerGenderRow = document.querySelector("#volunteer-gender-row");
const volunteerGender = document.querySelector("#volunteer-gender");
const volunteerAge = document.querySelector("#volunteer-age");
const volunteerClothing = document.querySelector("#volunteer-clothing");
const requestStore = globalThis.LinkedRequestStore;
const i18n = globalThis.LinkedI18n;
const languageSelect = i18n && document.querySelector("#language-select");
const api = globalThis.LinkedWristbandApi.createApi();

// Hoe vaak de pagina vraagt of een vrijwilliger heeft geaccepteerd.
const statusPollInterval = 3000;

let activeRequest = requestStore.getRequest();
// Wie er komt: { name, gender, age, clothing }. Staat alleen in het geheugen,
// nooit in localStorage: het zijn gegevens van een ander. Na herladen komen
// ze opnieuw van de server (pollStatus).
let volunteer = null;
let requestStatus = getStatusFromRequest(activeRequest);
let pollTimer = null;
let busy = false;
// Verhoogd bij elke nieuwe aanvraag of annulering: oude antwoorden negeren.
let generation = 0;

// Deelt de positie van deze telefoon zolang de aanvraag loopt.
const tracker = globalThis.LinkedDeviceLocation?.createTracker({
  onPosition: sendLocation,
  onState: () => render(),
});

const statusMessages = {
  idle: {
    title: "No active request",
    description: "Tap the button when you need someone.",
  },
  sending: {
    title: "Sending your request…",
    description: "One moment.",
  },
  received: {
    title: "Request sent",
    description: "Volunteers nearby can see it. We’ll show you when one is coming.",
  },
  accepted: {
    title: "A volunteer is on the way",
    description: "Someone accepted your request and is coming to you.",
  },
  cancelled: {
    title: "Request cancelled",
    description: "You can ask again anytime.",
  },
  failed: {
    title: "Your request could not be sent",
    description: "Check your connection and try again. Emergency? Call 112.",
  },
  cancelFailed: {
    title: "Could not cancel yet",
    description: "Your request is still open. Check your connection and try again.",
  },
};

// Terugval als de vertalingen niet laden; normaal komen deze uit i18n/.
const genderLabels = { woman: "Woman", man: "Man", non_binary: "Non-binary" };

const sounds = {
  press: [[660, 0]],
  sent: [[520, 0.08], [780, 0.2]],
  received: [[660, 0], [880, 0.12], [1320, 0.24]],
  cancelled: [[520, 0.08], [330, 0.22]],
};

let soundEnabled = true;
let audioContext = null;

function playSound(name) {
  if (!soundEnabled) {
    return;
  }

  const AudioContextClass =
    globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!AudioContextClass) {
    return;
  }

  if (!audioContext) {
    audioContext = new AudioContextClass();
  }
  if (audioContext.state === "suspended") {
    audioContext.resume();
  }

  const now = audioContext.currentTime;
  for (const [frequency, start] of sounds[name]) {
    const oscillator = audioContext.createOscillator();
    const volume = audioContext.createGain();
    const begin = now + start;

    oscillator.type = "sine";
    oscillator.frequency.value = frequency;
    volume.gain.setValueAtTime(0.0001, begin);
    volume.gain.exponentialRampToValueAtTime(0.15, begin + 0.01);
    volume.gain.exponentialRampToValueAtTime(0.0001, begin + 0.18);
    oscillator.connect(volume);
    volume.connect(audioContext.destination);
    oscillator.start(begin);
    oscillator.stop(begin + 0.2);
  }
}

function toggleSound() {
  soundEnabled = !soundEnabled;
  playSound("press");
  render();
}

function isRequestActive() {
  return (
    requestStatus === "sending" ||
    requestStatus === "received" ||
    requestStatus === "accepted" ||
    requestStatus === "cancelFailed"
  );
}

function getStatusFromRequest(request) {
  if (!request) {
    return "idle";
  }
  if (request.status === "accepted" || request.status === "cancelled") {
    return request.status;
  }
  return "received";
}

function stopPolling() {
  clearTimeout(pollTimer);
  pollTimer = null;
}

function isTrackable() {
  return activeRequest?.status === "pending" || activeRequest?.status === "accepted";
}

// Een wachtende aanvraag volgen we voor de acceptatie, een geaccepteerde
// voor de live positie van de vrijwilliger.
function schedulePoll() {
  stopPolling();
  if (isTrackable()) {
    pollTimer = setTimeout(pollStatus, statusPollInterval);
  }
}

function applyServerRequest(serverRequest) {
  const wasAccepted = activeRequest?.status === "accepted";
  activeRequest = requestStore.saveRequest(serverRequest, activeRequest.secret);
  requestStatus = getStatusFromRequest(activeRequest);
  volunteer = requestStatus === "accepted" ? (serverRequest.volunteer ?? null) : null;
  if (!wasAccepted && requestStatus === "accepted") {
    playSound("received");
    // Alleen bij de overgang naar geaccepteerd, niet na herladen.
    globalThis.LinkedConfetti?.fire(statusTitle);
  }
}

async function pollStatus() {
  pollTimer = null;
  if (!activeRequest) {
    return;
  }

  // Stilstaan geeft geen nieuwe GPS-positie: de laatste opnieuw sturen.
  tracker?.tick();
  const current = generation;
  const result = await api.helpRequestStatus(activeRequest.id, activeRequest.secret);
  if (current !== generation || !activeRequest) {
    return;
  }

  if (result.ok) {
    applyServerRequest(result.request);
    render();
  } else if (result.httpStatus === 404) {
    // Niet meer op de server (bijvoorbeeld opgeruimd na een demo).
    requestStore.clearRequest();
    activeRequest = null;
    volunteer = null;
    requestStatus = "idle";
    render();
    return;
  }
  // Bij een netwerkfout gewoon later opnieuw proberen.
  schedulePoll();
}

async function sendLocation(position) {
  if (!isTrackable()) {
    return;
  }
  const current = generation;
  const result = await api.updateHelpRequestLocation(
    activeRequest.id,
    activeRequest.secret,
    position,
  );
  if (current !== generation || !activeRequest) {
    return;
  }
  if (result.ok) {
    applyServerRequest(result.request);
    render();
  }
  // Mislukt: de volgende positie of tick() probeert het opnieuw.
}

function syncTracking() {
  if (!tracker) {
    return;
  }
  // Geweigerd: niet steeds opnieuw vragen. Pas na herladen weer.
  if (tracker.state === "denied") {
    return;
  }
  if (isTrackable()) {
    tracker.start();
  } else if (tracker.state !== "off") {
    tracker.stop();
  }
}

function formatDistance(meters) {
  return meters < 1000
    ? `${Math.round(meters / 10) * 10} m`
    : `${(meters / 1000).toFixed(1)} km`;
}

function translate(key, fallback, params) {
  const text = i18n?.t(key, params);
  if (text !== undefined && text !== key) {
    return text;
  }
  return fallback.replace(/\{(\w+)\}/g, (match, name) => params?.[name] ?? match);
}

function locationText() {
  const own = tracker?.position ?? null;
  const helper = volunteer?.location ?? null;
  if (requestStatus === "accepted" && helper) {
    const name = volunteer.name;
    if (own && globalThis.LinkedGeo) {
      const distance = formatDistance(globalThis.LinkedGeo.distanceMeters(own, helper));
      return translate("location.live.volunteerDistance", "{name} is {distance} away from you.", {
        name,
        distance,
      });
    }
    return translate("location.live.volunteerShown", "{name} is sharing their live location.", {
      name,
    });
  }
  const state = tracker?.state ?? "unavailable";
  if (state === "waiting") {
    return translate("location.live.waiting", "Finding your location…");
  }
  if (state === "tracking") {
    return requestStatus === "accepted"
      ? translate("location.live.sharingVolunteer", "Your volunteer can see your live location.")
      : translate("location.live.sharing", "Volunteers can see your live location.");
  }
  if (state === "denied") {
    return translate(
      "location.live.denied",
      "Location is off. Volunteers see an approximate demo spot.",
    );
  }
  return translate(
    "location.live.unavailable",
    "Your location is not available. Volunteers see an approximate demo spot.",
  );
}

function renderLocation() {
  const active = isTrackable() && requestStatus !== "sending";
  if (locationStatus) {
    locationStatus.hidden = !active;
    locationStatus.textContent = active ? locationText() : "";
    locationStatus.dataset.state = tracker?.state ?? "unavailable";
  }

  const helper = requestStatus === "accepted" ? volunteer?.location ?? null : null;
  const showMap = Boolean(liveMapElement && helper && globalThis.LinkedLiveMap);
  if (liveMapElement) {
    liveMapElement.hidden = !showMap;
  }
  // De illustratie maakt plaats voor de echte kaart.
  requestMap.hidden = showMap;
  if (liveMapElement && globalThis.LinkedLiveMap) {
    globalThis.LinkedLiveMap.update(
      liveMapElement,
      showMap ? { you: tracker?.position ?? null, volunteer: helper } : null,
      {
        you: translate("location.live.you", "You"),
        volunteer: volunteer?.name ?? "Volunteer",
        unavailable: translate("location.mapUnavailable", "Map preview unavailable."),
      },
    );
  }
}

async function startRequest() {
  playSound("press");

  if (isRequestActive() || busy) {
    return;
  }

  busy = true;
  generation += 1;
  const current = generation;
  stopPolling();
  volunteer = null;
  requestStatus = "sending";
  render();
  cancelButton.focus();

  const token = globalThis.LinkedWristbandTap?.token ?? null;
  const result = await api.createHelpRequest({ token });
  busy = false;
  if (current !== generation) {
    return;
  }

  if (!result.ok) {
    requestStatus = "failed";
    render();
    requestButton.focus();
    return;
  }

  activeRequest = requestStore.saveRequest(result.request, result.secret);
  requestStatus = getStatusFromRequest(activeRequest);
  volunteer = null;
  playSound("sent");
  render();
  schedulePoll();
}

async function cancelRequest() {
  playSound("press");

  if (!isRequestActive() || !activeRequest || busy) {
    return;
  }

  busy = true;
  generation += 1;
  const current = generation;
  stopPolling();
  cancelButton.disabled = true;

  const result = await api.cancelHelpRequest(activeRequest.id, activeRequest.secret);
  busy = false;
  if (current !== generation) {
    return;
  }

  if (result.ok) {
    applyServerRequest(result.request);
    playSound("cancelled");
    render();
    requestButton.focus();
    return;
  }

  if (result.httpStatus === 404) {
    requestStore.clearRequest();
    activeRequest = null;
    volunteer = null;
    requestStatus = "cancelled";
  } else {
    requestStatus = "cancelFailed";
    schedulePoll();
  }
  render();
}

// "Wie komt er": naam, geslacht, leeftijd en kleding van de vrijwilliger.
// Alles gaat via textContent, nooit als HTML.
function renderVolunteer() {
  const visible =
    volunteer?.age != null &&
    activeRequest?.status === "accepted" &&
    (requestStatus === "accepted" || requestStatus === "cancelFailed");
  volunteerCard.hidden = !visible;
  if (!visible) {
    return;
  }

  volunteerName.textContent = volunteer.name;
  volunteerInitial.textContent = (Array.from(volunteer.name)[0] ?? "").toUpperCase();
  // Wie zijn geslacht niet wil delen, krijgt geen regel: dat zou alleen verwarren.
  const showGender = volunteer.gender !== "not_shared" && Boolean(volunteer.gender);
  volunteerGenderRow.hidden = !showGender;
  volunteerGender.textContent = showGender
    ? (i18n?.t("volunteer.gender." + volunteer.gender) ?? genderLabels[volunteer.gender] ?? "")
    : "";
  volunteerAge.textContent =
    i18n?.t("volunteer.ageValue", { age: volunteer.age }) ?? `${volunteer.age} years old`;
  volunteerClothing.textContent = volunteer.clothing;
}

function render() {
  const active = isRequestActive();
  const message = statusMessages[requestStatus];

  statusBanner.dataset.status = requestStatus;
  statusTitle.textContent = i18n?.t("status." + requestStatus + ".title") ?? message.title;
  statusDescription.textContent = i18n?.t("status." + requestStatus + ".description") ?? message.description;
  requestButton.hidden = active;
  requestButton.disabled = active || busy;
  cancelButton.hidden = !active;
  cancelButton.disabled = !active || busy || requestStatus === "sending";
  requestButtonLabel.textContent =
    requestStatus === "cancelled" || requestStatus === "failed"
      ? requestStatus === "failed"
        ? (i18n?.t("request.retry") ?? "Try again")
        : (i18n?.t("request.again") ?? "Ask for help again")
      : (i18n?.t("request.button") ?? "Ask for help");

  renderVolunteer();

  requestMap.dataset.status =
    requestStatus === "accepted" || requestStatus === "cancelFailed"
      ? "received"
      : requestStatus === "sending"
        ? "sent"
        : requestStatus === "failed"
          ? "idle"
          : requestStatus;
  soundToggle.setAttribute("aria-pressed", String(soundEnabled));
  soundToggleLabel.textContent = soundEnabled
    ? (i18n?.t("sound.on") ?? "Sound on")
    : (i18n?.t("sound.off") ?? "Sound off");
  syncTracking();
  renderLocation();
}

// Een ander tabblad op dit apparaat heeft de aanvraag gewijzigd.
globalThis.addEventListener("storage", (event) => {
  if (i18n && event.key === i18n.storageKey) i18n.reload();
  if (event.key !== requestStore.storageKey) {
    return;
  }

  generation += 1;
  activeRequest = requestStore.getRequest();
  requestStatus = getStatusFromRequest(activeRequest);
  volunteer = null;
  render();
  schedulePoll();
  // Elders geaccepteerd: de gegevens van de vrijwilliger staan niet in
  // localStorage, dus dit tabblad haalt ze zelf op.
  if (activeRequest?.status === "accepted") {
    pollStatus();
  }
});

requestButton.addEventListener("click", startRequest);
cancelButton.addEventListener("click", cancelRequest);
soundToggle.addEventListener("click", toggleSound);
if (languageSelect) {
  languageSelect.value = i18n.getLanguage();
  languageSelect.addEventListener("change", () => i18n.setLanguage(languageSelect.value));
  i18n.onChange((language) => {
    languageSelect.value = language;
    render();
  });
}
render();
// Na herladen: direct de laatste stand van de server ophalen.
if (activeRequest && activeRequest.status !== "cancelled") {
  pollStatus();
}