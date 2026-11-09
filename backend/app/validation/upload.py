from pathlib import Path

from anyio import to_thread
from fastapi import Request
from python_multipart import MultipartParser
from python_multipart.exceptions import MultipartParseError
from python_multipart.multipart import parse_options_header
from starlette.requests import ClientDisconnect

from app.core.errors import ImageError


def bad_form():
    return ImageError(400, "invalid_upload", "Formda file alanıyla tek bir JPEG dosyası gönderin.")


async def save_upload(request: Request, path: Path, limit: int, *, edit: bool = False) -> bytes:
    def too_large():
        return ImageError(413, "upload_limit", "Dosya yükleme boyutu sınırını aşıyor.")

    media, options = parse_options_header(request.headers.get("content-type", ""))
    boundary = options.get(b"boundary", b"")
    if media != b"multipart/form-data" or not 1 <= len(boundary) <= 70:
        raise bad_form()
    body_limit = limit + 16 * 1024
    content_length = request.headers.get("content-length")
    if content_length:
        try:
            if int(content_length) > body_limit:
                raise too_large()
        except ValueError:
            raise bad_form() from None

    headers = {}
    name = bytearray()
    value = bytearray()
    header_bytes = 0
    size = 0
    parts = 0
    ended = False
    part = b""
    settings = bytearray()
    seen_file = False

    def part_begin():
        nonlocal parts
        parts += 1
        if parts > (2 if edit else 1):
            raise bad_form()
        headers.clear()

    def header_data(target, data, start, end):
        nonlocal header_bytes
        header_bytes += end - start
        if header_bytes > 8192:
            raise bad_form()
        target.extend(data[start:end])

    def header_end():
        key = bytes(name).lower()
        if key in headers or len(headers) >= 16:
            raise bad_form()
        headers[key] = bytes(value)
        name.clear()
        value.clear()

    def headers_finished():
        nonlocal part, seen_file
        disposition, params = parse_options_header(headers.get(b"content-disposition", b""))
        part = params.get(b"name", b"")
        if disposition != b"form-data":
            raise bad_form()
        if part == b"file" and b"filename" in params and not seen_file:
            seen_file = True
        elif not (edit and part == b"options" and b"filename" not in params and not settings):
            raise bad_form()

    def on_end():
        nonlocal ended
        ended = True

    with path.open("wb") as destination:
        def part_data(data, start, end):
            nonlocal size
            if part == b"options":
                if len(settings) + end - start > 8192:
                    raise bad_form()
                settings.extend(memoryview(data)[start:end])
                return
            size += end - start
            if size > limit:
                raise too_large()
            destination.write(memoryview(data)[start:end])

        parser = MultipartParser(boundary, {
            "on_part_begin": part_begin,
            "on_header_field": lambda *args: header_data(name, *args),
            "on_header_value": lambda *args: header_data(value, *args),
            "on_header_end": header_end,
            "on_headers_finished": headers_finished,
            "on_part_data": part_data,
            "on_end": on_end,
        })
        # Parser diagnostics may include byte values from malformed requests.
        parser.logger.disabled = True
        seen = 0
        try:
            async for chunk in request.stream():
                seen += len(chunk)
                if seen > body_limit:
                    raise too_large()
                for offset in range(0, len(chunk), 65536):
                    await to_thread.run_sync(parser.write, chunk[offset:offset + 65536])
            parser.finalize()
        except (MultipartParseError, ClientDisconnect):
            raise bad_form() from None
    if not ended or parts != (2 if edit else 1) or not size or (edit and not settings):
        raise bad_form()
    return bytes(settings)
