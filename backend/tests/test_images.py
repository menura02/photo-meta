import hashlib
import importlib.util
import json
import os
import shutil
from dataclasses import replace
from io import BytesIO
from pathlib import Path

import pytest
import anyio
from fastapi.testclient import TestClient
from starlette.requests import ClientDisconnect
from PIL import Image, ImageChops, ImageCms, ImageStat, PngImagePlugin
from PIL import ImageDraw, ImageFont

from app.core.errors import ENGLISH, negotiated_language
from app.core.settings import Settings
from app.core.processes import run_process
from app.main import create_app
from app.metadata.exiftool import read_tags

SPEC = importlib.util.spec_from_file_location("fixtures", Path(__file__).parent / "fixtures" / "generate.py")
fixtures = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(fixtures)

INSPECT = "/api/v1/images/inspect"
SANITIZE = "/api/v1/images/sanitize"
INSPECT_V2 = "/api/v2/images/inspect"
SANITIZE_V2 = "/api/v2/images/sanitize"
VERIFY = "/api/v2/images/verify"


@pytest.fixture(scope="session")
def executable():
    tool = shutil.which(os.getenv("EXIFTOOL_PATH", "exiftool"))
    if not tool:
        pytest.fail("Gerçek entegrasyon testleri için EXIFTOOL_PATH gerekli.")
    return str(Path(tool).resolve())


@pytest.fixture(scope="session")
def photos(tmp_path_factory, executable):
    root = tmp_path_factory.mktemp("photos")
    fixtures.generate(root, executable)
    return root


@pytest.fixture
def settings(executable):
    return replace(Settings(), exiftool=executable)


@pytest.fixture
def client(settings, tmp_path, monkeypatch):
    monkeypatch.setattr("tempfile.tempdir", str(tmp_path))
    with TestClient(create_app(settings)) as api:
        yield api
    assert not list(tmp_path.iterdir())


def upload(client, route, data, name="ornek.jpg", mime="image/jpeg", headers=None):
    return client.post(route, files={"file": (name, data, mime)}, headers=headers)


def fields(result, group):
    return {field["key"]: field for section in result["groups"] if section["id"] == group for field in section["fields"]}


def test_inspect_known_metadata(client, photos):
    response = upload(client, INSPECT, (photos / "tagged.jpg").read_bytes())
    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == "no-store, private"
    result = response.json()
    assert result["metadata_status"] == "present"
    assert result["coordinates"] == {"latitude": -33.5, "longitude": -71.25}
    assert fields(result, "device")["model"]["value"] == "Model 42"
    assert fields(result, "device")["make"]["value"] == "Ornek Kamera"
    assert any(field["value"] == "Örnek görsel" for field in result["other_metadata"])
    taken = fields(result, "dates")["taken"]
    assert taken["value"] == "2024:05:18 14:25:11"
    assert "Saat dilimi belirtilmemiş" in taken["explanation"]


def test_plain_and_misleading_labels(client, photos):
    response = upload(client, INSPECT, (photos / "plain.jpg").read_bytes(), "yanlis.png", "image/png")
    assert response.status_code == 200, response.text
    assert response.json()["metadata_status"] == "absent"
    assert fields(response.json(), "device")["model"]["value"] is None


@pytest.mark.parametrize("policy", ["portfolio", "archive"])
def test_profile_retains_only_allowed_metadata(client, photos, executable, tmp_path, policy):
    source = (photos / "tagged.jpg").read_bytes()
    original_tags = anyio.run(read_tags, photos / "tagged.jpg", executable)
    serial_keys = {key for key, value in original_tags.items() if value == "TEST-SERIAL-1"}
    assert serial_keys
    response = upload(client, f"{SANITIZE_V2}?policy={policy}&batch=true", source)
    assert response.status_code == 200, response.text
    output = tmp_path / "profile.jpg"
    try:
        output.write_bytes(response.content)
        tags = anyio.run(read_tags, output, executable)
    finally:
        output.unlink(missing_ok=True)
    assert tags["XMP-dc:Creator"] == "Sentetik Yazar"
    assert tags["IFD0:Copyright"] == "Example rights"
    assert serial_keys.isdisjoint(tags)
    assert ("IFD0:Model" in tags) == (policy == "archive")
    assert ("ExifIFD:DateTimeOriginal" in tags) == (policy == "archive")
    assert not any(key.startswith("GPS:") for key in tags)
    assert "XMP-dc:Title" not in tags
    assert "File:Comment" not in tags
    with Image.open(BytesIO(source)) as original, Image.open(BytesIO(response.content)) as cleaned:
        assert original.tobytes() == cleaned.tobytes()
        assert original.info["icc_profile"] == cleaned.info["icc_profile"]


def test_local_suggestions_use_upright_coordinates(client):
    image = Image.new("RGB", (480, 240), "white")
    ImageDraw.Draw(image).text((65, 90), "PRIVATE ADDRESS 123", fill="black",
                               font=ImageFont.load_default(size=32))
    rotated = image.transpose(Image.Transpose.ROTATE_90)
    exif = rotated.getexif()
    exif[274] = 6
    stream = BytesIO()
    rotated.save(stream, "JPEG", exif=exif)
    response = upload(client, "/api/v2/images/suggestions", stream.getvalue())
    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == "no-store, private"
    result = response.json()
    assert (result["width"], result["height"]) == image.size
    text_boxes = [candidate["box"] for candidate in result["candidates"] if candidate["kind"] == "text"]
    assert any(x <= 100 and y <= 110 and x + width >= 150 and y + height >= 107
               for x, y, width, height in text_boxes), text_boxes


@pytest.mark.parametrize(("data", "expected"), [(b"GIF89a", 415), (b"\xff\xd8broken", 422)])
def test_invalid_image(client, data, expected):
    response = upload(client, INSPECT, data)
    assert response.status_code == expected
    assert response.json()["error"]["message"]


@pytest.mark.parametrize(("header", "language"), [
    (None, "tr"),
    ("", "tr"),
    ("tr-TR,tr;q=0.9", "tr"),
    ("en-US,en;q=0.9", "en"),
    ("fr-FR,de;q=0.8", "tr"),
    ("en;q=0.4,tr;q=0.8", "tr"),
    ("tr,en;q=0.9", "tr"),
    ("en-GB,tr;q=0.5", "en"),
    ("tr;q=0, en", "en"),
    ("en;q=broken", "tr"),
])
def test_language_negotiation(header, language):
    assert negotiated_language(header) == language


@pytest.mark.parametrize(("header", "language"), [("tr-TR,tr;q=0.9", "tr"), ("en-GB,en;q=0.9", "en")])
def test_error_messages_follow_accept_language(client, settings, photos, language, header):
    picture = (photos / "plain.jpg").read_bytes()
    cases = [
        ("invalid_upload", "Formda file alanıyla tek bir JPEG dosyası gönderin.",
         lambda api: api.post(INSPECT, headers={"Accept-Language": header})),
        ("unsupported_format", "Yalnızca JPEG fotoğraflar desteklenir.",
         lambda api: upload(api, INSPECT, b"GIF89a", headers={"Accept-Language": header})),
        ("unsupported_image", "Yalnızca JPEG, PNG ve WebP desteklenir.",
         lambda api: upload(api, INSPECT_V2, b"GIF89a", headers={"Accept-Language": header})),
        ("invalid_jpeg", "JPEG içeriği bozuk veya eksik.",
         lambda api: upload(api, INSPECT, b"\xff\xd8broken", headers={"Accept-Language": header})),
    ]
    for code, turkish, request in cases:
        response = request(client)
        assert response.status_code in (400, 415, 422), response.text
        assert response.headers["content-language"] == language
        error = response.json()["error"]
        assert error["code"] == code
        assert error["message"] == (ENGLISH[code] if language == "en" else turkish)

    with TestClient(create_app(replace(settings, max_bytes=len(picture) - 1))) as api:
        limited = upload(api, INSPECT, picture, headers={"Accept-Language": header})
    assert limited.json()["error"]["code"] == "upload_limit"
    assert limited.headers["content-language"] == language
    assert limited.json()["error"]["message"] == (ENGLISH["upload_limit"] if language == "en" else
                                                   "Dosya yükleme boyutu sınırını aşıyor.")


def test_turkish_and_english_messages_differ(client):
    turkish = upload(client, INSPECT_V2, b"GIF89a", headers={"Accept-Language": "tr"}).json()["error"]
    english = upload(client, INSPECT_V2, b"GIF89a", headers={"Accept-Language": "en"}).json()["error"]
    assert turkish["code"] == english["code"] == "unsupported_image"
    assert turkish["message"] != english["message"]
    assert turkish["message"] == "Yalnızca JPEG, PNG ve WebP desteklenir."
    assert english["message"] == ENGLISH["unsupported_image"]
    unknown = upload(client, INSPECT_V2, b"GIF89a", headers={"Accept-Language": "de-DE"}).json()["error"]
    assert unknown == turkish


def test_limits(settings, photos):
    picture = (photos / "plain.jpg").read_bytes()
    with TestClient(create_app(replace(settings, max_bytes=len(picture) - 1))) as api:
        assert upload(api, INSPECT, picture).json()["error"]["code"] == "upload_limit"
    with TestClient(create_app(replace(settings, max_pixels=100))) as api:
        assert upload(api, INSPECT, picture).json()["error"]["code"] == "pixel_limit"


def test_missing_exiftool(settings, photos):
    with TestClient(create_app(replace(settings, exiftool="missing-exiftool-test"))) as api:
        response = upload(api, INSPECT, (photos / "plain.jpg").read_bytes())
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "exiftool_unavailable"


def test_removes_embedded_metadata_and_preserves_icc(client, photos, executable, tmp_path_factory):
    original = photos / "tagged.jpg"
    tags = anyio.run(read_tags, original, executable)
    assert any(key.startswith("XMP-") for key in tags)
    assert "IPTC:Caption-Abstract" in tags
    assert "File:Comment" in tags
    assert "IFD1:ThumbnailImage" in tags

    response = upload(client, SANITIZE, original.read_bytes() + b"TRAILING PERSONAL DATA")
    assert response.status_code == 200, response.text if response.status_code != 200 else ""
    assert response.headers["content-type"] == "image/jpeg"
    assert "temiz-fotograf.jpg" in response.headers["content-disposition"]
    assert b"TRAILING PERSONAL DATA" not in response.content
    output = tmp_path_factory.mktemp("clean") / "output.jpg"
    output.write_bytes(response.content)
    reread = anyio.run(read_tags, output, executable)
    assert not any(key.startswith(("IFD", "ExifIFD:", "GPS:", "IPTC:", "XMP-")) for key in reread)
    assert "File:Comment" not in reread
    with Image.open(original) as before, Image.open(output) as after:
        assert after.info["icc_profile"] == before.info["icc_profile"]
        assert ImageChops.difference(before, after).getbbox() is None


# Explicit operations keep the test independent of the production orientation table.
EXPECTED = [None, Image.Transpose.FLIP_LEFT_RIGHT, Image.Transpose.ROTATE_180,
            Image.Transpose.FLIP_TOP_BOTTOM, Image.Transpose.TRANSPOSE,
            Image.Transpose.ROTATE_270, Image.Transpose.TRANSVERSE, Image.Transpose.ROTATE_90]


@pytest.mark.parametrize("orientation", range(1, 9))
def test_orientations(client, photos, orientation):
    with Image.open(photos / "plain.jpg") as before:
        exif = Image.Exif()
        exif[274] = orientation
        stream = BytesIO()
        before.save(stream, "JPEG", quality=96, exif=exif)
    response = upload(client, SANITIZE, stream.getvalue())
    assert response.status_code == 200, response.text if response.status_code != 200 else ""
    with Image.open(stream) as before, Image.open(BytesIO(response.content)) as after:
        expected = before if orientation == 1 else before.transpose(EXPECTED[orientation - 1])
        assert after.size == expected.size
        assert 274 not in after.getexif()
        difference = ImageStat.Stat(ImageChops.difference(expected, after))
        assert max(difference.mean) < 3


def test_no_reencoding_for_progressive(client, photos):
    data = (photos / "plain.jpg").read_bytes()
    response = upload(client, SANITIZE, data)
    assert response.status_code == 200
    assert response.content == data


def test_rejects_missing_file_and_other_origins(client):
    assert client.post(INSPECT, data={"file": "foo"}).status_code == 400
    origin = {"Origin": "https://other.invalid", "Access-Control-Request-Method": "POST"}
    assert client.options(INSPECT, headers=origin).status_code == 400
    origin["Origin"] = "http://127.0.0.1:3000"
    assert client.options(INSPECT, headers=origin).headers["access-control-allow-origin"] == origin["Origin"]


def test_timeout_releases_workspace(settings, tmp_path, monkeypatch, photos):
    monkeypatch.setattr("tempfile.tempdir", str(tmp_path))
    with TestClient(create_app(replace(settings, timeout=0.001))) as api:
        response = upload(api, INSPECT, (photos / "plain.jpg").read_bytes())
        assert response.status_code == 504
    assert not list(tmp_path.iterdir())


def test_disconnect_cancels_job_and_releases_workspace(settings, tmp_path, monkeypatch, photos):
    monkeypatch.setattr("tempfile.tempdir", str(tmp_path))
    app = create_app(replace(settings, concurrent=1))
    data = (photos / "plain.jpg").read_bytes()
    body = (b'--jpeg\r\nContent-Disposition: form-data; name="file"; filename="photo.jpg"\r\n'
            b'Content-Type: image/jpeg\r\n\r\n' + data + b'\r\n--jpeg--\r\n')

    async def exercise():
        started = anyio.Event()
        sent = []
        received_body = False

        async def job(operation, root, settings):
            assert (root / "upload.jpg").is_file()
            started.set()
            await anyio.sleep_forever()

        async def receive():
            nonlocal received_body
            if not received_body:
                received_body = True
                return {"type": "http.request", "body": body, "more_body": False}
            await started.wait()
            return {"type": "http.disconnect"}

        async def send(message):
            sent.append(message)

        monkeypatch.setattr("app.api.images.run_job", job)
        scope = {"type": "http", "method": "POST", "path": INSPECT, "query_string": b"",
                 "headers": [(b"content-type", b"multipart/form-data; boundary=jpeg")]}
        async with app.router.lifespan_context(app):
            await app(scope, receive, send)
            assert app.state.limiter.borrowed_tokens == 0
        assert sent[0]["status"] == 400
        assert b"disconnected" in sent[1]["body"]

    anyio.run(exercise)
    assert not list(tmp_path.iterdir())


def test_failed_output_verification_never_serves_jpeg(client, photos, monkeypatch):
    async def residual_metadata(path, executable):
        return {"IFD0:Make": "Sentetik"}

    monkeypatch.setattr("app.services.jobs.read_tags", residual_metadata)
    response = upload(client, SANITIZE, (photos / "plain.jpg").read_bytes())
    assert response.status_code == 500
    assert response.json()["error"]["code"] == "verification_failed"


def test_report_transfer_disconnect_releases_workspace(settings, photos, tmp_path, monkeypatch):
    monkeypatch.setattr("tempfile.tempdir", str(tmp_path))
    app = create_app(settings)
    body = (b'--jpeg\r\nContent-Disposition: form-data; name="file"; filename="photo.jpg"\r\n\r\n'
            + (photos / "plain.jpg").read_bytes() + b'\r\n--jpeg--\r\n')

    async def exercise():
        received = False
        chunks = 0

        async def receive():
            nonlocal received
            if received:
                await anyio.sleep_forever()
            received = True
            return {"type": "http.request", "body": body, "more_body": False}

        async def send(message):
            nonlocal chunks
            if message["type"] == "http.response.body":
                chunks += 1
                if chunks == 3:
                    assert message["body"].startswith(b"\xff\xd8")
                    raise OSError("simulated disconnect")

        scope = {"type": "http", "asgi": {"spec_version": "2.4"}, "method": "POST",
                 "path": SANITIZE_V2, "query_string": b"report=true",
                 "headers": [(b"content-type", b"multipart/form-data; boundary=jpeg")]}
        async with app.router.lifespan_context(app):
            with pytest.raises(ClientDisconnect):
                await app(scope, receive, send)
            assert app.state.limiter.borrowed_tokens == 0
        assert chunks == 3

    anyio.run(exercise)
    assert not list(tmp_path.iterdir())


def test_v2_receipt_and_location_only(client, photos, executable, tmp_path_factory):
    folder = tmp_path_factory.mktemp("selective")
    source = folder / "source.jpg"
    source.write_bytes((photos / "tagged.jpg").read_bytes())
    _, status = anyio.run(run_process, [executable, "-config", "", "-overwrite_original",
        "-IPTC:City=Example City", "-XMP-photoshop:Country=Example Country",
        "-XMP-iptcExt:LocationShownCity=Shown City", "-EXIF:Orientation#=6",
        str(source.name)], folder)
    assert status == 0
    before = anyio.run(read_tags, source, executable)
    assert before["IPTC:City"] == "Example City"
    assert before["XMP-photoshop:Country"] == "Example Country"
    assert before["XMP-iptcExt:LocationShownCity"] == "Shown City"

    selective = upload(client, SANITIZE_V2 + "?policy=location", source.read_bytes())
    assert selective.status_code == 200, selective.text
    receipt = json.loads(selective.headers["X-Kontak-Receipt"])
    assert receipt["before"]["size_bytes"] == source.stat().st_size
    assert receipt["after"]["size_bytes"] == len(selective.content)
    assert selective.headers["cache-control"] == "no-store, private"
    assert receipt["categories"] == dict(exif="preserved", xmp="preserved", iptc="preserved",
        gps="removed", location="removed", comments="preserved", thumbnails="preserved", icc="preserved")
    assert not receipt["reencoded"] and not receipt["orientation_corrected"]
    output = folder / "output.jpg"
    output.write_bytes(selective.content)
    after = anyio.run(read_tags, output, executable)
    assert not any(key.startswith("GPS:") for key in after)
    assert {"IPTC:City", "XMP-photoshop:Country", "XMP-iptcExt:LocationShownCity"}.isdisjoint(after)
    for key in ("IPTC:Caption-Abstract", "XMP-dc:Title", "IFD0:Make", "IFD0:Orientation", "File:Comment"):
        assert after[key] == before[key]

    broad = upload(client, SANITIZE_V2, source.read_bytes())
    assert broad.status_code == 200, broad.text
    receipt = json.loads(broad.headers["X-Kontak-Receipt"])
    assert receipt["categories"]["thumbnails"] == "removed"
    assert receipt["categories"]["icc"] == "preserved"
    assert receipt["orientation_corrected"] and receipt["reencoded"]
    with Image.open(BytesIO(broad.content)) as checked:
        assert checked.size == (receipt["after"]["width"], receipt["after"]["height"])


def test_receipt_digest_and_verify_endpoint(client, photos):
    source = (photos / "tagged.jpg").read_bytes()
    response = upload(client, SANITIZE_V2, source)
    assert response.status_code == 200, response.text
    receipt = json.loads(response.headers["X-Kontak-Receipt"])
    digest = hashlib.sha256(response.content).hexdigest()
    assert receipt["after"]["sha256"] == digest
    assert receipt["before"]["sha256"] == hashlib.sha256(source).hexdigest()

    verified = upload(client, VERIFY + f"?sha256={digest.upper()}", response.content)
    assert verified.status_code == 200, verified.text
    assert verified.json() == {"verified": True, "sha256": digest, "size_bytes": len(response.content)}
    assert verified.headers["cache-control"] == "no-store, private"

    changed = response.content[:-1] + bytes([response.content[-1] ^ 1])
    mismatch = upload(client, VERIFY + f"?sha256={digest}", changed)
    assert mismatch.status_code == 200
    assert mismatch.json()["verified"] is False
    assert mismatch.json()["sha256"] == hashlib.sha256(changed).hexdigest()

    invalid = upload(client, VERIFY + "?sha256=abc", response.content,
                     headers={"Accept-Language": "en"})
    assert invalid.status_code == 422
    assert invalid.json()["error"] == {"code": "invalid_hash", "message": ENGLISH["invalid_hash"]}
    assert invalid.headers["content-language"] == "en"


def make_still(kind, *, animated=False, rotated=False):
    profile = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
    exif = Image.Exif()
    exif[271] = "Example camera"
    if rotated:
        exif[274] = 6
    info = PngImagePlugin.PngInfo()
    comment = '<img src=x onerror="alert(1)">'
    info.add_text("Comment", comment)
    info.add(b"gAMA", (45455).to_bytes(4, "big"))
    xmp = ('<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">'
           '<rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/" dc:creator="Example author"/>'
           '</rdf:RDF></x:xmpmeta>')
    info.add_itxt("XML:com.adobe.xmp", xmp)
    options = {"pnginfo": info} if kind == "PNG" else {"lossless": True, "exact": True, "xmp": xmp.encode()}
    output = BytesIO()
    with Image.new("RGBA", (9, 6), (11, 22, 33, 0)) as image:
        image.putpixel((2, 4), (40, 60, 80, 127))
        with Image.new("RGBA", image.size, (1, 2, 3, 255)) as second:
            image.save(output, kind, icc_profile=profile, exif=exif, **options,
                       save_all=animated, append_images=[second] if animated else [])
    return output.getvalue()


@pytest.mark.parametrize("kind", ["JPEG", "PNG", "WEBP"])
def test_edit_writes_requested_fields_and_rounded_gps(client, photos, kind):
    response = client.post("/api/v2/images/edit", files={
        "file": ("source.jpg", (photos / "tagged.jpg").read_bytes(), "image/jpeg"),
        "options": (None, json.dumps({
            "format": kind, "quality": 76 if kind != "PNG" else None,
            "author": "Çağla", "copyright": "", "description": "Yeni açıklama",
            "keywords": "bir, iki", "date": "2025-10-12T14:30:05", "offset": "+03:00",
            "gps": "approximate",
        })),
    })
    assert response.status_code == 200, response.text
    end = 4 + int.from_bytes(response.content[:4], "big")
    report = json.loads(response.content[4:end])
    output = response.content[end:]
    rows = {row["tag"]: row["after"] for row in report["comparison"]}
    assert rows["XMP-dc:Creator"] == "Çağla"
    assert rows["IFD0:Copyright"] is None
    assert rows["XMP-dc:Description"] == "Yeni açıklama"
    assert rows["XMP-dc:Subject"] == ["bir", "iki"]
    assert rows["ExifIFD:DateTimeOriginal"] == "2025:10:12 14:30:05"
    assert rows["ExifIFD:OffsetTimeOriginal"] == "+03:00"
    assert rows["GPS:GPSLongitude"] == pytest.approx(71.2)
    assert rows["GPS:GPSLongitudeRef"] == "W"
    assert rows["GPS:GPSAltitude"] is None
    assert report["after"]["size_bytes"] == len(output)
    with Image.open(BytesIO(output)) as image:
        assert image.format == kind
        assert image.info["icc_profile"]


@pytest.mark.parametrize("source_name", ["plain.jpg", "tagged.jpg"])
def test_edit_sets_custom_gps(client, photos, source_name):
    response = client.post("/api/v2/images/edit", files={
        "file": (source_name, (photos / source_name).read_bytes(), "image/jpeg"),
        "options": (None, '{"format":"JPEG","gps":"set","latitude":0,"longitude":-122.419416}'),
    })
    assert response.status_code == 200, response.text
    end = 4 + int.from_bytes(response.content[:4], "big")
    inspected = upload(client, INSPECT_V2, response.content[end:])
    assert inspected.status_code == 200, inspected.text
    assert inspected.json()["coordinates"] == pytest.approx({"latitude": 0, "longitude": -122.419416})
    assert fields(inspected.json(), "location")["altitude"]["value"] is None


@pytest.mark.parametrize("coordinates", ['"latitude":91,"longitude":0', '"latitude":0,"longitude":181', '"latitude":0'])
def test_edit_rejects_invalid_custom_gps(client, photos, coordinates):
    response = client.post("/api/v2/images/edit", files={
        "file": ("plain.jpg", (photos / "plain.jpg").read_bytes(), "image/jpeg"),
        "options": (None, '{"format":"JPEG","gps":"set",' + coordinates + '}'),
    })
    assert response.status_code == 422, response.text
    assert response.json()["error"]["code"] == "invalid_edit"


def test_edit_removes_gps_and_preserves_webp_alpha(client, photos):
    source = make_still("WEBP")
    response = client.post("/api/v2/images/edit", files={
        "file": ("source.webp", source, "image/webp"),
        "options": (None, '{"format":"PNG","gps":"remove","author":""}'),
    })
    assert response.status_code == 200, response.text
    end = 4 + int.from_bytes(response.content[:4], "big")
    with Image.open(BytesIO(source)) as original, Image.open(BytesIO(response.content[end:])) as output:
        assert output.getchannel("A").tobytes() == original.getchannel("A").tobytes()
    response = client.post("/api/v2/images/edit", files={
        "file": ("source.jpg", (photos / "tagged.jpg").read_bytes(), "image/jpeg"),
        "options": (None, '{"format":"JPEG","gps":"remove"}'),
    })
    assert response.status_code == 200, response.text
    end = 4 + int.from_bytes(response.content[:4], "big")
    report = json.loads(response.content[4:end])
    assert report["categories"]["gps"] == "removed"
    assert report["reencoded"] is False


@pytest.mark.parametrize("kind", ("PNG", "WEBP"))
@pytest.mark.parametrize("policy", ("portfolio", "archive"))
def test_profiles_work_with_still_formats(client, kind, policy):
    source = make_still(kind, rotated=True)
    response = upload(client, f"{SANITIZE_V2}?policy={policy}&report=true", source)
    assert response.status_code == 200, response.text
    end = 4 + int.from_bytes(response.content[:4], "big")
    receipt = json.loads(response.content[4:end])
    rows = {row["tag"]: row["status"] for row in receipt["comparison"]}
    assert rows["XMP-dc:Creator"] == "preserved"
    assert rows["IFD0:Make"] == ("preserved" if policy == "archive" else "removed")
    with Image.open(BytesIO(source)) as before, Image.open(BytesIO(response.content[end:])) as after:
        assert after.format == kind
        assert after.info["icc_profile"] == before.info["icc_profile"]
        assert after.tobytes() == before.transpose(Image.Transpose.ROTATE_270).tobytes()


@pytest.mark.parametrize("kind", ("PNG", "WEBP"))
@pytest.mark.parametrize("rotated", (False, True))
def test_still_formats_preserve_color_alpha_and_orientation(client, kind, rotated):
    data = make_still(kind, rotated=rotated)
    inspected = upload(client, INSPECT_V2, data)
    assert inspected.status_code == 200, inspected.text
    assert fields(inspected.json(), "image")["format"]["value"] == kind
    response = upload(client, SANITIZE_V2, data)
    assert response.status_code == 200, response.text
    receipt = json.loads(response.headers["X-Kontak-Receipt"])
    assert receipt["categories"]["exif"] == "removed"
    assert receipt["categories"]["xmp"] == "removed"
    assert receipt["categories"]["icc"] == "preserved"
    assert receipt["reencoded"] == rotated
    with Image.open(BytesIO(data)) as before, Image.open(BytesIO(response.content)) as after:
        assert after.format == kind
        assert after.info["icc_profile"] == before.info["icc_profile"]
        assert after.info.get("gamma") == before.info.get("gamma")
        expected = before.transpose(Image.Transpose.ROTATE_270) if rotated else before
        assert list(after.get_flattened_data()) == list(expected.get_flattened_data())
        assert not after.getexif()


@pytest.mark.parametrize("kind", ("PNG", "WEBP"))
def test_report_is_framed_with_the_verified_image(client, kind, executable, tmp_path_factory):
    data = make_still(kind)
    response = upload(client, SANITIZE_V2 + "?report=true", data)
    assert response.status_code == 200, response.text
    assert response.headers["content-type"] == "application/vnd.kontak.verified-image"
    assert response.headers["cache-control"] == "no-store, private"
    assert "X-Kontak-Receipt" not in response.headers
    end = 4 + int.from_bytes(response.content[:4], "big")
    report = json.loads(response.content[4:end])
    output = response.content[end:]
    assert report["before"]["size_bytes"] == len(data)
    assert report["after"]["size_bytes"] == len(output)
    assert report["after"]["format"] == kind
    rows = {row["tag"]: row for row in report["comparison"]}
    assert rows["IFD0:Make"]["before"] == "Example camera"
    assert rows["IFD0:Make"]["after"] is None
    assert rows["XMP-dc:Creator"]["status"] == "removed"
    assert rows["ICC:Profile"]["status"] == "preserved"
    assert not any(key.startswith(("File:Image", "Composite:", "System:")) for key in rows)
    if kind == "PNG":
        assert rows["PNG:Comment"]["before"] == '<img src=x onerror="alert(1)">'
        assert rows["PNG:Comment"]["status"] == "removed"
    saved = tmp_path_factory.mktemp("comparison") / ("output." + kind.lower())
    saved.write_bytes(output)
    actual = anyio.run(read_tags, saved, executable)
    assert all(row["tag"] not in actual for row in rows.values() if row["status"] == "removed")
    with Image.open(saved) as image:
        assert image.format == kind and image.getpixel((2, 4))[3] == 127


@pytest.mark.parametrize("kind", ("PNG", "WEBP"))
def test_still_validation(client, kind):
    data = make_still(kind)
    assert upload(client, INSPECT_V2, data[:18]).json()["error"]["code"] == "invalid_image"
    assert upload(client, INSPECT_V2, make_still(kind, animated=True)).json()["error"]["code"] == "animated_image"
    assert upload(client, SANITIZE_V2 + "?policy=location", data).json()["error"]["code"] == "location_jpeg_only"
    assert upload(client, SANITIZE_V2 + "?batch=true", data).json()["error"]["code"] == "batch_jpeg_only"
    assert upload(client, SANITIZE, data).status_code == 415


def test_selective_verification_failure_has_no_download(client, photos, monkeypatch):
    async def leave_location_untouched(*args):
        pass

    monkeypatch.setattr("app.services.jobs.remove_location", leave_location_untouched)
    response = upload(client, SANITIZE_V2 + "?policy=location", (photos / "tagged.jpg").read_bytes())
    assert response.status_code == 500
    assert response.json()["error"]["code"] == "verification_failed"
    assert "X-Kontak-Receipt" not in response.headers


def test_redaction_combines_rotated_pixels_and_metadata_cleaning(client, photos):
    encoded = BytesIO()
    with Image.open(photos / "tagged.jpg") as original:
        exif = original.getexif()
        exif[274] = 6
        original.save(encoded, "JPEG", exif=exif, icc_profile=original.info["icc_profile"])
    response = client.post(SANITIZE_V2, params={"masks": "[[3,5,14,12],[23,7,5,8]]"},
                           files={"file": ("rotate.jpg", encoded.getvalue(), "image/jpeg")})
    assert response.status_code == 200, response.text
    receipt = json.loads(response.headers["X-Kontak-Receipt"])
    assert receipt["orientation_corrected"] and receipt["reencoded"]
    assert receipt["redacted_regions"] == 2
    assert receipt["categories"]["exif"] == "removed"
    assert receipt["categories"]["icc"] == "preserved"
    with Image.open(encoded) as original, Image.open(BytesIO(response.content)) as output:
        expected = original.transpose(Image.Transpose.ROTATE_270)
        assert output.format == "PNG" and output.size == expected.size
        assert output.getpixel((3, 5)) == (0, 0, 0)
        assert output.getpixel((27, 14)) == (0, 0, 0)
        assert output.getpixel((17, 17)) == expected.getpixel((17, 17))
        assert not output.getexif()
    invalid = client.post(SANITIZE_V2, params={"masks": "[[999,0,1,1]]"},
                          files={"file": ("rotate.jpg", encoded.getvalue(), "image/jpeg")})
    assert invalid.status_code == 422
    assert invalid.json()["error"]["code"] == "mask_bounds"
    assert "X-Kontak-Receipt" not in invalid.headers
