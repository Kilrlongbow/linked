"""Live locatie van apparaten.

Een apparaat deelt zijn positie alleen na toestemming in de browser.
Vrijwilligers staan in volunteer_locations; de positie van een aanvrager
staat bij de aanvraag zelf (zie help_requests.update_location). Een
positie die langer dan STALE_AFTER niet is bijgewerkt telt niet meer.
"""

import math
from datetime import datetime, timedelta, timezone

from .db import transaction
from .wristbands import WristbandError

STALE_AFTER = timedelta(minutes=2)
# Nauwkeuriger dan een centimeter of slechter dan 10 km is onzin.
MAX_ACCURACY = 10000


def now():
    return datetime.now(timezone.utc).isoformat(timespec="microseconds")


def fresh_since():
    return (datetime.now(timezone.utc) - STALE_AFTER).isoformat(timespec="microseconds")


def _number(value):
    # bool is ook een int in Python; dat is geen coördinaat.
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    value = float(value)
    return value if math.isfinite(value) else None


def validate(body):
    """{latitude, longitude, accuracy?} -> (lat, lng, accuracy) of een fout."""
    latitude = _number(body.get("latitude"))
    longitude = _number(body.get("longitude"))
    accuracy = body.get("accuracy")
    if accuracy is not None:
        accuracy = _number(accuracy)
        if accuracy is None or not 0 <= accuracy <= MAX_ACCURACY:
            raise WristbandError("INVALID_LOCATION", 400)
    if (
        latitude is None
        or longitude is None
        or not -90 <= latitude <= 90
        or not -180 <= longitude <= 180
    ):
        raise WristbandError("INVALID_LOCATION", 400)
    return latitude, longitude, accuracy


def serialise(latitude, longitude, accuracy, updated_at, source="device"):
    return {
        "latitude": latitude,
        "longitude": longitude,
        "accuracy": accuracy,
        "updatedAt": updated_at,
        "source": source,
    }


def update_volunteer(db, user_id, latitude, longitude, accuracy):
    timestamp = now()
    with transaction(db):
        db.execute(
            "INSERT INTO volunteer_locations (user_id, latitude, longitude, accuracy, updated_at)"
            " VALUES (?, ?, ?, ?, ?)"
            " ON CONFLICT (user_id) DO UPDATE SET latitude = excluded.latitude,"
            " longitude = excluded.longitude, accuracy = excluded.accuracy,"
            " updated_at = excluded.updated_at",
            (user_id, latitude, longitude, accuracy, timestamp),
        )
    return serialise(latitude, longitude, accuracy, timestamp)


def clear_volunteer(db, user_id):
    with transaction(db):
        db.execute("DELETE FROM volunteer_locations WHERE user_id = ?", (user_id,))


def fresh_volunteer(db, user_id):
    """Positie van één vrijwilliger, of None als die oud of onbekend is."""
    if user_id is None:
        return None
    row = db.execute(
        "SELECT l.*, u.username FROM volunteer_locations l"
        " JOIN users u ON u.id = l.user_id"
        " WHERE l.user_id = ? AND l.updated_at >= ?",
        (user_id, fresh_since()),
    ).fetchone()
    if row is None:
        return None
    return {
        "name": row["username"],
        "location": serialise(
            row["latitude"], row["longitude"], row["accuracy"], row["updated_at"]
        ),
    }


def fresh_volunteers(db, user_id):
    """Alle vrijwilligers met een recente positie, voor de vrijwilligerskaart."""
    rows = db.execute(
        "SELECT l.*, u.username FROM volunteer_locations l"
        " JOIN users u ON u.id = l.user_id"
        " WHERE l.updated_at >= ? ORDER BY u.username",
        (fresh_since(),),
    ).fetchall()
    return [
        {
            "name": row["username"],
            "isMe": row["user_id"] == user_id,
            "location": serialise(
                row["latitude"], row["longitude"], row["accuracy"], row["updated_at"]
            ),
        }
        for row in rows
    ]
