const root = document.querySelector("#view-root");
const shell = document.querySelector("#app-shell");
const $ = selector => document.querySelector(selector);

function go(action) {
  if (location.hash.startsWith("#/library")) return action();
  addEventListener("hashchange", () => setTimeout(action), { once: true });
  location.hash = "#/library";
}

const bar = document.createElement("nav");
bar.className = "tabbar";
bar.setAttribute("aria-label", "Mobile navigation");
bar.innerHTML = ["Home", "Library", "Review", "Progress"]
  .map(name => `<button type="button" data-tab="${name}">${name}</button>`).join("");
document.body.append(bar);

function mark(name) {
  bar.querySelectorAll("button").forEach(button => {
    if (button.dataset.tab === name) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
}

bar.addEventListener("click", event => {
  const tab = event.target.dataset.tab;
  if (!tab) return;
  if (tab === "Home") location.hash = "#/home";
  else if (tab === "Library") go(() => root.querySelector('[data-action="back-pathway"]')?.click());
  else go(() => $(tab === "Review" ? "#review-queue" : "#show-stats").click());
  mark(tab);
  scrollTo(0, 0);
});

function addHomeCards() {
  const intro = root.querySelector(".home-intro");
  if (!intro) return;
  const grid = document.createElement("div");
  grid.className = "subject-grid";
  document.querySelectorAll("#subject-list [data-subject]").forEach(source => {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "subject-card";
    const name = document.createElement("span");
    name.textContent = source.dataset.subject;
    const count = document.createElement("small");
    count.textContent = source.querySelector("small").textContent;
    card.append(name, count);
    card.onclick = () => go(() =>
      $(`#subject-list [data-subject="${CSS.escape(source.dataset.subject)}"]`)?.click());
    grid.append(card);
  });
  intro.after(grid);
}

function addSessionBar() {
  const match = root.textContent.match(/TILE (\d+) \/ (\d+)/);
  const top = document.createElement("div");
  top.className = "session-top";
  const current = match ? Number(match[1]) : 0;
  const total = match ? Number(match[2]) : 0;
  const parts = Array.from({ length: total }, (_, index) =>
    `<i class="${index < current ? "done" : ""}"></i>`).join("");
  top.innerHTML = `<button type="button" data-action="back-pathway" aria-label="Close">✕</button><div class="segments">${parts}</div>`;
  root.prepend(top);
}

function addStartButton() {
  const buttons = [...root.querySelectorAll('[data-action="study-chapter"]')];
  if (!buttons.length) return;
  const next = buttons.find(button =>
    !button.closest(".chapter-card").textContent.includes("100% complete")) || buttons[0];
  const start = document.createElement("button");
  start.type = "button";
  start.className = "button start-bar";
  start.dataset.action = "study-chapter";
  start.dataset.chapter = next.dataset.chapter;
  start.textContent = "Start learning";
  root.append(start);
}

function decorate() {
  const studying = Boolean(root.querySelector(".mode-tabs"));
  document.body.classList.toggle("studying", studying);
  if (shell.dataset.view === "home") {
    mark("Home");
    addHomeCards();
  } else if (studying) {
    addSessionBar();
  } else {
    addStartButton();
  }
}

const observer = new MutationObserver(() => {
  decorate();
  observer.takeRecords();
});
observer.observe(root, { childList: true });
