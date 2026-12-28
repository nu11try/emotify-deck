"""SteamOS stream controls for Emotify Deck. No access to audio samples."""
import asyncio
import json
import os


async def _run(tool, *args):
    runtime = f"/run/user/{os.getuid()}"
    # Decky runs from a system service with a separate library path.
    env = {
        "PATH": "/usr/bin:/bin",
        "HOME": os.environ["HOME"],
        "XDG_RUNTIME_DIR": runtime,
        "PULSE_SERVER": f"unix:{runtime}/pulse/native",
        "LC_ALL": "C",
    }
    proc = await asyncio.create_subprocess_exec(
        f"/usr/bin/{tool}", *args, env=env, stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.DEVNULL,
    )
    try:
        output, _ = await asyncio.wait_for(proc.communicate(), timeout=3)
    except (asyncio.TimeoutError, asyncio.CancelledError):
        if proc.returncode is None:
            proc.kill()
        await proc.wait()
        raise
    if tool == "pgrep" and proc.returncode == 1:
        return b""
    if proc.returncode != 0:
        raise RuntimeError(f"{tool} exited with status {proc.returncode}")
    return output


def _belongs_to_emotify(stream):
    props = stream.get("properties") or {}
    index = stream.get("index")
    return (
        type(index) is int and index >= 0
        and props.get("application.process.binary") == "emotify-deck"
        and props.get("application.name") == "Emotify Deck"
    )


async def _streams(direction):
    data = await _run("pactl", "-f", "json", "list", direction)
    return [s for s in json.loads(data) if _belongs_to_emotify(s)]


def _volume(outputs):
    # Pulse uses 0x10000 for 100%. The loudest channel sets the slider.
    peak = max((channel["value"] for stream in outputs
                for channel in stream["volume"].values()), default=65536)
    return max(0, min(100, round(peak * 100 / 65536)))


class Plugin:
    def __init__(self):
        self._lock = asyncio.Lock()

    async def _state(self):
        outputs, inputs, process = await asyncio.gather(
            _streams("sink-inputs"), _streams("source-outputs"),
            _run("pgrep", "-x", "-u", str(os.getuid()), "emotify-deck"),
        )
        return {
            "running": bool(process or outputs or inputs),
            "playback": len(outputs),
            "capture": len(inputs),
            "volume": _volume(outputs),
            "sound": any(not s["mute"] for s in outputs),
            "mic": any(not s["mute"] for s in inputs),
        }

    async def get_state(self):
        async with self._lock:
            return await self._state()

    async def change(self, key, value):
        if key == "volume" and type(value) is int and 0 <= value <= 100:
            direction, command, argument = "sink-inputs", "set-sink-input-volume", f"{value}%"
        elif key in ("mic", "sound") and type(value) is bool:
            direction = "source-outputs" if key == "mic" else "sink-inputs"
            command = "set-source-output-mute" if key == "mic" else "set-sink-input-mute"
            argument = "0" if value else "1"
        else:
            raise ValueError("Invalid Emotify mixer setting")
        async with self._lock:
            # Resolve stream IDs on the Deck at the moment of the action. Never
            # accept a device, stream index or command from the client.
            streams = await _streams(direction)
            for stream in streams:
                await _run("pactl", command, str(stream["index"]), argument)
            return await self._state()
