from collections.abc import Iterator
from pathlib import Path

from PIL import Image

from app.core.errors import ImageError
from app.validation.jpeg import open_jpeg


# These operations map EXIF orientation to Pillow's lossless pixel permutations.
ORIENTATIONS = {
    2: Image.Transpose.FLIP_LEFT_RIGHT,
    3: Image.Transpose.ROTATE_180,
    4: Image.Transpose.FLIP_TOP_BOTTOM,
    5: Image.Transpose.TRANSPOSE,
    6: Image.Transpose.ROTATE_270,
    7: Image.Transpose.TRANSVERSE,
    8: Image.Transpose.ROTATE_90,
}


def invalid_segments():
    return ImageError(422, "invalid_jpeg", "JPEG işaretçileri bozuk veya eksik.")


def segments(data: bytes) -> Iterator[tuple[int | None, bytes]]:
    """Separate marker segments from entropy data, including progressive scans."""
    if not data.startswith(b"\xff\xd8"):
        raise invalid_segments()
    cursor = 2
    in_scan = False
    while cursor < len(data):
        if in_scan:
            start = cursor
            while True:
                marker = data.find(b"\xff", cursor)
                if marker < 0:
                    raise invalid_segments()
                cursor = marker + 1
                while cursor < len(data) and data[cursor] == 0xff:
                    cursor += 1
                if cursor == len(data):
                    raise invalid_segments()
                code = data[cursor]
                if code != 0 and not 0xd0 <= code <= 0xd7:
                    yield None, data[start:marker]
                    cursor = marker
                    break
                cursor += 1
            in_scan = False

        if data[cursor] != 0xff:
            raise invalid_segments()
        while cursor < len(data) and data[cursor] == 0xff:
            cursor += 1
        if cursor == len(data):
            raise invalid_segments()
        code = data[cursor]
        cursor += 1
        if code == 0xd9:
            yield code, data[cursor:]
            return
        if code < 0xc0 or 0xd0 <= code <= 0xd8:
            raise invalid_segments()
        length = int.from_bytes(data[cursor:cursor + 2], "big")
        if length < 2 or cursor + length > len(data):
            raise invalid_segments()
        yield code, data[cursor + 2:cursor + length]
        cursor += length
        in_scan = code == 0xda
    raise invalid_segments()


def retained_payload(code: int, payload: bytes) -> bytes | None:
    if code == 0xe2 and payload.startswith(b"ICC_PROFILE\0") and len(payload) > 14:
        return payload
    if code == 0xe0 and payload.startswith(b"JFIF\0") and len(payload) >= 14:
        # Keep JFIF color interpretation and omit density and thumbnail data.
        return b"JFIF\0" + payload[5:7] + b"\x00\x00\x01\x00\x01\x00\x00"
    if code == 0xee and len(payload) == 12 and payload.startswith(b"Adobe"):
        # Keep the Adobe color transform. Normalize application flags.
        return b"Adobe\x00\x64\x00\x00\x00\x00" + payload[-1:]
    return None


def strip_segments(data: bytes) -> bytes:
    output = bytearray(b"\xff\xd8")
    for code, payload in segments(data):
        if code is None:
            output.extend(payload)
            continue
        if code == 0xd9:
            output.extend(b"\xff\xd9")
            break
        if 0xe0 <= code <= 0xef or code == 0xfe:
            payload = retained_payload(code, payload)
            if payload is None:
                continue
        output.extend(bytes((0xff, code)))
        output.extend((len(payload) + 2).to_bytes(2, "big"))
        output.extend(payload)
    return bytes(output)


def prepare(source: Path, output: Path, max_pixels: int) -> tuple[int, int]:
    with open_jpeg(source, max_pixels) as image:
        try:
            orientation = image.getexif().get(274, 1)
        except (SyntaxError, OSError, ValueError, TypeError):
            raise ImageError(422, "invalid_orientation", "EXIF yön bilgisi okunamadı.") from None
        profile = image.info.get("icc_profile")
        size = image.size
        if orientation in ORIENTATIONS:
            with image.transpose(ORIENTATIONS[orientation]) as upright:
                size = upright.size
                upright.info.clear()
                upright.save(output, format="JPEG", quality=95, subsampling=0, icc_profile=profile)
            data = output.read_bytes()
        else:
            data = source.read_bytes()
        output.write_bytes(strip_segments(data))

    with open_jpeg(output, max_pixels) as checked:
        if (checked.size != size or 274 in checked.getexif()
                or checked.info.get("icc_profile") != profile):
            raise ImageError(500, "verification_failed", "Temiz kopyanın doğrulaması başarısız oldu.")
    written = output.read_bytes()
    if strip_segments(written) != written:
        raise ImageError(500, "verification_failed", "Temiz kopyanın doğrulaması başarısız oldu.")
    return size
