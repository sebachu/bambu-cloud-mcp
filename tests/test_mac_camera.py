import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from scripts.mac_camera import camera_source, capture


class Camera(unittest.TestCase):
    def test_selection(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / "cameratools").mkdir()
            (root / "BambuStudio.conf").write_text(json.dumps({
                "app": {"user_last_selected_machine": "test"}
            }))
            file = root / "cameratools/url.txt"
            file.write_text("bambu:///camera?device=other")
            with self.assertRaises(ValueError):
                camera_source(root)
            file.write_text("bambu:///camera?device=test&private=example")
            self.assertNotIn("example", str(camera_source(root)))

    @patch("scripts.mac_camera.camera_source")
    @patch("scripts.mac_camera.subprocess.Popen")
    @patch("scripts.mac_camera.subprocess.run")
    def test_decode_failure_closes_source(self, run, popen, _):
        popen.return_value.stdout = io.BytesIO()
        run.return_value.returncode = 1
        with self.assertRaises(ValueError):
            capture(Path("."))
        popen.return_value.terminate.assert_called_once()
        popen.return_value.wait.assert_called_once()
