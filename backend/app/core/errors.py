"""Error details for API responses, localized from the Accept-Language header."""

DEFAULT_LANGUAGE = "tr"

# Errors carry their Turkish text where they are raised. English comes from this table.
ENGLISH = {
    "invalid_upload": "Send one file in the form's file field.",
    "upload_limit": "The file exceeds the upload size limit.",
    "unsupported_format": "Only JPEG photos are supported.",
    "unsupported_image": "Only JPEG, PNG, and WebP are supported.",
    "batch_jpeg_only": "Batch processing supports JPEG files only.",
    "pixel_limit": "The photo exceeds the pixel limit.",
    "invalid_jpeg": "The JPEG is damaged or incomplete.",
    "invalid_image": "The PNG or WebP image is damaged or incomplete.",
    "animated_image": "Animated PNG and WebP images are unsupported.",
    "invalid_orientation": "The EXIF orientation could not be read.",
    "unsupported_orientation": "The orientation of this 16-bit PNG cannot be safely corrected.",
    "metadata_read_failed": "Could not read the metadata.",
    "exiftool_unavailable": "ExifTool is unavailable. Check its installation and the EXIFTOOL_PATH setting.",
    "processing_failed": "Could not process the photo.",
    "verification_failed": "The clean copy could not be verified.",
    "busy": "The service is busy. Try again in a moment.",
    "disconnected": "The upload connection was interrupted.",
    "timeout": "The upload or processing time limit was exceeded.",
    "report_limit": "The metadata comparison report exceeds the size limit.",
    "mask_bounds": "The redaction area is outside the image bounds.",
    "mask_format": "Pixel redaction works with RGB or greyscale JPEG files.",
    "location_jpeg_only": "Location removal is available for JPEG files only.",
    "location_write_failed": "The location tags could not be safely edited.",
    "location_trailer": "Location cannot be safely removed because data follows the JPEG end marker.",
    "invalid_edit": "Check the edit values.",
    "edit_no_gps": "Valid GPS coordinates are required to approximate the location.",
    "edit_color": "The colour profile could not be converted.",
    "suggestions_unavailable": "The local detection model was not found.",
    "invalid_hash": "The verification code must be a 64-character hexadecimal SHA-256 value.",
}


class ImageError(Exception):
    def __init__(self, status: int, code: str, message: str):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


def negotiated_language(header: str | None) -> str:
    """Pick the best supported language from an Accept-Language header."""
    best = (0.0, DEFAULT_LANGUAGE)
    for position, part in enumerate((header or "").split(",")):
        tag, _, parameters = part.partition(";")
        tag = tag.strip().lower().split("-")[0]
        if tag not in ("tr", "en"):
            continue
        quality = 1.0
        for parameter in parameters.split(";"):
            name, _, value = parameter.partition("=")
            if name.strip().lower() == "q":
                try:
                    quality = float(value)
                except ValueError:
                    quality = 0.0
        if quality > best[0]:
            best = (quality, tag)
    return best[1]


def localized_message(error: ImageError, language: str) -> str:
    if language == DEFAULT_LANGUAGE:
        return error.message
    return ENGLISH.get(error.code, ENGLISH["processing_failed"])
