"""Read-only Garmin catalog and conservative compatibility classifications.

The same pinned catalog and matcher used by strength exports are used here.
A named fuzzy match is a suggestion, not proof that the selected exercise is
native to Garmin. An empty exercise key is category-only, not a named exercise.
"""

from __future__ import annotations

import hashlib
import json
from collections import defaultdict
from functools import lru_cache
from typing import Any

from garminconnect.exercises import EXERCISES

from strength import _tokens, match_garmin_exercise


def _entry(entry: dict[str, Any]) -> dict[str, str]:
    return {
        "name": entry["name"],
        "category": entry["category"],
        "exercise": entry["exercise"],
    }


_ENTRIES = tuple(_entry(entry) for entry in EXERCISES)
CATALOG_VERSION = hashlib.sha256(
    json.dumps(_ENTRIES, sort_keys=True, separators=(",", ":")).encode()
).hexdigest()

_BY_CASEFOLDED = defaultdict(list)
_BY_TOKENS = defaultdict(list)
for _row in _ENTRIES:
    _BY_CASEFOLDED[_row["name"].strip().casefold()].append(_row)
    _BY_TOKENS[tuple(_tokens(_row["name"]))].append(_row)


def get_exercise_catalog() -> dict:
    """Complete catalog from the installed SDK, not a live Garmin query."""
    return {
        "catalog_version": CATALOG_VERSION,
        "exercises": [dict(row) for row in _ENTRIES],
    }


@lru_cache(maxsize=4096)
def _classify(name: str) -> tuple[str, tuple[tuple[str, str], ...] | None]:
    match = match_garmin_exercise(name)
    if match is None:
        return "unmatched", None

    exact = _BY_CASEFOLDED.get(name.strip().casefold(), [])
    normalized = _BY_TOKENS.get(tuple(_tokens(name)), [])
    candidate = _entry(match)
    if not candidate["exercise"]:
        status = "generic"
    elif exact == [candidate]:
        status = "exact"
    elif len(exact) > 1 or len(normalized) > 1:
        status = "ambiguous"
    elif normalized == [candidate]:
        status = "normalized"
    else:
        status = "approximate"
    return status, tuple(candidate.items())


def describe_exercise_match(name: str) -> dict:
    """Describe what the current exporter would select, without uploading."""
    status, match = _classify(name)
    return {
        "name": name,
        "status": status,
        "match": dict(match) if match is not None else None,
    }
