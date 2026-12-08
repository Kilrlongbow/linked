"""Hulpaanvragen die alle vrijwilligers op elk apparaat zien.

De aanvrager heeft geen account. Bij het aanmaken krijgt die een geheim
terug; alleen met dat geheim kan de aanvrager de status volgen of
annuleren. Vrijwilligers en beheerders zien de lijst en kunnen accepteren.
"""

import hmac
import math
import re
import secrets
import uuid
from datetime import datetime, timedelta, timezone

from . import locations, wristbands
from .db import transaction
from .wristbands import WristbandError, hash_token

# Zonder live locatie van de telefoon is de plek hypothetisch: een
# willekeurig punt op 0,3–3 km van Fontys Rachelsmolen in Eindhoven.
# Deelt de aanvrager zijn positie, dan vervangt die het gesimuleerde punt.
CENTER = (51.4516, 5.4816)
MIN_DISTANCE = 300
MAX_DISTANCE = 3000
METERS_PER_DEGREE = 111320

# Afgehandelde aanvragen blijven nog even zichtbaar voor vrijwilligers.
ACCEPTED_VISIBLE_FOR = timedelta(hours=2)
# Rem op misbruik van het openbare aanmaken.
MAX_PENDING = 100
LIST_LIMIT = 100

# Wat de aanvrager over de vrijwilliger te zien krijgt (zie accept()).
GENDERS = ("woman", "man", "non_binary", "not_shared")
MIN_VOLUNTEER_AGE = 18
MAX_VOLUNTEER_AGE = 99
NAME_MAX = 40
CLOTHING_MIN = 3
CLOTHING_MAX = 200
# Steuntekens (regeleinden, tabs, onzichtbare tekens) horen niet in een naam.
CONTROL_CHARACTERS = re.compile(r"[\x00-\x1f\x7f-\x9f\u200b-\u200f\u2028-\u202e\u2066-\u2069]")


def now():
    # Microseconden: de volgorde van binnenkomst moet exact zijn.
    return datetime.now(timezone.utc).isoformat(timespec="microseconds")


SELECT_REQUEST = """
SELECT r.*, w.number AS wristband_number, e.name AS event_name,
       u.username AS accepted_by_name
FROM help_requests r
LEFT JOIN wristbands w ON w.id = r.wristband_id
LEFT JOIN events e ON e.id = w.event_id
LEFT JOIN users u ON u.id = r.accepted_by
"""


def simulate_location():
    rng = secrets.SystemRandom()
    angle = rng.random() * 2 * math.pi
    distance = MIN_DISTANCE + rng.random() * (MAX_DISTANCE - MIN_DISTANCE)
    latitude, longitude = CENTER
    return (
        latitude + distance * math.cos(angle) / METERS_PER_DEGREE,
        longitude
        + distance * math.sin(angle) / (METERS_PER_DEGREE * math.cos(math.radians(latitude))),
    )


def get(db, request_id):
    if not isinstance(request_id, str):
        return None
    return db.execute(SELECT_REQUEST + " WHERE r.id = ?", (request_id,)).fetchone()


def get_required(db, request_id):
    row = get(db, request_id)
    if row is None:
        raise WristbandError("NOT_FOUND", 404)
    return row


def volunteer_details(row):
    """Wat de aanvrager van de vrijwilliger ziet: alleen na acceptatie."""
    if row["status"] != "accepted" or row["volunteer_name"] is None:
        return None
    return {
        "name": row["volunteer_name"],
        "gender": row["volunteer_gender"],
        "age": row["volunteer_age"],
        "clothing": row["volunteer_clothing"],
    }


def for_requester(row, db=None):
    result = {
        "id": row["id"],
        "status": row["status"],
        "createdAt": row["created_at"],
        "acceptedAt": row["accepted_at"],
        "cancelledAt": row["cancelled_at"],
        "locationSource": row["location_source"],
        "volunteer": volunteer_details(row),
    }
    # Alleen de vrijwilliger die accepteerde, nooit de anderen.
    if db is not None and row["status"] == "accepted":
        live = locations.fresh_volunteer(db, row["accepted_by"])
        if live is not None:
            details = result["volunteer"]
            result["volunteer"] = {**details, "location": live["location"]} if details else live
    return result


def location_of(row):
    return locations.serialise(
        row["latitude"],
        row["longitude"],
        row["location_accuracy"],
        row["location_updated_at"],
        source=row["location_source"],
    )


def clean_text(value, field, minimum, maximum):
    """Eén regel tekst: witruimte netjes, geen stuurtekens, vaste lengte."""
    if not isinstance(value, str):
        raise WristbandError("INVALID_VOLUNTEER_DETAILS", 400, field=field)
    text = " ".join(CONTROL_CHARACTERS.sub(" ", value).split())
    if not minimum <= len(text) <= maximum:
        raise WristbandError("INVALID_VOLUNTEER_DETAILS", 400, field=field)
    return text


def validate_volunteer_details(details):
    """Controleert de gegevens die een vrijwilliger bij accepteren meegeeft.

    De fout noemt het veld (field), zodat de pagina bij het juiste veld kan
    waarschuwen. Leeg, te lang of een onbekende keuze wordt geweigerd.
    """
    if not isinstance(details, dict):
        raise WristbandError("INVALID_VOLUNTEER_DETAILS", 400, field="name")
    name = clean_text(details.get("name"), "name", 1, NAME_MAX)
    clothing = clean_text(details.get("clothing"), "clothing", CLOTHING_MIN, CLOTHING_MAX)
    gender = details.get("gender")
    if gender not in GENDERS:
        raise WristbandError("INVALID_VOLUNTEER_DETAILS", 400, field="gender")
    age = details.get("age")
    # bool is in Python een int: True mag geen leeftijd van 1 zijn.
    if (
        isinstance(age, bool)
        or not isinstance(age, int)
        or not MIN_VOLUNTEER_AGE <= age <= MAX_VOLUNTEER_AGE
    ):
        raise WristbandError("INVALID_VOLUNTEER_DETAILS", 400, field="age")
    return {"name": name, "gender": gender, "age": age, "clothing": clothing}


def for_volunteer(row, user_id):
    number = row["wristband_number"]
    return {
        "id": row["id"],
        "status": row["status"],
        "source": row["source"],
        "wristbandLabel": wristbands.label(number) if number is not None else None,
        "eventName": row["event_name"],
        "tagUid": row["tag_uid"],
        "location": location_of(row),
        "createdAt": row["created_at"],
        "acceptedAt": row["accepted_at"],
        "acceptedBy": row["accepted_by_name"],
        "acceptedByMe": row["accepted_by"] is not None and row["accepted_by"] == user_id,
    }


def check_secret(row, secret):
    if not isinstance(secret, str) or not hmac.compare_digest(
        hash_token(secret), row["secret_hash"]
    ):
        # Zelfde antwoord als een onbekende aanvraag: verraadt niets.
        raise WristbandError("NOT_FOUND", 404)


def create(db, token=None, tag_uid=None):
    """Nieuwe aanvraag. token: van een polsbandjeslink; tag_uid: van een lezer."""
    wristband_id = None
    source = "app"

    if tag_uid is not None:
        tag_uid = wristbands.normalise_uid(tag_uid)
        if tag_uid is None:
            raise WristbandError("INVALID_UID", 400)
        source = "reader"
        row = wristbands.find_by_uid(db, tag_uid)
        if row is not None and row["write_status"] == "verified":
            wristband_id = row["id"]
    elif token is not None:
        if not isinstance(token, str) or not wristbands.TOKEN_PATTERN.match(token):
            raise WristbandError("INVALID_TOKEN", 400)
        row = db.execute(
            "SELECT id, write_status, is_active FROM wristbands WHERE token_hash = ?",
            (hash_token(token),),
        ).fetchone()
        # Alleen een actief bandje telt; anders is het een gewone aanvraag.
        if row is not None and row["write_status"] == "verified" and row["is_active"]:
            wristband_id = row["id"]
            source = "wristband"

    secret = secrets.token_urlsafe(24)
    request_id = str(uuid.uuid4())
    latitude, longitude = simulate_location()
    timestamp = now()

    with transaction(db):
        pending = db.execute(
            "SELECT COUNT(*) FROM help_requests WHERE status = 'pending'"
        ).fetchone()[0]
        if pending >= MAX_PENDING:
            raise WristbandError("TOO_MANY_PENDING", 503)
        db.execute(
            "INSERT INTO help_requests (id, secret_hash, source, wristband_id, tag_uid,"
            " latitude, longitude, created_at, updated_at)"
            " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (request_id, hash_token(secret), source, wristband_id, tag_uid,
             latitude, longitude, timestamp, timestamp),
        )
        row = get(db, request_id)

    return {"request": for_requester(row), "secret": secret}


def status(db, request_id, secret):
    row = get_required(db, request_id)
    check_secret(row, secret)
    return for_requester(row, db)


def update_location(db, request_id, secret, latitude, longitude, accuracy):
    """Live positie van de telefoon van de aanvrager."""
    with transaction(db):
        row = get_required(db, request_id)
        check_secret(row, secret)
        if row["status"] == "cancelled":
            raise WristbandError("REQUEST_CANCELLED", 409)
        timestamp = now()
        db.execute(
            "UPDATE help_requests SET latitude = ?, longitude = ?, location_accuracy = ?,"
            " location_source = 'device', location_updated_at = ?, updated_at = ?"
            " WHERE id = ?",
            (latitude, longitude, accuracy, timestamp, timestamp, request_id),
        )
        row = get(db, request_id)
    return for_requester(row, db)


def cancel(db, request_id, secret):
    with transaction(db):
        row = get_required(db, request_id)
        check_secret(row, secret)
        if row["status"] == "cancelled":
            return for_requester(row)
        timestamp = now()
        db.execute(
            "UPDATE help_requests SET status = 'cancelled', cancelled_at = ?,"
            " updated_at = ?, volunteer_name = NULL, volunteer_gender = NULL,"
            " volunteer_age = NULL, volunteer_clothing = NULL WHERE id = ?",
            (timestamp, timestamp, request_id),
        )
        return for_requester(get(db, request_id))


def accept(db, request_id, user_id, details):
    """Wie het eerst komt: een tweede vrijwilliger krijgt ALREADY_ACCEPTED.

    details: naam, geslacht, leeftijd en kleding waaraan de aanvrager de
    vrijwilliger herkent. Ze worden bij deze ene aanvraag bewaard.
    """
    # Eerst controleren: een onvolledig formulier mag nooit accepteren.
    details = validate_volunteer_details(details)
    with transaction(db):
        row = get_required(db, request_id)
        if row["status"] == "cancelled":
            raise WristbandError("REQUEST_CANCELLED", 409)
        if row["status"] == "accepted":
            if row["accepted_by"] == user_id:
                return for_volunteer(row, user_id)
            raise WristbandError(
                "ALREADY_ACCEPTED", 409, request=for_volunteer(row, user_id)
            )
        timestamp = now()
        db.execute(
            "UPDATE help_requests SET status = 'accepted', accepted_by = ?,"
            " accepted_at = ?, updated_at = ?, volunteer_name = ?,"
            " volunteer_gender = ?, volunteer_age = ?, volunteer_clothing = ?"
            " WHERE id = ?",
            (user_id, timestamp, timestamp, details["name"], details["gender"],
             details["age"], details["clothing"], request_id),
        )
        return for_volunteer(get(db, request_id), user_id)


def list_open(db, user_id):
    """Wachtende aanvragen en recent geaccepteerde, oudste eerst."""
    since = (datetime.now(timezone.utc) - ACCEPTED_VISIBLE_FOR).isoformat(timespec="microseconds")
    rows = db.execute(
        SELECT_REQUEST
        + " WHERE r.status = 'pending' OR (r.status = 'accepted' AND r.accepted_at >= ?)"
        " ORDER BY r.created_at, r.id LIMIT ?",
        (since, LIST_LIMIT),
    ).fetchall()
    return [for_volunteer(row, user_id) for row in rows]


def clear(db):
    """Beheerder: alle aanvragen en gedeelde posities weg (bijvoorbeeld na een demo)."""
    with transaction(db):
        db.execute("DELETE FROM volunteer_locations")
        return db.execute("DELETE FROM help_requests").rowcount
