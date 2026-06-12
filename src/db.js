const DB_NAME = "alex-speaking-journal";
const DB_VERSION = 1;
const ENTRY_STORE = "entries";
const LEGACY_STORAGE_KEY = "alex-speaking-journal-entries";
const MIGRATION_KEY = "alex-speaking-journal-indexeddb-migrated";

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(ENTRY_STORE)) {
        const store = database.createObjectStore(ENTRY_STORE, { keyPath: "id" });
        store.createIndex("date", "date");
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function runTransaction(mode, callback) {
  return openDatabase().then(
    (database) =>
      new Promise((resolve, reject) => {
        const transaction = database.transaction(ENTRY_STORE, mode);
        const store = transaction.objectStore(ENTRY_STORE);
        let result;

        transaction.oncomplete = () => {
          database.close();
          resolve(result);
        };
        transaction.onerror = () => {
          database.close();
          reject(transaction.error);
        };
        transaction.onabort = () => {
          database.close();
          reject(transaction.error);
        };

        result = callback(store);
      }),
  );
}

function dataUrlToBlob(dataUrl) {
  if (!dataUrl?.startsWith("data:")) return null;
  const [metadata, encoded] = dataUrl.split(",");
  const mimeType = metadata.match(/data:(.*?);base64/)?.[1] || "audio/webm";
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  return new Blob([bytes], { type: mimeType });
}

export async function migrateLegacyEntries(normalizeEntry) {
  if (localStorage.getItem(MIGRATION_KEY)) return;

  try {
    const legacyEntries = JSON.parse(localStorage.getItem(LEGACY_STORAGE_KEY)) || [];
    if (legacyEntries.length) {
      const database = await openDatabase();
      await new Promise((resolve, reject) => {
        const transaction = database.transaction(ENTRY_STORE, "readwrite");
        const store = transaction.objectStore(ENTRY_STORE);

        legacyEntries.forEach((legacyEntry) => {
          const normalized = normalizeEntry(legacyEntry);
          store.put({
            ...normalized,
            audioBlob: dataUrlToBlob(legacyEntry.audioData),
            audioData: undefined,
          });
        });

        transaction.oncomplete = resolve;
        transaction.onerror = () => reject(transaction.error);
      });
      database.close();
    }

    localStorage.removeItem(LEGACY_STORAGE_KEY);
    localStorage.setItem(MIGRATION_KEY, "true");
  } catch (error) {
    console.warn("Legacy journal migration was skipped.", error);
  }
}

export async function getEntries() {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(ENTRY_STORE, "readonly");
    const request = transaction.objectStore(ENTRY_STORE).getAll();

    request.onsuccess = () => {
      const entries = request.result.sort(
        (first, second) =>
          new Date(second.updatedAt || second.date) -
          new Date(first.updatedAt || first.date),
      );
      database.close();
      resolve(entries);
    };
    request.onerror = () => {
      database.close();
      reject(request.error);
    };
  });
}

export function putEntry(entry) {
  return runTransaction("readwrite", (store) => store.put(entry));
}

export function removeEntry(id) {
  return runTransaction("readwrite", (store) => store.delete(id));
}
