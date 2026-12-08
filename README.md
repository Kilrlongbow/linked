# Linked - eerste prototype

Deze fase richt zich op vier user stories: openen, hulp aanvragen,
status bekijken en annuleren. Het conceptdocument van 30 september 2026
beschrijft de richting voor later, niet de scope van dit prototype.

De hulppagina ondersteunt Engels en Nederlands. Andere schermen zijn
Engelstalig. Codecommentaren en teamdocumentatie blijven Nederlandstalig.

## Starten

Live: <https://linked-mu-jet.vercel.app> (hulppagina) en
`/volunteer.html` (vrijwilligers, inloggen verplicht). Lokaal draait alles
via de Flask-server, zie **Server starten** hieronder.

## Hulpaanvragen op meerdere apparaten

Een hulpaanvraag staat op de server (`server/help_requests.py`), niet meer
alleen in de browser. Daardoor:

- **Aanvrager** (`index.html`, ook geopend via een polsbandje): **Ask for
  help** maakt de aanvraag op de server. De telefoon bewaart alleen het id en
  een geheim (`linked.help-request.v2`) en vraagt elke 3 seconden de status
  op. Is de pagina met een actief bandje geopend, dan gaat het token mee en
  zien vrijwilligers om welk bandje (en evenement) het gaat.
- **Vrijwilligers** (`volunteer.html`) loggen in met een account met de rol
  `volunteer` of `admin`. Elk apparaat vraagt elke 3 seconden de lijst op
  (niet als het tabblad op de achtergrond staat). Een nieuwe aanvraag geeft
  een melding; de dichtstbijzijnde staat bovenaan.
- **Accepteren:** wie het eerst komt. Een tweede vrijwilliger krijgt
  "Another volunteer already accepted this request." De aanvrager ziet
  **A volunteer is on the way** op de eigen telefoon.
- **Annuleren** door de aanvrager haalt de aanvraag bij alle vrijwilligers weg.
- Beheerders kunnen alle aanvragen leegmaken (**Clear all requests**), handig
  na een demo.

Het geheim van de aanvrager gaat in de header `X-Linked-Secret`, nooit in de
URL. In de database staat alleen de SHA-256-hash. Aanmaken zonder account is
beperkt tot 10 aanvragen per 10 minuten per IP-adres (per serverinstantie)
en maximaal 100 wachtende aanvragen. Zonder live locatie (zie hieronder)
is de plek hypothetisch: de server kiest een willekeurig punt op 0,3–3 km
van Fontys Rachelsmolen.

Een vrijwilligersaccount maken (zie **Hosting op Vercel** voor de database):

```sh
server/.venv/bin/python -m server.manage create-user <naam> --role volunteer
```

### De flow testen op twee apparaten

1. Log op apparaat A en B in op `/volunteer.html`.
2. Open de hulppagina op een telefoon en klik **Ask for help**: **Request
   sent** verschijnt, en binnen enkele seconden staat de aanvraag op A en B.
3. Klik op A **Accept**, vul het formulier in en kies **Accept and send
   details**: A toont **Accepted by you**, B **Accepted by …**, de telefoon
   **A volunteer is on the way** en de kaart **Who is coming** met de
   gegevens.
4. Vraag opnieuw hulp en annuleer op de telefoon: de aanvraag verdwijnt op
   A en B.
5. Zet de telefoon offline en vraag hulp: **Your request could not be sent**
   met **Try again**.

## Live locatie per apparaat

Elk apparaat kan zijn echte positie live delen via de Geolocation API van de
browser (`device-location.js`). De browser vraagt eerst om toestemming; dat
werkt alleen via HTTPS of op `localhost`.

- **Aanvrager** (`index.html`): na **Ask for help** deelt de telefoon zijn
  positie tot de aanvraag geannuleerd is. Vrijwilligers zien de stip dan
  meebewegen (tooltip "live location"). Na acceptatie blijft de pagina elke
  3 seconden vragen en toont **{naam} is 300 m away from you** met een kleine
  kaart (`live-map.js`) van jou en die ene vrijwilliger.
- **Vrijwilliger** (`volunteer.html`): deelt de positie zolang de status
  **Available** is. Afstanden en **Closest** gaan uit van de live positie.
  Andere vrijwilligers staan als blauwe stip op de kaart. **Unavailable** of
  uitloggen stopt het delen en haalt de positie van de server.
- **Geen toestemming of geen GPS:** alles werkt zoals eerst. De aanvraag
  houdt het gesimuleerde punt, de vrijwilliger de demopositie bij Fontys,
  en de pagina zegt dat erbij. Na weigeren vraagt de pagina niet opnieuw.

Zuinig met verzoeken: een nieuwe positie gaat pas mee na 10 m verplaatsing
of na 15 seconden, en de server slaat updates van hetzelfde apparaat binnen
2 seconden over. Een positie die 2 minuten niet is bijgewerkt telt niet
meer. De aanvrager ziet alleen de vrijwilliger die accepteerde, nooit de
anderen. **Clear all requests** wist ook alle gedeelde posities.

| Onderdeel | Bestand(en) |
|---|---|
| Live positie van de browser | `device-location.js` |
| Kaart voor de aanvrager | `live-map.js`, `index.html`, `app.js` |
| Kaart en lijst voor vrijwilligers | `request-map.js`, `volunteer.js` |
| API en opslag | `server/locations.py`, `server/help_requests.py`, `server/app.py` |
| Migratie | `server/migrations/003_live_locations.sql` (+ `postgres/`) |

API: `POST /api/help-requests/<id>/location` (geheim in `X-Linked-Secret`),
`PUT`/`DELETE /api/volunteers/me/location` (vrijwilliger of beheerder).
`GET /api/help-requests` geeft naast `requests` ook `volunteers` terug.

Testen zonder te lopen: open in Chrome DevTools **Sensors** en kies of typ
een locatie per tabblad.

## Wie komt er? (gegevens van de vrijwilliger)

De aanvrager ziet na acceptatie wie er komt, zodat die weet op wie hij of zij
moet letten: naam, geslacht, leeftijd en kleding.

- **Vrijwilliger:** **Accept** opent eerst het formulier **How will they
  recognise you?** (voornaam, geslacht, leeftijd, wat je nu aanhebt). Pas na
  **Accept and send details** gaat de acceptatie naar de server. Een
  onvolledig formulier accepteert niets. Naam, geslacht en leeftijd worden op
  dat apparaat onthouden (`linked.volunteer-profile.v1`); kleding nooit, want
  die is elke keer anders. Uitloggen wist het onthouden profiel.
- **Aanvrager:** op `index.html` verschijnt de kaart **Who is coming** zodra de
  aanvraag geaccepteerd is, met de kleding het grootst. Kiest de vrijwilliger
  **Prefer not to say** bij geslacht, dan toont de kaart die regel niet.
  Beschikbaar in het Engels en Nederlands (`volunteer.*` in `i18n/`).
- **Privacy:** de gegevens staan bij die ene aanvraag
  (`volunteer_*` kolommen, migratie `003_volunteer_details.sql`), niet in een profiel. Alleen de
  aanvrager met het geheim ziet ze, en pas na acceptatie. Andere vrijwilligers
  zien ze nooit in de lijst. Ze verdwijnen bij annuleren en bij **Clear all
  requests**. De telefoon van de aanvrager bewaart ze niet in `localStorage`;
  na herladen worden ze opnieuw opgehaald.
- **Regels (server beslist):** naam 1–40 tekens, kleding 3–200 tekens,
  leeftijd een geheel getal van 18 tot 99, geslacht `woman`, `man`,
  `non_binary` of `not_shared`. Stuurtekens en dubbele spaties worden
  opgeschoond. Grenzen staan bovenaan `server/help_requests.py`.
- **Bestaande aanvragen:** een aanvraag die al geaccepteerd was vóór deze
  wijziging heeft geen gegevens; de aanvrager ziet dan alleen **A volunteer is
  on the way**.

## Kaart en geluid (branch `feature/map-and-sound`)

- Een illustratieve kaart toont de status: rustig, pulserend signaal
  bij **sent** en oplichtende helpers bij **received**. Het is een
  inline SVG: geen echte locatie, geen kaarttegels van internet.
- Knoppen en statuswissels spelen korte tonen via de Web Audio API.
  Er zijn geen audiobestanden. **Sound on/off** in de header zet het
  geluid uit; die keuze wordt niet opgeslagen.
- Met "minder beweging" in het besturingssysteem staat de kaart stil.

## Beschikbaarheid vrijwilliger (user story 8)

Op `volunteer.html` staat boven de inbox de schakelaar **Your availability**.
De status wordt opgeslagen onder `linked.volunteer-availability.v1` en is
standaard **Available**. De keuze blijft na vernieuwen bewaard.

Bij **Available** verschijnen nieuwe hulpverzoeken in de inbox en kan de
vrijwilliger een verzoek openen en accepteren. Bij **Unavailable** worden
nieuwe verzoeken verborgen en kan een verzoek niet worden geaccepteerd.
Een wachtend verzoek blijft wel opgeslagen en verschijnt opnieuw wanneer de
vrijwilliger weer **Available** kiest. Een al geaccepteerd verzoek blijft
zichtbaar, ook als de vrijwilliger daarna **Unavailable** kiest.

De status is zowel met tekst als vorm en kleur herkenbaar: **Available** heeft
een cirkel, **Unavailable** een vierkant. De schakelaar is met het toetsenbord
te bedienen.

### Testresultaten

| # | Controle | Criterium | Automatisch | Handmatig |
|---|---|---|---|---|
| 1 | Status zichtbaar en standaard Available | 1, 5, 6 | Geslaagd | In te vullen |
| 2 | Schakelaar werkt in beide richtingen | 2 | Geslaagd | In te vullen |
| 3 | Beschikbaar: verzoek verschijnt | 3 | Geslaagd | In te vullen |
| 4 | Onbeschikbaar: verzoek verborgen en accepteren geblokkeerd | 4 | Geslaagd | In te vullen |
| 5 | Status blijft na vernieuwen behouden | 5 | Geslaagd | In te vullen |
| 6 | Terug naar Available toont het bewaarde verzoek | 3 | Geslaagd | In te vullen |
| 7 | Tweede tabblad volgt de status | 5 | Geslaagd | In te vullen |
| 8 | Ongeldige waarde valt terug op Available | 1 | Geslaagd | In te vullen |
| 9 | Toetsenbord (Tab, Spatie/Enter) en scherm van 320 px | 2, 6 | Geslaagd | In te vullen |

## Help points (user story 12)

The overview has an independent **Find Help Points** action. The help-points
page lists three fictional example points around real landmarks on
Stratumseind, Eindhoven: Catharinaplein near St. Catharine's Church, the
central intersection with 't College, and Dommelbrug near the Dommel and
Stratumsedijk. These descriptions orient the examples only; no church, bar,
or business is represented as providing assistance, and no exact building
address is specified. Selecting a point shows its location description,
demo schedule, directions, and landmarks. The illustrative Friday/Saturday
night schedules differ between points and are **not verified opening hours**.
**Open now** uses the configured weekday hours and the device's local date
and time; overnight hours, full-day closures, and date-time closure periods
are supported. The displayed open status refreshes once per minute. This
feature never requests location and does not use maps, external APIs, a
backend, or browser storage.

All current entries are clearly labelled demo data and are **not real,
staffed, or safe locations**. They must not be used to find real-world help.
Before using this feature for an actual event, the client must verify each
specific position, staffing, directions, landmarks, schedule, and closures,
and must confirm that an exact public location description is appropriate.
Only replace the demo in `help-points-data.js` with details explicitly
confirmed by the event client and responsible organiser. Keep the fictional
data warning until all information and operational claims are confirmed.
Each point needs a unique `id`, `name`, `location`, `directions`,
at least one `landmarks` entry, `openingHours`, `closedDates`, and
`closedPeriods`. Opening-hour `days` use Sunday `0` through Saturday `6`;
`opens` and `closes` use 24-hour `HH:MM` device-local time. A closing time
earlier than or equal to an opening time means the range ends the next day
(equal times are rejected by validation). Full-day closure dates use
`YYYY-MM-DD`; closed periods use local `YYYY-MM-DDTHH:mm` start and end values,
with the end excluded. The page validates its data at startup.

The status is derived from static configured hours and closures, not a live
staffing feed. Device clock and time-zone settings affect **Open now**; the
page cannot confirm that a fictional or later client-confirmed point is
actually staffed or available. Replace demo entries only after client
confirmation and arrange a process to keep published schedules current.

Automated checks run with `node help-points.test.cjs`. They cover schedule
boundaries, midnight crossing, day/date closures, validation, list filtering,
empty states, selection details, navigation, and the absence of geolocation
requests. Include the test in the complete JavaScript suite below.

## NFC-polsbanden (user story 7)

Een beheerder registreert en programmeert NTAG213-polsbanden op
`wristbands.html`. Een telefoon die een **actief** bandje aantikt, opent
de bestaande hulppagina (`index.html`); de hulpaanvraag zelf gaat via de
bestaande flow.

```
wristbands.html --Web Serial (USB)--> Arduino Uno --SPI--> PN532 --> NTAG213
       |
       +--fetch--> server/app.py (Flask) --> SQLite (server/instance/)

telefoon tikt --> https://<linked>/?t=<token> --> index.html
                  --> GET /api/wristbands/resolve --> "Wristband recognised"
```

### Wat er is gebouwd

| Onderdeel | Bestand(en) |
|---|---|
| Firmware v2 (Uno R3 + PN532 SPI + NTAG213) | `nfc/firmware/linked_nfc/` |
| Serieel protocol | `nfc/PROTOCOL.md` |
| Web Serial-service | `nfc-serial.js` |
| Beheerpagina NFC Wristbands | `wristbands.html`, `wristbands.js`, `wristbands.css` |
| Backend, rollen en API | `server/app.py`, `server/wristbands.py` |
| Database en migratie | `server/db.py`, `server/migrations/001_wristbands.sql` |
| Beheerdersaccounts | `server/manage.py` |
| Aantikken → bestaande hulppagina | `wristband-tap.js`, `wristband-api.js`, `index.html` |

Het vroegere `wristband-store.js` (localStorage) is vervangen door de
backend: deactiveren blokkeert nu echt de link op een telefoon.

### Waarom een backend (en welke)

Linked had geen backend, database of inlog. Registratie, unieke tokens,
beheerdersrechten en controle bij het aantikken kunnen niet veilig in de
browser. Er is gekozen voor wat het project al gebruikte: **Python + Flask**
(net als `nfc/bridge`) met **SQLite** uit de standaardbibliotheek. Flask
serveert ook de bestaande pagina's, zodat API en pagina's één origin delen
(geen CORS nodig, cookies blijven `SameSite=Strict`).

### Hardware

| PN532 | Arduino Uno R3 |
|---|---|
| SCK | D13 |
| MI | D12 |
| MO/SDA/TX | D11 |
| NSS/SCL/RX | D10 |
| GND | GND |
| 5V | 5V |

Zet de schakelaars op **SET0: L** en **SET1: H** (SPI). Koppel USB los
voordat je bedrading wijzigt. MIFARE Classic-kaarten werken niet.

### Firmware uploaden

1. Installeer in Arduino IDE de bibliotheek **Adafruit PN532**.
2. Open `nfc/firmware/linked_nfc/linked_nfc.ino` en upload naar de Uno.
3. Controle in Serial Monitor (115200 baud, regeleinde **Newline**):
   `VERSION` → `CMD:VERSION`, `SUCCESS:VERSION:LINKED_NFC:2`;
   `INFO` met een tag → UID, type, inhoud en `SUCCESS:INFO`.
4. Sluit Serial Monitor daarna: de poort kan maar door één programma
   tegelijk worden gebruikt (ook niet tegelijk met `bridge.py`).

Wat v2 toevoegt ten opzichte van v1: het volledige 144-byte geheugen
(links tot 136 tekens na `https://`), `INFO` om elke tag te herkennen en
uit te lezen (ook links die met een telefoon geschreven zijn), schrijven
alleen naar de tag met de verwachte UID, herkenning van vergrendelde tags,
een veilige `REPLACE`-modus, en een `CMD:`-echo zodat de webapp antwoorden
nooit aan de verkeerde opdracht koppelt. Oude opdrachten (`SCAN`, `READ`,
`WRITE:<url>`) werken nog, dus `bridge.py` blijft werken.

### Server starten

```bash
cd linked
python3 -m venv server/.venv
server/.venv/bin/pip install -r server/requirements.txt

# Eén keer: beheerder aanmaken (vraagt een wachtwoord van min. 12 tekens).
server/.venv/bin/python -m server.manage create-user <naam>

# Starten. LINKED_PUBLIC_BASE_URL is het HTTPS-adres waarop telefoons
# Linked openen; dat komt op de bandjes te staan.
LINKED_PUBLIC_BASE_URL=https://jouw-linked-adres.nl \
  server/.venv/bin/python -m server.app
```

Open daarna **http://localhost:8000/wristbands.html** in Chrome of Edge.
Web Serial werkt alleen in Chromium-browsers op een computer en alleen op
`localhost` of HTTPS.

| Variabele | Betekenis | Standaard |
|---|---|---|
| `LINKED_PUBLIC_BASE_URL` | HTTPS-adres op de bandjes | – (verplicht om te registreren) |
| `LINKED_SECRET_KEY` | Sleutel voor sessiecookies | willekeurig, in `server/instance/` |
| `LINKED_DATABASE` | Pad naar SQLite-bestand | `server/instance/linked.sqlite3` |
| `LINKED_SECURE_COOKIES` | `1` achter HTTPS | uit |
| `LINKED_HOST` / `LINKED_PORT` | Luisteradres | `127.0.0.1` / `8000` |

Overige opdrachten: `python -m server.manage migrate`, `list-users`,
`set-role <naam> admin|volunteer`. Er is bewust geen registratiepagina.

### Een polsbandje registreren

1. Log in als beheerder op **NFC Wristbands**.
2. **Connect reader** en kies de Arduino in het browservenster.
3. Kies eventueel een evenement en daarna **Register new wristband**.
4. Leg een leeg NTAG213-bandje op de lezer. De pagina toont zes stappen:
   UID lezen → controle op bestaande registratie → link reserveren →
   link schrijven → link teruglezen → bevestigen bij de server.
5. Kies **Activate wristband**. Pas dan opent een tik de hulppagina als
   herkend bandje.

**Scan and identify tag** leest elke tag uit (UID, type, inhoud) en
toont of en als welk bandje (`WB-0001`) hij geregistreerd is.

### Fouten en opnieuw proberen

- **Al geregistreerd:** de server weigert (`DUPLICATE_TAG`) en de pagina
  toont het bestaande nummer; er wordt niets geschreven.
- **Tag bevat al andere gegevens:** er wordt niets overschreven tot de
  beheerder **Overwrite this tag** kiest. Vergrendelde tags worden geweigerd.
- **Schrijven of teruglezen mislukt / lezer losgekoppeld:** de poging wordt
  op de server als `failed` vastgelegd. **Try again** maakt voor dezelfde
  tag een nieuw token (het oude wordt ongeldig) en mag de eigen, half
  geschreven tag overschrijven. Er ontstaat nooit een tweede record.
- **Server niet bereikbaar bij bevestigen:** de tag is goed; **Try again**
  herhaalt alleen de bevestiging (idempotent).
- Onafgemaakte registraties kunnen in de lijst met **Discard** weg.

### Aantikken door een deelnemer

De link op het bandje is `<LINKED_PUBLIC_BASE_URL>/?t=<token>`. De
hulppagina haalt het token meteen uit de adresbalk, vraagt
`/api/wristbands/resolve` en toont **Wristband recognised**, **no longer
active** of **not recognised**. De hulpknop werkt in alle gevallen: een
inactief of onbekend bandje geeft een gewone aanvraag. De aanvraag start pas
na een druk op de knop, niet automatisch bij het aantikken; het token gaat
dan mee, zodat vrijwilligers het bandje zien.

### Beveiliging

- Beheer-API alleen voor rol `admin`, bij elke aanvraag opnieuw uit de
  database gecontroleerd (`401` niet ingelogd, `403` geen beheerder).
- Wachtwoorden met PBKDF2-SHA256 (600.000 rondes); 5 mislukte pogingen
  per 15 minuten per IP-adres.
- Sessiecookie `HttpOnly`, `SameSite=Strict`; wijzigingen vereisen de header
  `X-Linked-Request: 1` en een gelijke `Origin` (CSRF).
- Token: 128 bits uit `secrets`, alleen de SHA-256-hash wordt bewaard.
  Unieke constraints op UID, tokenhash en nummer; een bandje kan alleen
  actief zijn als het gecontroleerd is (`CHECK`).
- Geen persoonsgegevens op de tag of bij het bandje. **UID en token zijn
  geen inloggegevens:** een UID is te kopiëren en de link is voor iedereen
  leesbaar. Ze bepalen alleen of de hulppagina het bandje herkent.
- `Referrer-Policy: no-referrer`, zodat het token niet uitlekt.
- De server serveert alleen de bestanden van de webapp, nooit `server/`,
  `nfc/` of `.git`.

### Polsbandje aantikken → verzoeken op de kaart (demo met `bridge.py`)

De vrijwilligerspagina gebruikt lokaal
`nfc/bridge/bridge.py` (`GET /api/nfc/taps`). Voor deze demo geldt elk
bandje als geregistreerd. De brug en de beheerpagina kunnen de Arduino niet
tegelijk gebruiken: stop de brug voordat je **Connect reader** kiest.

```bash
cd nfc/bridge && python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
ARDUINO_PORT=/dev/cu.usbserial-120 python bridge.py
```

Zolang `volunteer.html` op `localhost` open is (en de vrijwilliger is
ingelogd), vraagt de pagina elke 1,5 seconde om tikken. Elke tik wordt een
gedeelde hulpaanvraag op de server, zichtbaar op elk apparaat. Op de gehoste
site zoekt de pagina de brug niet.

### Hosting op Vercel

De webapp en de backend draaien samen op Vercel, op hetzelfde adres:

- De pagina's (`*.html`, `*.css`, `*.js`) worden bij het bouwen naar
  `public/` gekopieerd en statisch geserveerd. `server/` is dus niet te
  downloaden.
- Alles onder `/api/` gaat naar `api/index.py`, die de Flask-app uit
  `server/app.py` start.
- De database is Postgres (Neon, via de Vercel Marketplace). Lokaal blijft
  het SQLite. `server/db.py` kiest op basis van het adres; het Postgres-schema
  staat in `server/migrations/postgres/`. Migraties draaien bij het starten.

Omgevingsvariabelen in het Vercel-project:

| Variabele | Waarde |
| --- | --- |
| `DATABASE_URL` | zet de Neon-integratie zelf |
| `LINKED_SECRET_KEY` | lange willekeurige sleutel (verplicht op Vercel) |
| `LINKED_PUBLIC_BASE_URL` | het https-adres van de site, bv. `https://linked-mu-jet.vercel.app` |
| `LINKED_SECURE_COOKIES` | `1` |

Een beheerder aanmaken in de Neon-database (vanuit `linked`):

```sh
vercel env pull .env.production --environment=production
export $(grep DATABASE_URL .env.production | xargs)
server/.venv/bin/python -m server.manage create-user <naam>
rm .env.production
```

Let op: de inlogbeperking (5 pogingen per 15 minuten) wordt per
serverless-instantie bijgehouden en is op Vercel dus minder streng.

### Wat nog ontbreekt (bewust niet verzonnen)

- **Eigen domein.** Linked draait op `linked-mu-jet.vercel.app`. Dat adres
  staat op elk bandje; een eigen domein betekent alle bandjes opnieuw
  schrijven.
- **Echte locaties en pushmeldingen.** Locaties zijn hypothetisch en
  vrijwilligers zien nieuwe aanvragen alleen met de pagina open.
- **Organisaties.** Er zijn evenementen; een apart organisatiemodel is niet
  toegevoegd omdat de opdracht het niet beschrijft.
- **Wachtwoord wijzigen.** Accounts maak je met `server.manage`; er is nog
  geen opdracht om een wachtwoord te wijzigen.

### Testplan

| # | Actie | Verwacht | Automatisch | Handmatig |
|---|---|---|---|---|
| T1 | Connect reader (Chrome/Edge) | `Connected`, versie 2 | Geslaagd | In te vullen |
| T2 | Niet-ondersteunde browser (Safari, Firefox, telefoon) | Uitleg, knop uit | Geslaagd | In te vullen |
| T3 | Scan and identify: lege NTAG213 | UID, `NTAG213`, `Blank` | Geslaagd | In te vullen |
| T4 | Scan: tag met telefoonlink / MIFARE-kaart | Link getoond / `not an NTAG tag` | Geslaagd (firmware-host) | In te vullen |
| T5 | Registreren lege tag | Zes stappen ✓, `WB-0001` in lijst | Geslaagd | In te vullen |
| T6 | Tag teruglezen in Serial Monitor (`READ`) | Zelfde link | Geslaagd (firmware-host) | In te vullen |
| T7 | Zelfde tag nogmaals | `already registered as WB-0001` | Geslaagd | In te vullen |
| T8 | Tag met andere gegevens | Pas na **Overwrite** geschreven | Geslaagd | In te vullen |
| T9 | Tag tijdens schrijven weghalen | `failed`, **Try again** lukt, één record | Geslaagd | In te vullen |
| T10 | USB-kabel los tijdens registratie | Melding, poging `failed` | Geslaagd | In te vullen |
| T11 | Serial Monitor open bij verbinden | `port is in use` | Geslaagd | In te vullen |
| T12 | Activeren → tikken Android (Chrome) | Linked, `Wristband recognised` | Geslaagd (API) | In te vullen |
| T13 | Activeren → tikken iPhone (XS of nieuwer) | Linked, `Wristband recognised` | Geslaagd (API) | In te vullen |
| T14 | Deactiveren → tikken | `no longer active`, hulpknop werkt | Geslaagd | In te vullen |
| T15 | Hulp aanvragen na tikken | Bestaande flow, vrijwilliger ziet verzoek | Bestaande tests | In te vullen |
| T16 | Inloggen als `volunteer` / niet ingelogd | Geen beheer, API `403` / `401` | Geslaagd | In te vullen |
| T17 | Zoeken op `WB-0001`, UID, evenement; filter | Juiste rijen | Geslaagd | In te vullen |

Tips voor T12/T13: iPhones lezen NFC-links alleen als het scherm aan en
ontgrendeld is (achtergrondlezen, iPhone XS en nieuwer); houd het bandje
bij de bovenrand. Android: NFC aan in instellingen, scherm ontgrendeld.

## Anonieme feedback (user story 14)

Via **Give feedback** in de header van `index.html` opent `feedback.html`.
Feedback geven is optioneel: de link is een gewone pagina en blokkeert of
onderbreekt de hulpknop nooit. **Leave without sending** en **Back to Linked**
gaan terug naar het hoofdscherm zonder iets te verzenden.

Het formulier vraagt:

- een beoordeling van 1 tot 5 (verplicht), met labels **Very poor**,
  **Poor**, **Okay**, **Good** en **Very good**;
- één of meer categorieën (optioneel): **Clarity**, **Ease of use**,
  **Technical problems**, **Response speed**, **Other**;
- een opmerking van maximaal 500 tekens (optioneel), met teller.

Boven het tekstveld staat dat gebruikers geen naam, telefoonnummer,
e-mailadres of andere persoonsgegevens moeten invullen.

### Wat wordt opgeslagen

`feedback-store.js` (`LinkedFeedbackStore`) bewaart feedback los van
hulpverzoeken onder `linked.feedback.v1` (maximaal 50 items). Een item
wordt opgebouwd uit een vaste lijst velden: `rating`, `categories`,
`comment` en `submittedAt`. `submittedAt` is alleen de datum, zonder
tijdstip, zodat feedback niet via het tijdstip aan een verzoek te koppelen
is. Andere velden in de invoer, zoals een verzoek-id, locatie of account,
worden nooit overgenomen. De feedbackpagina laadt `request-store.js`
niet eens. Zonder backend blijft feedback in de browser van dit apparaat;
een echte toepassing moet het naar een server sturen zonder IP-adres of
andere identificerende gegevens te bewaren.

### Statussen

- **Geen beoordeling:** melding **Choose a rating from 1 to 5 before
  sending.**, focus naar de eerste beoordeling; categorieën en opmerking
  blijven staan.
- **Verzenden:** de knop toont **Sending…** en is uitgeschakeld; snelle
  dubbele klikken leveren één item op.
- **Gelukt:** het formulier verdwijnt en er verschijnt een bevestiging met
  alleen **Back to Linked**. Vanaf dit scherm kan niets opnieuw worden
  verzonden.
- **Mislukt:** (bijvoorbeeld volle of geblokkeerde opslag) melding met
  **Try again**; alle invoer blijft behouden. Voor de demo kan een fout
  worden nagebootst met **Demo options → Simulate failed submission**.

### Handmatig testen

1. Open `index.html` en kies **Give feedback**.
2. Kies een categorie, typ een opmerking en klik **Send feedback** zonder
   beoordeling: melding verschijnt, invoer blijft staan.
3. Typ of plak meer dan 500 tekens: het veld stopt bij 500 en de teller
   toont **500 / 500 characters**.
4. Kies een beoordeling en verzend: bevestiging, geen formulier meer.
5. Zet **Simulate failed submission** aan, verzend: foutmelding, invoer
   blijft. Zet de optie uit en kies **Try again**: bevestiging.
6. Kies **Leave without sending**: terug naar het hoofdscherm, er is niets
   opgeslagen (controleer `linked.feedback.v1` in DevTools).
7. Doe alles alleen met het toetsenbord (Tab, pijltjes in de beoordeling,
   Spatie voor categorieën, Enter om te verzenden) en op 320 px breed.

### Testresultaten

| # | Controle | Criterium | Automatisch | Handmatig |
|---|---|---|---|---|
| 1 | Link in menu, aparte pagina, terug zonder verzenden | 1, 11 | Geslaagd | In te vullen |
| 2 | Vijf gelabelde beoordelingen | 2 | Geslaagd | In te vullen |
| 3 | Meerdere categorieën kiezen | 3 | Geslaagd | In te vullen |
| 4 | Opmerking max. 500 tekens met teller | 4 | Geslaagd | In te vullen |
| 5 | Privacytekst zichtbaar | 5 | Geslaagd | In te vullen |
| 6 | Zonder beoordeling: melding, invoer blijft | 6, 7 | Geslaagd | In te vullen |
| 7 | Geen account-, verzoek- of locatiegegevens | 8 | Geslaagd | In te vullen |
| 8 | Bevestiging, geen herhaalde verzending | 9 | Geslaagd | In te vullen |
| 9 | Snel herhaald klikken: één item | 9 | Geslaagd | In te vullen |
| 10 | Mislukt: invoer blijft, opnieuw proberen | 10 | Geslaagd | In te vullen |
| 11 | Toetsenbord en scherm van 320 px | – | – | In te vullen |

## Geautomatiseerde controle

Met Node.js geïnstalleerd:

```powershell
node app.test.cjs
node confetti.test.cjs
node device-location.test.cjs
node volunteer.test.cjs
node wristbands.test.cjs
node wristband-tap.test.cjs
node nfc-serial.test.cjs
node --check app.js
```

Backend (vanuit `linked`, met `server/.venv`):

```bash
server/.venv/bin/python -m unittest server.test_server -v
```

NDEF-logica van de firmware op de computer (zonder Arduino) en een
compilatiecontrole voor de Uno:

```bash
c++ -std=c++11 -Wall -Wextra -o /tmp/test_ndef nfc/firmware/test/test_ndef.cpp && /tmp/test_ndef
arduino-cli compile --fqbn arduino:avr:uno nfc/firmware/linked_nfc
```

Voor de brug (in `nfc/bridge`, met de venv actief):

```bash
python -m unittest test_bridge.py
```

De test gebruikt de echte appcode met een gesimuleerde DOM en timers.
Hij controleert de complete flow, dubbele klikken, annuleren vóór en na
ontvangst, opnieuw starten en callbacks van oude verzoeken. Dit vervangt
geen gebruikerstest op een echte telefoon.

## Code lezen

- `index.html`: één gebruikersscherm met vaste knoppen en statusvelden.
- `theme.css`: kleuren (licht met donkere accenten, volgt de donkere modus van de telefoon), kop en knoppen (variant + maat) voor alle pagina's.
- `styles.css`: de hulppagina: grote hulpknop, statuschip, kaartje en 112-knop.
- `app.js`: aanvraag maken, status volgen (elke 3 s) en annuleren via de API.
- `volunteer.js`: inloggen, gedeelde lijst ophalen, melden, accepteren.
- `request-store.js`: wat dit apparaat onthoudt (eigen aanvraag, beschikbaarheid).
- `geo.js`: afstanden voor de vrijwilligerskaart.
- `server/help_requests.py`: de regels voor hulpaanvragen op de server.
- `app.test.cjs`, `volunteer.test.cjs`: browsertests tegen een nep-backend
  (`test-fake-server.cjs`) met meerdere apparaten tegelijk.

De code bevat Nederlandse uitleg. `render()` past tekst en zichtbaarheid aan;
eventhandlers veranderen de status.

## Bewaarde uitgebreide versie

De bestaande versie, inclusief alle toen niet-gecommitte bestanden,
is bewaard op `archive/linked-expanded-prototype`, commit `57a6b83`.
Deze vereenvoudiging staat op `feature/linked-phase-one-flow`.
Er is geen Git-geschiedenis herschreven en niets gepusht.

De analyse, scopekeuzes, rol van Codex en voorgestelde acht weken
vervolgwerk staan in [PROJECTKEUZES.md](PROJECTKEUZES.md).
