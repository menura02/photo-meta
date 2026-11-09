from pathlib import Path
import subprocess
from subprocess import DEVNULL, PIPE, Popen

import anyio


async def run_process(arguments: list[str], cwd: Path | None = None) -> tuple[bytes, int]:
    """Run a child independently of the Windows asyncio event loop type."""
    def start():
        return Popen(arguments, cwd=cwd, stdin=DEVNULL, stdout=PIPE, stderr=DEVNULL,
                     creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))

    with anyio.CancelScope(shield=True):
        child = await anyio.to_thread.run_sync(start)
    try:
        output, _ = await anyio.to_thread.run_sync(child.communicate, abandon_on_cancel=True)
        return output, child.returncode
    finally:
        if child.poll() is None:
            with anyio.CancelScope(shield=True):
                try:
                    child.kill()
                except ProcessLookupError:
                    pass
                await anyio.to_thread.run_sync(child.wait)
