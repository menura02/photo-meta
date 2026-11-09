import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Settings:
    max_bytes: int = int(os.getenv("MAX_UPLOAD_BYTES", 20 * 1024 * 1024))
    max_pixels: int = int(os.getenv("MAX_IMAGE_PIXELS", 40_000_000))
    timeout: float = float(os.getenv("PROCESS_TIMEOUT_SECONDS", 30))
    concurrent: int = int(os.getenv("MAX_CONCURRENT_JOBS", 2))
    exiftool: str = os.getenv("EXIFTOOL_PATH", "exiftool")
    origins: tuple[str, ...] = tuple(
        origin.strip() for origin in os.getenv(
            "FRONTEND_ORIGINS", "http://127.0.0.1:3000,http://localhost:3000"
        ).split(",") if origin.strip()
    )

    def __post_init__(self):
        if min(self.max_bytes, self.max_pixels, self.timeout, self.concurrent) <= 0:
            raise ValueError("İşlem sınırları pozitif olmalıdır.")
        if "*" in self.origins:
            raise ValueError("Her frontend adresi açıkça belirtilmelidir.")
