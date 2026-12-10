import json
import shutil
import sys
from pathlib import Path

import anyio

from app.core.errors import ImageError
from app.core.processes import run_process
from app.core.settings import Settings
from app.metadata.exiftool import embedded_tags, read_tags
from app.metadata.inspection import summarize
from app.metadata.location import remove_location
from app.metadata.profiles import PROFILES, restore_profile
from app.metadata.receipt import compare_metadata, create_receipt
from app.sanitization.still import verification_failed


async def read_image(operation: str, root: Path, max_pixels: int, regions=None):
    try:
        output, returncode = await run_process(
            [sys.executable, "-m", "app.services.worker", operation, str(root), str(max_pixels),
             *([json.dumps(regions)] if regions else [])],
        )
        message = json.loads(output)
        if returncode:
            raise ValueError
        if "error" in message:
            raise ImageError(*message["error"])
        return message["data"]
    except (OSError, ValueError, KeyError, TypeError):
        raise ImageError(500, "processing_failed", "Fotoğraf işlenemedi.") from None


async def run_job(operation: str, root: Path, settings: Settings):
    executable = shutil.which(settings.exiftool)
    if executable is None:
        raise ImageError(503, "exiftool_unavailable", "ExifTool bulunamadı. Kurulumu ve EXIFTOOL_PATH ayarını kontrol edin.")
    executable = str(Path(executable).resolve())
    info = await read_image(operation, root, settings.max_pixels)
    if operation == "inspect" or operation.startswith("inspect_v2"):
        source = root / "upload.jpg"
        tags = await read_tags(source, executable)
        return await anyio.to_thread.run_sync(summarize, info, source.stat().st_size, tags)

    try:
        tags = await read_tags(root / "clean.jpg", executable)
        if embedded_tags(tags):
            raise ImageError(500, "verification_failed", "Temiz kopyanın doğrulaması başarısız oldu.")
    except ImageError as error:
        if error.status in (422, 502):
            raise ImageError(500, "verification_failed", "Temiz kopyanın doğrulaması başarısız oldu.") from None
        raise
    return None


async def run_verified_job(root: Path, settings: Settings, policy: str, batch: bool, regions=(), report=False):
    executable = shutil.which(settings.exiftool)
    if not executable:
        raise ImageError(503, "exiftool_unavailable", "ExifTool bulunamadı. EXIFTOOL_PATH ayarını kontrol edin.")
    executable = str(Path(executable).resolve())
    source = root / "upload.jpg"
    output = root / "clean.jpg"
    if policy == "all" and not regions:
        old_tags = await read_tags(source, executable)
        prepared = await read_image("sanitize_all_batch" if batch else "sanitize_all", root, settings.max_pixels)
        new_tags = await read_tags(output, executable)
        receipt = create_receipt(prepared["before"], prepared["after"], old_tags, new_tags,
                                 policy, prepared["rotated"])
        if report:
            receipt["comparison"] = compare_metadata(prepared["before"], prepared["after"], old_tags, new_tags)
        return {**receipt, "redacted_regions": 0}
    before = await read_image("inspect_v2_batch" if batch else "inspect_v2", root, settings.max_pixels)
    if policy == "location" and before["format"] != "JPEG":
        raise ImageError(415, "location_jpeg_only", "Yalnızca konumu kaldırma seçeneği JPEG ile kullanılabilir.")
    old_tags = await read_tags(source, executable)
    if regions:
        if batch or policy != "all" or before["format"] != "JPEG":
            raise ImageError(415, "mask_format", "Piksel kapatma geniş politika ile tekli JPEG gerektirir.")
        after = await read_image("redact", root, settings.max_pixels, regions)
        new_tags = await read_tags(output, executable)
        receipt = create_receipt(before, after, old_tags, new_tags, policy, after["orientation_corrected"])
        if report:
            receipt["comparison"] = compare_metadata(before, after, old_tags, new_tags)
        return {**receipt, "reencoded": True, "redacted_regions": after["redacted_regions"]}
    if policy == "location":
        await anyio.to_thread.run_sync(shutil.copyfile, source, output)
        await remove_location(output, executable, old_tags)
        rotated = False
    else:
        rotated = await read_image("prepare_v2", root, settings.max_pixels)
        if policy in PROFILES:
            await restore_profile(source, output, executable, old_tags, policy, before["format"])
    try:
        after = await read_image("verify_location" if policy == "location" else "verify_all", root, settings.max_pixels)
        new_tags = await read_tags(output, executable)
    except ImageError as error:
        if error.status in (413, 415, 422, 502) and error.code != "location_trailer":
            raise verification_failed() from None
        raise
    receipt = create_receipt(before, after, old_tags, new_tags, policy, rotated)
    if report:
        receipt["comparison"] = compare_metadata(before, after, old_tags, new_tags)
    return receipt
