import json
import unittest
from unittest.mock import patch

from main import Plugin


def stream(index, *, binary="emotify-deck", name="Emotify Deck", muted=False):
    return {
        "index": index,
        "properties": {"application.name": name, "application.process.binary": binary},
        "volume": {"left": {"value": 32768}, "right": {"value": 49152}},
        "mute": muted,
    }


class MixerTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.plugin = Plugin()
        self.playback = [stream(4), stream(9, muted=True), stream(7, name="Game"),
                         stream(32, binary="another-app")]
        self.capture = [stream(12), stream(90, binary="game")]
        self.writes = []
        self.pids = b"100"
        mock = patch("main._run", side_effect=self.run_audio)
        mock.start()
        self.addCleanup(mock.stop)

    async def run_audio(self, tool, *args):
        if tool == "pgrep":
            return self.pids
        self.assertEqual(tool, "pactl")
        if args[:3] == ("-f", "json", "list"):
            return json.dumps({"sink-inputs": self.playback, "source-outputs": self.capture}[args[3]])
        self.writes.append(args)

    async def test_peaks_and_partial_mute(self):
        self.assertEqual(await self.plugin.get_state(), {
            "playback": 2, "capture": 1, "mic": True, "sound": True,
            "volume": 75, "running": True,
        })

    async def test_capture_is_scoped_and_resolved_again(self):
        await self.plugin.change("mic", False)
        self.capture[0] = stream(18, muted=True)
        self.assertFalse((await self.plugin.get_state())["mic"])
        await self.plugin.change("mic", True)
        self.assertEqual(self.writes, [("set-source-output-mute", "12", "1"),
                                      ("set-source-output-mute", "18", "0")])

    async def test_all_app_audio_only(self):
        await self.plugin.change("volume", 65)
        await self.plugin.change("sound", False)
        self.assertEqual(self.writes, [("set-sink-input-volume", "4", "65%"),
                                      ("set-sink-input-volume", "9", "65%"),
                                      ("set-sink-input-mute", "4", "1"),
                                      ("set-sink-input-mute", "9", "1")])

    async def test_missing_and_invalid_streams(self):
        self.capture = [stream(-1), stream(False), stream("1"), {"index": 2}]
        self.playback = []
        self.pids = b""
        status = await self.plugin.change("mic", False)
        self.assertFalse(status["running"])
        self.assertFalse(status["mic"])
        self.assertFalse(self.writes)
        self.pids = b"234"
        self.assertTrue((await self.plugin.get_state())["running"])

    async def test_bad_values_are_rejected(self):
        for key, value in (("volume", -1), ("volume", 101), ("volume", True), ("volume", "2"),
                           ("mic", 1), ("sound", "off"), ("master", False)):
            with self.assertRaises(ValueError):
                await self.plugin.change(key, value)
        self.assertFalse(self.writes)
