import hashlib
from pathlib import Path

from app.metadata.exiftool import embedded_tags
from app.metadata.location import is_location, retained_tags
from app.metadata.profiles import PROFILES, verify_profile
from app.sanitization.still import verification_failed


CATEGORIES = ("exif", "xmp", "iptc", "gps", "location", "comments", "thumbnails", "icc")


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def add_digests(receipt: dict, before_path: Path, after_path: Path) -> dict:
    """Record both file digests so a recipient can verify a copy byte for byte."""
    receipt["before"]["sha256"] = sha256_file(before_path)
    receipt["after"]["sha256"] = sha256_file(after_path)
    return receipt

def compare_metadata(before: dict, after: dict, old_tags: dict, new_tags: dict) -> list[dict]:
    def stored(info, tags):
        fields = embedded_tags(tags)
        if info["has_icc"]:
            fields["ICC:Profile"] = True
            fields.update((key, value) for key, value in tags.items() if key.startswith("ICC_Profile:"))
        return fields

    original = stored(before, old_tags)
    output = stored(after, new_tags)
    return [
        {
            "tag": key,
            "before": original.get(key),
            "after": output.get(key),
            "status": "removed" if key not in output else
                      "preserved" if key in original and original[key] == output[key] else "changed",
        }
        for key in sorted(original.keys() | output.keys())
    ]


def inventory(info: dict, tags: dict) -> set[str]:
    found = set(info["metadata"])
    for key in tags:
        group, _, tag = key.partition(":")
        if is_location(key):
            found.add("location")
        if group.startswith(("IFD", "ExifIFD", "GPS", "InteropIFD")):
            found.add("exif")
        elif group.startswith("XMP-"):
            found.add("xmp")
        elif group == "IPTC":
            found.add("iptc")
        if group == "GPS" or group.startswith("XMP-") and tag.startswith("GPS"):
            found.add("gps")
        if tag in {"Comment", "UserComment", "XPComment"}:
            found.add("comments")
        if tag in {"ThumbnailImage", "ThumbnailLength", "PreviewImage", "JpgFromRaw"}:
            found.add("thumbnails")
    return found


def create_receipt(before: dict, after: dict, old_tags: dict, new_tags: dict,
                   policy: str, rotated: bool) -> dict:
    old = inventory(before, old_tags)
    new = inventory(after, new_tags)
    if policy != "edit" and (new - old or ("icc" in old) != ("icc" in new)):
        raise verification_failed()
    if policy == "edit":
        # The editor verifies the exact written tags and encoded image before creating the receipt.
        pass
    elif policy in PROFILES:
        if new - {"exif", "xmp", "icc"}:
            raise verification_failed()
        verify_profile(old_tags, new_tags, policy)
    elif policy == "all":
        if new - {"icc"} or embedded_tags(new_tags):
            raise verification_failed()
    elif any(map(is_location, new_tags)) or retained_tags(old_tags) != retained_tags(new_tags):
        raise verification_failed()

    def snapshot(info: dict):
        return {key: info[key] for key in ("format", "width", "height", "size_bytes")}

    fields = [
        key for key in sorted(embedded_tags(old_tags))
        if len(key) <= 80 and key.partition(":")[2] in {
            "Make", "Model", "Artist", "Creator", "Author", "By-line", "XPAuthor",
            "SerialNumber", "BodySerialNumber", "CameraSerialNumber", "InternalSerialNumber",
        }
    ][:24]
    return {
        "policy": policy,
        "before": snapshot(before),
        "after": snapshot(after),
        "orientation_corrected": rotated,
        "reencoded": rotated,
        **({"source_read_partial": True} if any(key.endswith(":Warning") for key in old_tags) else {}),
        "field_status": {
            key: ("removed" if key not in new_tags else
                  "preserved" if old_tags[key] == new_tags[key] else "unverified")
            for key in fields
        },
        "categories": {
            category: "preserved" if category in old and category in new else
            "removed" if category in old else "unverified" if category in new else "absent"
            for category in CATEGORIES
        },
    }
