"""One JPEG from Bambu Studio's installed camera helper. Never print the camera URL."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import urllib.parse as url


def camera_source(studio):
    cfg = json.loads((studio / "BambuStudio.conf").read_text())
    selected = cfg["app"]["user_last_selected_machine"]
    file = studio / "cameratools/url.txt"
    target = url.urlsplit(file.read_text().strip())
    if (not selected or target.scheme != "bambu" or target.netloc or
            url.parse_qs(target.query).get("device") != [selected]):
        raise ValueError("No matching camera")
    # Match Studio's MediaPlayCtrl. Only the filename is passed to the helper.
    return [studio / "cameratools/bambu_source", "bambu:///camera/" + url.quote(str(file))]


def capture(studio):
    source = subprocess.Popen(camera_source(studio), cwd=studio / "plugins",
                              stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                              stderr=subprocess.DEVNULL)
    try:
        result = subprocess.run([
            "ffmpeg", "-loglevel", "error", "-analyzeduration", "10", "-probesize", "3200",
            "-f", "h264", "-i", "pipe:0", "-frames:v", "1", "-q:v", "3",
            "-f", "image2pipe", "-vcodec", "mjpeg", "pipe:1"
        ], stdin=source.stdout, capture_output=True, timeout=20)
        data = result.stdout
        if result.returncode or not data.startswith(b"\xff\xd8") or not data.endswith(b"\xff\xd9"):
            raise ValueError("No JPEG")
        return data
    finally:
        source.stdout.close()
        source.terminate()
        try:
            source.wait(3)
        except subprocess.TimeoutExpired:
            source.kill()
            source.wait()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", help="New JPEG path, or - for a binary pipe")
    args = parser.parse_args()
    try:
        if args.output == "-" and sys.stdout.isatty():
            parser.error("Use a pipe or a new JPEG path")
        frame = capture(Path.home() / "Library/Application Support/BambuStudio")
        if args.output == "-":
            sys.stdout.buffer.write(frame)
        else:
            fd = os.open(args.output, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(fd, "wb") as out:
                out.write(frame)
    except FileExistsError:
        sys.exit("Output already exists. Choose a new filename.")
    except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError):
        sys.exit("No snapshot saved. Check Studio's camera setup, selected device, ffmpeg and output path.")


if __name__ == "__main__":
    main()
