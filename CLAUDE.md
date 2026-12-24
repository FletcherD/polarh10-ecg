# Polar H10 ECG viewer

Static web app that shows and records the live ECG of a Polar H10 chest strap with Web Bluetooth. Usage and the CSV format are in `README.md`.

Published by GitHub Pages from `docs/` on `main`: https://fletcher.cool/polarh10-ecg/. Pushing deploys it. No build step or dependencies.

## Structure
- `docs/polar.js`: `PolarH10` (EventTarget: `ecg`, `heartrate`, `error`, `disconnect`; methods `choose()`, `start()`, `stop()`), frame parsers, and `SampleClock`, which converts sensor time to unix time.
- `docs/time-chart.js`: `TimeChart` canvas, used for both tabs; `push(times, values)`, `restart()`, `live`, `grid`, `view` event. Keeps every value since page load. Pinch sets the time scale, drag scrolls and leaves live view. Missing data appears as breaks.
- `docs/views.js`: per-chart settings (`ECG_VIEW`, `BPM_VIEW`): time spans, grids, vertical range, live delay. The ECG range adapts up to ±3 mV; larger artifacts are clipped.
- `docs/recorder.js`: `Recorder` saves the current session about once a second.
- `docs/store.js`: IndexedDB storage; `append()`, `list()`, `csvFile()`, `remove()`. The peak-to-peak CSV is derived from the stored heart rate rows on export.
- `docs/recordings.js`: Recordings dialog.
- `docs/sw.js`: service worker for offline use.
- `docs/app.js`: UI wiring, screen wake lock.
- `run.py`: development server.

Keep all URLs relative: the app is served from a subfolder.

## Development
`./run.py` serves `docs/` and opens it in Chrome on a phone connected over USB (`adb reverse`; `localhost` counts as a secure origin). It has its own storage, separate from the published app.

- The app always loads from the service worker's copy, which is refreshed for the next visit. **Reload twice to see a change.**
- Add new files to `FILES` in `sw.js`, or they won't work offline.
- Stopping the server while the service worker installs can leave it stuck. Use another `--port` to get a clean origin.

## Protocol
ECG comes from Polar's PMD service: write start/stop to the control point, receive data notifications of 73 samples (signed 24-bit µV, 130 Hz) with a nanosecond timestamp for the last sample. Heart rate comes from the standard BLE heart rate service.
- Always send the stop command before disconnecting: the H10 otherwise stays on until its battery is empty.
- Reference: https://github.com/polarofficial/polar-ble-sdk. See `technical_documentation/online_measurement.pdf`, `documentation/KnownIssues.md`, `BlePMDClient.kt` and `EcgData.kt`.

## Debugging
- Page console: `adb forward tcp:9333 localabstract:chrome_devtools_remote`, then use the DevTools protocol on port 9333.
- Bluetooth: `adb logcat | grep -E "cr_Bluetooth|conn_cback"`. Disconnect `reason=0x0008` means the radio link was lost; `0x003e` means it was never established, and connecting again usually works.
- Canvas can't use `light-dark()` values read from CSS variables, so themes are set with a media query.
