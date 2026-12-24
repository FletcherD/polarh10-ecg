import { csvFile, list, remove } from './store.js';

const dialog = document.getElementById('recordings');
const rows = document.getElementById('rows');
const message = document.getElementById('recordings-message');

function download(file) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

async function share(id) {
  const files = await Promise.all(['ecg', 'hr', 'rr'].map(kind => csvFile(id, kind)));
  try {
    await navigator.share({ files });
  } catch (error) {
    if (error.name !== 'AbortError') throw error; // AbortError: the share sheet was dismissed
  }
}

function duration(seconds) {
  const s = Math.round(seconds);
  const parts = [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60];
  return parts.map(n => String(n).padStart(2, '0')).join(':');
}

function button(text, action) {
  const element = document.createElement('button');
  element.textContent = text;
  element.addEventListener('click', async () => {
    element.disabled = true;
    message.textContent = '';
    try {
      await action();
    } catch (error) {
      console.error(error);
      message.textContent = error.message;
    } finally {
      element.disabled = false;
    }
  });
  return element;
}

function row(session, activeId) {
  const active = session.id === activeId;
  const when = new Date(session.start * 1000).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  const title = document.createElement('div');
  title.textContent = when;
  const details = document.createElement('div');
  details.className = 'details';
  const size = `${(session.bytes / 1e6).toFixed(1)} MB`;
  details.textContent = `${duration(session.end - session.start)}, ${size}${active ? ', recording now' : ''}`;

  const save = document.createElement('div');
  save.className = 'actions';
  save.append(
    'Save',
    button('ECG', async () => download(await csvFile(session.id, 'ecg'))),
    button('Heart rate', async () => download(await csvFile(session.id, 'hr'))),
    button('Peak to peak', async () => download(await csvFile(session.id, 'rr'))),
  );
  const actions = document.createElement('div');
  actions.className = 'actions';
  actions.append(button('Share all', () => share(session.id)));
  if (!active) {
    actions.append(button('Delete', async () => {
      if (!confirm(`Delete the recording from ${when}?`)) return;
      await remove(session.id);
      await render(activeId);
    }));
  }

  const item = document.createElement('li');
  item.append(title, details, save, actions);
  return item;
}

async function render(activeId) {
  const sessions = await list();
  rows.replaceChildren(...sessions.map(session => row(session, activeId)));
  document.getElementById('empty').hidden = sessions.length > 0;
}

/** activeId is the session being recorded, if any; it can't be deleted. */
export async function showRecordings(activeId) {
  message.textContent = '';
  await render(activeId);
  dialog.showModal();
}

document.getElementById('close-recordings').addEventListener('click', () => dialog.close());
