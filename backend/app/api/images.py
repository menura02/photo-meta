import json
import tempfile
from pathlib import Path
from typing import Literal

import anyio
from fastapi import APIRouter, Depends, Query, Request
from starlette.responses import FileResponse, StreamingResponse

from app.core.errors import ImageError
from app.metadata.receipt import add_digests, sha256_file
from app.schemas.images import ErrorResponse, Inspection, VerificationResult
from app.services.editor import EditOptions, run_edit
from app.services.jobs import read_image, run_job, run_verified_job
from app.validation.upload import save_upload


router = APIRouter(responses={
    status: {"model": ErrorResponse} for status in (400, 413, 415, 422, 429, 500, 502, 503, 504)
})
upload_schema = {"requestBody": {"required": True, "content": {
    "multipart/form-data": {"schema": {"type": "object", "required": ["file"],
                                       "properties": {"file": {"type": "string", "format": "binary"}}}}
}}}

class VerifiedImageResponse(StreamingResponse):
    async def stream_response(self, send):
        try:
            await super().stream_response(send)
        finally:
            # Close the image handle before the request dependency removes its directory.
            with anyio.CancelScope(shield=True):
                await self.body_iterator.aclose()


async def workspace(request: Request):
    limiter = request.app.state.limiter
    try:
        limiter.acquire_nowait()
    except anyio.WouldBlock:
        raise ImageError(429, "busy", "İşlem kapasitesi dolu. Biraz sonra tekrar deneyin.") from None
    try:
        with tempfile.TemporaryDirectory(prefix="jpeg-") as folder:
            yield Path(folder)
    finally:
        limiter.release()


async def process(request: Request, root: Path, operation: str,
                  policy: str = "all", batch: bool = False, regions=(), report: bool = False):
    settings = request.app.state.settings
    disconnected = False

    async def watch_disconnect(cancel_scope):
        nonlocal disconnected
        while True:
            if (await request.receive())["type"] == "http.disconnect":
                disconnected = True
                cancel_scope.cancel()
                return

    try:
        with anyio.fail_after(settings.timeout):
            upload_limit = min(settings.max_bytes, 20 * 1024 * 1024) if batch else settings.max_bytes
            options = await save_upload(request, root / "upload.jpg", upload_limit, edit=operation == "edit")
            # Catch job errors inside the group so they retain their API error type.
            failure = None
            result = None
            async with anyio.create_task_group() as group:
                group.start_soon(watch_disconnect, group.cancel_scope)
                try:
                    if operation == "sanitize_v2":
                        result = await run_verified_job(root, settings, policy, batch, regions, report)
                    elif operation == "edit":
                        result = await run_edit(root, settings, EditOptions.parse(options), read_image)
                    elif operation == "suggest":
                        result = await read_image(operation, root, settings.max_pixels)
                    else:
                        result = await run_job(operation, root, settings)
                except ImageError as error:
                    failure = error
                finally:
                    group.cancel_scope.cancel()
            if disconnected:
                raise ImageError(400, "disconnected", "Fotoğraf bağlantısı kesildi.")
            if failure:
                raise failure
            if isinstance(result, dict) and "before" in result and "after" in result:
                await anyio.to_thread.run_sync(add_digests, result, root / "upload.jpg", root / "clean.jpg")
            return result
    except TimeoutError:
        raise ImageError(504, "timeout", "Yükleme veya fotoğraf işleme süresi sınırı aşıldı.") from None


@router.post("/api/v1/images/inspect", response_model=Inspection,
             response_model_exclude={"inventory", "location_fields", "metadata_read_partial"}, openapi_extra=upload_schema)
async def inspect_image(request: Request, root: Path = Depends(workspace)):
    return await process(request, root, "inspect")


@router.post("/api/v1/images/sanitize", response_class=FileResponse, openapi_extra=upload_schema,
             responses={200: {"content": {"image/jpeg": {}}}})
async def sanitize_image(request: Request, root: Path = Depends(workspace)):
    await process(request, root, "sanitize")
    return FileResponse(root / "clean.jpg", media_type="image/jpeg", filename="temiz-fotograf.jpg")


@router.post("/api/v2/images/inspect", response_model=Inspection, openapi_extra=upload_schema)
async def inspect_still(request: Request, root: Path = Depends(workspace)):
    return await process(request, root, "inspect_v2")


@router.post("/api/v2/images/suggestions", openapi_extra=upload_schema)
async def suggest_regions(request: Request, root: Path = Depends(workspace)):
    return await process(request, root, "suggest")


@router.post("/api/v2/images/edit", response_class=VerifiedImageResponse)
async def edit_image(request: Request, root: Path = Depends(workspace)):
    receipt = await process(request, root, "edit")
    return verified_response(root, receipt)


@router.post("/api/v2/images/verify", response_model=VerificationResult, openapi_extra=upload_schema)
async def verify_image(request: Request, sha256: str = Query(..., max_length=64),
                       root: Path = Depends(workspace)):
    expected = sha256.strip().lower()
    if len(expected) != 64 or any(character not in "0123456789abcdef" for character in expected):
        raise ImageError(422, "invalid_hash",
                         "Doğrulama kodu 64 karakterlik onaltılık bir SHA-256 değeri olmalıdır.")
    settings = request.app.state.settings
    try:
        with anyio.fail_after(settings.timeout):
            await save_upload(request, root / "upload.jpg", settings.max_bytes)
            actual = await anyio.to_thread.run_sync(sha256_file, root / "upload.jpg")
    except TimeoutError:
        raise ImageError(504, "timeout", "Yükleme veya fotoğraf işleme süresi sınırı aşıldı.") from None
    return VerificationResult(verified=actual == expected, sha256=actual,
                              size_bytes=(root / "upload.jpg").stat().st_size)


def verified_response(root, receipt):
    manifest = json.dumps(receipt, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    if len(manifest) > 8 * 1024 * 1024:
        raise ImageError(413, "report_limit", "Metadata karşılaştırması boyut sınırını aşıyor.")

    async def stream():
        async with await anyio.open_file(root / "clean.jpg", "rb") as image:
            yield len(manifest).to_bytes(4, "big")
            yield manifest
            while chunk := await image.read(64 * 1024):
                yield chunk

    return VerifiedImageResponse(stream(), media_type="application/vnd.kontak.verified-image",
                                 headers={"Content-Length": str(4 + len(manifest) + receipt["after"]["size_bytes"])})


@router.post("/api/v2/images/sanitize", response_class=FileResponse, openapi_extra=upload_schema,
             responses={200: {"headers": {"X-Kontak-Receipt": {"schema": {"type": "string"},
                 "description": "JSON verification receipt for the attached image"}},
                 "content": {"image/jpeg": {}, "image/png": {}, "image/webp": {},
                             "application/vnd.kontak.verified-image": {}}}})
async def sanitize_still(request: Request, policy: Literal["all", "location", "portfolio", "archive"] = "all",
                         batch: bool = False, masks: str = Query("", max_length=1200),
                         report: bool = False,
                         root: Path = Depends(workspace)):
    regions = []
    if masks:
        try:
            regions = json.loads(masks)
            if not isinstance(regions, list) or not 1 <= len(regions) <= 20:
                raise ValueError
            for box in regions:
                if not isinstance(box, list) or len(box) != 4 or any(type(v) is not int or v < 0 for v in box) or min(box[2:]) < 1:
                    raise ValueError
        except ValueError:
            raise ImageError(422, "mask_bounds", "Kapatma koordinatları geçersiz.") from None
    receipt = await process(request, root, "sanitize_v2", policy, batch, regions, report)
    if report:
        return verified_response(root, receipt)
    extension = {"JPEG": "jpg", "PNG": "png", "WEBP": "webp"}[receipt["after"]["format"]]
    return FileResponse(
        root / "clean.jpg", media_type="image/jpeg" if extension == "jpg" else f"image/{extension}",
        filename=f"temiz-fotograf.{extension}", headers={
            "X-Kontak-Receipt": json.dumps(receipt, separators=(",", ":")),
        },
    )
