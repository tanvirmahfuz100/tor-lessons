const DB_NAME = "tor-learning";
const DB_VERSION = 1;
let dbPromise;

function openDatabase() {
  if (!("indexedDB" in globalThis)) return Promise.reject(new Error("IndexedDB is unavailable in this browser."));
  if (!dbPromise) dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("decks")) db.createObjectStore("decks", { keyPath: "id" });
      if (!db.objectStoreNames.contains("progress")) db.createObjectStore("progress", { keyPath: "cardId" });
      if (!db.objectStoreNames.contains("activity")) db.createObjectStore("activity", { keyPath: "date" });
      if (!db.objectStoreNames.contains("notes")) db.createObjectStore("notes", { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Could not open the local learning database."));
  });
  return dbPromise;
}

export async function getAll(storeName) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction(storeName, "readonly").objectStore(storeName).getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function get(storeName, key) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction(storeName, "readonly").objectStore(storeName).get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function put(storeName, value) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, "readwrite");
    transaction.objectStore(storeName).put(value);
    transaction.oncomplete = () => resolve(value);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error || new Error("The local save was interrupted."));
  });
}

export async function putMany(storeName, values) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, "readwrite");
    const store = transaction.objectStore(storeName);
    values.forEach(value => store.put(value));
    transaction.oncomplete = () => resolve(values);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error || new Error("The local save was interrupted."));
  });
}

export async function putBackup(data) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(["decks", "progress", "activity", "notes"], "readwrite");
    for (const storeName of ["decks", "progress", "activity", "notes"]) {
      const store = transaction.objectStore(storeName);
      data[storeName].forEach(value => store.put(value));
    }
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error || new Error("The backup restore was interrupted."));
  });
}

export async function remove(storeName, key) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, "readwrite");
    transaction.objectStore(storeName).delete(key);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
}

export async function saveReview(cardId, quality, elapsedMs = 0) {
  const previous = await get("progress", cardId) || {
    cardId, repetitions: 0, interval: 0, easeFactor: 2.5, dueAt: 0, reviews: 0
  };
  const { scheduleReview } = await import("./srs.js");
  const next = { ...previous, ...scheduleReview(previous, quality), cardId, lastReviewed: Date.now(), reviews: previous.reviews + 1 };
  await put("progress", next);
  const date = new Date().toISOString().slice(0, 10);
  const activity = await get("activity", date) || { date, reviews: 0, minutes: 0 };
  activity.reviews += 1;
  activity.minutes += Math.max(0, elapsedMs) / 60000;
  await put("activity", activity);
  return next;
}
