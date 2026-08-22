/* ---------- Presets ---------- */
const PRESETS = {
  "Spirits": [
    "Gin", "Vodka", "White Rum", "Aged Rum", "Overproof Rum",
    "Bourbon", "Rye Whiskey", "Scotch", "Irish Whiskey",
    "Tequila Blanco", "Tequila Reposado", "Mezcal", "Cognac / Brandy"
  ],
  "Liqueurs & Modifiers": [
    "Dry Vermouth", "Sweet Vermouth", "Campari", "Aperol",
    "Triple Sec / Cointreau", "Amaretto", "Green Chartreuse", "Yellow Chartreuse",
    "Maraschino Liqueur", "Coffee Liqueur", "Elderflower Liqueur", "Crème de Cassis",
    "Crème de Violette", "Falernum"
  ],
  "Mixers": [
    "Tonic Water", "Club Soda", "Ginger Beer", "Ginger Ale",
    "Simple Syrup", "Rich Demerara Syrup", "Lime Juice", "Lemon Juice",
    "Orange Juice", "Cranberry Juice", "Pineapple Juice", "Grenadine",
    "Egg Whites", "Cream / Half-and-Half"
  ],
  "Bitters": [
    "Angostura Bitters", "Peychaud's Bitters", "Orange Bitters",
    "Chocolate / Mole Bitters", "Celery Bitters", "Grapefruit Bitters"
  ]
};
const CATEGORY_ORDER = Object.keys(PRESETS);

/* ---------- State ---------- */
const LOCAL_KEY = "cabinet.data.v1";
const CRED_KEY = "cabinet.gh.v1";

let state = loadLocal() || { items: seedItems(), updatedAt: 0 };
let creds = JSON.parse(localStorage.getItem(CRED_KEY) || "null") || { token: "", gistId: "" };

function seedItems() {
  const items = [];
  CATEGORY_ORDER.forEach((cat) => {
    PRESETS[cat].forEach((name) => {
      items.push({ id: uid(), category: cat, name, brand: "", inStock: false, custom: false });
    });
  });
  return items;
}

function uid() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

function loadLocal() {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) { return null; }
}

function saveLocal() {
  state.updatedAt = Date.now();
  localStorage.setItem(LOCAL_KEY, JSON.stringify(state));
  scheduleGistSave();
}

/* ---------- GitHub Gist sync ---------- */
const GIST_FILENAME = "cabinet-data.json";
let gistSaveTimer = null;

function ghHeaders() {
  return {
    "Authorization": `Bearer ${creds.token}`,
    "Accept": "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28"
  };
}

function scheduleGistSave() {
  if (!creds.token || !creds.gistId) return;
  clearTimeout(gistSaveTimer);
  gistSaveTimer = setTimeout(pushToGist, 1200);
}

async function pushToGist() {
  if (!creds.token || !creds.gistId) return;
  try {
    const res = await fetch(`https://api.github.com/gists/${creds.gistId}`, {
      method: "PATCH",
      headers: ghHeaders(),
      body: JSON.stringify({ files: { [GIST_FILENAME]: { content: JSON.stringify(state) } } })
    });
    if (!res.ok) throw new Error(await res.text());
    setSyncStatus("ok", "Synced just now");
  } catch (e) {
    setSyncStatus("warn", "Sync failed — will retry next change");
  }
}

async function pullFromGist() {
  if (!creds.token || !creds.gistId) return;
  setSyncStatus("idle", "Checking for updates…");
  try {
    const res = await fetch(`https://api.github.com/gists/${creds.gistId}`, { headers: ghHeaders() });
    if (!res.ok) throw new Error(await res.text());
    const gist = await res.json();
    const file = gist.files && gist.files[GIST_FILENAME];
    if (!file || !file.content) { setSyncStatus("warn", "Gist has no cabinet data yet"); return; }
    const remote = JSON.parse(file.content);
    if ((remote.updatedAt || 0) > (state.updatedAt || 0)) {
      state = remote;
      localStorage.setItem(LOCAL_KEY, JSON.stringify(state));
      renderAll();
      setSyncStatus("ok", "Pulled newer data from Gist");
    } else {
      setSyncStatus("ok", "Already up to date");
    }
  } catch (e) {
    setSyncStatus("warn", "Couldn't reach GitHub — using local copy");
  }
}

async function createGist() {
  if (!creds.token) { setSyncStatus("warn", "Add a token first"); return; }
  setSyncStatus("idle", "Creating your gist…");
  try {
    const res = await fetch("https://api.github.com/gists", {
      method: "POST",
      headers: ghHeaders(),
      body: JSON.stringify({
        description: "The Cabinet — home bar inventory (private)",
        public: false,
        files: { [GIST_FILENAME]: { content: JSON.stringify(state) } }
      })
    });
    if (!res.ok) throw new Error(await res.text());
    const gist = await res.json();
    creds.gistId = gist.id;
    persistCreds();
    setSyncStatus("ok", "Gist created and connected");
    renderSyncShareId();
  } catch (e) {
    setSyncStatus("warn", "Couldn't create gist — check your token's Gist permission");
  }
}

function persistCreds() {
  localStorage.setItem(CRED_KEY, JSON.stringify(creds));
}

function setSyncStatus(kind, text) {
  const el = document.getElementById("sync-status");
  if (!el) return;
  el.className = `sync-status ${kind}`;
  el.textContent = text;
}

function renderSyncShareId() {
  const el = document.getElementById("sync-share-id");
  if (!el) return;
  if (creds.gistId) {
    el.className = "sync-status ok";
    el.textContent = `Gist ID: ${creds.gistId} (tap to copy)`;
    el.onclick = () => {
      navigator.clipboard.writeText(creds.gistId).then(() => showToast("Gist ID copied"));
    };
  } else {
    el.className = "sync-status idle";
    el.textContent = "Connect this device first";
    el.onclick = null;
  }
}

/* ---------- Rendering: Cabinet ---------- */
function renderAll() {
  renderCategories();
  updatePromptPreview();
  renderSyncShareId();
}

function renderCategories() {
  const container = document.getElementById("category-sections");
  const filter = document.getElementById("filter-input").value.trim().toLowerCase();
  const stockOnly = document.getElementById("stock-only-toggle").checked;
  container.innerHTML = "";

  CATEGORY_ORDER.forEach((cat) => {
    const items = state.items
      .filter((it) => it.category === cat)
      .filter((it) => !filter || it.name.toLowerCase().includes(filter) || it.brand.toLowerCase().includes(filter))
      .filter((it) => !stockOnly || it.inStock)
      .sort((a, b) => a.name.localeCompare(b.name));

    const section = document.createElement("section");
    section.className = "category-section";

    const inStockCount = state.items.filter((it) => it.category === cat && it.inStock).length;
    section.innerHTML = `
      <h2 class="category-title">${cat} <span class="category-count">${inStockCount} in stock</span></h2>
      <div class="rows"></div>
      <div class="chip-row"></div>
      <form class="add-row-form">
        <input type="text" placeholder="Add something not listed…" />
        <button type="submit">Add</button>
      </form>
    `;

    const rowsEl = section.querySelector(".rows");
    items.forEach((it) => rowsEl.appendChild(buildRow(it)));

    const chipsEl = section.querySelector(".chip-row");
    PRESETS[cat].forEach((name) => {
      const existing = state.items.find((it) => it.category === cat && it.name === name);
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "chip" + (existing && existing.inStock ? " added" : "");
      chip.textContent = existing && existing.inStock ? `✓ ${name}` : `+ ${name}`;
      chip.addEventListener("click", () => {
        let item = state.items.find((it) => it.category === cat && it.name === name);
        if (!item) {
          item = { id: uid(), category: cat, name, brand: "", inStock: true, custom: false };
          state.items.push(item);
        } else {
          item.inStock = !item.inStock;
        }
        saveLocal();
        fireStamp();
        renderCategories();
        updatePromptPreview();
      });
      chipsEl.appendChild(chip);
    });

    const form = section.querySelector(".add-row-form");
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const input = form.querySelector("input");
      const name = input.value.trim();
      if (!name) return;
      state.items.push({ id: uid(), category: cat, name, brand: "", inStock: true, custom: true });
      input.value = "";
      saveLocal();
      fireStamp();
      renderCategories();
      updatePromptPreview();
    });

    container.appendChild(section);
  });
}

function buildRow(item) {
  const row = document.createElement("div");
  row.className = "ledger-row";

  const check = document.createElement("button");
  check.type = "button";
  check.className = "stock-check" + (item.inStock ? " checked" : "");
  check.setAttribute("aria-label", `Mark ${item.name} ${item.inStock ? "out of" : "in"} stock`);
  check.addEventListener("click", () => {
    item.inStock = !item.inStock;
    saveLocal();
    fireStamp();
    renderCategories();
    updatePromptPreview();
  });

  const main = document.createElement("div");
  main.className = "row-main";

  const nameEl = document.createElement("div");
  nameEl.className = "row-name" + (item.inStock ? "" : " not-stocked");
  nameEl.textContent = item.name;

  const brandInput = document.createElement("input");
  brandInput.className = "row-brand-input";
  brandInput.placeholder = "brand / notes (optional)";
  brandInput.value = item.brand;
  brandInput.addEventListener("change", () => {
    item.brand = brandInput.value.trim();
    saveLocal();
    updatePromptPreview();
  });

  main.appendChild(nameEl);
  main.appendChild(brandInput);

  row.appendChild(check);
  row.appendChild(main);

  if (item.custom) {
    const removeBtn = document.createElement("button");
    removeBtn.className = "row-remove";
    removeBtn.textContent = "✕";
    removeBtn.setAttribute("aria-label", `Remove ${item.name}`);
    removeBtn.addEventListener("click", () => {
      state.items = state.items.filter((it) => it.id !== item.id);
      saveLocal();
      renderCategories();
      updatePromptPreview();
    });
    row.appendChild(removeBtn);
  }

  return row;
}

/* ---------- Ask / prompt builder ---------- */
function buildPrompt() {
  const ask = document.getElementById("ask-input").value.trim() || "Suggest a cocktail I'd like";
  const onlyStock = document.getElementById("opt-nonstock").checked;
  const wantSourced = document.getElementById("opt-sourced").checked;

  const byCat = {};
  CATEGORY_ORDER.forEach((cat) => {
    byCat[cat] = state.items
      .filter((it) => it.category === cat && it.inStock)
      .map((it) => it.brand ? `${it.name} (${it.brand})` : it.name);
  });

  let lines = [];
  lines.push(`${ask}`);
  lines.push("");
  lines.push("Here's what's currently in my cabinet:");
  CATEGORY_ORDER.forEach((cat) => {
    if (byCat[cat].length) {
      lines.push(`${cat}: ${byCat[cat].join(", ")}`);
    }
  });
  lines.push("");
  if (onlyStock) {
    lines.push("Please only suggest cocktails I can make entirely with what's listed above (or with trivial substitutions I likely have, like water or ice).");
  }
  if (wantSourced) {
    lines.push("Please anchor any recipe to a reputable, named cocktail source (e.g. a known compendium, bartender, or cocktail book/site) rather than inventing one, and tell me which source it's from.");
  }
  return lines.join("\n");
}

function updatePromptPreview() {
  const el = document.getElementById("prompt-preview");
  if (el) el.textContent = buildPrompt();
}

/* ---------- UI plumbing ---------- */
function fireStamp() {
  const overlay = document.getElementById("stamp-overlay");
  overlay.classList.remove("fire");
  void overlay.offsetWidth; // restart animation
  overlay.classList.add("fire");
}

function showToast(msg) {
  const toast = document.getElementById("toast");
  toast.textContent = msg;
  toast.classList.add("show");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => toast.classList.remove("show"), 2200);
}

function setupTabs() {
  const tabs = document.querySelectorAll(".tab");
  tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      tabs.forEach((t) => { t.classList.remove("active"); t.setAttribute("aria-selected", "false"); });
      tab.classList.add("active");
      tab.setAttribute("aria-selected", "true");
      document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
      document.getElementById(`view-${tab.dataset.view}`).classList.add("active");
      if (tab.dataset.view === "ask") updatePromptPreview();
    });
  });
}

function setupCabinetControls() {
  document.getElementById("filter-input").addEventListener("input", renderCategories);
  document.getElementById("stock-only-toggle").addEventListener("change", renderCategories);
}

function setupAskControls() {
  document.getElementById("ask-input").addEventListener("input", updatePromptPreview);
  document.getElementById("opt-nonstock").addEventListener("change", updatePromptPreview);
  document.getElementById("opt-sourced").addEventListener("change", updatePromptPreview);

  document.getElementById("build-prompt-btn").addEventListener("click", async () => {
    const text = buildPrompt();
    try {
      await navigator.clipboard.writeText(text);
      showToast("Prompt copied — opening Claude…");
    } catch (e) {
      showToast("Couldn't copy automatically — prompt is in the preview box above");
    }
    fireStamp();
    window.open("https://claude.ai/new", "_blank");
  });
}

function setupSyncControls() {
  document.getElementById("gh-token").value = creds.token || "";
  document.getElementById("gh-gist-id").value = creds.gistId || "";
  if (creds.token && creds.gistId) {
    document.getElementById("sync-first-run").style.display = "none";
  }
  renderSyncShareId();

  document.getElementById("sync-save-btn").addEventListener("click", async () => {
    const token = document.getElementById("gh-token").value.trim();
    const gistId = document.getElementById("gh-gist-id").value.trim();
    if (!token) { setSyncStatus("warn", "Paste a token first"); return; }
    creds.token = token;
    creds.gistId = gistId;
    persistCreds();

    if (!creds.gistId) {
      await createGist();
    } else {
      await pullFromGist();
    }
    document.getElementById("gh-gist-id").value = creds.gistId;
    document.getElementById("sync-first-run").style.display = "none";
  });
}

/* ---------- Init ---------- */
window.addEventListener("DOMContentLoaded", () => {
  setupTabs();
  setupCabinetControls();
  setupAskControls();
  setupSyncControls();
  renderAll();

  if (creds.token && creds.gistId) {
    pullFromGist();
  }

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
});
