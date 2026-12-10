from typing import Literal

from pydantic import BaseModel, JsonValue


class Field(BaseModel):
    key: str
    label: str
    explanation: str
    value: JsonValue = None
    raw: dict[str, JsonValue]


class Group(BaseModel):
    id: Literal["image", "device", "dates", "location"]
    label: str
    fields: list[Field]


class Coordinates(BaseModel):
    latitude: float
    longitude: float


class Inspection(BaseModel):
    metadata_status: Literal["present", "absent"]
    size_bytes: int
    coordinates: Coordinates | None
    groups: list[Group]
    other_metadata: list[Field]
    inventory: list[str] | None = None
    location_fields: list[str] = []
    metadata_read_partial: bool = False


class VerificationResult(BaseModel):
    verified: bool
    sha256: str
    size_bytes: int


class ErrorDetail(BaseModel):
    code: str
    message: str


class ErrorResponse(BaseModel):
    error: ErrorDetail
