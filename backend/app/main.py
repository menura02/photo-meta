from contextlib import asynccontextmanager

import anyio
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from starlette.datastructures import MutableHeaders
from starlette.responses import JSONResponse

from app.api.images import router
from app.core.errors import ImageError, localized_message, negotiated_language
from app.core.settings import Settings
from app.schemas.images import ErrorDetail, ErrorResponse


class PrivateResponses:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        async def send_private(message):
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                headers["cache-control"] = "no-store, private"
                headers["x-content-type-options"] = "nosniff"
            await send(message)

        await self.app(scope, receive, send_private)


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings()

    @asynccontextmanager
    async def lifespan(app):
        app.state.limiter = anyio.CapacityLimiter(settings.concurrent)
        yield

    app = FastAPI(title="Fotoğraf Metadata İnceleyicisi", version="1.0.0", lifespan=lifespan)
    app.state.settings = settings
    app.add_middleware(CORSMiddleware, allow_origins=list(settings.origins),
                       allow_methods=["POST"], allow_headers=["Content-Type"],
                       expose_headers=["X-Kontak-Receipt"])
    app.add_middleware(PrivateResponses)

    @app.exception_handler(ImageError)
    async def image_error(request: Request, error: ImageError):
        language = negotiated_language(request.headers.get("accept-language"))
        return JSONResponse(
            ErrorResponse(error=ErrorDetail(code=error.code,
                                            message=localized_message(error, language))).model_dump(),
            status_code=error.status,
            headers={"content-language": language, "vary": "Accept-Language"},
        )

    app.include_router(router)
    return app


app = create_app()
