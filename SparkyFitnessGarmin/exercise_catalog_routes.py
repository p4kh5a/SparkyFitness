"""Local, credential-free catalog reads for the authenticated Sparky server."""

from typing import Annotated

from fastapi import APIRouter
from pydantic import BaseModel, Field

from exercise_catalog import (
    CATALOG_VERSION,
    describe_exercise_match,
    get_exercise_catalog,
)

router = APIRouter()


class ExerciseMatchesRequest(BaseModel):
    names: list[Annotated[str, Field(min_length=1, max_length=200)]] = Field(
        max_length=100
    )


@router.get("/workouts/exercise_catalog")
def exercise_catalog():
    return get_exercise_catalog()


@router.post("/workouts/exercise_matches")
def exercise_matches(request: ExerciseMatchesRequest):
    return {
        "catalog_version": CATALOG_VERSION,
        "matches": [describe_exercise_match(name) for name in request.names],
    }
