import json
import sys
import warnings
from hashlib import sha256
from pathlib import Path

from io import BytesIO

from PIL import Image, ImageCms

from app.core.errors import ImageError
from app.sanitization.jpeg import ORIENTATIONS, prepare, segments
from app.sanitization.redaction import redact
from app.sanitization.still import PNG_COLOR, chunk_metadata, orientation_of, png_chunks, prepare_still, verification_failed
from app.validation.jpeg import open_jpeg
from app.validation.still import open_still


def still_info(path: Path, image: Image.Image):
    return {
        "format": image.format,
        "width": image.width,
        "height": image.height,
        "mode": image.mode,
        "has_icc": bool(image.info.get("icc_profile")),
        "size_bytes": path.stat().st_size,
        "metadata": chunk_metadata(path.read_bytes(), image.format),
    }


def pixel_digest(image):
    digest = sha256()
    step = max(1, 1_000_000 // image.width)
    for y in range(0, image.height, step):
        with image.crop((0, y, image.width, min(y + step, image.height))) as rows:
            digest.update(rows.tobytes())
    return digest.digest()


def edit_signature(image):
    return {
        "format": image.format,
        "size": list(image.size),
        "mode": image.mode,
        "profile": sha256(image.info.get("icc_profile") or b"").hexdigest(),
        "pixels": pixel_digest(image).hex(),
        "transparency": repr(image.info.get("transparency")),
        "orientation": orientation_of(image),
    }


def prepare_edit(source, output, pixels, options):
    kind, quality = options["format"], options["quality"]
    with open_still(source, pixels) as image:
        orientation = orientation_of(image)
        reencoded = kind != image.format or (kind != "PNG" and quality is not None)
        if reencoded:
            transform = ORIENTATIONS.get(orientation)
            upright = image.transpose(transform) if transform is not None else image
            profile = image.info.get("icc_profile")
            alpha = upright.convert("RGBA").getchannel("A") if (
                "A" in upright.getbands() or "transparency" in upright.info
            ) else None
            keep_gray = upright.mode in ("1", "L", "LA") and kind != "WEBP" and (alpha is None or kind == "PNG")
            mode = "L" if keep_gray else "RGB"
            if profile:
                try:
                    source_profile = ImageCms.getOpenProfile(BytesIO(profile))
                    if source_profile.profile.xcolor_space.strip() != ("GRAY" if keep_gray else "RGB"):
                        srgb = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB"))
                        color = upright.convert("L") if upright.mode == "LA" else upright
                        upright = ImageCms.profileToProfile(color, source_profile, srgb, outputMode="RGB")
                        profile = srgb.tobytes()
                        mode = "RGB"
                except (ImageCms.PyCMSError, OSError, ValueError):
                    raise ImageError(422, "edit_color", "Renk profili dönüştürülemedi.") from None
            upright = upright.convert(mode)
            if alpha is not None:
                if kind == "JPEG":
                    background = Image.new("RGB", upright.size, "white")
                    background.paste(upright, mask=alpha)
                    upright = background
                else:
                    upright.putalpha(alpha)
            upright.info.clear()
            encoding = {}
            if kind == "JPEG":
                encoding = {"quality": quality or 90, "optimize": True}
            elif kind == "WEBP":
                encoding = {"quality": quality or 90, "lossless": quality is None, "exact": True}
            upright.save(output, kind, icc_profile=profile, **encoding)
    if not reencoded:
        prepare_still(source, output, pixels)
    with open_still(output, pixels) as prepared:
        return {"signature": edit_signature(prepared), "rotated": orientation != 1,
                "reencoded": reencoded or orientation != 1}


def verify(source: Path, output: Path, pixels: int, selective: bool):
    with open_still(source, pixels) as before, open_still(output, pixels) as after:
        if before.format != after.format or before.info.get("icc_profile") != after.info.get("icc_profile"):
            raise verification_failed()
        source_orientation = orientation_of(before)
        output_orientation = orientation_of(after)
        if selective:
            if source_orientation != output_orientation:
                raise verification_failed()
        elif output_orientation != 1:
            raise verification_failed()
        transform = None if selective else ORIENTATIONS.get(source_orientation)
        if transform is None:
            if (before.size, before.mode, before.info.get("transparency")) != (
                after.size, after.mode, after.info.get("transparency")
            ) or pixel_digest(before) != pixel_digest(after):
                raise verification_failed()
        elif before.format != "JPEG":
            with before.transpose(transform) as expected:
                if (expected.size, expected.mode, expected.info.get("transparency")) != (
                    after.size, after.mode, after.info.get("transparency")
                ) or pixel_digest(expected) != pixel_digest(after):
                    raise verification_failed()
        if selective:
            def codestream(path):
                digest = sha256()
                for marker, value in segments(path.read_bytes()):
                    if marker == 0xd9 and value:
                        raise ImageError(422, "location_trailer", "JPEG sonlandırıcısından sonraki veriler nedeniyle konum güvenle temizlenemiyor.")
                    if marker is None or marker < 0xe0:
                        digest.update(bytes([marker or 0]))
                        digest.update(len(value).to_bytes(4, "big"))
                        digest.update(value)
                return digest.digest()
            if codestream(source) != codestream(output):
                raise verification_failed()
        if before.format == "PNG":
            def colors(path):
                return sorted((name, data) for name, data, _ in png_chunks(path.read_bytes())
                              if name in PNG_COLOR or name in (b"PLTE", b"bKGD"))
            if colors(source) != colors(output):
                raise verification_failed()
        return still_info(output, after)


def run(operation: str, root: Path, pixels: int, regions=None):
    source = root / "upload.jpg"
    output = root / "clean.jpg"
    Image.MAX_IMAGE_PIXELS = pixels
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        if operation == "suggest":
            from app.services.suggestions import suggest
            return suggest(source, pixels)
        if operation == "inspect":
            with open_jpeg(source, pixels) as image:
                return {
                    "width": image.width,
                    "height": image.height,
                    "mode": image.mode,
                    "has_icc": bool(image.info.get("icc_profile")),
                }
        if operation.startswith("inspect_v2"):
            with open_still(source, pixels, operation.endswith("_batch")) as image:
                return still_info(source, image)
        if operation == "prepare_v2":
            return prepare_still(source, output, pixels)
        if operation in ("sanitize_all", "sanitize_all_batch"):
            # Inspect, clean and verify in one process: each extra start costs about 0.3 s.
            with open_still(source, pixels, operation.endswith("_batch")) as image:
                before = still_info(source, image)
            rotated = prepare_still(source, output, pixels)
            after = verify(source, output, pixels, False)
            return {"before": before, "after": after, "rotated": rotated}
        if operation == "prepare_edit":
            return prepare_edit(source, output, pixels, regions)
        if operation == "verify_edit":
            with open_still(output, pixels) as image:
                if edit_signature(image) != regions["signature"]:
                    raise verification_failed()
                return still_info(output, image)
        if operation == "redact":
            changes = redact(source, output, pixels, regions)
            with open_still(output, pixels) as image:
                return {**still_info(output, image), **changes}
        if operation in ("verify_all", "verify_location"):
            return verify(source, output, pixels, operation == "verify_location")
        prepare(source, output, pixels)
        return {}


if __name__ == "__main__":
    operation, root, pixels, *options = sys.argv[1:]
    try:
        message = {"data": run(operation, Path(root), int(pixels), json.loads(options[0]) if options else None)}
    except ImageError as error:
        message = {"error": [error.status, error.code, error.message]}
    except Exception:
        # Tracebacks can contain raw photo metadata and file paths.
        message = {"error": [500, "processing_failed", "Fotoğraf işlenemedi."]}
    sys.stdout.buffer.write(json.dumps(message, ensure_ascii=False).encode("utf-8"))
