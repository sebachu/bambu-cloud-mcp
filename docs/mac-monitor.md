# Read-only monitoring on macOS

Run `npm ci --ignore-scripts` once in the checkout. Open the Device page in Bambu Studio and run
`node scripts/mac-monitor.mjs` for one JSON report or append `--watch` for successive reports.
Stop with Ctrl-C. If Studio has no single private IPv4 connection, supply the printer's LAN
IPv4 as an argument. The monitor still needs Studio's saved device selection and access code.

The monitor uses Studio's printer CA and matches the certificate common name against
the selected serial. It subscribes only to reports. It ignores retained packets and
partial updates without state and AMS, and exits on disconnect or 30 seconds without
a full report. Times are UTC receipt times. Slots are one-based within each AMS.
Unknown remaining filament is null. The camera fields describe settings only.

Tested with an X2D and AMS 2 Pro in cloud mode on Apple Silicon after a print.
For live video use Device → Camera → Play in Studio. On the test machine no SD
card was reported, the recording directory returned no MP4s and RTSP was disabled.
Studio playback still worked. This command does not launch the MCP server.

## One camera frame

With Studio's camera tools already configured and ffmpeg on PATH, run
`python3 scripts/mac_camera.py frame.jpg` to create a private JPEG or use
`python3 scripts/mac_camera.py -` for a binary pipe. Choose a new file each time.
This uses Studio's existing camera session configuration and may use Bambu Cloud.
It requires a matching device entry in Studio's cameratools/url.txt. Never share that file.
It doesn't enable streaming, change the light, or fall back to an old recording.
The installed helper requires macOS shared memory access. Tested with the Studio
viewer stopped. The helper can stop working if the session expires.
