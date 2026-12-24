# Polar H10 ECG

Shows and records the live ECG of a Polar H10 chest strap in the browser.

**Open the app: https://fletcher.cool/polarh10-ecg/**

It needs a browser with Web Bluetooth, such as Chrome on Android. Safari and Firefox don't support it.

1. Put on the strap, tap **Connect** and pick your H10.
2. Switch between the **ECG** and **BPM** tabs. Pinch to zoom in time, drag to scroll back, and tap **Live** to return.
3. Open **Recordings** to save, share or delete sessions as CSV.
4. Tap **Disconnect** when done. Otherwise the H10 can stay on until its battery is empty.

Every session is recorded automatically and stays in the browser's storage on your device. Nothing is uploaded. Clearing the browser's site data deletes the recordings.

After the first visit the app also works offline. To install it, use Chrome's **Add to Home screen**.

This is not a medical device. Don't use it for diagnosis.

## CSV format
- `<start>_ecg.csv`: `unix_time,ecg_uv`, 130 rows per second.
- `<start>_rr.csv`: `unix_time,rr_ms`, one row per heartbeat: the peak-to-peak (R-R) interval that ends at that beat, measured by the H10.
- `<start>_hr.csv`: `unix_time,bpm,rr_ms`, about one row per second. `rr_ms` holds zero or more space-separated intervals between beats.

ECG times are evenly spaced sensor times anchored to the device's clock when the first data arrived, so they run late by that data's Bluetooth delay. Heart rate times are arrival times. Beats are spaced by their measured intervals (1 ms resolution) and anchored to arrival times, so all beat times can be off by about a second.
