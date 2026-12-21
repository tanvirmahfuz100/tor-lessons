import { getAll, get, put, saveReview } from "./db.js";
import { dueCount } from "./srs.js";
import { parsePackFile } from "./importer.js";
import { downloadBackup, importBackup } from "./exporter.js";

const $ = selector => document.querySelector(selector);
const root = $("#view-root");
const sourceDialog = $("#source-dialog");
const sourceContent = $("#source-content");
const importDialog = $("#import-dialog");
const importContent = $("#import-content");
const toast = $("#toast");
const escapeHTML = value => String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
const pref = (key, fallback = "") => localStorage.getItem(`tor-${key}`) ?? fallback;

const state = {
  packs: [], activePack: null, chapter: null, view: "home", mode: "pathway", cardIndex: 0,
  lessonStep: 0, flipped: false, answered: false, answerIndex: null,
  reviewedIds: new Set(), progress: [], activity: [], notes: [], search: "",
  dueOnly: false, largeText: pref("large-text") === "true", unavailablePacks: [],
  match: null, matchTimer: null, startedAt: Date.now()
};

function showError(error) {
  console.error(error);
  const message = error instanceof Error ? error.message : String(error);
  root.innerHTML = `<div class="feedback error" role="alert">${escapeHTML(message)}</div>`;
}

function allCards(pack = state.activePack, chapter = state.chapter) {
  if (!pack) return [];
  return (chapter ? [chapter] : pack.chapters).flatMap(item => item.cards.map(card => ({ ...card, chapter: item, pack })));
}

function currentCards() {
  const cards = allCards();
  return state.dueOnly ? cards.filter(card => {
    const record = state.progress.find(item => item.cardId === card.id);
    return Boolean(record && record.dueAt <= Date.now());
  }) : cards;
}

function findCard(cardId) {
  for (const pack of state.packs) {
    for (const chapter of pack.chapters) {
      const card = chapter.cards.find(item => item.id === cardId);
      if (card) return { ...card, chapter, pack };
    }
  }
  return null;
}

function percentFor(chapter) {
  if (!chapter.cards.length) return 0;
  const complete = chapter.cards.filter(card => state.progress.some(item => item.cardId === card.id && item.repetitions > 0)).length;
  return Math.round(complete / chapter.cards.length * 100);
}

function updateStreak() {
  const days = new Set(state.activity.filter(item => item.reviews > 0).map(item => item.date));
  let cursor = new Date();
  let streak = 0;
  while (days.has(cursor.toISOString().slice(0, 10))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  if (!streak) {
    cursor = new Date();
    cursor.setDate(cursor.getDate() - 1);
    while (days.has(cursor.toISOString().slice(0, 10))) {
      streak += 1;
      cursor.setDate(cursor.getDate() - 1);
    }
  }
  $("#streak-count").textContent = String(streak);
  $("#due-count").textContent = String(dueCount(state.progress));
}

function subjectNames() {
  const names = new Set(["English Grammar", "Science", "Math", "Vocabulary", "Economics", "Psychology"]);
  state.packs.forEach(pack => names.add(pack.subject || "My decks"));
  return [...names];
}

function renderSubjects() {
  const query = state.search.trim().toLowerCase();
  const names = subjectNames().filter(name => !query || name.toLowerCase().includes(query) ||
    state.packs.some(pack => (pack.subject || "My decks") === name &&
      (pack.title.toLowerCase().includes(query) || pack.chapters.some(chapter => chapter.title.toLowerCase().includes(query) ||
        chapter.cards.some(card => `${card.hook} ${card.body} ${card.question}`.toLowerCase().includes(query))))));
  $("#subject-list").innerHTML = names.map(name => {
    const pack = state.packs.find(item => (item.subject || "My decks") === name);
    const count = pack ? pack.chapters.reduce((sum, chapter) => sum + chapter.cards.length, 0) : 0;
    const active = state.activePack?.subject === name;
    return `<button class="subject-link ${active ? "active" : ""}" type="button" data-subject="${escapeHTML(name)}"><span>${escapeHTML(name)}</span><small>${count ? `${count} tiles` : "Coming soon"}</small></button>`;
  }).join("") || `<p class="eyebrow">NO SUBJECTS FOUND</p>`;
}

function setPack(pack) {
  if (!pack) return;
  const route = `#/library/${encodeURIComponent(pack.id)}`;
  if (location.hash === route) applyRoute();
  else location.hash = route;
}

function applyRoute() {
  const segments = location.hash.slice(1).split("/").filter(Boolean);
  state.view = segments[0] === "library" ? "library" : "home";
  if (state.match) clearInterval(state.matchTimer);
  state.match = null;
  if (state.view === "library") {
    let packId = segments[1];
    try { packId = packId ? decodeURIComponent(packId) : ""; }
    catch { packId = ""; }
    const defaultPack = state.packs.find(pack => pack.id === "economics") || state.packs[0] || null;
    state.activePack = packId
      ? state.packs.find(pack => pack.id === packId) || defaultPack
      : state.activePack || defaultPack;
    state.chapter = null;
    state.mode = "pathway";
    state.dueOnly = false;
  }
  document.querySelector("#app-shell").dataset.view = state.view;
  document.querySelectorAll("[data-route]").forEach(link => {
    if (link.dataset.route === state.view) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  renderSubjects();
  render();
}

function renderHome() {
  const featured = state.packs.find(pack => pack.id === "economics") || state.packs[0];
  if (!featured) {
    root.innerHTML = `<section class="home-intro"><p class="eyebrow">A PRACTICE IN ATTENTION</p><h2>Make room for what matters.</h2><p>Short readings, grounded in their sources, give good ideas room to stay with you.</p></section><div class="empty-state"><h3>Your library begins here.</h3><p>Import a learning pack to start building your collection.</p><button class="button button-accent" data-action="import-deck" type="button">Import a deck</button></div>`;
    return;
  }
  const tileCount = featured.chapters.reduce((sum, chapter) => sum + chapter.cards.length, 0);
  root.innerHTML = `<section class="home-intro"><p class="eyebrow">A PRACTICE IN ATTENTION</p><h2>Make room for what matters.</h2><p>Short readings, grounded in their sources, give good ideas room to stay with you.</p></section><article class="home-feature"><div><p class="eyebrow">A PLACE TO BEGIN</p><h3>${escapeHTML(featured.title)}</h3><p>${escapeHTML(featured.description || "A pathway for ideas worth keeping.")}</p><span class="home-feature-meta">${featured.chapters.length} chapters <span aria-hidden="true">·</span> ${tileCount} readings</span></div><a class="button button-accent" href="#/library/${encodeURIComponent(featured.id)}">Open pathway <span aria-hidden="true">→</span></a></article>`;
}

function citationLine(citation) {
  return `${citation.author} (${citation.year}), ${citation.title} — ${citation.section}${citation.page ? `, ${citation.page}` : ""}`;
}

function sourceButton(card) {
  return `<button class="source-link" type="button" data-action="source" data-card="${escapeHTML(card.id)}">Verify source ↗</button>`;
}

function modeTabs() {
  const options = [["lesson", "Step-by-step"], ["flashcards", "Flashcards"], ["quiz", "Active recall"], ["match", "Match game"]];
  return `<div class="mode-tabs" role="tablist" aria-label="Study modes">${options.map(([id, label]) => `<button role="tab" aria-selected="${state.mode === id}" class="mode-tab ${state.mode === id ? "active" : ""}" type="button" data-mode="${id}">${label}</button>`).join("")}</div>`;
}

function renderPathway() {
  const pack = state.activePack;
  if (!pack) {
    root.innerHTML = `<div class="empty-state"><h3>No matching pathway</h3><p>Clear your search or import a deck to add a new course.</p><button class="button button-yellow" data-action="import-deck" type="button">Import a deck</button></div>`;
    return;
  }
  if (state.dueOnly) {
    const due = state.packs.flatMap(item => item.chapters.flatMap(chapter => chapter.cards)).filter(card => {
      const record = state.progress.find(item => item.cardId === card.id);
      return Boolean(record && record.dueAt <= Date.now());
    });
    root.innerHTML = `<div class="pathway-head"><div><p class="eyebrow">YOUR REVIEW QUEUE</p><h2>Due for review</h2><p>Recall first, then choose how confidently you remembered.</p><div class="pathway-meta"><span class="meta-chip">${due.length} tiles to revisit</span></div></div></div>${due.length ? `<div class="chapter-list">${due.map((card, index) => `<article class="chapter-card"><span class="chapter-index">${String(index + 1).padStart(2, "0")}</span><div><h4>${escapeHTML(card.hook)}</h4><p>${escapeHTML(card.pack?.title || "")} · ${escapeHTML(card.chapter?.title || "")}</p></div><button class="button button-paper button-small" data-action="review-due" data-card="${escapeHTML(card.id)}">Review</button></article>`).join("")}</div>` : `<div class="empty-state"><h3>Nothing is due.</h3><p>Every review can wait for its next interval.</p></div>`}`;
    return;
  }
  const cardMatches = state.search.trim().toLowerCase();
  const chapters = pack.chapters.filter(chapter => !cardMatches || chapter.title.toLowerCase().includes(cardMatches) ||
    chapter.cards.some(card => `${card.hook} ${card.body} ${card.question}`.toLowerCase().includes(cardMatches)));
  const total = pack.chapters.reduce((sum, chapter) => sum + chapter.cards.length, 0);
  const completed = pack.chapters.reduce((sum, chapter) => sum + chapter.cards.filter(card => state.progress.some(item => item.cardId === card.id && item.repetitions > 0)).length, 0);
  const timeMinutes = state.activity.reduce((sum, item) => sum + item.minutes, 0);
  root.innerHTML = `<div class="pathway-head"><div><p class="eyebrow">${escapeHTML(pack.subject || "MY DECK")} / LEARNING PATHWAY</p><h2>${escapeHTML(pack.title)}</h2><p>${escapeHTML(pack.description || "A pathway for ideas worth keeping.")}</p><div class="pathway-meta"><span class="meta-chip">${total} tiles</span><span class="meta-chip">${total ? Math.round(completed / total * 100) : 0}% completed</span><span class="meta-chip">${Math.round(timeMinutes)} min learned</span></div></div><button class="button button-yellow" type="button" data-action="download-pack" data-pack="${escapeHTML(pack.id)}">↓ Download offline</button></div><div class="section-label"><h3>Chapters</h3><span>${chapters.length} ${chapters.length === 1 ? "chapter" : "chapters"}</span></div>${chapters.length ? `<div class="chapter-list">${chapters.map((chapter, index) => {
    const progress = percentFor(chapter);
    const count = chapter.cards.length;
    return `<article class="chapter-card"><span class="chapter-index">${String(index + 1).padStart(2, "0")}</span><div><h4>${escapeHTML(chapter.title)}</h4><p>${count} tiles · ${progress}% complete</p><div class="progress-track" aria-label="${progress}% complete"><span style="width:${progress}%"></span></div></div><div class="chapter-actions"><button class="button button-yellow button-small" type="button" data-action="study-chapter" data-chapter="${escapeHTML(chapter.id)}">Study</button><button class="button button-paper button-small" type="button" data-action="download-chapter" data-chapter="${escapeHTML(chapter.id)}">↓ Offline</button></div></article>`;
  }).join("")}</div>` : `<div class="empty-state"><h3>No chapter matches.</h3><p>Try a different search term.</p></div>`}`;
}

function studyHeader() {
  const chapter = state.chapter;
  const cards = currentCards();
  return `<div class="pathway-head"><div><p class="eyebrow">${escapeHTML(state.activePack?.title || "REVIEW")} / ${state.dueOnly ? "REVIEW QUEUE" : "CHAPTER"}</p><h2>${escapeHTML(chapter?.title || "Due for review")}</h2><p>${cards.length} tiles · ${state.dueOnly ? "Recall what is ready to revisit." : escapeHTML(state.activePack?.description || "")}</p></div><button class="button button-paper button-small" data-action="back-pathway" type="button">← Pathway</button></div>${modeTabs()}`;
}

function currentCard() {
  const cards = currentCards();
  if (!cards.length) return null;
  return cards[(state.cardIndex + cards.length) % cards.length];
}

function cardProgress(card) {
  return `<p class="eyebrow">${escapeHTML(card.chapter?.title || "")} · TILE ${state.cardIndex + 1} / ${currentCards().length}</p>`;
}

function renderLesson() {
  const card = currentCard();
  if (!card) { root.innerHTML = `${studyHeader()}<div class="empty-state"><h3>Nothing due right now.</h3><p>Choose a chapter to keep learning.</p></div>`; return; }
  if (state.lessonStep === 0) {
    root.innerHTML = `${studyHeader()}<article class="study-card yellow-card">${cardProgress(card)}<span class="card-kicker">THE HOOK</span><h3>${escapeHTML(card.hook)}</h3><p>Start with the question this idea asks you to notice.</p></article><div class="study-controls"><button class="button button-dark" data-action="lesson-next" type="button">Read the idea →</button>${sourceButton(card)}</div>`;
  } else if (state.lessonStep === 1) {
    const note = state.notes.find(item => item.id === card.id)?.text || "";
    root.innerHTML = `${studyHeader()}<article class="study-card ${state.largeText ? "large-copy" : ""}">${cardProgress(card)}<span class="card-kicker">MICRO-READING</span><h3>${escapeHTML(card.hook)}</h3><p class="body-copy">${escapeHTML(card.body)}</p><cite>${escapeHTML(citationLine(card.citation))}</cite><div class="study-controls"><button class="button button-paper button-small" data-action="text-size" type="button">AA ${state.largeText ? "A−" : "A+"}</button>${sourceButton(card)}</div></article><label class="eyebrow" for="card-note">YOUR NOTE</label><textarea id="card-note" rows="2" class="note-field" placeholder="A thought to keep with this tile…">${escapeHTML(note)}</textarea><div class="study-controls"><button class="button button-paper" data-action="save-note" data-card="${escapeHTML(card.id)}" type="button">Save note</button><button class="button button-accent" data-action="lesson-next" type="button">Check your recall →</button></div>`;
  } else {
    root.innerHTML = `${studyHeader()}<div class="section-label"><h3>${escapeHTML(card.question)}</h3><span>Choose an answer</span></div><div class="option-list">${card.options.map((option, index) => `<button class="answer-option ${state.answered && index === card.answerIndex ? "correct" : ""} ${state.answered && index === state.answerIndex && index !== card.answerIndex ? "wrong" : ""}" data-action="answer" data-answer="${index}" type="button" ${state.answered ? "disabled" : ""}>${escapeHTML(option)}</button>`).join("")}</div>${state.answered ? `<div class="feedback ${state.answerIndex === card.answerIndex ? "" : "wrong"}">${escapeHTML(card.explanation)}<div class="confidence-row"><span>How did it feel?</span><button class="button button-paper button-small" data-action="confidence" data-confidence="guess" type="button">Guessing</button><button class="button button-yellow button-small" data-action="confidence" data-confidence="sure" type="button">Sure</button></div></div>` : `<div class="study-controls"><button class="button button-paper" data-action="dont-know" type="button">I don't know</button>${sourceButton(card)}</div>`}`;
  }
}

function renderFlashcards() {
  const card = currentCard();
  if (!card) { root.innerHTML = `${studyHeader()}<div class="empty-state"><h3>No tiles available</h3></div>`; return; }
  root.innerHTML = `${studyHeader()}<article class="study-card ${state.flipped ? "" : "yellow-card"} ${state.largeText ? "large-copy" : ""}" role="button" tabindex="0" data-action="flip" aria-label="Flip flashcard">${cardProgress(card)}<span class="card-kicker">${state.flipped ? "THE IDEA" : "QUESTION"}</span><h3>${escapeHTML(state.flipped ? card.hook : card.question)}</h3><p class="body-copy">${escapeHTML(state.flipped ? card.body : "Think of the answer, then turn the card.")}</p>${state.flipped ? `<cite>${escapeHTML(citationLine(card.citation))}</cite>` : ""}</article><div class="study-controls"><button class="button button-paper" data-action="previous-card" type="button">← Previous</button><button class="button button-yellow" data-action="flip" type="button">${state.flipped ? "Turn back" : "Flip card"}</button><button class="button button-paper" data-action="next-card" type="button">Next →</button>${sourceButton(card)}</div><p class="eyebrow">KEYBOARD: SPACE TO FLIP · ← → TO MOVE</p>`;
}

function renderQuiz() {
  const card = currentCard();
  if (!card) { root.innerHTML = `${studyHeader()}<div class="empty-state"><h3>All caught up.</h3><p>No cards are due in this pathway.</p></div>`; return; }
  root.innerHTML = `${studyHeader()}${cardProgress(card)}<div class="section-label"><h3>${escapeHTML(card.question)}</h3><span>${state.cardIndex + 1} of ${currentCards().length}</span></div><div class="option-list">${card.options.map((option, index) => `<button class="answer-option ${state.answered && index === card.answerIndex ? "correct" : ""} ${state.answered && index === state.answerIndex && index !== card.answerIndex ? "wrong" : ""}" data-action="quiz-answer" data-answer="${index}" type="button" ${state.answered ? "disabled" : ""}>${escapeHTML(option)}</button>`).join("")}</div>${state.answered ? `<div class="feedback ${state.answerIndex === card.answerIndex ? "" : "wrong"}">${escapeHTML(card.explanation)}<div class="confidence-row"><span>Confidence?</span><button class="button button-paper button-small" data-action="confidence" data-confidence="guess" type="button">Guessing</button><button class="button button-yellow button-small" data-action="confidence" data-confidence="sure" type="button">Sure</button></div></div>` : `<div class="study-controls"><button class="button button-paper" data-action="dont-know" type="button">I don't know</button>${sourceButton(card)}</div>`}`;
}

function renderMatch() {
  if (!state.match) {
    const cards = currentCards().slice(0, 4);
    if (cards.length < 2) { root.innerHTML = `${studyHeader()}<div class="empty-state"><h3>A matching round needs two tiles.</h3><p>Add or choose a longer chapter.</p></div>`; return; }
    const tiles = cards.flatMap((card, index) => [
      { key: String(index), pair: card.id, label: card.hook },
      { key: `${index}-answer`, pair: card.id, label: card.options[card.answerIndex] }
    ]).sort(() => Math.random() - 0.5);
    state.match = { tiles, selected: [], paired: new Set(), seconds: 60, ended: false };
    state.matchTimer = window.setInterval(() => {
      if (!state.match || state.match.ended) return;
      state.match.seconds -= 1;
      if (state.match.seconds <= 0) { state.match.seconds = 0; state.match.ended = true; clearInterval(state.matchTimer); }
      renderMatch();
    }, 1000);
  }
  const game = state.match;
  const done = game.paired.size === game.tiles.length / 2;
  if (done) { game.ended = true; clearInterval(state.matchTimer); }
  root.innerHTML = `${studyHeader()}<p class="match-timer">${game.ended ? (done ? "Round complete" : "Time") : `${game.seconds}s`} <span class="eyebrow">/ MATCH THE HOOK TO ITS ANSWER</span></p><div class="match-grid">${game.tiles.map(tile => {
    const paired = game.paired.has(tile.pair), selected = game.selected.includes(tile.key);
    return `<button class="match-tile ${paired ? "paired" : ""}" type="button" data-action="match-pick" data-key="${escapeHTML(tile.key)}" ${paired || game.ended ? "disabled" : ""}>${escapeHTML(tile.label)}</button>`;
  }).join("")}</div><div class="study-controls"><button class="button button-yellow" data-action="new-match" type="button">${game.ended ? "Play again" : "Restart round"}</button>${done ? `<span class="meta-chip">All pairs matched</span>` : ""}</div>`;
  if (game.selected.length === 1) {
    const chosen = game.tiles.find(tile => tile.key === game.selected[0]);
    const element = root.querySelector(`[data-key="${CSS.escape(chosen.key)}"]`);
    element?.classList.add("selected");
  }
}

function render() {
  updateStreak();
  if (state.view === "home") renderHome();
  else if (state.mode === "pathway") renderPathway();
  else if (state.mode === "lesson") renderLesson();
  else if (state.mode === "flashcards") renderFlashcards();
  else if (state.mode === "quiz") renderQuiz();
  else if (state.mode === "match") renderMatch();
  else if (state.mode === "stats") renderStats();
}

function renderStats() {
  const total = state.packs.flatMap(pack => pack.chapters.flatMap(chapter => chapter.cards)).length;
  const learned = state.progress.filter(item => item.repetitions > 0).length;
  const now = Date.now();
  const due = state.progress.filter(item => item.dueAt <= now).length;
  const soon = state.progress.filter(item => item.dueAt > now && item.dueAt <= now + 7 * 86400000).length;
  const minutes = Math.round(state.activity.reduce((sum, item) => sum + item.minutes, 0));
  const horizon = state.progress.filter(item => item.dueAt > now).reduce((max, item) => Math.max(max, item.dueAt), now);
  const horizonDays = Math.max(0, Math.ceil((horizon - now) / 86400000));
  const today = new Date();
  const start = new Date(today.getFullYear(), today.getMonth(), 1);
  const offset = (start.getDay() + 6) % 7;
  const daysInMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
  const dates = new Set(state.activity.filter(item => item.reviews > 0).map(item => item.date));
  const cells = [...Array(offset).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)];
  root.innerHTML = `<div class="pathway-head"><div><p class="eyebrow">YOUR KNOWLEDGE BANK</p><h2>Memory, in motion.</h2><p>A view of what is held, what is returning, and the time you have spent learning.</p></div><button class="button button-paper button-small" data-action="back-pathway" type="button">← Pathway</button></div><div class="stats-grid"><div class="stat-card"><strong>${learned}<span> / ${total}</span></strong><span>tiles learned</span></div><div class="stat-card"><strong>${due}</strong><span>due now</span></div><div class="stat-card"><strong>${soon}</strong><span>returning this week</span></div><div class="stat-card"><strong>${horizonDays}d</strong><span>memory horizon</span></div><div class="stat-card"><strong>${minutes}</strong><span>minutes learned</span></div><div class="stat-card"><strong>${$("#streak-count").textContent}</strong><span>current day streak</span></div></div><div class="section-label"><h3>${today.toLocaleDateString(undefined, { month: "long", year: "numeric" })}</h3><span>Monthly practice</span></div><div class="calendar-labels"><span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span><span>S</span></div><div class="calendar" aria-label="Monthly learning calendar">${cells.map(day => {
    if (!day) return `<span></span>`;
    const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    return `<span class="calendar-cell ${dates.has(date) ? "learned" : ""} ${day === today.getDate() ? "today" : ""}" title="${date}${dates.has(date) ? " — practiced" : ""}"></span>`;
  }).join("")}</div>`;
}

async function refreshData() {
  [state.progress, state.activity, state.notes] = await Promise.all([getAll("progress"), getAll("activity"), getAll("notes")]);
  updateStreak();
}

async function loadPacks() {
  const catalogResponse = await fetch("./data/index.json");
  if (!catalogResponse.ok) throw new Error(`Catalog could not be loaded (${catalogResponse.status}).`);
  const catalog = await catalogResponse.json();
  const cachedPack = async entry => {
    if (!("caches" in window)) return null;
    const cache = await caches.open("tor-downloads-v1");
    const fullPack = await cache.match(new URL(entry.path, location.href).href);
    if (fullPack) return fullPack.json();
    const chapterManifest = await cache.match(new URL(`./data/offline/${entry.id}.json`, location.href).href);
    return chapterManifest ? chapterManifest.json() : null;
  };
  const packResults = await Promise.all(catalog.packs.map(async entry => {
    try {
      if (!navigator.onLine) {
        const cached = await cachedPack(entry);
        return cached ? { ...cached, url: entry.path } : null;
      }
      const response = await fetch(entry.path);
      if (!response.ok) throw new Error(`${entry.title} could not be loaded (${response.status}).`);
      return { ...(await response.json()), url: entry.path };
    } catch {
      try {
        const cached = await cachedPack(entry);
        return cached ? { ...cached, url: entry.path } : null;
      } catch { return null; }
    }
  }));
  state.unavailablePacks = catalog.packs.filter((_, index) => !packResults[index]).map(entry => entry.title);
  const builtIn = packResults.filter(Boolean);
  const userDecks = await getAll("decks");
  state.packs = [...builtIn, ...userDecks];
  if (!location.hash) history.replaceState(null, "", `${location.pathname}${location.search}#/home`);
  applyRoute();
  if (state.unavailablePacks.length) {
    root.insertAdjacentHTML("afterbegin", `<div class="feedback" role="status">Not saved for offline study: ${state.unavailablePacks.map(escapeHTML).join(", ")}. Reconnect and download these pathways to keep them available offline.</div>`);
  }
}

function resetCardState() {
  state.cardIndex = 0;
  state.lessonStep = 0;
  state.flipped = false;
  state.answered = false;
  state.answerIndex = null;
}

function answerCard(index) {
  state.answerIndex = index;
  state.answered = true;
  render();
}

async function recordRecall(confidence) {
  const card = currentCard();
  if (!card) return;
  const correct = state.answerIndex === card.answerIndex;
  const quality = !correct ? 1 : confidence === "sure" ? 5 : 3;
  const elapsed = Date.now() - state.startedAt;
  await saveReview(card.id, quality, elapsed);
  state.reviewedIds.add(card.id);
  state.startedAt = Date.now();
  state.cardIndex = state.dueOnly
    ? state.cardIndex % Math.max(currentCards().length, 1)
    : (state.cardIndex + 1) % Math.max(currentCards().length, 1);
  resetCardState();
  await refreshData();
  render();
}

function showSource(card) {
  sourceContent.innerHTML = `<p class="eyebrow">SOURCE RECORD / ${escapeHTML(card.pack?.title || "")}</p><h2>Verify this idea.</h2><p>${escapeHTML(card.hook)}</p><div class="source-details">${escapeHTML(citationLine(card.citation))}</div><p><strong>Passage used:</strong> ${escapeHTML(card.citation.section)}${card.citation.page ? ` (${escapeHTML(card.citation.page)})` : ""}</p><p class="eyebrow">The reading above is a concise paraphrase for study. Consult the cited source to verify wording and context.</p>`;
  sourceDialog.showModal();
}

function downloadOffline(url, label, chapterId = null) {
  if (!url) {
    notify("This imported deck is already saved on this device and does not have a hosted download file.", true);
    return;
  }
  if (!navigator.serviceWorker?.controller) {
    notify("Offline downloads are available after opening this site over HTTPS or localhost and reloading once.", true);
    return;
  }
  const packUrl = new URL(url, location.href).href;
  if (chapterId) navigator.serviceWorker.controller.postMessage({ type: "DOWNLOAD_CHAPTER", url: packUrl, chapterId });
  else navigator.serviceWorker.controller.postMessage({ type: "DOWNLOAD_URLS", urls: [packUrl] });
  notify(`Saving ${label} for offline study.`);
}

function beginImport(file) {
  const reader = new FileReader();
  reader.onload = () => {
    const result = parsePackFile(String(reader.result), file.name);
    if (!result.pack) {
      importContent.innerHTML = `<p class="eyebrow">DECK IMPORT / CHECK REQUIRED</p><h2>We found some issues.</h2><p>Nothing has been saved. Correct these fields and try again.</p><div class="import-errors">${result.errors.map(error => `<p>${escapeHTML(error)}</p>`).join("")}</div><form method="dialog"><button class="button button-dark">Close</button></form>`;
    } else {
      importContent.innerHTML = `<p class="eyebrow">DECK IMPORT / PREVIEW</p><h2>${escapeHTML(result.pack.title)}</h2><p>${result.pack.chapters.length} chapters · ${result.pack.chapters.reduce((sum, chapter) => sum + chapter.cards.length, 0)} cards · Subject: ${escapeHTML(result.pack.subject)}</p><div class="import-preview">${result.pack.chapters.map(chapter => `<p><strong>${escapeHTML(chapter.title)}</strong> — ${chapter.cards.length} cards</p>`).join("")}</div><div class="study-controls"><button class="button button-paper" data-action="cancel-import" type="button">Cancel</button><button class="button button-yellow" data-action="save-import" type="button">Save to this device</button></div>`;
      importContent.dataset.pack = JSON.stringify(result.pack);
    }
    importDialog.showModal();
  };
  reader.onerror = () => notify("The selected file could not be read.", true);
  reader.readAsText(file);
}

root.addEventListener("click", async event => {
  const target = event.target.closest("button");
  if (!target) return;
  const action = target.dataset.action;
  try {
    if (target.dataset.mode) {
      state.mode = target.dataset.mode;
      state.dueOnly = false;
      if (state.mode === "match") state.match = null;
      resetCardState(); render();
    } else if (action === "study-chapter") {
      state.chapter = state.activePack.chapters.find(chapter => chapter.id === target.dataset.chapter);
      state.mode = "lesson"; state.dueOnly = false; resetCardState(); render();
    } else if (action === "back-pathway") {
      state.mode = "pathway"; state.chapter = null; state.dueOnly = false; state.match = null; clearInterval(state.matchTimer); render();
    } else if (action === "lesson-next") {
      state.lessonStep += 1; state.answered = false; render();
    } else if (action === "text-size") {
      state.largeText = !state.largeText; localStorage.setItem("tor-large-text", String(state.largeText)); render();
    } else if (action === "save-note") {
      const id = target.dataset.card, text = $("#card-note").value;
      if (text.trim()) await put("notes", { id, text, updatedAt: Date.now() });
      else {
        const note = state.notes.find(item => item.id === id);
        if (note) {
          const db = await import("./db.js");
          await db.remove("notes", id);
        }
      }
      await refreshData();
      target.textContent = "Saved";
    } else if (action === "answer" || action === "quiz-answer") {
      answerCard(Number(target.dataset.answer));
    } else if (action === "dont-know") {
      state.answerIndex = -1; state.answered = true;
      const card = currentCard();
      await saveReview(card.id, 0, Date.now() - state.startedAt);
      state.cardIndex = state.dueOnly
        ? state.cardIndex % Math.max(currentCards().length, 1)
        : (state.cardIndex + 1) % Math.max(currentCards().length, 1);
      resetCardState(); await refreshData(); render();
    } else if (action === "confidence") {
      await recordRecall(target.dataset.confidence);
    } else if (action === "source") {
      const card = findCard(target.dataset.card);
      if (card) showSource(card);
    } else if (action === "flip") {
      state.flipped = !state.flipped; render();
    } else if (action === "next-card" || action === "previous-card") {
      const count = currentCards().length;
      state.cardIndex = (state.cardIndex + (action === "next-card" ? 1 : count - 1)) % Math.max(1, count);
      state.flipped = false; render();
    } else if (action === "download-pack") {
      downloadOffline(state.activePack.url, state.activePack.title);
    } else if (action === "download-chapter") {
      const chapter = state.activePack.chapters.find(item => item.id === target.dataset.chapter);
      downloadOffline(state.activePack.url, chapter?.title || target.dataset.chapter, target.dataset.chapter);
    } else if (action === "review-due") {
      const card = findCard(target.dataset.card);
      if (card) {
        state.activePack = card.pack; state.chapter = card.chapter; state.mode = "quiz"; state.dueOnly = true;
        const dueCards = currentCards();
        state.cardIndex = Math.max(0, dueCards.findIndex(item => item.id === card.id));
        resetCardState(); renderSubjects(); render();
      }
    } else if (action === "match-pick") {
      if (!state.match || state.match.ended) return;
      const game = state.match;
      if (game.selected.includes(target.dataset.key)) return;
      game.selected.push(target.dataset.key);
      if (game.selected.length === 2) {
        const [first, second] = game.selected.map(key => game.tiles.find(tile => tile.key === key));
        if (first.pair === second.pair) {
          game.paired.add(first.pair); game.selected = [];
          if (game.paired.size === game.tiles.length / 2) {
            game.ended = true; clearInterval(state.matchTimer);
            for (const cardId of game.paired) await saveReview(cardId, 4, 60000 - game.seconds * 1000);
            await refreshData();
          }
        } else {
          renderMatch();
          root.querySelectorAll(`[data-key="${CSS.escape(first.key)}"], [data-key="${CSS.escape(second.key)}"]`).forEach(node => node.classList.add("strike"));
          window.setTimeout(() => { if (state.match) { state.match.selected = []; renderMatch(); } }, 650);
          return;
        }
      }
      renderMatch();
    } else if (action === "new-match") {
      clearInterval(state.matchTimer); state.match = null; renderMatch();
    } else if (action === "cancel-import") {
      importDialog.close();
    } else if (action === "save-import") {
      const pack = JSON.parse(importContent.dataset.pack);
      await put("decks", pack);
      importDialog.close();
      await loadPacks();
      setPack(state.packs.find(item => item.id === pack.id));
    } else if (action === "import-deck") {
      $("#deck-file").click();
    }
  } catch (error) { showError(error); }
});

$("#subject-list").addEventListener("click", event => {
  const button = event.target.closest("[data-subject]");
  if (!button) return;
  const pack = state.packs.find(item => item.subject === button.dataset.subject);
  if (pack) setPack(pack);
  else {
    state.activePack = null; state.chapter = null; state.mode = "pathway"; renderSubjects();
    root.innerHTML = `<div class="empty-state"><h3>${escapeHTML(button.dataset.subject)} is ready for your ideas.</h3><p>Import a deck to build this pathway.</p><button class="button button-yellow" data-action="import-deck" type="button">Import a deck</button></div>`;
  }
});

$("#search").addEventListener("input", event => {
  state.search = event.target.value;
  renderSubjects();
  if (state.mode === "pathway") renderPathway();
});
$("#review-queue").addEventListener("click", () => { state.mode = "pathway"; state.chapter = null; state.dueOnly = true; render(); });
$("#show-stats").addEventListener("click", () => { state.mode = "stats"; state.dueOnly = false; render(); });
$("#import-deck").addEventListener("click", () => $("#deck-file").click());
$("#deck-file").addEventListener("change", event => {
  const file = event.target.files?.[0];
  if (file) beginImport(file);
  event.target.value = "";
});
$("#export-backup").addEventListener("click", async () => {
  try { await downloadBackup(); } catch (error) { showError(error); }
});
$("#import-backup").addEventListener("click", () => $("#backup-file").click());
$("#backup-file").addEventListener("change", event => {
  const file = event.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const result = await importBackup(String(reader.result));
      notify(`Backup restored: ${result.decks.length} custom decks and ${result.progress.length} card records.`);
      await refreshData(); await loadPacks();
    } catch (error) { notify(`Backup was not imported: ${error.message}`, true); }
  };
  reader.onerror = () => notify("The selected backup could not be read.", true);
  reader.readAsText(file);
  event.target.value = "";
});
$("#theme-toggle").addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
  document.documentElement.dataset.theme = next;
  localStorage.setItem("tor-theme", next);
  document.querySelector('meta[name="theme-color"]').content = next === "dark" ? "#0E0E0E" : "#F5F3EE";
  $("#theme-toggle").setAttribute("aria-label", `Switch to ${next === "light" ? "dark" : "light"} mode`);
});

window.addEventListener("hashchange", applyRoute);

document.addEventListener("keydown", event => {
  if ((event.target instanceof Element && event.target.matches("input,textarea,button")) || sourceDialog.open || importDialog.open) return;
  if (state.mode !== "flashcards") return;
  if (event.code === "Space" || event.key === "Enter") { event.preventDefault(); state.flipped = !state.flipped; render(); }
  else if (event.key === "ArrowRight") { event.preventDefault(); state.cardIndex = (state.cardIndex + 1) % Math.max(currentCards().length, 1); state.flipped = false; render(); }
  else if (event.key === "ArrowLeft") { event.preventDefault(); state.cardIndex = (state.cardIndex + currentCards().length - 1) % Math.max(currentCards().length, 1); state.flipped = false; render(); }
});

window.addEventListener("online", () => setOffline(false));
window.addEventListener("offline", () => setOffline(true));
function setOffline(isOffline) {
  const status = $("#offline-status");
  status.classList.toggle("is-offline", isOffline);
  status.querySelector("span").textContent = isOffline ? "Offline" : "Online";
}

let toastTimer;
function notify(message, isError = false) {
  toast.textContent = message;
  toast.classList.toggle("is-error", isError);
  toast.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { toast.hidden = true; }, 4500);
}

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.addEventListener("message", event => {
    if (event.data?.type === "DOWNLOAD_COMPLETE") notify("The requested material is ready for offline study.");
    if (event.data?.type === "DOWNLOAD_FAILED") notify(`Offline download failed: ${event.data.message}`, true);
  });
}

async function init() {
  const theme = pref("theme", "light");
  document.documentElement.dataset.theme = theme === "dark" ? "dark" : "light";
  document.querySelector('meta[name="theme-color"]').content = theme === "dark" ? "#0E0E0E" : "#F5F3EE";
  $("#theme-toggle").setAttribute("aria-label", `Switch to ${theme === "dark" ? "light" : "dark"} mode`);
  setOffline(!navigator.onLine);
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    navigator.serviceWorker.register("./sw.js").catch(error => console.error("Service worker registration failed.", error));
  }
  try {
    await refreshData();
    await loadPacks();
  } catch (error) {
    showError(error);
  }
}

init();
