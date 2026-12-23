import { now } from './time.js';

const PMD_SERVICE = 'fb005c80-02e7-f387-1cad-8acd2d8df0c8';
const PMD_CONTROL = 'fb005c81-02e7-f387-1cad-8acd2d8df0c8';
const PMD_DATA = 'fb005c82-02e7-f387-1cad-8acd2d8df0c8';

const ECG = 0;
const START = 2;
const STOP = 3;
const CONTROL_RESPONSE = 0xf0;
// Settings are type, count, value (uint16 LE): 130 Hz sample rate, 14-bit resolution.
const ECG_SETTINGS = [0x00, 0x01, 0x82, 0x00, 0x01, 0x01, 0x0e, 0x00];
const STATUS = ['success', 'invalid op code', 'invalid measurement type', 'not supported', 'invalid length',
  'invalid parameter', 'already in state', 'invalid resolution', 'invalid sample rate', 'invalid range',
  'invalid MTU', 'invalid number of channels', 'invalid state', 'device in charger'];

const SAMPLE_RATE = 130;
const MAX_GAP = 1.5 / SAMPLE_RATE;

/** Returns { time: seconds at the last sample, samples: microvolts[] }. */
export function parseEcgFrame(view) {
  const type = view.getUint8(0) & 0x3f;
  const frameType = view.getUint8(9);
  const size = view.byteLength - 10;
  if (type !== ECG || frameType !== 0 || size <= 0 || size % 3) {
    throw new Error(`Unexpected PMD frame: type ${type}, frame type ${frameType}, ${size} data bytes`);
  }
  const samples = [];
  for (let i = 10; i < view.byteLength; i += 3) {
    samples.push(view.getUint16(i, true) | (view.getInt8(i + 2) << 16));
  }
  return { time: Number(view.getBigUint64(1, true)) / 1e9, samples };
}

export function parseHeartRate(view) {
  const flags = view.getUint8(0);
  const rr = [];
  if (flags & 16) {
    const start = 2 + (flags & 1 ? 1 : 0) + (flags & 8 ? 2 : 0);
    for (let i = start; i < view.byteLength; i += 2) rr.push(view.getUint16(i, true) / 1024 * 1000);
  }
  return {
    bpm: flags & 1 ? view.getUint16(1, true) : view.getUint8(1),
    rr,
    contact: flags & 4 ? Boolean(flags & 2) : null,
  };
}

/** Turns sensor frames into { times: unix seconds[], samples: microvolts[] }. */
export class SampleClock {
  #offset = null; // unix time minus sensor time, fixed at the first frame
  #last = null;

  stamp({ time, samples }, arrival) {
    this.#offset ??= arrival - time;
    const end = time + this.#offset;
    const span = samples.length / SAMPLE_RATE;
    const continuous = this.#last !== null && Math.abs(end - this.#last - span) < MAX_GAP;
    const start = continuous ? this.#last : end - span;
    this.#last = end;
    return { times: samples.map((_, i) => start + (end - start) * (i + 1) / samples.length), samples };
  }
}

/**
 * Events, with the payload in `detail`: 'ecg' { times, samples }, 'heartrate' { time, bpm, rr: ms[], contact },
 * 'error' and 'disconnect'.
 */
export class PolarH10 extends EventTarget {
  #device;
  #control;
  #pending;

  emit(name, detail) {
    this.dispatchEvent(new CustomEvent(name, { detail }));
  }

  /** Must be called from a user gesture; the browser shows its device chooser. */
  async choose() {
    this.#device = await navigator.bluetooth.requestDevice({
      filters: [{ namePrefix: 'Polar H10' }],
      optionalServices: [PMD_SERVICE, 'heart_rate'],
    });
    this.#device.addEventListener('gattserverdisconnected', () => {
      this.#pending?.reject(new Error('Sensor disconnected'));
      this.emit('disconnect');
    });
    return this.#device.name;
  }

  async start() {
    const clock = new SampleClock();
    const gatt = await this.#device.gatt.connect();

    const heart = await gatt.getPrimaryService('heart_rate');
    await this.#listen(heart, 'heart_rate_measurement', v => {
      this.emit('heartrate', { time: now(), ...parseHeartRate(v) });
    });

    const pmd = await gatt.getPrimaryService(PMD_SERVICE);
    this.#control = await this.#listen(pmd, PMD_CONTROL, v => this.#onControl(v));
    await this.#listen(pmd, PMD_DATA, v => this.emit('ecg', clock.stamp(parseEcgFrame(v), now())));
    await this.#command(START, ECG, ...ECG_SETTINGS);
  }

  /** The H10 stays powered until its battery is empty unless the stream is stopped explicitly. */
  async stop() {
    try {
      if (this.#control && this.#device.gatt.connected) await this.#command(STOP, ECG);
    } finally {
      this.#device.gatt.disconnect();
    }
  }

  async #listen(service, uuid, handler) {
    const characteristic = await service.getCharacteristic(uuid);
    characteristic.addEventListener('characteristicvaluechanged', event => {
      try {
        handler(event.target.value);
      } catch (error) {
        this.emit('error', error);
      }
    });
    await characteristic.startNotifications();
    return characteristic;
  }

  #onControl(view) {
    if (view.getUint8(0) !== CONTROL_RESPONSE) {
      throw new Error('The sensor stopped the ECG stream');
    }
    const status = view.getUint8(3);
    if (status === 0) this.#pending?.resolve();
    else this.#pending?.reject(new Error(`Sensor refused command ${view.getUint8(1)}: ${STATUS[status] ?? status}`));
  }

  async #command(...bytes) {
    const response = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`No reply from sensor to command ${bytes[0]}`)), 5000);
      this.#pending = {
        resolve: () => { clearTimeout(timer); resolve(); },
        reject: error => { clearTimeout(timer); reject(error); },
      };
    });
    await Promise.all([this.#control.writeValueWithResponse(new Uint8Array(bytes)), response]);
    this.#pending = null;
  }
}
