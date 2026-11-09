from pathlib import Path

import anyio

from app.core.processes import run_process
from app.metadata.exiftool import embedded_tags
from app.sanitization.still import verification_failed


PROFILES = {"portfolio", "archive"}
CREDITS = {
    "IFD0:Artist", "IFD0:Copyright", "IFD0:XPAuthor",
    "XMP-dc:Creator", "XMP-dc:Rights", "XMP-xmpRights:Marked",
}
CAPTURE = {
    "IFD0:Make", "IFD0:Model", "ExifIFD:LensModel", "ExifIFD:DateTimeOriginal",
    "ExifIFD:OffsetTimeOriginal", "ExifIFD:SubSecTimeOriginal", "ExifIFD:ExposureTime",
    "ExifIFD:FNumber", "ExifIFD:ISO", "ExifIFD:FocalLength",
    "XMP-exif:DateTimeOriginal", "XMP-photoshop:DateCreated",
}
# ExifTool adds these technical TIFF fields when it creates an EXIF block.
STRUCTURE = {
    "IFD0:XResolution", "IFD0:YResolution", "IFD0:ResolutionUnit", "IFD0:YCbCrPositioning",
    "ExifIFD:ExifVersion", "ExifIFD:FlashpixVersion", "ExifIFD:ColorSpace",
    "ExifIFD:ComponentsConfiguration",
}


def profile_fields(tags: dict, policy: str) -> dict:
    allowed = CREDITS | CAPTURE if policy == "archive" else CREDITS
    return {key: value for key, value in embedded_tags(tags).items() if key in allowed}


async def restore_profile(source: Path, output: Path, executable: str, tags: dict, policy: str, image_format: str):
    fields = profile_fields(tags, policy)
    if not fields:
        return
    # ExifTool checks the output suffix against the actual format before writing.
    target = output.with_suffix({"JPEG": ".jpg", "PNG": ".png", "WEBP": ".webp"}[image_format])
    if target != output:
        await anyio.to_thread.run_sync(output.rename, target)
    _, code = await run_process(
        [executable, "-config", "", "-overwrite_original", "-TagsFromFile", "./" + source.name,
         *("-" + key for key in sorted(fields)), "./" + target.name],
        cwd=output.parent,
    )
    if code:
        raise verification_failed()
    if target != output:
        await anyio.to_thread.run_sync(target.rename, output)


def verify_profile(before: dict, after: dict, policy: str):
    expected = profile_fields(before, policy)
    actual = embedded_tags(after)
    if any(actual.get(key) != value for key, value in expected.items()):
        raise verification_failed()
    extras = actual.keys() - expected.keys()
    if extras - STRUCTURE - {"XMP-x:XMPToolkit"}:
        raise verification_failed()
    if extras & STRUCTURE and not any(key.startswith(("IFD0:", "ExifIFD:")) for key in expected):
        raise verification_failed()
    if "XMP-x:XMPToolkit" in extras and not any(key.startswith("XMP-") for key in expected):
        raise verification_failed()
