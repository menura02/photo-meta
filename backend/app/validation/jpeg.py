from pathlib import Path

from PIL import Image, UnidentifiedImageError

from app.core.errors import ImageError


def open_jpeg(path: Path, max_pixels: int) -> Image.Image:
    with path.open("rb") as source:
        if source.read(2) != b"\xff\xd8":
            raise ImageError(415, "unsupported_format", "Yalnızca JPEG fotoğraflar desteklenir.")
    try:
        image = Image.open(path, formats=["JPEG"])
        try:
            if image.width * image.height > max_pixels:
                raise ImageError(413, "pixel_limit", "Fotoğraf piksel sınırını aşıyor.")
            image.load()
        except Exception:
            image.close()
            raise
        return image
    except Image.DecompressionBombError:
        raise ImageError(413, "pixel_limit", "Fotoğraf piksel sınırını aşıyor.") from None
    except (UnidentifiedImageError, OSError, ValueError, SyntaxError, OverflowError):
        raise ImageError(422, "invalid_jpeg", "JPEG içeriği bozuk veya eksik.") from None
