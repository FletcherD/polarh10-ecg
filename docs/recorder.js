import { append } from './store.js';
import { now } from './time.js';

const SAVE_INTERVAL = 1000;

function localTimestamp() {
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
    + `_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

/** Saves one session to the store about once a second. */
export class Recorder {
  id = localTimestamp();
  #start = now();
  #ecg = '';
  #hr = '';
  #timer;
  #saving = null;
  #onSave;

  /** onSave(error) runs after every save; error is null when everything so far is stored. */
  constructor(onSave) {
    this.#onSave = onSave;
    this.#timer = setInterval(() => this.#save(), SAVE_INTERVAL);
  }

  ecg({ times, samples }) {
    this.#ecg += samples.map((uv, i) => `${times[i].toFixed(4)},${uv}\n`).join('');
  }

  heartRate({ time, bpm, rr }) {
    this.#hr += `${time.toFixed(3)},${bpm},${rr.map(ms => ms.toFixed(0)).join(' ')}\n`;
  }

  async close() {
    clearInterval(this.#timer);
    await this.#saving;
    await this.#save();
  }

  #save() {
    this.#saving ??= this.#write().finally(() => { this.#saving = null; });
    return this.#saving;
  }

  async #write() {
    const ecg = this.#ecg;
    const hr = this.#hr;
    if (!ecg && !hr) return;
    try {
      await append(this.id, { start: this.#start, end: now(), ecg, hr });
      this.#ecg = this.#ecg.slice(ecg.length);
      this.#hr = this.#hr.slice(hr.length);
      this.#onSave(null);
    } catch (error) {
      this.#onSave(error);
    }
  }
}
