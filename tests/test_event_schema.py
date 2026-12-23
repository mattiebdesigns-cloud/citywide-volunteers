"""Event format checks (PROJECT.md section 4; schema by pv-schema in docs/).

- Both schema files are valid JSON Schema (draft 2020-12).
- Every events.json in this repo validates: the sample in docs/examples/,
  any sample the site ships, and any fixture in tests/fixtures/events/.
- Listing ids in each file are unique (JSON Schema cannot check this).
- The schema rejects listings it must reject, so a loosened schema is caught.

Skips cleanly while the schema files do not exist yet.
"""

from __future__ import annotations

import copy
import json
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator

from guards import event_schema

ROOT = Path(__file__).resolve().parent.parent

pytestmark = pytest.mark.skipif(
    not event_schema.schemas_present(ROOT),
    reason="event schema not in docs/ yet (pv-schema, task 0.1)",
)


def events_files() -> list[Path]:
    found = list((ROOT / "docs/examples").glob("events*.json"))
    found += list((ROOT / "tests/fixtures/events").glob("*.json"))
    site = ROOT / "site"
    if site.is_dir():
        found += [
            p
            for p in site.rglob("events*.json")
            if "node_modules" not in p.parts and "dist" not in p.parts
        ]
    return sorted(found)


def _load(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def _sample() -> dict:
    return _load(ROOT / "docs/examples/events.sample.json")


def test_schemas_are_valid_json_schema():
    event, events_file = event_schema.load_schemas(ROOT)
    Draft202012Validator.check_schema(event)
    Draft202012Validator.check_schema(events_file)


def test_there_is_at_least_one_sample_to_check():
    assert events_files(), "no events.json sample found to validate"


@pytest.mark.parametrize("path", events_files(), ids=lambda p: str(p.relative_to(ROOT)))
def test_events_file_matches_schema(path: Path):
    errors = event_schema.schema_errors(event_schema.file_validator(ROOT), _load(path))
    assert not errors, "\n".join(errors)


@pytest.mark.parametrize("path", events_files(), ids=lambda p: str(p.relative_to(ROOT)))
def test_listing_ids_are_unique(path: Path):
    dupes = event_schema.duplicate_ids(_load(path))
    assert not dupes, f"listing ids used more than once: {dupes}"


def test_duplicate_id_check_catches_a_duplicate():
    data = _sample()
    data["events"].append(copy.deepcopy(data["events"][0]))
    assert event_schema.duplicate_ids(data) == [data["events"][0]["id"]]


# Each case changes one field of a valid listing; the schema must reject it.
BAD_LISTINGS = {
    "missing id": lambda e: e.pop("id"),
    "unknown field (no attendee or sign-up lists)": lambda e: e.update(attendees=["A. Person"]),
    "type not in the list": lambda e: e.update(type="party"),
    "join_method guessed as free text": lambda e: e.update(join_method="maybe"),
    "start without a UTC offset": lambda e: e.update(start="2026-11-01T09:00:00"),
    "start not a real date": lambda e: e.update(start="2026-13-45T09:00:00-05:00"),
    "signup_url not a web link": lambda e: e.update(signup_url="mailto:someone@example.org"),
    "spanish_spoken null instead of unknown": lambda e: e.update(spanish_spoken=None),
    "protest_action not marked sensitive": lambda e: e.update(
        type="protest_action", sensitive=False
    ),
    "schedule on a one-off listing": lambda e: e.update(
        recurring=False, recurrence_rule="FREQ=WEEKLY;BYDAY=TU"
    ),
    # Open spots (decision 0008; PROJECT.md 4).
    "full listing with spots left": lambda e: e.update(spots_left=2, spots_total=10, full=True),
    "negative spots_left": lambda e: e.update(spots_left=-1, spots_total=10, full=False),
    "spots_total of 0": lambda e: e.update(spots_left=0, spots_total=0, full=False),
    # The short note (owner, 2026-12-23): real words, at most 120 characters.
    "empty note": lambda e: e.update(note=""),
    "note over 120 characters": lambda e: e.update(note="x" * 121),
    "translation of an unknown field": lambda e: e.update(
        machine_translations={"es": {"org_name": "Despensa"}}
    ),
    # Section (decision 0013; PROJECT.md 4).
    "section typed as a place name": lambda e: e.update(section="River Wards"),
    "section as an empty string": lambda e: e.update(section=""),
    # Volunteer Teams (decision 0020; PROJECT.md 4).
    "team_required as text": lambda e: e.update(team_required="yes"),
    "team_required null": lambda e: e.update(team_required=None),
    "team_size as a number": lambda e: e.update(team_required=True, team_size=3),
    "team_size as an empty string": lambda e: e.update(team_required=True, team_size=""),
    "team_task as an empty string": lambda e: e.update(team_required=True, team_task=""),
    # Organization contact addresses stay private (decision 0023).
    "contact_email in a public listing": lambda e: e.update(contact_email="info@example.org"),
    "contact_email_personal in a public listing": lambda e: e.update(contact_email_personal=True),
    "contact_email_read in a public listing": lambda e: e.update(contact_email_read="2026-11-08"),
    # Map point (decision 0035): lat, lon and approximate come together or not at all.
    "lat without lon or approximate": lambda e: e.update(lat=39.95),
    "lat and lon without approximate": lambda e: e.update(lat=39.95, lon=-75.16),
    "approximate without a point": lambda e: e.update(approximate=True),
    "lat out of range": lambda e: e.update(lat=95.0, lon=-75.16, approximate=False),
    "lon out of range": lambda e: e.update(lat=39.95, lon=-195.0, approximate=False),
    "lat as text": lambda e: e.update(lat="39.95", lon=-75.16, approximate=False),
    "lat null": lambda e: e.update(lat=None, lon=None, approximate=None),
    "approximate as text": lambda e: e.update(lat=39.95, lon=-75.16, approximate="yes"),
    # Machine translations (decision 0036): only the organization's own text, by language.
    "translated org name": lambda e: e.update(machine_translations={"es": {"org_name": "X"}}),
    "translated address": lambda e: e.update(machine_translations={"es": {"address": "X"}}),
    "empty translation entry": lambda e: e.update(machine_translations={"es": {}}),
    "empty translated title": lambda e: e.update(machine_translations={"es": {"title": ""}}),
    "language code not a code": lambda e: e.update(
        machine_translations={"Spanish": {"title": "X"}}
    ),
    "translations as a list": lambda e: e.update(machine_translations=[{"title": "X"}]),
    "translated commitment on a listing": lambda e: e.update(
        machine_translations={"es": {"commitment": "X"}}
    ),
}

# Each case changes a valid listing in a way the schema must still accept.
GOOD_LISTINGS = {
    # The owner allows counts on sensitive listings (decision 0008 as amended).
    "sensitive listing with spots_left": lambda e: e.update(
        sensitive=True, spots_left=3, spots_total=None, full=False
    ),
    "sensitive listing with spots_total": lambda e: e.update(
        sensitive=True, spots_left=None, spots_total=20, full=False
    ),
    "sensitive listing marked full, no counts": lambda e: e.update(
        sensitive=True, spots_left=None, spots_total=None, full=True
    ),
    "sensitive listing with the open-spots fields left out": lambda e: (
        e.update(sensitive=True),
        e.pop("spots_left", None),
        e.pop("spots_total", None),
        e.pop("full", None),
    ),
    "ordinary listing with counts": lambda e: e.update(
        sensitive=False, spots_left=3, spots_total=10, full=False
    ),
    "ordinary listing full with 0 left": lambda e: e.update(
        sensitive=False, spots_left=0, spots_total=10, full=True
    ),
    # Section is optional so older files still pass (decision 0013).
    "section left out": lambda e: e.pop("section", None),
    "section null": lambda e: e.update(section=None),
    # Team fields are optional so older files still pass (decision 0020).
    "team fields left out": lambda e: (
        e.pop("team_required", None),
        e.pop("team_size", None),
        e.pop("team_task", None),
    ),
    "not a team activity": lambda e: e.update(team_required=False, team_size=None, team_task=None),
    "team activity in the organization's words": lambda e: e.update(
        team_required=True, team_size="3 or more", team_task="cook supper for 40"
    ),
    "team activity with size and task not given": lambda e: e.update(
        team_required=True, team_size=None, team_task=None
    ),
    # Map point (decision 0035): left out when there is none.
    "map point left out": lambda e: [e.pop(f, None) for f in ("lat", "lon", "approximate")],
    "exact map point": lambda e: e.update(lat=39.9526, lon=-75.1652, approximate=False),
    "approximate area point": lambda e: e.update(lat=39.97, lon=-75.13, approximate=True),
    "sensitive listing with a map point": lambda e: e.update(
        sensitive=True, lat=39.97, lon=-75.13, approximate=False
    ),
    "map point as whole numbers": lambda e: e.update(lat=40, lon=-75, approximate=True),
    # Machine translations (decision 0036): optional.
    "translations left out": lambda e: e.pop("machine_translations", None),
    "translated title": lambda e: e.update(machine_translations={"es": {"title": "Turno"}}),
    "translated title and team task": lambda e: e.update(
        team_required=True,
        team_task="cook supper for 40",
        machine_translations={"es": {"title": "Turno", "team_task": "cocinar la cena"}},
    ),
    "no translations yet": lambda e: e.update(machine_translations={}),
    # The short note (owner, 2026-12-23): optional, so older files still pass.
    "note left out": lambda e: e.pop("note", None),
    "note null": lambda e: e.update(note=None),
    "note with its translation": lambda e: e.update(
        note="40-hour training",
        machine_translations={"es": {"note": "Capacitación de 40 horas"}},
    ),
}


def test_sample_has_a_team_activity():
    # Decision 0020: the sample shows an invented Volunteer Team.
    teams = [e for e in _sample()["events"] if e.get("team_required") is True]
    assert teams and all(".example.org/" in e["signup_url"] for e in teams)


@pytest.mark.parametrize("case", sorted(BAD_LISTINGS))
def test_schema_rejects_bad_listing(case: str):
    data = _sample()
    BAD_LISTINGS[case](data["events"][0])
    errors = event_schema.schema_errors(event_schema.file_validator(ROOT), data)
    assert errors, f"schema accepted a listing with: {case}"


@pytest.mark.parametrize("case", sorted(GOOD_LISTINGS))
def test_schema_accepts_good_listing(case: str):
    data = _sample()
    GOOD_LISTINGS[case](data["events"][0])
    errors = event_schema.schema_errors(event_schema.file_validator(ROOT), data)
    assert not errors, f"schema rejected a valid listing ({case}):\n" + "\n".join(errors)


def test_file_without_generated_at_is_rejected():
    data = _sample()
    data.pop("generated_at")
    assert event_schema.schema_errors(event_schema.file_validator(ROOT), data)
