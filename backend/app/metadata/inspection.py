from math import isfinite

from app.metadata.exiftool import embedded_tags
from app.metadata.location import is_location
from app.metadata.receipt import inventory
from app.schemas.images import Coordinates, Field, Group, Inspection


def summarize(image, size: int, tags: dict) -> Inspection:
    used = set()

    def field(key, label, explanation, *sources):
        raw = {source: tags[source] for source in sources if source in tags}
        used.update(raw)
        return Field(key=key, label=label, explanation=explanation,
                     value=next(iter(raw.values()), None), raw=raw)

    def technical(key, label, value, explanation):
        return Field(key=key, label=label, explanation=explanation, value=value,
                     raw={key: value})

    def date(key, label, tag, offset, *fallbacks):
        item = field(key, label, "Dosyaya kaydedilmiş tarih ve saat.", tag, *fallbacks)
        if tag in item.raw and offset in tags:
            item.raw[offset] = tags[offset]
            used.add(offset)
            item.value = f"{item.value} {tags[offset]}"
        elif isinstance(item.value, str) and not (
            item.value.endswith(("Z", "z")) or "+" in item.value[10:] or "-" in item.value[10:]
        ):
            item.explanation += " Saat dilimi belirtilmemiş."
        return item

    def coordinate(key, label, ref, positive, negative, limit):
        item = field(key, label, "Dosyaya kaydedilmiş ondalık derece.",
                     f"GPS:{key}", f"XMP-exif:{key}", f"Composite:{key}")
        if ref in tags:
            item.raw[ref] = tags[ref]
            used.add(ref)
        try:
            number = float(item.value)
            if f"GPS:{key}" in item.raw:
                direction = str(tags.get(ref, "")).upper()
                if direction not in (positive, negative):
                    raise ValueError
                number = abs(number) * (-1 if direction == negative else 1)
            if not isfinite(number) or abs(number) > limit:
                raise ValueError
            item.value = number
        except (TypeError, ValueError):
            item.value = None
        return item

    latitude = coordinate("GPSLatitude", "Enlem", "GPS:GPSLatitudeRef", "N", "S", 90)
    longitude = coordinate("GPSLongitude", "Boylam", "GPS:GPSLongitudeRef", "E", "W", 180)
    altitude = field("altitude", "Yükseklik", "Deniz seviyesine göre metre cinsinden yükseklik.",
                     "Composite:GPSAltitude", "GPS:GPSAltitude", "XMP-exif:GPSAltitude")

    groups = [
        Group(id="image", label="Görüntü", fields=[
            technical("format", "Biçim", image.get("format", "JPEG"), "Dosya içeriğinden doğrulanan görüntü biçimi."),
            technical("width", "Genişlik", image["width"], "Dosyadaki piksel genişliği."),
            technical("height", "Yükseklik", image["height"], "Dosyadaki piksel yüksekliği."),
            technical("mode", "Renk modu", image["mode"], "Görüntü açıldığında kullanılan renk kanalları."),
            technical("icc", "ICC profili", "Var" if image["has_icc"] else "Yok",
                      "Renk görünümünü korumak için varsa temiz kopyaya aktarılır."),
            field("orientation", "Yön", "EXIF görüntü yönü kodu. Önizleme bu yönü uygulayabilir.", "IFD0:Orientation"),
        ]),
        Group(id="device", label="Cihaz ve yazılım", fields=[
            field("make", "Üretici", "Dosyada bildirilen cihaz üreticisi.", "IFD0:Make", "XMP-tiff:Make"),
            field("model", "Model", "Dosyada bildirilen cihaz modeli.", "IFD0:Model", "XMP-tiff:Model"),
            field("lens", "Lens", "Dosyada bildirilen lens modeli.", "ExifIFD:LensModel", "XMP-exifEX:LensModel", "Composite:LensID"),
            field("software", "Yazılım", "Dosyayı oluşturan veya düzenleyen yazılım olarak kaydedilen değer.", "IFD0:Software", "XMP-xmp:CreatorTool"),
        ]),
        Group(id="dates", label="Tarihler", fields=[
            date("taken", "Çekim", "ExifIFD:DateTimeOriginal", "ExifIFD:OffsetTimeOriginal", "XMP-exif:DateTimeOriginal"),
            date("created", "Sayısallaştırma", "ExifIFD:CreateDate", "ExifIFD:OffsetTimeDigitized", "XMP-xmp:CreateDate", "IPTC:DigitalCreationDate"),
            date("modified", "Değişiklik", "IFD0:ModifyDate", "ExifIFD:OffsetTime", "XMP-xmp:ModifyDate"),
        ]),
        Group(id="location", label="Konum", fields=[latitude, longitude, altitude]),
    ]
    embedded = embedded_tags(tags)
    return Inspection(
        metadata_status="present" if embedded or image["has_icc"] else "absent",
        size_bytes=size,
        inventory=sorted(inventory(image, tags)) if "metadata" in image else None,
        location_fields=sorted(key for key in tags if is_location(key)),
        metadata_read_partial=any(key.endswith(":Warning") for key in tags),
        groups=groups,
        coordinates=Coordinates(latitude=latitude.value, longitude=longitude.value)
        if latitude.value is not None and longitude.value is not None else None,
        other_metadata=[
            Field(key=key, label=key, explanation="Dosyadan okunan ek teknik alan.",
                  value=value, raw={key: value})
            for key, value in sorted(embedded.items()) if key not in used
        ],
    )
