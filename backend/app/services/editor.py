import re
import shutil
from datetime import datetime
from typing import Annotated, Literal

import anyio
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

from app.core.errors import ImageError
from app.core.processes import run_process
from app.metadata.exiftool import embedded_tags, read_tags
from app.metadata.inspection import summarize
from app.metadata.profiles import STRUCTURE
from app.metadata.receipt import compare_metadata, create_receipt
from app.sanitization.still import verification_failed


TEXT_FIELDS = {
    "author": ("XMP-dc:Creator", "IFD0:Artist", "IPTC:By-line", "IFD0:XPAuthor", "PNG:Author"),
    "copyright": ("XMP-dc:Rights", "IFD0:Copyright", "IPTC:CopyrightNotice", "PNG:Copyright"),
    "description": ("XMP-dc:Description", "IFD0:ImageDescription", "IPTC:Caption-Abstract", "PNG:Description"),
    "keywords": ("XMP-dc:Subject", "IPTC:Keywords", "IFD0:XPKeywords", "PNG:Keywords"),
}
DATE = "ExifIFD:DateTimeOriginal"
OFFSET = "ExifIFD:OffsetTimeOriginal"
GPS = ("GPS:GPSLatitude", "GPS:GPSLatitudeRef", "GPS:GPSLongitude", "GPS:GPSLongitudeRef")


def invalid_edit():
    return ImageError(422, "invalid_edit", "Düzenleme değerlerini kontrol edin.")


class EditOptions(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    format: Literal["JPEG", "PNG", "WEBP"]
    quality: Annotated[int, Field(ge=1, le=100)] | None = None
    gps: Literal["keep", "remove", "approximate", "set"] = "keep"
    latitude: Annotated[float, Field(ge=-90, le=90, allow_inf_nan=False)] | None = None
    longitude: Annotated[float, Field(ge=-180, le=180, allow_inf_nan=False)] | None = None
    author: str | None = None
    copyright: str | None = None
    description: str | None = None
    keywords: str | None = None
    date: str | None = None
    offset: str | None = None

    @field_validator("author", "copyright", "description", "keywords", "date", "offset")
    @classmethod
    def safe_value(cls, value):
        if value is not None and (len(value) > 1000 or re.search(r"[\x00-\x1f\x7f]", value)):
            raise ValueError("Invalid metadata value")
        return value.strip() if value is not None else None

    @classmethod
    def parse(cls, raw):
        try:
            return cls.model_validate_json(raw)
        except ValidationError:
            raise invalid_edit() from None


def original_date(tags):
    date = str(tags.get(DATE) or tags.get("XMP-exif:DateTimeOriginal") or "")
    match = re.fullmatch(r"(\d{4})[:-](\d\d)[:-](\d\d)[ T](\d\d:\d\d:\d\d)(?:\.\d+)?\s*(Z|[+-]\d\d:?\d\d)?", date)
    if not match:
        return "", ""
    year, month, day, time, zone = match.groups()
    offset = str(tags.get(OFFSET) or zone or "")
    if offset == "Z":
        offset = "+00:00"
    elif re.fullmatch(r"[+-]\d{4}", offset):
        offset = offset[:3] + ":" + offset[3:]
    return f"{year}:{month}:{day} {time}", offset


def intended_tags(options, tags, coordinates):
    intended = {}
    for key, aliases in TEXT_FIELDS.items():
        value = getattr(options, key)
        source_tag = None
        if value is None:
            source_tag = next((tag for tag in aliases if tags.get(tag) is not None), None)
            value = tags.get(source_tag)
        if value is None or value == "":
            continue
        if key == "keywords" and isinstance(value, str) and source_tag in (None, "IFD0:XPKeywords", "PNG:Keywords"):
            delimiter = ";" if source_tag == "IFD0:XPKeywords" else ","
            value = list(dict.fromkeys(word.strip() for word in value.split(delimiter) if word.strip()))
        values = [str(item) for item in value] if isinstance(value, list) else [str(value)]
        if any(re.search(r"[\x00-\x1f\x7f]", item) or item != item.strip() for item in values):
            raise invalid_edit()
        if values:
            intended[aliases[0]] = values

    date, offset = original_date(tags)
    if options.date is not None:
        date = options.date.replace("-", ":").replace("T", " ")
        if len(date) == 16:
            date += ":00"
    if options.offset is not None:
        offset = options.offset
    if options.date == "" and options.offset is None:
        offset = ""
    if offset and (not date or not re.fullmatch(r"[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00)", offset)):
        raise invalid_edit()
    if date:
        try:
            datetime.strptime(date, "%Y:%m:%d %H:%M:%S")
        except ValueError:
            raise invalid_edit() from None
        intended[DATE] = [date]
    if offset:
        intended[OFFSET] = [offset]

    if options.gps == "set":
        lat, lon = options.latitude, options.longitude
        if lat is None or lon is None:
            raise invalid_edit()
    elif coordinates is not None and options.gps != "remove":
        lat, lon = coordinates.latitude, coordinates.longitude
        if options.gps == "approximate":
            lat, lon = round(lat, 1), round(lon, 1)
    elif options.gps == "approximate":
        raise ImageError(422, "edit_no_gps", "Yaklaştırmak için geçerli GPS koordinatları gerekli.")
    else:
        return intended
    for tag, value in zip(GPS, (f"{abs(lat):.12f}", "S" if lat < 0 else "N",
                                f"{abs(lon):.12f}", "W" if lon < 0 else "E")):
        intended[tag] = [value]
    return intended


async def write_tags(root, output, executable, intended):
    if not intended:
        return
    args = ["-overwrite_original"]
    for tag, values in intended.items():
        args.extend(f"-{tag}{'+' if index else ''}={value}" for index, value in enumerate(values))
    args.append("./" + output.name)
    argfile = root / "edits.args"
    await anyio.to_thread.run_sync(argfile.write_text, "\n".join(args) + "\n", "utf-8")
    _, code = await run_process([executable, "-config", "", "-charset", "UTF8", "-@", "./edits.args"], cwd=root)
    if code:
        raise verification_failed()


def verify_tags(tags, intended):
    actual = embedded_tags(tags)
    extras = STRUCTURE | {"XMP-x:XMPToolkit"}
    if GPS[0] in intended:
        extras.add("GPS:GPSVersionID")
    if actual.keys() - intended.keys() - extras:
        raise verification_failed()
    for tag, expected in intended.items():
        value = actual.get(tag)
        values = value if isinstance(value, list) else [value]
        if tag in (GPS[0], GPS[2]):
            if not isinstance(value, (int, float)) or abs(value - float(expected[0])) > 0.000001:
                raise verification_failed()
        elif value is None or [str(item) for item in values] != expected:
            raise verification_failed()


async def run_edit(root, settings, options, read_image):
    executable = shutil.which(settings.exiftool)
    if not executable:
        raise ImageError(503, "exiftool_unavailable", "ExifTool bulunamadı.")
    source = root / "upload.jpg"
    output = root / "clean.jpg"
    before = await read_image("inspect_v2", root, settings.max_pixels)
    old_tags = await read_tags(source, executable)
    coordinates = summarize(before, before["size_bytes"], old_tags).coordinates
    intended = intended_tags(options, old_tags, coordinates)
    state = await read_image("prepare_edit", root, settings.max_pixels, {
        "format": options.format, "quality": options.quality,
    })
    target = output.with_suffix({"JPEG": ".jpg", "PNG": ".png", "WEBP": ".webp"}[options.format])
    if target != output:
        await anyio.to_thread.run_sync(output.rename, target)
    await write_tags(root, target, executable, intended)
    if target != output:
        await anyio.to_thread.run_sync(target.rename, output)
    new_tags = await read_tags(output, executable)
    verify_tags(new_tags, intended)
    after = await read_image("verify_edit", root, settings.max_pixels, state)
    receipt = create_receipt(before, after, old_tags, new_tags, "edit", state["rotated"])
    return {**receipt, "reencoded": state["reencoded"],
            "comparison": compare_metadata(before, after, old_tags, new_tags)}
