"""Generate synthetic JPEGs with fictional camera, dates and test coordinates."""
import shutil
import subprocess
from pathlib import Path

from PIL import Image, ImageCms, ImageDraw


def generate(root: Path, executable: str):
    root.mkdir(parents=True, exist_ok=True)
    with Image.new("RGB", (320, 208), "#d1dbba") as picture:
        draw = ImageDraw.Draw(picture)
        draw.ellipse((227, 27, 269, 69), fill="#f1be69")
        draw.polygon([(0, 128), (73, 72), (127, 105), (202, 53), (320, 141), (320, 207), (0, 207)], fill="#678575")
        draw.polygon([(0, 157), (89, 126), (160, 164), (246, 118), (320, 153), (320, 207), (0, 207)], fill="#33584f")
        draw.polygon([(0, 186), (95, 162), (193, 191), (320, 173), (320, 207), (0, 207)], fill="#d8ab65")
        picture.save(root / "plain.jpg", quality=96, progressive=True)
        profile = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
        picture.save(root / "tagged.jpg", quality=96, icc_profile=profile)
        thumbnail = picture.resize((64, 42))
        thumbnail.save(root / "thumb.jpg", quality=90)
        thumbnail.close()

    tags = [
            "-overwrite_original", "-charset", "UTF8",
            "-EXIF:Make=Ornek Kamera", "-EXIF:Model=Model 42",
            "-ExifIFD:SerialNumber=TEST-SERIAL-1", "-EXIF:Copyright=Example rights",
            "-EXIF:Software=Sentetik Duzenleyici", "-EXIF:DateTimeOriginal=2024:05:18 14:25:11",
            "-EXIF:ExifImageWidth=320", "-EXIF:ExifImageHeight=208",
            "-EXIF:Orientation#=1", "-EXIF:GPSLatitude=33.5", "-EXIF:GPSLatitudeRef=S",
            "-EXIF:GPSLongitude=71.25", "-EXIF:GPSLongitudeRef=W",
            "-EXIF:GPSAltitude=31", "-EXIF:GPSAltitudeRef#=0",
            "-XMP-dc:Creator=Sentetik Yazar", "-XMP-dc:Title=Örnek görsel",
            "-IPTC:Caption-Abstract=Sentetik aciklama",
            "-Comment=Sentetik yorum", "-ThumbnailImage<=thumb.jpg", "tagged.jpg",
    ]
    try:
        subprocess.run([executable, "-config", "", "-@", "-"], cwd=root, check=True,
                       input=("\n".join(tags) + "\n").encode("utf-8"), capture_output=True, timeout=15)
    finally:
        (root / "thumb.jpg").unlink(missing_ok=True)


if __name__ == "__main__":
    import os
    import sys

    tool = shutil.which(os.getenv("EXIFTOOL_PATH", "exiftool"))
    if not tool:
        raise SystemExit("EXIFTOOL_PATH ile ExifTool konumunu belirtin.")
    generate(Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).parent, tool)
