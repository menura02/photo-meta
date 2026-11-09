from pathlib import Path

from app.core.errors import ImageError
from app.core.processes import run_process
from app.metadata.exiftool import embedded_tags


IPTC = {"City", "Sub-location", "Province-State", "Country-PrimaryLocationCode",
        "Country-PrimaryLocationName", "ContentLocationCode", "ContentLocationName"}
XMP = {
    "XMP-photoshop": {"City", "State", "Country"},
    "XMP-iptcCore": {"Location", "CountryCode"},
    "XMP-dc": {"Coverage"},
}
XMP_STRUCTURES = ("LocationCreated", "LocationShown")
GPS_TAGS = {"GPSLatitude", "GPSLongitude", "GPSLatitudeRef", "GPSLongitudeRef",
            "GPSAltitude", "GPSAltitudeRef", "GPSDestLatitude", "GPSDestLongitude",
            "GPSDestLatitudeRef", "GPSDestLongitudeRef", "GPSAreaInformation",
            "GPSMapDatum", "GPSHPositioningError", "GPSImgDirection", "GPSImgDirectionRef",
            "GPSDestBearing", "GPSDestBearingRef", "GPSDestDistance", "GPSDestDistanceRef",
            "GPSDateTime", "GPSDateStamp", "GPSTimeStamp", "GPSDOP", "GPSSpeed", "GPSSpeedRef",
            "GPSTrack", "GPSTrackRef", "GPSProcessingMethod", "GPSVersionID", "GPSDifferential",
            "GPSMeasureMode", "GPSStatus", "GPSSatellites"}


def is_location(key: str) -> bool:
    group, _, tag = key.partition(":")
    return (
        group == "GPS"
        or group.startswith("XMP-") and tag in GPS_TAGS
        or group == "IPTC" and tag in IPTC
        or tag in XMP.get(group, ())
        or group == "XMP-iptcExt" and tag.startswith(XMP_STRUCTURES)
    )


def retained_tags(tags: dict) -> dict:
    offsets = {"ThumbnailOffset", "PreviewImageStart", "JpgFromRawStart", "ExifOffset",
               "GPSInfo", "MakerNoteOffset", "InteropOffset"}
    return {
        key: value for key, value in embedded_tags(tags).items()
        if not is_location(key) and key.partition(":")[2] not in offsets
    }


async def remove_location(path: Path, executable: str, before: dict):
    detected = [key for key in before if is_location(key)]
    if not detected:
        return
    deletes = {"-GPS:all="}
    deletes.update(f"-{key}=" for key in detected if not key.startswith(("GPS:", "XMP-iptcExt:Location")))
    deletes.update(f"-XMP-iptcExt:{tag}=" for tag in XMP_STRUCTURES)
    _, status = await run_process(
        [executable, "-config", "", "-overwrite_original", *sorted(deletes), "./" + path.name],
        cwd=path.parent,
    )
    if status:
        raise ImageError(422, "location_write_failed", "Konum alanları güvenle düzenlenemedi.")
