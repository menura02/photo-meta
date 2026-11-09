import json
from pathlib import Path

import anyio

from app.core.errors import ImageError
from app.core.processes import run_process


def arguments(path: Path, executable: str) -> list[str]:
    return [executable, "-config", "", "-j", "-G1", "-a", "-s", "-n", "-charset",
            "filename=UTF8", "-all", "-validate", "-warning", "-error", "./" + path.name]


def parse_tags(output: bytes, returncode: int) -> dict:
    try:
        tags = json.loads(output)[0]
        if not isinstance(tags, dict) or not tags:
            raise ValueError
    except (ValueError, IndexError, KeyError, TypeError):
        raise ImageError(502, "metadata_read_failed", "Metadata okunamadı.") from None
    if returncode or any(key.endswith(":Error") for key in tags):
        raise ImageError(422, "metadata_read_failed", "Dosyanın metadata bölümü okunamadı.")
    return tags


async def read_tags(path: Path, executable: str) -> dict:
    try:
        output, returncode = await run_process(arguments(path, executable), cwd=path.parent)
    except OSError:
        raise ImageError(503, "exiftool_unavailable", "ExifTool çalıştırılamadı. Kurulumu ve EXIFTOOL_PATH ayarını kontrol edin.") from None
    return await anyio.to_thread.run_sync(parse_tags, output, returncode)


def embedded_tags(tags: dict) -> dict:
    internal = {"File", "System", "ExifTool", "Composite", "JFIF", "Adobe", "RIFF", "PNG-cICP", "PNG-cHRM"}
    png_structure = {"ImageWidth", "ImageHeight", "BitDepth", "ColorType", "Compression",
                     "Filter", "Interlace", "Palette", "Transparency", "BackgroundColor",
                     "SRGBRendering", "Gamma", "WhitePointX", "WhitePointY", "RedX", "RedY",
                     "GreenX", "GreenY", "BlueX", "BlueY", "ProfileName", "SignificantBits"}
    return {
        key: value for key, value in tags.items()
        if key == "File:Comment" or (
            ":" in key and key.split(":", 1)[0] not in internal
            and not key.startswith(("ICC-", "ICC_Profile:"))
            and not (key.startswith("PNG:") and key[4:] in png_structure)
        )
    }
