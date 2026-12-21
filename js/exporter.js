import { getAll, putBackup } from "./db.js";
import { validatePack } from "./importer.js";

export async function createBackup() {
  const [decks, progress, activity, notes] = await Promise.all([
    getAll("decks"), getAll("progress"), getAll("activity"), getAll("notes")
  ]);
  return { format: "tor-backup", version: 1, exportedAt: new Date().toISOString(), decks, progress, activity, notes };
}

export async function downloadBackup() {
  const backup = await createBackup();
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = `tor-backup-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return backup;
}

export async function importBackup(text) {
  let backup;
  try { backup = JSON.parse(text); } catch { throw new Error("This file is not valid JSON."); }
  if (backup?.format !== "tor-backup" || backup.version !== 1) throw new Error("This is not a supported TOR backup file.");
  for (const key of ["decks", "progress", "activity", "notes"]) {
    if (!Array.isArray(backup[key])) throw new Error(`Backup is missing its ${key} list.`);
  }
  backup.decks.forEach((deck, index) => {
    if (validatePack(deck).errors.length) throw new Error(`Backup deck ${index + 1} is invalid.`);
  });
  backup.progress.forEach((record, index) => {
    if (!record || typeof record.cardId !== "string" || !Number.isFinite(record.dueAt) || !Number.isFinite(record.interval) || !Number.isFinite(record.easeFactor) || !Number.isFinite(record.repetitions)) {
      throw new Error(`Backup progress record ${index + 1} is invalid.`);
    }
  });
  backup.activity.forEach((record, index) => {
    if (!record || typeof record.date !== "string" || !Number.isFinite(record.reviews) || !Number.isFinite(record.minutes)) {
      throw new Error(`Backup activity record ${index + 1} is invalid.`);
    }
  });
  backup.notes.forEach((record, index) => {
    if (!record || typeof record.id !== "string" || typeof record.text !== "string") throw new Error(`Backup note ${index + 1} is invalid.`);
  });
  await putBackup(backup);
  return backup;
}
