import { PolarH10 } from './polar.js';
import { EcgChart } from './chart.js';
import { Recorder } from './recorder.js';
import { showRecordings } from './recordings.js';

const $ = id => document.getElementById(id);
const chart = new EcgChart($('chart'));
let sensor = null;
let recorder = null;
let streaming = false;
let wakeLock = null;

function status(text, isError = false) {
  $('status').textContent = text;
  $('status').classList.toggle('error', isError);
}

function fail(error) {
  console.error(error);
  status(error.message, true);
}

function recorderStatus(error) {
  if (error) console.error(error);
  $('log').textContent = error ? `Not saving: ${error.message}` : 'Saved on this phone';
  $('log').classList.toggle('error', Boolean(error));
}

function showView() {
  $('pause').textContent = chart.live ? 'Pause' : 'Live';
  $('scale').textContent = `Grid: ${chart.grid} × 0.5 mV`;
}

async function keepAwake() {
  if (streaming && document.visibilityState === 'visible') wakeLock = await navigator.wakeLock.request('screen');
}

function onDisconnect() {
  if (streaming) status('Sensor disconnected', true);
  streaming = false;
  sensor = null;
  chart.live = false;
  recorder?.close();
  recorder = null;
  wakeLock?.release();
  wakeLock = null;
  $('bpm').textContent = '--';
  $('connect').textContent = 'Connect';
  $('connect').disabled = false;
  $('pause').disabled = true;
}

async function connect() {
  const h10 = new PolarH10();
  h10.addEventListener('ecg', e => {
    chart.push(e.detail);
    recorder.ecg(e.detail);
  });
  h10.addEventListener('heartrate', ({ detail }) => {
    const { bpm, contact } = detail;
    recorder.heartRate(detail);
    $('bpm').textContent = bpm || '--';
    if (streaming) status(contact === false ? 'No skin contact' : `${name} live`, contact === false);
  });
  h10.addEventListener('error', e => fail(e.detail));
  h10.addEventListener('disconnect', onDisconnect);

  const name = await h10.choose();
  await navigator.storage.persist(); // asks Chrome not to clear recordings when storage runs low
  sensor = h10;
  chart.restart();
  recorder = new Recorder(recorderStatus);
  status(`Connecting to ${name}…`);
  try {
    await h10.start();
  } catch (error) {
    try {
      await h10.stop();
    } finally {
      onDisconnect(); // the browser sends no disconnect event if the connection was never made
    }
    throw error;
  }
  streaming = true;
  status(`${name} live`);
  $('connect').textContent = 'Disconnect';
  $('pause').disabled = false;
  await keepAwake();
}

async function disconnect() {
  streaming = false;
  await sensor.stop();
  status('Not connected');
}

$('connect').addEventListener('click', async () => {
  $('connect').disabled = true;
  try {
    await (sensor ? disconnect() : connect());
  } catch (error) {
    fail(error);
  } finally {
    $('connect').disabled = false;
  }
});
$('pause').addEventListener('click', () => { chart.live = !chart.live; });
chart.addEventListener('view', showView);
$('show-recordings').addEventListener('click', () => showRecordings(recorder?.id).catch(fail));
document.addEventListener('visibilitychange', () => keepAwake().catch(fail));

if (!navigator.bluetooth) {
  $('connect').disabled = true;
  status('This browser has no Web Bluetooth. Use Chrome on Android or a computer.', true);
}

await navigator.serviceWorker.register('sw.js');
const { active } = await navigator.serviceWorker.ready;
if (navigator.onLine) active.postMessage('refresh');
