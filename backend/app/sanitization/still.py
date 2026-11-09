from collections.abc import Iterator
from pathlib import Path
from zlib import crc32

from PIL import Image, PngImagePlugin

from app.core.errors import ImageError
from app.sanitization.jpeg import ORIENTATIONS, prepare, segments
from app.validation.still import PNG, animated, malformed, open_still


PNG_COLOR = {b"cHRM", b"gAMA", b"sRGB", b"sBIT", b"cICP", b"mDCV", b"cLLI"}
PNG_KEEP = {b"IHDR", b"PLTE", b"IDAT", b"IEND", b"tRNS", b"iCCP", b"bKGD"} | PNG_COLOR
WEBP_KEEP = {b"VP8X", b"ICCP", b"ALPH", b"VP8 ", b"VP8L"}


def png_chunks(data: bytes) -> Iterator[tuple[bytes, bytes, bytes]]:
    offset = len(PNG)
    while offset + 12 <= len(data):
        size = int.from_bytes(data[offset:offset + 4], "big")
        end = offset + 12 + size
        name = data[offset + 4:offset + 8]
        payload = data[offset + 8:end - 4]
        if end > len(data) or crc32(payload, crc32(name)) != int.from_bytes(data[end - 4:end], "big"):
            raise malformed()
        if name in (b"acTL", b"fcTL", b"fdAT"):
            raise animated()
        if name not in PNG_KEEP and name[:1].isupper():
            raise malformed()
        yield name, payload, data[offset:end]
        if name == b"IEND" and not size:
            return
        offset = end
    raise malformed()


def webp_chunks(data: bytes) -> Iterator[tuple[bytes, bytes, bytes]]:
    limit = int.from_bytes(data[4:8], "little") + 8
    if not 12 <= limit <= len(data):
        raise malformed()
    offset = 12
    while offset + 8 <= limit:
        name = data[offset:offset + 4]
        size = int.from_bytes(data[offset + 4:offset + 8], "little")
        end = offset + 8 + size
        if end + size % 2 > limit:
            raise malformed()
        payload = data[offset + 8:end]
        if name in (b"ANIM", b"ANMF") or (name == b"VP8X" and payload and payload[0] & 2):
            raise animated()
        if name == b"VP8X" and size != 10:
            raise malformed()
        yield name, payload, data[offset:end]
        offset = end + size % 2
    if offset != limit:
        raise malformed()


def chunk_metadata(data: bytes, kind: str) -> list[str]:
    present = set()
    if kind == "PNG":
        for name, payload, _ in png_chunks(data):
            if name == b"eXIf":
                present.add("exif")
            if name == b"iCCP":
                present.add("icc")
            if name in (b"tEXt", b"zTXt", b"iTXt"):
                keyword = payload.split(b"\0", 1)[0].lower()
                if b"xmp" in keyword:
                    present.add("xmp")
                elif b"iptc" in keyword:
                    present.add("iptc")
                elif b"exif" in keyword:
                    present.add("exif")
                else:
                    present.add("comments")
    elif kind == "WEBP":
        classes = {b"EXIF": "exif", b"XMP ": "xmp", b"ICCP": "icc"}
        for name, _, _ in webp_chunks(data):
            if name in classes:
                present.add(classes[name])
    else:
        for marker, payload in segments(data):
            if marker == 0xe1:
                if payload.startswith(b"Exif\0\0"):
                    present.add("exif")
                elif payload.startswith(b"http://ns.adobe.com/x"):
                    present.add("xmp")
            elif marker == 0xe0 and (payload.startswith(b"JFXX\0") or
                                    payload.startswith(b"JFIF\0") and any(payload[12:14])):
                present.add("thumbnails")
            elif marker == 0xe2 and payload.startswith(b"ICC_PROFILE\0"):
                present.add("icc")
            elif marker == 0xfe:
                present.add("comments")
    return sorted(present)


def strip_container(data: bytes, kind: str) -> bytes:
    if kind == "PNG":
        result = bytearray(PNG)
        for name, _, raw in png_chunks(data):
            if name in PNG_KEEP:
                result.extend(raw)
        return bytes(result)
    body = bytearray(b"WEBP")
    for name, payload, raw in webp_chunks(data):
        if name in WEBP_KEEP:
            if name == b"VP8X":
                raw = raw[:8] + bytes([payload[0] & ~0x0c]) + payload[1:]
            body.extend(raw)
            if len(payload) % 2:
                body.append(0)
    return b"RIFF" + len(body).to_bytes(4, "little") + body


def verification_failed():
    return ImageError(500, "verification_failed", "Temiz kopyanın doğrulaması başarısız oldu.")


def orientation_of(image: Image.Image):
    try:
        value = image.getexif().get(274, 1)
        if not isinstance(value, int) or not 1 <= value <= 8:
            raise ValueError
        return value
    except (SyntaxError, OSError, ValueError, TypeError):
        raise ImageError(422, "invalid_orientation", "EXIF yön bilgisi okunamadı.") from None


def prepare_still(source: Path, output: Path, max_pixels: int) -> bool:
    with open_still(source, max_pixels) as image:
        kind = image.format
        orientation = orientation_of(image)
        rotate = orientation in ORIENTATIONS
        if kind != "JPEG":
            data = source.read_bytes()
            if rotate:
                if kind == "PNG" and data[24] == 16:
                    raise ImageError(422, "unsupported_orientation", "16 bit PNG yön dönüşümü güvenle uygulanamıyor.")
                profile = image.info.get("icc_profile")
                options = {"icc_profile": profile}
                if kind == "PNG":
                    info = PngImagePlugin.PngInfo()
                    for name, value, _ in png_chunks(data):
                        if name in PNG_COLOR or name == b"bKGD":
                            info.add(name, value)
                    options["pnginfo"] = info
                    if "transparency" in image.info:
                        options["transparency"] = image.info["transparency"]
                else:
                    options.update(lossless=True, exact=True)
                with image.transpose(ORIENTATIONS[orientation]) as upright:
                    upright.info.clear()
                    upright.save(output, format=kind, **options)
                data = output.read_bytes()
            output.write_bytes(strip_container(data, kind))
            return rotate
    prepare(source, output, max_pixels)
    return rotate
