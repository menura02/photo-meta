from pathlib import Path

from PIL import Image, UnidentifiedImageError

from app.core.errors import ImageError
from app.validation.jpeg import open_jpeg


PNG = b"\x89PNG\r\n\x1a\n"


def animated():
    return ImageError(415, "animated_image", "Animasyonlu PNG ve WebP dosyaları desteklenmiyor.")


def malformed():
    return ImageError(422, "invalid_image", "PNG veya WebP içeriği bozuk veya eksik.")


def open_still(path: Path, max_pixels: int, jpeg_only: bool = False) -> Image.Image:
    with path.open("rb") as source:
        header = source.read(12)
    if header.startswith(b"\xff\xd8"):
        return open_jpeg(path, max_pixels)
    if jpeg_only:
        raise ImageError(415, "batch_jpeg_only", "Toplu işlem yalnızca JPEG dosyalarını destekler.")
    if header.startswith(PNG):
        kind = "PNG"
    elif header.startswith(b"RIFF") and header[8:] == b"WEBP":
        kind = "WEBP"
    else:
        raise ImageError(415, "unsupported_image", "Yalnızca JPEG, PNG ve WebP desteklenir.")

    try:
        image = Image.open(path, formats=[kind])
        try:
            if image.width * image.height > max_pixels:
                raise ImageError(413, "pixel_limit", "Fotoğraf piksel sınırını aşıyor.")
            if getattr(image, "n_frames", 1) != 1:
                raise animated()
            image.load()
        except Exception:
            image.close()
            raise
        return image
    except Image.DecompressionBombError:
        raise ImageError(413, "pixel_limit", "Fotoğraf piksel sınırını aşıyor.") from None
    except (UnidentifiedImageError, OSError, ValueError, SyntaxError, OverflowError):
        raise malformed() from None
