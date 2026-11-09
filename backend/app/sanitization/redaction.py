from PIL import Image, ImageDraw

from app.core.errors import ImageError
from app.sanitization.jpeg import ORIENTATIONS
from app.sanitization.still import orientation_of, verification_failed
from app.validation.still import open_still


def redact(source, output, max_pixels, regions):
    with open_still(source, max_pixels, jpeg_only=True) as original:
        if original.mode not in ("RGB", "L"):
            raise ImageError(415, "mask_format", "Piksel kapatma RGB veya gri tonlu JPEG ile kullanılabilir.")
        orientation = orientation_of(original)
        transform = ORIENTATIONS.get(orientation)
        with (original.transpose(transform) if transform is not None else original.copy()) as edited:
            profile = original.info.get("icc_profile")
            edited.info.clear()
            boxes = []
            draw = ImageDraw.Draw(edited)
            for left, top, width, height in regions:
                right, bottom = left + width, top + height
                if right > edited.width or bottom > edited.height:
                    raise ImageError(422, "mask_bounds", "Kapatma alanı görüntü sınırlarının dışında.")
                boxes.append((left, top, right, bottom))
                draw.rectangle((left, top, right - 1, bottom - 1), fill=0 if edited.mode == "L" else (0, 0, 0))
            edited.save(output, format="PNG", icc_profile=profile)
            with open_still(output, max_pixels) as checked:
                if checked.size != edited.size or checked.mode != edited.mode or checked.info.get("icc_profile") != profile:
                    raise verification_failed()
                for box in boxes:
                    with checked.crop(box) as region:
                        if any(low != 0 or high != 0 for low, high in
                               (region.getextrema() if checked.mode == "RGB" else (region.getextrema(),))):
                            raise verification_failed()
    return {"orientation_corrected": transform is not None, "redacted_regions": len(regions)}
