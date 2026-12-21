const REQUIRED = ["chapter", "hook", "body", "question", "option_a", "option_b", "option_c", "option_d", "answer", "explanation", "citation"];
const hasText = value => typeof value === "string" && value.trim().length > 0;

function parseCsv(text) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted && char === '"' && text[i + 1] === '"') { cell += '"'; i += 1; }
    else if (char === '"') quoted = !quoted;
    else if (!quoted && char === ",") { row.push(cell); cell = ""; }
    else if (!quoted && (char === "\n" || char === "\r")) {
      if (char === "\r" && text[i + 1] === "\n") i += 1;
      row.push(cell); if (row.some(value => value.trim())) rows.push(row);
      row = []; cell = "";
    } else cell += char;
  }
  if (quoted) throw new Error("CSV has an unclosed quoted field.");
  row.push(cell);
  if (row.some(value => value.trim())) rows.push(row);
  return rows;
}

function citationFromText(value) {
  const parts = value.split("|").map(part => part.trim());
  return { title: parts[0] || "", author: parts[1] || "", year: parts[2] || "", section: parts.slice(3).join(" | ") || "Not specified", page: "" };
}

function namespaceCardIds(pack) {
  return {
    ...pack,
    chapters: pack.chapters.map(chapter => ({
      ...chapter,
      cards: chapter.cards.map(card => ({
        ...card,
        id: `${pack.id}--${card.id}`
      }))
    }))
  };
}

export function validatePack(pack) {
  const errors = [];
  if (!pack || typeof pack !== "object" || Array.isArray(pack)) return { errors: ["Pack must be a JSON object."], pack: null };
  if (!/^[a-z0-9][a-z0-9-]*$/.test(pack.id || "")) errors.push("Pack id must use lowercase letters, numbers, and hyphens.");
  if (!hasText(pack.title)) errors.push("Pack title is required.");
  if (!hasText(pack.subject)) errors.push("Pack subject is required.");
  if (!hasText(pack.description)) errors.push("Pack description is required.");
  if (!Array.isArray(pack.chapters) || pack.chapters.length === 0) errors.push("Pack must include at least one chapter.");
  const ids = new Set();
  const chapterIds = new Set();
  const chapters = Array.isArray(pack.chapters) ? pack.chapters : [];
  chapters.forEach((chapter, chapterIndex) => {
    if (!chapter || typeof chapter !== "object" || Array.isArray(chapter)) {
      errors.push(`Chapter ${chapterIndex + 1}: expected a chapter object.`);
      return;
    }
    if (!/^[a-z0-9][a-z0-9-]*$/.test(chapter.id || "")) errors.push(`Chapter ${chapterIndex + 1}: id must use lowercase letters, numbers, and hyphens.`);
    if (!hasText(chapter.title) || !Array.isArray(chapter.cards) || !chapter.cards.length) errors.push(`Chapter ${chapterIndex + 1}: id, title, and at least one card are required.`);
    if (chapterIds.has(chapter.id)) errors.push(`Chapter ${chapterIndex + 1}: chapter id is duplicated.`);
    chapterIds.add(chapter.id);
    const cards = Array.isArray(chapter.cards) ? chapter.cards : [];
    cards.forEach((card, cardIndex) => {
      const label = `Chapter ${chapterIndex + 1}, card ${cardIndex + 1}`;
      if (!card || typeof card !== "object" || Array.isArray(card)) {
        errors.push(`${label}: expected a card object.`);
        return;
      }
      if (!/^[a-z0-9][a-z0-9-]*$/.test(card.id || "")) errors.push(`${label}: id must use lowercase letters, numbers, and hyphens.`);
      if (!card.id || ids.has(card.id)) errors.push(`${label}: card id is missing or duplicated.`);
      ids.add(card.id);
      for (const field of ["hook", "body", "question", "explanation"]) if (!hasText(card[field])) errors.push(`${label}: ${field} is required.`);
      if (!Array.isArray(card.options) || card.options.length < 2 || card.options.some(option => !hasText(option))) errors.push(`${label}: at least two non-empty options are required.`);
      if (!Number.isInteger(card.answerIndex) || card.answerIndex < 0 || card.answerIndex >= (card.options || []).length) errors.push(`${label}: answerIndex must point to an existing option.`);
      if (!card.citation || typeof card.citation !== "object" || ["title", "author", "year", "section"].some(field => !hasText(String(card.citation?.[field] ?? "")))) errors.push(`${label}: citation must include title, author, year, and section.`);
    });
  });
  return { errors, pack: errors.length ? null : pack };
}

export function parsePackFile(text, fileName = "deck.json") {
  if (fileName.toLowerCase().endsWith(".csv")) return parseCsvDeck(text, fileName);
  let data;
  try { data = JSON.parse(text); } catch { return { pack: null, errors: ["File is not valid JSON."] }; }
  const result = validatePack(data);
  return { pack: result.pack ? namespaceCardIds(result.pack) : null, errors: result.errors.map(message => `JSON: ${message}`) };
}

export function parseCsvDeck(text, fileName = "deck.csv") {
  let rows;
  try { rows = parseCsv(text); } catch (error) { return { pack: null, errors: [error.message] }; }
  if (!rows.length) return { pack: null, errors: ["CSV file is empty."] };
  const headers = rows[0].map(value => value.trim().replace(/^\uFEFF/, "").toLowerCase());
  const missing = REQUIRED.filter(field => !headers.includes(field));
  if (missing.length) return { pack: null, errors: [`Header row is missing: ${missing.join(", ")}.`] };
  const index = Object.fromEntries(headers.map((header, i) => [header, i]));
  const errors = [], cardsByChapter = new Map(), ids = new Set();
  rows.slice(1).forEach((cells, rowIndex) => {
    const line = rowIndex + 2;
    if (cells.length !== headers.length) errors.push(`Row ${line}: expected ${headers.length} columns, received ${cells.length}.`);
    const read = key => (cells[index[key]] || "").trim();
    for (const field of REQUIRED) if (!read(field)) errors.push(`Row ${line}: ${field} is required.`);
    const chapterTitle = read("chapter");
    if (!chapterTitle) return;
    const chapterId = chapterTitle.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const cardId = `${chapterId}-${rowIndex + 1}`;
    if (ids.has(cardId)) errors.push(`Row ${line}: duplicate generated id ${cardId}.`);
    ids.add(cardId);
    const options = ["option_a", "option_b", "option_c", "option_d"].map(read);
    const rawAnswer = read("answer");
    const answerIndex = /^\d+$/.test(rawAnswer) ? Number(rawAnswer) : options.findIndex(option => option.toLowerCase() === rawAnswer.toLowerCase());
    if (answerIndex < 0 || answerIndex >= options.length || !options[answerIndex]) errors.push(`Row ${line}: answer must match an option or be a zero-based option number from 0 to 3.`);
    const card = { id: cardId, hook: read("hook"), body: read("body"), question: read("question"), options, answerIndex, explanation: read("explanation"), citation: citationFromText(read("citation")) };
    if (!cardsByChapter.has(chapterTitle)) cardsByChapter.set(chapterTitle, { id: chapterId, title: chapterTitle, cards: [] });
    cardsByChapter.get(chapterTitle).cards.push(card);
  });
  const safeId = (text) => text.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "imported";
  const pack = { id: `user-${safeId(fileName.replace(/\.[^.]+$/, ""))}-${Date.now().toString(36)}`, title: fileName.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " "), subject: "My decks", description: "Imported from a flat CSV deck.", chapters: [...cardsByChapter.values()] };
  const validation = validatePack(pack);
  return { pack: errors.length || validation.errors.length ? null : namespaceCardIds(pack), errors: [...errors, ...validation.errors] };
}
