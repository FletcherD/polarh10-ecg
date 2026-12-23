// Recordings in IndexedDB. A session is { id, start, end, chunks, bytes }, times in unix seconds.
// Each chunk holds about a second of CSV rows: { id, n, ecg, hr }.
const HEADERS = { ecg: 'unix_time,ecg_uv\n', hr: 'unix_time,bpm,rr_ms\n' };
const BATCH = 500;

const promisify = request => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

const opening = indexedDB.open('polarh10-ecg', 1);
opening.onupgradeneeded = () => {
  opening.result.createObjectStore('sessions', { keyPath: 'id' });
  opening.result.createObjectStore('chunks', { keyPath: ['id', 'n'] });
};
const database = promisify(opening);
database.catch(() => {}); // reported by whichever call uses it first

const chunksOf = (id, from = 0) => IDBKeyRange.bound([id, from], [id, Infinity]);

async function write(work) {
  const tx = (await database).transaction(['sessions', 'chunks'], 'readwrite');
  const done = new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
  });
  await Promise.all([work(tx.objectStore('sessions'), tx.objectStore('chunks')), done]);
}

export function append(id, { start, end, ecg, hr }) {
  return write(async (sessions, chunks) => {
    const session = await promisify(sessions.get(id)) ?? { id, start, chunks: 0, bytes: 0 };
    chunks.add({ id, n: session.chunks++, ecg, hr });
    session.end = end;
    session.bytes += ecg.length + hr.length;
    sessions.put(session);
  });
}

/** Newest first. */
export async function list() {
  const sessions = await promisify((await database).transaction('sessions').objectStore('sessions').getAll());
  return sessions.sort((a, b) => b.start - a.start);
}

/** kind is 'ecg' or 'hr'. */
export async function csvFile(id, kind) {
  const db = await database;
  const parts = [HEADERS[kind]];
  for (let from = 0; ; from += BATCH) {
    const chunks = await promisify(db.transaction('chunks').objectStore('chunks').getAll(chunksOf(id, from), BATCH));
    parts.push(...chunks.map(chunk => chunk[kind]));
    if (chunks.length < BATCH) return new File(parts, `${id}_${kind}.csv`, { type: 'text/csv' });
  }
}

export function remove(id) {
  return write(async (sessions, chunks) => {
    sessions.delete(id);
    chunks.delete(chunksOf(id));
  });
}
