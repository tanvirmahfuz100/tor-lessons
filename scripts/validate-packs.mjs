import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const directory = new URL("../data/packs/", import.meta.url);
const files = (await readdir(directory)).filter(file => file.endsWith(".json"));
if (!files.length) throw new Error("No JSON packs found.");
const errors = [];
for (const file of files) {
  let pack;
  try { pack = JSON.parse(await readFile(new URL(file, directory), "utf8")); }
  catch (error) { errors.push(`${file}: invalid JSON (${error.message})`); continue; }
  if (!pack || typeof pack !== "object" || Array.isArray(pack)) {
    errors.push(`${file}: top-level value must be an object.`);
    continue;
  }
  if (!/^[a-z0-9][a-z0-9-]*$/.test(pack.id || "")) errors.push(`${file}: invalid or missing pack id.`);
  for (const field of ["title", "subject", "description"]) if (!pack[field]) errors.push(`${file}: missing ${field}.`);
  if (!Array.isArray(pack.chapters) || !pack.chapters.length) { errors.push(`${file}: no chapters.`); continue; }
  const chapterIds = new Set(), cardIds = new Set();
  for (const [chapterIndex, chapter] of pack.chapters.entries()) {
    if (!chapter || typeof chapter !== "object" || Array.isArray(chapter)) {
      errors.push(`${file}: chapter ${chapterIndex + 1} must be an object.`);
      continue;
    }
    if (!chapter.id || chapterIds.has(chapter.id)) errors.push(`${file}: chapter ${chapterIndex + 1} has a missing or duplicate id.`);
    chapterIds.add(chapter.id);
    if (!chapter.title || !Array.isArray(chapter.cards) || !chapter.cards.length) errors.push(`${file}: chapter ${chapter.id || chapterIndex + 1} must have a title and cards.`);
    const cards = Array.isArray(chapter.cards) ? chapter.cards : [];
    for (const [cardIndex, card] of cards.entries()) {
      const label = `${file}:${chapter.id || chapterIndex + 1}:card ${cardIndex + 1}`;
      if (!card || typeof card !== "object" || Array.isArray(card)) {
        errors.push(`${label}: must be an object.`);
        continue;
      }
      if (!card.id || cardIds.has(card.id)) errors.push(`${label}: missing or duplicate card id.`);
      cardIds.add(card.id);
      for (const field of ["hook", "body", "question", "explanation"]) if (!card[field]) errors.push(`${label}: missing ${field}.`);
      if (!Array.isArray(card.options) || card.options.length < 2) errors.push(`${label}: at least two options required.`);
      if (!Number.isInteger(card.answerIndex) || card.answerIndex < 0 || card.answerIndex >= (card.options || []).length) errors.push(`${label}: answerIndex is out of bounds.`);
      if (!card.citation || ["title", "author", "year", "section"].some(field => !card.citation[field])) errors.push(`${label}: incomplete citation.`);
    }
  }
}
if (errors.length) {
  console.error(errors.join("\n"));
  process.exitCode = 1;
} else console.log(`Validated ${files.length} learning packs.`);
