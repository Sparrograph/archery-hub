(() => {
  "use strict";

  const STORAGE_KEY = "bueskytterhub-notebook-v1";
  const SCHEMA_VERSION = 1;
  const MAX_ARROWS_PER_SET = 48;

  const BOW_CLASSES = [
    { value: "barebow", label: "Barebow" },
    { value: "recurve", label: "Recurve" },
    { value: "compound", label: "Compound" },
    { value: "tradisjonell", label: "Tradisjonell / langbue" },
    { value: "historisk", label: "Historisk / instinktiv" },
  ];

  const SESSION_TYPES = [
    "Teknikk",
    "Mengde",
    "Poengrunde",
    "Stevne",
    "Felt / 3D",
    "Tuning / test",
    "Annet",
  ];

  const ARROW_STATUSES = [
    { key: "ok", label: "OK", short: "OK" },
    { key: "check", label: "Sjekk", short: "Sjekk" },
    { key: "repair", label: "Reparer", short: "Reparer" },
    { key: "retired", label: "Ute / borte", short: "Ute" },
  ];

  const VALID_STATUS_KEYS = new Set(ARROW_STATUSES.map((s) => s.key));

  function makeId(prefix) {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return `${prefix}-${crypto.randomUUID()}`;
    }
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function todayIso() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function daysAgoIso(days) {
    const d = new Date();
    d.setDate(d.getDate() - days);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function formatDateNo(iso) {
    const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return String(iso || "–");
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    try {
      return new Intl.DateTimeFormat("nb-NO", {
        day: "numeric",
        month: "short",
        year: "numeric",
      }).format(d);
    } catch {
      return `${m[3]}.${m[2]}.${m[1]}`;
    }
  }

  function parseDistanceNum(str) {
    const m = String(str || "").replace(",", ".").match(/\d+(?:\.\d+)?/);
    return m ? Number(m[0]) : Number.POSITIVE_INFINITY;
  }

  function isCrawlBow(bowClass) {
    return ["barebow", "tradisjonell", "historisk"].includes(
      String(bowClass || "").toLowerCase()
    );
  }

  function bowClassLabel(val) {
    const found = BOW_CLASSES.find((b) => b.value === val);
    return found ? found.label : val || "Bue";
  }

  function statusLabel(key) {
    const found = ARROW_STATUSES.find((s) => s.key === key);
    return found ? found.label : "OK";
  }

  function csvCell(val) {
    let s = String(val ?? "");
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  }

  function emptyStore() {
    return {
      schemaVersion: SCHEMA_VERSION,
      bows: [],
      arrowSets: [],
      sessions: [],
      liveCounter: { count: 0, updatedAt: null },
    };
  }

  function normalizeArrows(count, existing) {
    const safeCount = Math.max(1, Math.min(MAX_ARROWS_PER_SET, Number(count) || 12));
    const map = new Map();
    if (Array.isArray(existing)) {
      existing.forEach((a) => {
        const num = Number(a?.num);
        if (Number.isInteger(num) && num >= 1) {
          map.set(num, {
            num,
            status: VALID_STATUS_KEYS.has(a.status) ? a.status : "ok",
            note: String(a.note || ""),
          });
        }
      });
    }
    const out = [];
    for (let i = 1; i <= safeCount; i += 1) {
      out.push(map.get(i) || { num: i, status: "ok", note: "" });
    }
    return out;
  }

  function sanitizeStore(raw) {
    const src = raw && typeof raw === "object" && raw.data && typeof raw.data === "object"
      ? raw.data
      : raw;

    if (!src || typeof src !== "object") return emptyStore();

    const bows = Array.isArray(src.bows)
      ? src.bows
          .filter((b) => b && typeof b === "object")
          .map((b) => ({
            id: String(b.id || makeId("bow")),
            name: String(b.name || "Uten navn"),
            bowClass: String(b.bowClass || "barebow"),
            riser: String(b.riser || ""),
            limbs: String(b.limbs || ""),
            drawLength: String(b.drawLength || ""),
            stringSpec: String(b.stringSpec || ""),
            braceHeight: String(b.braceHeight || ""),
            tiller: String(b.tiller || ""),
            nockPoint: String(b.nockPoint || ""),
            restPlunger: String(b.restPlunger || ""),
            extras: String(b.extras || ""),
            notes: String(b.notes || ""),
            marks: Array.isArray(b.marks)
              ? b.marks
                  .filter((m) => m && typeof m === "object")
                  .map((m) => ({
                    id: String(m.id || makeId("mark")),
                    distance: String(m.distance || ""),
                    value: String(m.value || ""),
                    note: String(m.note || ""),
                  }))
              : [],
            updatedAt: String(b.updatedAt || new Date().toISOString()),
          }))
      : [];

    const arrowSets = Array.isArray(src.arrowSets)
      ? src.arrowSets
          .filter((s) => s && typeof s === "object")
          .map((s) => {
            const count = Math.max(1, Math.min(MAX_ARROWS_PER_SET, Number(s.count) || 12));
            return {
              id: String(s.id || makeId("arrset")),
              name: String(s.name || "Pilsett"),
              brandModel: String(s.brandModel || ""),
              material: String(s.material || "Karbon"),
              spine: String(s.spine || ""),
              length: String(s.length || ""),
              pointWeight: String(s.pointWeight || ""),
              fletching: String(s.fletching || ""),
              nock: String(s.nock || ""),
              notes: String(s.notes || ""),
              count,
              arrows: normalizeArrows(count, s.arrows),
              updatedAt: String(s.updatedAt || new Date().toISOString()),
            };
          })
      : [];

    const sessions = Array.isArray(src.sessions)
      ? src.sessions
          .filter((x) => x && typeof x === "object")
          .map((x) => ({
            id: String(x.id || makeId("sess")),
            date: /^\d{4}-\d{2}-\d{2}$/.test(String(x.date || "")) ? String(x.date) : todayIso(),
            location: String(x.location || ""),
            type: String(x.type || "Teknikk"),
            bowId: String(x.bowId || ""),
            bowName: String(x.bowName || ""),
            arrowSetId: String(x.arrowSetId || ""),
            arrowSetName: String(x.arrowSetName || ""),
            arrows: Math.max(0, Math.round(Number(x.arrows) || 0)),
            round: String(x.round || ""),
            score: String(x.score || ""),
            weather: String(x.weather || ""),
            workedWell: String(x.workedWell || ""),
            nextFocus: String(x.nextFocus || ""),
            createdAt: String(x.createdAt || new Date().toISOString()),
          }))
          .sort((a, b) => (b.date !== a.date ? b.date.localeCompare(a.date) : b.createdAt.localeCompare(a.createdAt)))
      : [];

    const liveCount = Math.max(0, Math.round(Number(src.liveCounter?.count) || 0));

    return {
      schemaVersion: SCHEMA_VERSION,
      bows,
      arrowSets,
      sessions,
      liveCounter: {
        count: liveCount,
        updatedAt: src.liveCounter?.updatedAt ? String(src.liveCounter.updatedAt) : null,
      },
    };
  }

  function loadStore() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return emptyStore();
      return sanitizeStore(JSON.parse(raw));
    } catch {
      return emptyStore();
    }
  }

  let store = loadStore();
  let boundContainer = null;
  let storageError = "";

  const ui = {
    subtab: "sessions", // "sessions" | "bows" | "arrows" | "backup"
    showSessionForm: false,
    editingSessionId: null,
    draftArrows: null,
    usedLiveCounter: false,
    sessionFilterBow: "",
    sessionFilterType: "",
    sessionFilterQuery: "",
    showBowForm: false,
    editingBowId: null,
    showArrowSetForm: false,
    editingArrowSetId: null,
    selectedArrowBySet: {},
    pendingImport: null,
    confirmReset: false,
    notice: null,
  };

  function updateTabCount() {
    const badge = document.getElementById("count-notebook");
    if (badge) badge.textContent = String(store.sessions.length);
  }

  function saveStore() {
    storageError = "";
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    } catch {
      storageError =
        "Nettleseren tillater ikke lokal lagring akkurat nå (eller lagringen er full). Ta en JSON-backup for å unngå tap av data.";
    }
    updateTabCount();
  }

  function getStats() {
    const cut7 = daysAgoIso(6);
    const cut30 = daysAgoIso(29);
    let arrows7 = 0;
    let arrows30 = 0;

    store.sessions.forEach((s) => {
      if (s.date >= cut7) arrows7 += s.arrows;
      if (s.date >= cut30) arrows30 += s.arrows;
    });

    const arrowCounts = { ok: 0, check: 0, repair: 0, retired: 0 };
    store.arrowSets.forEach((set) => {
      set.arrows.forEach((a) => {
        arrowCounts[a.status] = (arrowCounts[a.status] || 0) + 1;
      });
    });

    return {
      arrows7,
      arrows30,
      sessionsTotal: store.sessions.length,
      bowsTotal: store.bows.length,
      arrowSetsTotal: store.arrowSets.length,
      arrowCounts,
    };
  }

  function getSummaryText() {
    const st = getStats();
    const parts = [
      `${st.sessionsTotal} ${st.sessionsTotal === 1 ? "økt" : "økter"}`,
      `${st.arrows30} piler siste 30 dager`,
      `${st.bowsTotal} ${st.bowsTotal === 1 ? "bueoppsett" : "bueoppsett"}`,
      `${st.arrowSetsTotal} pilsett`,
    ];
    return `Lokal notatblokk · ${parts.join(" · ")}`;
  }

  function getFilteredSessions() {
    const q = ui.sessionFilterQuery.trim().toLowerCase();
    return store.sessions.filter((s) => {
      if (ui.sessionFilterBow && s.bowId !== ui.sessionFilterBow) return false;
      if (ui.sessionFilterType && s.type !== ui.sessionFilterType) return false;
      if (q) {
        const hay = [
          s.date,
          s.location,
          s.type,
          s.bowName,
          s.arrowSetName,
          s.round,
          s.score,
          s.weather,
          s.workedWell,
          s.nextFocus,
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function setNotice(type, text) {
    ui.notice = { type, text };
  }

  function renderNotice() {
    const blocks = [];
    if (storageError) {
      blocks.push(`<div class="nb-notice is-error" role="alert">${escapeHtml(storageError)}</div>`);
    }
    if (ui.notice) {
      blocks.push(`
        <div class="nb-notice is-${escapeHtml(ui.notice.type)}" role="status">
          <span>${escapeHtml(ui.notice.text)}</span>
          <button type="button" class="nb-notice-close" data-nb-action="dismiss-notice" aria-label="Lukk melding">✕</button>
        </div>
      `);
    }
    return blocks.join("");
  }

  function renderSessionForm() {
    const editing = ui.editingSessionId
      ? store.sessions.find((s) => s.id === ui.editingSessionId)
      : null;

    const val = (k, fallback = "") => (editing ? editing[k] ?? fallback : fallback);
    const arrowDefault = editing
      ? String(editing.arrows)
      : ui.draftArrows != null
      ? String(ui.draftArrows)
      : "";

    const bowOpts =
      `<option value="">Ikke valgt</option>` +
      store.bows
        .map(
          (b) =>
            `<option value="${escapeHtml(b.id)}" ${val("bowId") === b.id ? "selected" : ""}>${escapeHtml(b.name)} (${escapeHtml(bowClassLabel(b.bowClass))})</option>`
        )
        .join("");

    const arrowOpts =
      `<option value="">Ikke valgt</option>` +
      store.arrowSets
        .map(
          (a) =>
            `<option value="${escapeHtml(a.id)}" ${val("arrowSetId") === a.id ? "selected" : ""}>${escapeHtml(a.name)}${a.spine ? ` · ${escapeHtml(a.spine)}` : ""}</option>`
        )
        .join("");

    const typeOpts = SESSION_TYPES.map(
      (t) => `<option value="${escapeHtml(t)}" ${val("type", "Teknikk") === t ? "selected" : ""}>${escapeHtml(t)}</option>`
    ).join("");

    return `
      <form class="nb-card nb-form" data-nb-form="session-form" id="nb-session-form">
        <div class="nb-card-head">
          <h3>${editing ? "Rediger treningsøkt" : "Ny treningsøkt"}</h3>
          <button type="button" class="nb-btn nb-btn-ghost" data-nb-action="cancel-session">Avbryt</button>
        </div>
        <div class="nb-grid">
          <label class="nb-field">
            <span>Dato *</span>
            <input type="date" name="date" required value="${escapeHtml(val("date", todayIso()))}" />
          </label>
          <label class="nb-field">
            <span>Økttype</span>
            <select name="type">${typeOpts}</select>
          </label>
          <label class="nb-field">
            <span>Antall piler</span>
            <input type="number" name="arrows" min="0" max="2000" step="1" inputmode="numeric" placeholder="f.eks. 72" value="${escapeHtml(arrowDefault)}" />
          </label>
          <label class="nb-field">
            <span>Sted / bane</span>
            <input type="text" name="location" placeholder="f.eks. Innehall, utebane" value="${escapeHtml(val("location"))}" />
          </label>
          <label class="nb-field">
            <span>Bueoppsett</span>
            <select name="bowId">${bowOpts}</select>
          </label>
          <label class="nb-field">
            <span>Pilsett</span>
            <select name="arrowSetId">${arrowOpts}</select>
          </label>
          <label class="nb-field">
            <span>Runde / avstand</span>
            <input type="text" name="round" placeholder="f.eks. 18 m · 40 cm" value="${escapeHtml(val("round"))}" />
          </label>
          <label class="nb-field">
            <span>Poengsum (valgfritt)</span>
            <input type="text" name="score" placeholder="f.eks. 492 / 600" value="${escapeHtml(val("score"))}" />
          </label>
          <label class="nb-field nb-col-span-2">
            <span>Vær / vind / forhold</span>
            <input type="text" name="weather" placeholder="f.eks. Inne, vindstille, lett sidevind" value="${escapeHtml(val("weather"))}" />
          </label>
          <label class="nb-field nb-col-span-2">
            <span>Hva fungerte bra / observasjoner</span>
            <textarea name="workedWell" rows="2" placeholder="Ankring, slipp, gruppering, følelse...">${escapeHtml(val("workedWell"))}</textarea>
          </label>
          <label class="nb-field nb-col-span-2">
            <span>Fokus neste økt</span>
            <textarea name="nextFocus" rows="2" placeholder="Én konkret ting å ta med videre...">${escapeHtml(val("nextFocus"))}</textarea>
          </label>
        </div>
        <div class="nb-form-actions">
          ${ui.usedLiveCounter && !editing ? `<span class="nb-hint">Hurtigtelleren nullstilles når økten lagres.</span>` : ""}
          <button type="submit" class="nb-btn nb-btn-primary">${editing ? "Lagre endringer" : "Lagre økt"}</button>
        </div>
      </form>
    `;
  }

  function renderSessionsListHtml() {
    const items = getFilteredSessions();
    if (store.sessions.length === 0) {
      return `
        <div class="nb-empty">
          Ingen økter logget ennå. Bruk hurtigtelleren over på trening, eller klikk <strong>Ny treningsøkt</strong> for å legge inn den første.
        </div>
      `;
    }
    if (items.length === 0) {
      return `<div class="nb-empty">Ingen økter matcher filteret.</div>`;
    }

    return items
      .map((s) => {
        const meta = [s.location, s.bowName, s.arrowSetName, s.round, s.weather].filter(Boolean);
        return `
          <article class="nb-card nb-session-card">
            <div class="nb-session-top">
              <div class="nb-session-title-wrap">
                <span class="nb-date">${escapeHtml(formatDateNo(s.date))}</span>
                <span class="nb-pill-tag">${escapeHtml(s.type)}</span>
                ${s.score ? `<span class="nb-pill-tag is-gold">${escapeHtml(s.score)}</span>` : ""}
              </div>
              <div class="nb-session-right">
                <span class="nb-arrow-total">${s.arrows} piler</span>
                <button type="button" class="nb-btn nb-btn-small" data-nb-action="edit-session" data-id="${escapeHtml(s.id)}">Rediger</button>
                <button type="button" class="nb-btn nb-btn-small nb-btn-danger" data-nb-action="delete-session" data-id="${escapeHtml(s.id)}">Slett</button>
              </div>
            </div>
            ${meta.length ? `<div class="nb-meta-line">${escapeHtml(meta.join(" · "))}</div>` : ""}
            ${s.workedWell ? `<p class="nb-note-line"><strong>Observasjoner:</strong> ${escapeHtml(s.workedWell)}</p>` : ""}
            ${s.nextFocus ? `<p class="nb-note-line"><strong>Neste fokus:</strong> ${escapeHtml(s.nextFocus)}</p>` : ""}
          </article>
        `;
      })
      .join("");
  }

  function renderSessionsTab() {
    const filterBowOpts =
      `<option value="">Alle bueoppsett</option>` +
      store.bows
        .map(
          (b) =>
            `<option value="${escapeHtml(b.id)}" ${ui.sessionFilterBow === b.id ? "selected" : ""}>${escapeHtml(b.name)}</option>`
        )
        .join("");

    const filterTypeOpts =
      `<option value="">Alle økttyper</option>` +
      SESSION_TYPES.map(
        (t) => `<option value="${escapeHtml(t)}" ${ui.sessionFilterType === t ? "selected" : ""}>${escapeHtml(t)}</option>`
      ).join("");

    return `
      <div class="nb-card nb-counter-card">
        <div class="nb-counter-head">
          <div>
            <div class="nb-counter-label">Hurtigteller (piler i pågående økt)</div>
            <div class="nb-counter-value" id="nb-live-count">${store.liveCounter.count}</div>
          </div>
          <div class="nb-counter-btns">
            <button type="button" class="nb-btn" data-nb-counter="-1" aria-label="Trekk fra én pil">−1</button>
            <button type="button" class="nb-btn nb-btn-accent" data-nb-counter="+3">+3</button>
            <button type="button" class="nb-btn nb-btn-accent" data-nb-counter="+6">+6</button>
            <button type="button" class="nb-btn nb-btn-accent" data-nb-counter="+12">+12</button>
            <button type="button" class="nb-btn nb-btn-primary" data-nb-counter="use">Logg økt</button>
            <button type="button" class="nb-btn nb-btn-ghost" data-nb-counter="reset">Nullstill</button>
          </div>
        </div>
      </div>

      <div class="nb-section-bar">
        <h3>Treningshistorikk</h3>
        ${!ui.showSessionForm ? `<button type="button" class="nb-btn nb-btn-primary" data-nb-action="toggle-session-form">+ Ny treningsøkt</button>` : ""}
      </div>

      ${ui.showSessionForm ? renderSessionForm() : ""}

      ${store.sessions.length > 0 ? `
        <div class="nb-filter-row">
          <input type="search" data-nb-filter="query" placeholder="Søk i notater, sted eller runde..." value="${escapeHtml(ui.sessionFilterQuery)}" />
          <select data-nb-filter="bow" aria-label="Filtrer på bueoppsett">${filterBowOpts}</select>
          <select data-nb-filter="type" aria-label="Filtrer på økttype">${filterTypeOpts}</select>
        </div>
      ` : ""}

      <div id="nb-sessions-list" class="nb-stack">
        ${renderSessionsListHtml()}
      </div>
    `;
  }

  function renderBowForm() {
    const editing = ui.editingBowId
      ? store.bows.find((b) => b.id === ui.editingBowId)
      : null;
    const val = (k, fallback = "") => (editing ? editing[k] ?? fallback : fallback);

    const classOpts = BOW_CLASSES.map(
      (c) => `<option value="${escapeHtml(c.value)}" ${val("bowClass", "barebow") === c.value ? "selected" : ""}>${escapeHtml(c.label)}</option>`
    ).join("");

    return `
      <form class="nb-card nb-form" data-nb-form="bow-form" id="nb-bow-form">
        <div class="nb-card-head">
          <h3>${editing ? "Rediger bueoppsett" : "Nytt bueoppsett"}</h3>
          <button type="button" class="nb-btn nb-btn-ghost" data-nb-action="cancel-bow">Avbryt</button>
        </div>
        <div class="nb-grid">
          <label class="nb-field">
            <span>Navn på oppsett *</span>
            <input type="text" name="name" required placeholder="f.eks. Inne 18 m, Ute skive, Felt" value="${escapeHtml(val("name"))}" />
          </label>
          <label class="nb-field">
            <span>Bueklasse</span>
            <select name="bowClass">${classOpts}</select>
          </label>
          <label class="nb-field">
            <span>Håndstykke / riser</span>
            <input type="text" name="riser" placeholder="Modell, lengde, farge" value="${escapeHtml(val("riser"))}" />
          </label>
          <label class="nb-field">
            <span>Lemmer &amp; pundstyrke</span>
            <input type="text" name="limbs" placeholder="f.eks. Medium 30# · 68&quot;" value="${escapeHtml(val("limbs"))}" />
          </label>
          <label class="nb-field">
            <span>Trekklengde</span>
            <input type="text" name="drawLength" placeholder="f.eks. 27&quot;" value="${escapeHtml(val("drawLength"))}" />
          </label>
          <label class="nb-field">
            <span>Streng (type / lengde / tråder)</span>
            <input type="text" name="stringSpec" placeholder="f.eks. Fast Flight+ · 16 tråder" value="${escapeHtml(val("stringSpec"))}" />
          </label>
          <label class="nb-field">
            <span>Strengehøyde (brace height)</span>
            <input type="text" name="braceHeight" placeholder="f.eks. 22,5 cm" value="${escapeHtml(val("braceHeight"))}" />
          </label>
          <label class="nb-field">
            <span>Tiller (øvre / nedre)</span>
            <input type="text" name="tiller" placeholder="f.eks. +3 mm" value="${escapeHtml(val("tiller"))}" />
          </label>
          <label class="nb-field">
            <span>Nockpunkt</span>
            <input type="text" name="nockPoint" placeholder="f.eks. +5 mm over" value="${escapeHtml(val("nockPoint"))}" />
          </label>
          <label class="nb-field">
            <span>Pilhylle &amp; button / plunger</span>
            <input type="text" name="restPlunger" placeholder="Type, fjærstivhet, innstilling" value="${escapeHtml(val("restPlunger"))}" />
          </label>
          <label class="nb-field nb-col-span-2">
            <span>Vekter, stabilisatorer, sikte eller avtrekker</span>
            <input type="text" name="extras" placeholder="Valgfritt utstyr knyttet til dette oppsettet" value="${escapeHtml(val("extras"))}" />
          </label>
          <label class="nb-field nb-col-span-2">
            <span>Notater (tuning, bareskaft, strengeservice)</span>
            <textarea name="notes" rows="2" placeholder="Siste justeringer og ting å huske...">${escapeHtml(val("notes"))}</textarea>
          </label>
        </div>
        <div class="nb-form-actions">
          <button type="submit" class="nb-btn nb-btn-primary">${editing ? "Lagre endringer" : "Lagre bueoppsett"}</button>
        </div>
      </form>
    `;
  }

  function renderBowsTab() {
    const cards = store.bows
      .map((b) => {
        const isCrawl = isCrawlBow(b.bowClass);
        const markColLabel = isCrawl ? "Crawl / grep" : "Siktemerke";
        const markPlaceholder = isCrawl ? "f.eks. 28 mm / 3 fingre" : "f.eks. 4.8 · hakk 2";

        const specs = [
          ["Håndstykke", b.riser],
          ["Lemmer", b.limbs],
          ["Trekklengde", b.drawLength],
          ["Streng", b.stringSpec],
          ["Strengehøyde", b.braceHeight],
          ["Tiller", b.tiller],
          ["Nockpunkt", b.nockPoint],
          ["Pilhylle / button", b.restPlunger],
          ["Vekter / annet", b.extras],
        ].filter(([, v]) => v);

        const sortedMarks = [...b.marks].sort(
          (a, c) => parseDistanceNum(a.distance) - parseDistanceNum(c.distance)
        );

        const markRows = sortedMarks
          .map(
            (m) => `
              <tr>
                <td><strong>${escapeHtml(m.distance)}</strong></td>
                <td class="nb-mono">${escapeHtml(m.value)}</td>
                <td class="nb-muted">${escapeHtml(m.note || "–")}</td>
                <td class="nb-col-del">
                  <button type="button" class="nb-icon-btn" data-nb-action="delete-mark" data-bow-id="${escapeHtml(b.id)}" data-mark-id="${escapeHtml(m.id)}" aria-label="Slett merke">✕</button>
                </td>
              </tr>
            `
          )
          .join("");

        return `
          <article class="nb-card nb-bow-card">
            <div class="nb-card-head">
              <div>
                <h3>${escapeHtml(b.name)}</h3>
                <span class="nb-pill-tag">${escapeHtml(bowClassLabel(b.bowClass))}</span>
              </div>
              <div class="nb-card-actions">
                <button type="button" class="nb-btn nb-btn-small" data-nb-action="edit-bow" data-id="${escapeHtml(b.id)}">Rediger</button>
                <button type="button" class="nb-btn nb-btn-small" data-nb-action="duplicate-bow" data-id="${escapeHtml(b.id)}">Dupliser</button>
                <button type="button" class="nb-btn nb-btn-small nb-btn-danger" data-nb-action="delete-bow" data-id="${escapeHtml(b.id)}">Slett</button>
              </div>
            </div>

            ${specs.length ? `
              <dl class="nb-specs">
                ${specs.map(([k, v]) => `<div><dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd></div>`).join("")}
              </dl>
            ` : `<p class="nb-muted nb-small">Ingen tekniske mål lagt inn ennå.</p>`}

            ${b.notes ? `<p class="nb-note-line"><strong>Notater:</strong> ${escapeHtml(b.notes)}</p>` : ""}

            <div class="nb-marks-box">
              <h4>Avstandsmerker · ${escapeHtml(markColLabel)}</h4>
              ${markRows ? `
                <div class="table-wrap">
                  <table class="nb-table">
                    <thead>
                      <tr>
                        <th>Avstand</th>
                        <th>${escapeHtml(markColLabel)}</th>
                        <th>Notat</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>${markRows}</tbody>
                  </table>
                </div>
              ` : `<p class="nb-muted nb-small">Ingen avstandsmerker lagret for denne buen ennå.</p>`}

              <form class="nb-mark-add" data-nb-form="mark-form" data-bow-id="${escapeHtml(b.id)}">
                <input type="text" name="distance" required placeholder="Avstand (f.eks. 18 m)" />
                <input type="text" name="value" required placeholder="${escapeHtml(markPlaceholder)}" />
                <input type="text" name="note" placeholder="Notat (valgfritt)" />
                <button type="submit" class="nb-btn nb-btn-accent">+ Legg til</button>
              </form>
            </div>
          </article>
        `;
      })
      .join("");

    return `
      <div class="nb-section-bar">
        <h3>Mine buer &amp; oppsett</h3>
        ${!ui.showBowForm ? `<button type="button" class="nb-btn nb-btn-primary" data-nb-action="toggle-bow-form">+ Nytt bueoppsett</button>` : ""}
      </div>

      ${ui.showBowForm ? renderBowForm() : ""}

      <div class="nb-stack">
        ${cards || `<div class="nb-empty">Du har ikke lagt inn noen bueoppsett ennå. Lagre gjerne egne profiler for inne, ute eller felt – med avstandsmerker for crawl eller sikte.</div>`}
      </div>
    `;
  }

  function renderArrowSetForm() {
    const editing = ui.editingArrowSetId
      ? store.arrowSets.find((s) => s.id === ui.editingArrowSetId)
      : null;
    const val = (k, fallback = "") => (editing ? editing[k] ?? fallback : fallback);

    const materials = ["Karbon", "Aluminium", "Aluminium/karbon (A/C)", "Tre", "Annet"];
    const matOpts = materials
      .map((m) => `<option value="${escapeHtml(m)}" ${val("material", "Karbon") === m ? "selected" : ""}>${escapeHtml(m)}</option>`)
      .join("");

    return `
      <form class="nb-card nb-form" data-nb-form="arrowset-form" id="nb-arrowset-form">
        <div class="nb-card-head">
          <h3>${editing ? "Rediger pilsett" : "Nytt pilsett"}</h3>
          <button type="button" class="nb-btn nb-btn-ghost" data-nb-action="cancel-arrowset">Avbryt</button>
        </div>
        <div class="nb-grid">
          <label class="nb-field">
            <span>Navn på pilsett *</span>
            <input type="text" name="name" required placeholder="f.eks. Innepiler, Ute karbon" value="${escapeHtml(val("name"))}" />
          </label>
          <label class="nb-field">
            <span>Antall nummererte piler (1–${MAX_ARROWS_PER_SET})</span>
            <input type="number" name="count" min="1" max="${MAX_ARROWS_PER_SET}" required value="${escapeHtml(val("count", 12))}" />
          </label>
          <label class="nb-field">
            <span>Merke &amp; modell</span>
            <input type="text" name="brandModel" placeholder="f.eks. Easton, Skylon..." value="${escapeHtml(val("brandModel"))}" />
          </label>
          <label class="nb-field">
            <span>Materiale</span>
            <select name="material">${matOpts}</select>
          </label>
          <label class="nb-field">
            <span>Spine</span>
            <input type="text" name="spine" placeholder="f.eks. 700 / 800" value="${escapeHtml(val("spine"))}" />
          </label>
          <label class="nb-field">
            <span>Lengde</span>
            <input type="text" name="length" placeholder="f.eks. 28&quot; eller 71 cm" value="${escapeHtml(val("length"))}" />
          </label>
          <label class="nb-field">
            <span>Spissvekt</span>
            <input type="text" name="pointWeight" placeholder="f.eks. 100 gr" value="${escapeHtml(val("pointWeight"))}" />
          </label>
          <label class="nb-field">
            <span>Fjør / vanes &amp; farge</span>
            <input type="text" name="fletching" placeholder="f.eks. Spin-wings / 2&quot; hvit og blå" value="${escapeHtml(val("fletching"))}" />
          </label>
          <label class="nb-field">
            <span>Nocktype / farge</span>
            <input type="text" name="nock" placeholder="f.eks. Pin nock orange" value="${escapeHtml(val("nock"))}" />
          </label>
          <label class="nb-field nb-col-span-2">
            <span>Notater om pilsettet</span>
            <textarea name="notes" rows="2" placeholder="Lim, inserts, vektkontroll, observasjoner...">${escapeHtml(val("notes"))}</textarea>
          </label>
        </div>
        <div class="nb-form-actions">
          <button type="submit" class="nb-btn nb-btn-primary">${editing ? "Lagre endringer" : "Opprett pilsett"}</button>
        </div>
      </form>
    `;
  }

  function renderArrowsTab() {
    const cards = store.arrowSets
      .map((set) => {
        const counts = { ok: 0, check: 0, repair: 0, retired: 0 };
        set.arrows.forEach((a) => {
          counts[a.status] = (counts[a.status] || 0) + 1;
        });

        const selectedNum = ui.selectedArrowBySet[set.id] || null;
        const selectedArrow = selectedNum
          ? set.arrows.find((a) => a.num === selectedNum)
          : null;

        const specs = [
          ["Merke", set.brandModel],
          ["Materiale", set.material],
          ["Spine", set.spine],
          ["Lengde", set.length],
          ["Spissvekt", set.pointWeight],
          ["Fjør", set.fletching],
          ["Nock", set.nock],
        ].filter(([, v]) => v);

        const tiles = set.arrows
          .map((a) => {
            const isSelected = a.num === selectedNum;
            const hasNote = Boolean(a.note.trim());
            return `
              <button
                type="button"
                class="nb-arrow-tile is-${escapeHtml(a.status)}${isSelected ? " is-selected" : ""}${hasNote ? " has-note" : ""}"
                data-nb-action="select-arrow"
                data-set-id="${escapeHtml(set.id)}"
                data-arrow-num="${a.num}"
                aria-pressed="${String(isSelected)}"
                title="Pil #${a.num}: ${escapeHtml(statusLabel(a.status))}${hasNote ? ` – ${escapeHtml(a.note)}` : ""}"
              >
                <span class="nb-arrow-num">#${a.num}</span>
                <span class="nb-arrow-state">${escapeHtml(ARROW_STATUSES.find((s) => s.key === a.status)?.short || "OK")}</span>
                ${hasNote ? `<span class="nb-note-dot" aria-label="Har notat"></span>` : ""}
              </button>
            `;
          })
          .join("");

        const editor = selectedArrow
          ? `
            <div class="nb-arrow-editor">
              <div class="nb-arrow-editor-head">
                <strong>Pil #${selectedArrow.num}</strong>
                <button type="button" class="nb-icon-btn" data-nb-action="close-arrow-editor" data-set-id="${escapeHtml(set.id)}" aria-label="Lukk pilpanel">✕</button>
              </div>
              <div class="nb-status-row" role="group" aria-label="Status for pil #${selectedArrow.num}">
                ${ARROW_STATUSES.map(
                  (st) => `
                    <button
                      type="button"
                      class="nb-status-btn is-${escapeHtml(st.key)}${selectedArrow.status === st.key ? " is-active" : ""}"
                      data-nb-action="set-arrow-status"
                      data-set-id="${escapeHtml(set.id)}"
                      data-arrow-num="${selectedArrow.num}"
                      data-status="${escapeHtml(st.key)}"
                    >${escapeHtml(st.label)}</button>
                  `
                ).join("")}
              </div>
              <label class="nb-field">
                <span>Notat for pil #${selectedArrow.num} (lagres fortløpende)</span>
                <input
                  type="text"
                  data-nb-arrow-note="true"
                  data-set-id="${escapeHtml(set.id)}"
                  data-arrow-num="${selectedArrow.num}"
                  placeholder="f.eks. drar litt høyre på 30 m, byttet fjør..."
                  value="${escapeHtml(selectedArrow.note)}"
                />
              </label>
            </div>
          `
          : "";

        return `
          <article class="nb-card nb-arrowset-card">
            <div class="nb-card-head">
              <div>
                <h3>${escapeHtml(set.name)}</h3>
                <div class="nb-status-summary">
                  <span class="nb-mini-stat is-ok">${counts.ok} OK</span>
                  <span class="nb-mini-stat is-check">${counts.check} Sjekk</span>
                  <span class="nb-mini-stat is-repair">${counts.repair} Reparer</span>
                  <span class="nb-mini-stat is-retired">${counts.retired} Ute</span>
                </div>
              </div>
              <div class="nb-card-actions">
                <button type="button" class="nb-btn nb-btn-small" data-nb-action="edit-arrowset" data-id="${escapeHtml(set.id)}">Rediger</button>
                <button type="button" class="nb-btn nb-btn-small nb-btn-danger" data-nb-action="delete-arrowset" data-id="${escapeHtml(set.id)}">Slett</button>
              </div>
            </div>

            ${specs.length ? `
              <dl class="nb-specs nb-specs-compact">
                ${specs.map(([k, v]) => `<div><dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd></div>`).join("")}
              </dl>
            ` : ""}

            ${set.notes ? `<p class="nb-note-line"><strong>Notater:</strong> ${escapeHtml(set.notes)}</p>` : ""}

            <p class="nb-hint">Trykk på en pil for å oppdatere status eller legge til notat.</p>
            <div class="nb-arrow-grid">${tiles}</div>
            ${editor}
          </article>
        `;
      })
      .join("");

    return `
      <div class="nb-section-bar">
        <h3>Pilsett &amp; nummererte piler</h3>
        ${!ui.showArrowSetForm ? `<button type="button" class="nb-btn nb-btn-primary" data-nb-action="toggle-arrowset-form">+ Nytt pilsett</button>` : ""}
      </div>

      ${ui.showArrowSetForm ? renderArrowSetForm() : ""}

      <div class="nb-stack">
        ${cards || `<div class="nb-empty">Ingen pilsett lagt inn ennå. Opprett et sett for å holde oversikt over spine, spissvekt, fjør og enkeltpiler (#1–#12+).</div>`}
      </div>
    `;
  }

  function renderBackupTab() {
    let kb = "0.0";
    try {
      const raw = localStorage.getItem(STORAGE_KEY) || "";
      kb = (new Blob([raw]).size / 1024).toFixed(1).replace(".", ",");
    } catch {}

    const pending = ui.pendingImport
      ? `
        <div class="nb-import-preview">
          <strong>Klar til å importere:</strong> ${escapeHtml(ui.pendingImport.filename)}<br />
          <span>Inneholder ${ui.pendingImport.summary.bows} bueoppsett, ${ui.pendingImport.summary.arrowSets} pilsett og ${ui.pendingImport.summary.sessions} treningsøkter.</span>
          <div class="nb-btn-row">
            <button type="button" class="nb-btn nb-btn-primary" data-nb-action="import-merge">Slå sammen med eksisterende</button>
            <button type="button" class="nb-btn nb-btn-danger" data-nb-action="import-replace">Erstatt alt lokalt</button>
            <button type="button" class="nb-btn nb-btn-ghost" data-nb-action="import-cancel">Avbryt</button>
          </div>
        </div>
      `
      : "";

    const resetBlock = ui.confirmReset
      ? `
        <div class="nb-confirm-box">
          <strong>Er du sikker?</strong> Dette sletter alle bueoppsett, pilsett og treningsøkter lagret lokalt i denne nettleseren.
          <div class="nb-btn-row">
            <button type="button" class="nb-btn nb-btn-danger" data-nb-action="confirm-reset">Ja, slett alt lokalt</button>
            <button type="button" class="nb-btn nb-btn-ghost" data-nb-action="cancel-reset">Avbryt</button>
          </div>
        </div>
      `
      : `<button type="button" class="nb-btn nb-btn-danger" data-nb-action="ask-reset">Slett alle lokale notater</button>`;

    return `
      <div class="nb-stack">
        <div class="nb-card">
          <h3>Lagring &amp; sikkerhetskopi</h3>
          <p class="nb-muted">
            Notatblokken bruker omtrent <strong>${kb} KB</strong> i denne nettleseren
            (${store.bows.length} bueoppsett · ${store.arrowSets.length} pilsett · ${store.sessions.length} økter).
            Data kan forsvinne hvis nettleserdata slettes, og enkelte mobiler (særlig Safari/iOS) kan rydde lokal lagring hvis siden står ubrukt lenge.
            En enkel JSON-backup gjør det også lett å flytte notatboka mellom PC og telefon.
          </p>
          <div class="nb-btn-row">
            <button type="button" class="nb-btn nb-btn-primary" data-nb-action="export-json">Last ned backup (JSON)</button>
            <button type="button" class="nb-btn" data-nb-action="export-csv" ${store.sessions.length === 0 ? "disabled" : ""}>Eksporter treningslogg (CSV)</button>
          </div>
        </div>

        <div class="nb-card">
          <h3>Gjenopprett fra backup</h3>
          <p class="nb-muted">Velg en tidligere nedlastet <code>.json</code>-fil fra <em>Min notatblokk</em>. Du får se innholdet før noe endres.</p>
          <label class="nb-file-label">
            <input type="file" accept="application/json,.json" data-nb-input="import-file" />
            <span class="nb-btn">Velg JSON-fil…</span>
          </label>
          ${pending}
        </div>

        <div class="nb-card">
          <h3>Nullstill notatblokk</h3>
          <p class="nb-muted">Lurt å laste ned en JSON-backup først hvis du vil beholde noe.</p>
          ${resetBlock}
        </div>
      </div>
    `;
  }

  function renderHtml() {
    const st = getStats();
    const activeArrows = st.arrowCounts.ok + st.arrowCounts.check + st.arrowCounts.repair;
    const issues = st.arrowCounts.check + st.arrowCounts.repair;

    const subtabs = [
      { id: "sessions", label: `Treningslogg (${st.sessionsTotal})` },
      { id: "bows", label: `Buer & oppsett (${st.bowsTotal})` },
      { id: "arrows", label: `Piloversikt (${st.arrowSetsTotal})` },
      { id: "backup", label: "Sikkerhetskopi" },
    ];

    let bodyHtml = "";
    if (ui.subtab === "sessions") bodyHtml = renderSessionsTab();
    else if (ui.subtab === "bows") bodyHtml = renderBowsTab();
    else if (ui.subtab === "arrows") bodyHtml = renderArrowsTab();
    else bodyHtml = renderBackupTab();

    return `
      <section class="nb-root" aria-label="Min notatblokk for utstyr og trening">
        <div class="nb-privacy-bar">
          Alt lagres lokalt i din egen nettleser – ingenting sendes til serveren.
          <button type="button" class="nb-inline-link" data-nb-subtab="backup">Ta backup →</button>
        </div>

        <div class="nb-kpi-strip">
          <div class="nb-kpi">
            <span class="nb-kpi-val">${st.arrows7}</span>
            <span class="nb-kpi-label">Piler siste 7 dager</span>
          </div>
          <div class="nb-kpi">
            <span class="nb-kpi-val">${st.arrows30}</span>
            <span class="nb-kpi-label">Piler siste 30 dager</span>
          </div>
          <div class="nb-kpi">
            <span class="nb-kpi-val">${st.sessionsTotal}</span>
            <span class="nb-kpi-label">Økter logget</span>
          </div>
          <div class="nb-kpi">
            <span class="nb-kpi-val">${activeArrows}${issues ? `<small class="nb-kpi-note"> (${issues} obs)</small>` : ""}</span>
            <span class="nb-kpi-label">Aktive piler</span>
          </div>
        </div>

        <div class="nb-subtabs" role="tablist" aria-label="Notatblokk-seksjoner">
          ${subtabs
            .map(
              (t) => `
                <button
                  type="button"
                  role="tab"
                  class="map-pill nb-subtab-btn${ui.subtab === t.id ? " active" : ""}"
                  aria-selected="${String(ui.subtab === t.id)}"
                  data-nb-subtab="${t.id}"
                >${escapeHtml(t.label)}</button>
              `
            )
            .join("")}
        </div>

        ${renderNotice()}
        ${bodyHtml}
      </section>
    `;
  }

  function rerender(scrollSelector = null) {
    if (!boundContainer || !boundContainer.querySelector(".nb-root")) return;
    boundContainer.innerHTML = renderHtml();
    const summaryEl = document.getElementById("results-summary") || document.querySelector(".results-summary");
    if (summaryEl) summaryEl.textContent = getSummaryText();
    if (scrollSelector) {
      const target = boundContainer.querySelector(scrollSelector);
      if (target) target.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }

  function downloadFile(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function handleExportJson() {
    const payload = {
      app: "bueskytterhub.no",
      schemaVersion: SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      data: store,
    };
    downloadFile(
      `bueskytterhub-notatblokk-${todayIso()}.json`,
      JSON.stringify(payload, null, 2),
      "application/json;charset=utf-8"
    );
    setNotice("ok", "JSON-backup lastet ned.");
    rerender();
  }

  function handleExportCsv() {
    const headers = [
      "Dato",
      "Økttype",
      "Antall piler",
      "Sted",
      "Bueoppsett",
      "Pilsett",
      "Runde / avstand",
      "Poengsum",
      "Vær / forhold",
      "Observasjoner",
      "Fokus neste økt",
    ];
    const rows = store.sessions.map((s) =>
      [
        s.date,
        s.type,
        s.arrows,
        s.location,
        s.bowName,
        s.arrowSetName,
        s.round,
        s.score,
        s.weather,
        s.workedWell,
        s.nextFocus,
      ]
        .map(csvCell)
        .join(";")
    );
    const csv = "\uFEFF" + [headers.map(csvCell).join(";"), ...rows].join("\r\n");
    downloadFile(
      `bueskytterhub-treningslogg-${todayIso()}.csv`,
      csv,
      "text/csv;charset=utf-8"
    );
    setNotice("ok", "Treningslogg eksportert som CSV.");
    rerender();
  }

  function handleClick(event) {
    if (!boundContainer || !boundContainer.querySelector(".nb-root")) return;

    const subtabBtn = event.target.closest("[data-nb-subtab]");
    if (subtabBtn) {
      ui.subtab = subtabBtn.dataset.nbSubtab;
      ui.confirmReset = false;
      rerender();
      return;
    }

    const counterBtn = event.target.closest("[data-nb-counter]");
    if (counterBtn) {
      const cmd = counterBtn.dataset.nbCounter;
      if (cmd === "reset") {
        if (store.liveCounter.count === 0) return;
        store.liveCounter.count = 0;
        store.liveCounter.updatedAt = new Date().toISOString();
        saveStore();
        const el = boundContainer.querySelector("#nb-live-count");
        if (el) el.textContent = "0";
        return;
      }
      if (cmd === "use") {
        ui.editingSessionId = null;
        ui.showSessionForm = true;
        ui.draftArrows = store.liveCounter.count;
        ui.usedLiveCounter = store.liveCounter.count > 0;
        rerender("#nb-session-form");
        return;
      }
      const delta = Number(cmd) || 0;
      store.liveCounter.count = Math.max(0, store.liveCounter.count + delta);
      store.liveCounter.updatedAt = new Date().toISOString();
      saveStore();
      const el = boundContainer.querySelector("#nb-live-count");
      if (el) el.textContent = String(store.liveCounter.count);
      return;
    }

    const actionEl = event.target.closest("[data-nb-action]");
    if (!actionEl) return;
    const action = actionEl.dataset.nbAction;
    const id = actionEl.dataset.id || "";

    if (action === "dismiss-notice") {
      ui.notice = null;
      rerender();
      return;
    }

    // --- Treningsøkter ---
    if (action === "toggle-session-form") {
      ui.editingSessionId = null;
      ui.draftArrows = null;
      ui.usedLiveCounter = false;
      ui.showSessionForm = true;
      rerender("#nb-session-form");
      return;
    }
    if (action === "cancel-session") {
      ui.showSessionForm = false;
      ui.editingSessionId = null;
      ui.draftArrows = null;
      ui.usedLiveCounter = false;
      rerender();
      return;
    }
    if (action === "edit-session") {
      ui.editingSessionId = id;
      ui.draftArrows = null;
      ui.usedLiveCounter = false;
      ui.showSessionForm = true;
      rerender("#nb-session-form");
      return;
    }
    if (action === "delete-session") {
      const target = store.sessions.find((s) => s.id === id);
      if (!target) return;
      if (!window.confirm(`Slette økten fra ${formatDateNo(target.date)}?`)) return;
      store.sessions = store.sessions.filter((s) => s.id !== id);
      if (ui.editingSessionId === id) {
        ui.editingSessionId = null;
        ui.showSessionForm = false;
      }
      saveStore();
      setNotice("ok", "Treningsøkt slettet.");
      rerender();
      return;
    }

    // --- Buer ---
    if (action === "toggle-bow-form") {
      ui.editingBowId = null;
      ui.showBowForm = true;
      rerender("#nb-bow-form");
      return;
    }
    if (action === "cancel-bow") {
      ui.showBowForm = false;
      ui.editingBowId = null;
      rerender();
      return;
    }
    if (action === "edit-bow") {
      ui.editingBowId = id;
      ui.showBowForm = true;
      rerender("#nb-bow-form");
      return;
    }
    if (action === "duplicate-bow") {
      const orig = store.bows.find((b) => b.id === id);
      if (!orig) return;
      const copy = {
        ...orig,
        id: makeId("bow"),
        name: `${orig.name} (kopi)`,
        marks: orig.marks.map((m) => ({ ...m, id: makeId("mark") })),
        updatedAt: new Date().toISOString(),
      };
      store.bows.unshift(copy);
      saveStore();
      setNotice("ok", `Dupliserte «${orig.name}».`);
      rerender();
      return;
    }
    if (action === "delete-bow") {
      const target = store.bows.find((b) => b.id === id);
      if (!target) return;
      if (!window.confirm(`Slette bueoppsettet «${target.name}» og tilhørende avstandsmerker? (Gamle treningsøkter beholder navnet.)`)) return;
      store.bows = store.bows.filter((b) => b.id !== id);
      if (ui.editingBowId === id) {
        ui.editingBowId = null;
        ui.showBowForm = false;
      }
      if (ui.sessionFilterBow === id) ui.sessionFilterBow = "";
      saveStore();
      setNotice("ok", `Bueoppsettet «${target.name}» ble slettet.`);
      rerender();
      return;
    }
    if (action === "delete-mark") {
      const bow = store.bows.find((b) => b.id === actionEl.dataset.bowId);
      if (!bow) return;
      bow.marks = bow.marks.filter((m) => m.id !== actionEl.dataset.markId);
      bow.updatedAt = new Date().toISOString();
      saveStore();
      rerender();
      return;
    }

    // --- Pilsett ---
    if (action === "toggle-arrowset-form") {
      ui.editingArrowSetId = null;
      ui.showArrowSetForm = true;
      rerender("#nb-arrowset-form");
      return;
    }
    if (action === "cancel-arrowset") {
      ui.showArrowSetForm = false;
      ui.editingArrowSetId = null;
      rerender();
      return;
    }
    if (action === "edit-arrowset") {
      ui.editingArrowSetId = id;
      ui.showArrowSetForm = true;
      rerender("#nb-arrowset-form");
      return;
    }
    if (action === "delete-arrowset") {
      const target = store.arrowSets.find((s) => s.id === id);
      if (!target) return;
      if (!window.confirm(`Slette pilsettet «${target.name}» og all status/notater på pilene?`)) return;
      store.arrowSets = store.arrowSets.filter((s) => s.id !== id);
      delete ui.selectedArrowBySet[id];
      if (ui.editingArrowSetId === id) {
        ui.editingArrowSetId = null;
        ui.showArrowSetForm = false;
      }
      saveStore();
      setNotice("ok", `Pilsettet «${target.name}» ble slettet.`);
      rerender();
      return;
    }
    if (action === "select-arrow") {
      const setId = actionEl.dataset.setId;
      const num = Number(actionEl.dataset.arrowNum);
      if (ui.selectedArrowBySet[setId] === num) {
        delete ui.selectedArrowBySet[setId];
      } else {
        ui.selectedArrowBySet[setId] = num;
      }
      rerender();
      return;
    }
    if (action === "close-arrow-editor") {
      delete ui.selectedArrowBySet[actionEl.dataset.setId];
      rerender();
      return;
    }
    if (action === "set-arrow-status") {
      const setId = actionEl.dataset.setId;
      const num = Number(actionEl.dataset.arrowNum);
      const nextStatus = actionEl.dataset.status;
      if (!VALID_STATUS_KEYS.has(nextStatus)) return;
      const set = store.arrowSets.find((s) => s.id === setId);
      const arrow = set?.arrows.find((a) => a.num === num);
      if (!arrow) return;
      arrow.status = nextStatus;
      set.updatedAt = new Date().toISOString();
      saveStore();
      rerender();
      return;
    }

    // --- Backup ---
    if (action === "export-json") {
      handleExportJson();
      return;
    }
    if (action === "export-csv") {
      handleExportCsv();
      return;
    }
    if (action === "import-cancel") {
      ui.pendingImport = null;
      rerender();
      return;
    }
    if (action === "import-replace" && ui.pendingImport) {
      store = sanitizeStore(ui.pendingImport.data);
      ui.pendingImport = null;
      ui.selectedArrowBySet = {};
      saveStore();
      setNotice("ok", "Lokal notatblokk ble erstattet med valgt backup.");
      rerender();
      return;
    }
    if (action === "import-merge" && ui.pendingImport) {
      const incoming = sanitizeStore(ui.pendingImport.data);
      let added = 0;

      const bowIds = new Set(store.bows.map((b) => b.id));
      incoming.bows.forEach((b) => {
        if (!bowIds.has(b.id)) {
          store.bows.push(b);
          added += 1;
        }
      });

      const setIds = new Set(store.arrowSets.map((s) => s.id));
      incoming.arrowSets.forEach((s) => {
        if (!setIds.has(s.id)) {
          store.arrowSets.push(s);
          added += 1;
        }
      });

      const sessIds = new Set(store.sessions.map((x) => x.id));
      incoming.sessions.forEach((x) => {
        if (!sessIds.has(x.id)) {
          store.sessions.push(x);
          added += 1;
        }
      });

      store.sessions.sort((a, b) => (b.date !== a.date ? b.date.localeCompare(a.date) : b.createdAt.localeCompare(a.createdAt)));
      ui.pendingImport = null;
      saveStore();
      setNotice("ok", `Backup slått sammen (${added} nye oppføringer lagt til).`);
      rerender();
      return;
    }
    if (action === "ask-reset") {
      ui.confirmReset = true;
      rerender();
      return;
    }
    if (action === "cancel-reset") {
      ui.confirmReset = false;
      rerender();
      return;
    }
    if (action === "confirm-reset") {
      store = emptyStore();
      ui.confirmReset = false;
      ui.selectedArrowBySet = {};
      ui.editingSessionId = null;
      ui.editingBowId = null;
      ui.editingArrowSetId = null;
      ui.showSessionForm = false;
      ui.showBowForm = false;
      ui.showArrowSetForm = false;
      saveStore();
      setNotice("ok", "Alle lokale notater ble slettet.");
      rerender();
    }
  }

  function handleSubmit(event) {
    if (!boundContainer || !boundContainer.querySelector(".nb-root")) return;
    const form = event.target.closest("[data-nb-form]");
    if (!form) return;
    event.preventDefault();

    const fd = new FormData(form);
    const kind = form.dataset.nbForm;

    if (kind === "session-form") {
      const bowId = String(fd.get("bowId") || "");
      const arrowSetId = String(fd.get("arrowSetId") || "");
      const bowObj = store.bows.find((b) => b.id === bowId);
      const setObj = store.arrowSets.find((s) => s.id === arrowSetId);
      const existing = ui.editingSessionId
        ? store.sessions.find((s) => s.id === ui.editingSessionId)
        : null;

      const entry = {
        id: existing ? existing.id : makeId("sess"),
        date: String(fd.get("date") || todayIso()),
        type: String(fd.get("type") || "Teknikk"),
        arrows: Math.max(0, Math.round(Number(fd.get("arrows")) || 0)),
        location: String(fd.get("location") || "").trim(),
        bowId,
        bowName: bowObj ? bowObj.name : existing?.bowId === bowId ? existing.bowName : "",
        arrowSetId,
        arrowSetName: setObj ? setObj.name : existing?.arrowSetId === arrowSetId ? existing.arrowSetName : "",
        round: String(fd.get("round") || "").trim(),
        score: String(fd.get("score") || "").trim(),
        weather: String(fd.get("weather") || "").trim(),
        workedWell: String(fd.get("workedWell") || "").trim(),
        nextFocus: String(fd.get("nextFocus") || "").trim(),
        createdAt: existing ? existing.createdAt : new Date().toISOString(),
      };

      if (existing) {
        store.sessions = store.sessions.map((s) => (s.id === existing.id ? entry : s));
        setNotice("ok", "Treningsøkt oppdatert.");
      } else {
        store.sessions.unshift(entry);
        if (ui.usedLiveCounter) {
          store.liveCounter.count = 0;
          store.liveCounter.updatedAt = new Date().toISOString();
          setNotice("ok", "Økt lagret og hurtigteller nullstilt.");
        } else {
          setNotice("ok", "Treningsøkt lagret.");
        }
      }

      store.sessions.sort((a, b) => (b.date !== a.date ? b.date.localeCompare(a.date) : b.createdAt.localeCompare(a.createdAt)));
      ui.showSessionForm = false;
      ui.editingSessionId = null;
      ui.draftArrows = null;
      ui.usedLiveCounter = false;
      saveStore();
      rerender();
      return;
    }

    if (kind === "bow-form") {
      const name = String(fd.get("name") || "").trim();
      if (!name) return;
      const existing = ui.editingBowId
        ? store.bows.find((b) => b.id === ui.editingBowId)
        : null;

      const bow = {
        id: existing ? existing.id : makeId("bow"),
        name,
        bowClass: String(fd.get("bowClass") || "barebow"),
        riser: String(fd.get("riser") || "").trim(),
        limbs: String(fd.get("limbs") || "").trim(),
        drawLength: String(fd.get("drawLength") || "").trim(),
        stringSpec: String(fd.get("stringSpec") || "").trim(),
        braceHeight: String(fd.get("braceHeight") || "").trim(),
        tiller: String(fd.get("tiller") || "").trim(),
        nockPoint: String(fd.get("nockPoint") || "").trim(),
        restPlunger: String(fd.get("restPlunger") || "").trim(),
        extras: String(fd.get("extras") || "").trim(),
        notes: String(fd.get("notes") || "").trim(),
        marks: existing ? existing.marks : [],
        updatedAt: new Date().toISOString(),
      };

      if (existing) {
        store.bows = store.bows.map((b) => (b.id === existing.id ? bow : b));
        setNotice("ok", `Bueoppsettet «${bow.name}» ble oppdatert.`);
      } else {
        store.bows.unshift(bow);
        setNotice("ok", `Bueoppsettet «${bow.name}» ble lagret.`);
      }
      ui.showBowForm = false;
      ui.editingBowId = null;
      saveStore();
      rerender();
      return;
    }

    if (kind === "mark-form") {
      const bow = store.bows.find((b) => b.id === form.dataset.bowId);
      if (!bow) return;
      const distance = String(fd.get("distance") || "").trim();
      const value = String(fd.get("value") || "").trim();
      if (!distance || !value) return;

      bow.marks.push({
        id: makeId("mark"),
        distance,
        value,
        note: String(fd.get("note") || "").trim(),
      });
      bow.updatedAt = new Date().toISOString();
      saveStore();
      rerender();
      return;
    }

    if (kind === "arrowset-form") {
      const name = String(fd.get("name") || "").trim();
      if (!name) return;
      const requestedCount = Math.max(1, Math.min(MAX_ARROWS_PER_SET, Number(fd.get("count")) || 12));
      const existing = ui.editingArrowSetId
        ? store.arrowSets.find((s) => s.id === ui.editingArrowSetId)
        : null;

      if (existing && requestedCount < existing.count) {
        const lostData = existing.arrows.slice(requestedCount).some((a) => a.status !== "ok" || a.note.trim() !== "");
        if (
          lostData &&
          !window.confirm(`Du reduserer antall piler fra ${existing.count} til ${requestedCount}. Status/notater på de siste pilene blir fjernet. Fortsette?`)
        ) {
          return;
        }
      }

      const setObj = {
        id: existing ? existing.id : makeId("arrset"),
        name,
        brandModel: String(fd.get("brandModel") || "").trim(),
        material: String(fd.get("material") || "Karbon"),
        spine: String(fd.get("spine") || "").trim(),
        length: String(fd.get("length") || "").trim(),
        pointWeight: String(fd.get("pointWeight") || "").trim(),
        fletching: String(fd.get("fletching") || "").trim(),
        nock: String(fd.get("nock") || "").trim(),
        notes: String(fd.get("notes") || "").trim(),
        count: requestedCount,
        arrows: normalizeArrows(requestedCount, existing ? existing.arrows : []),
        updatedAt: new Date().toISOString(),
      };

      if (existing) {
        store.arrowSets = store.arrowSets.map((s) => (s.id === existing.id ? setObj : s));
        if (ui.selectedArrowBySet[setObj.id] > requestedCount) {
          delete ui.selectedArrowBySet[setObj.id];
        }
        setNotice("ok", `Pilsettet «${setObj.name}» ble oppdatert.`);
      } else {
        store.arrowSets.unshift(setObj);
        setNotice("ok", `Pilsettet «${setObj.name}» ble opprettet.`);
      }
      ui.showArrowSetForm = false;
      ui.editingArrowSetId = null;
      saveStore();
      rerender();
    }
  }

  function handleInput(event) {
    if (!boundContainer || !boundContainer.querySelector(".nb-root")) return;

    const noteInput = event.target.closest("[data-nb-arrow-note]");
    if (noteInput) {
      const setId = noteInput.dataset.setId;
      const num = Number(noteInput.dataset.arrowNum);
      const set = store.arrowSets.find((s) => s.id === setId);
      const arrow = set?.arrows.find((a) => a.num === num);
      if (!arrow) return;
      arrow.note = noteInput.value;
      set.updatedAt = new Date().toISOString();
      saveStore();

      const tile = boundContainer.querySelector(
        `.nb-arrow-tile[data-set-id="${CSS.escape(setId)}"][data-arrow-num="${num}"]`
      );
      if (tile) {
        const hasNote = Boolean(arrow.note.trim());
        tile.classList.toggle("has-note", hasNote);
        let dot = tile.querySelector(".nb-note-dot");
        if (hasNote && !dot) {
          dot = document.createElement("span");
          dot.className = "nb-note-dot";
          dot.setAttribute("aria-label", "Har notat");
          tile.appendChild(dot);
        } else if (!hasNote && dot) {
          dot.remove();
        }
      }
      return;
    }

    const filterInput = event.target.closest('[data-nb-filter="query"]');
    if (filterInput) {
      ui.sessionFilterQuery = filterInput.value;
      const listEl = boundContainer.querySelector("#nb-sessions-list");
      if (listEl) listEl.innerHTML = renderSessionsListHtml();
    }
  }

  function handleChange(event) {
    if (!boundContainer || !boundContainer.querySelector(".nb-root")) return;

    const filterSel = event.target.closest("[data-nb-filter]");
    if (filterSel) {
      const key = filterSel.dataset.nbFilter;
      if (key === "bow") ui.sessionFilterBow = filterSel.value;
      if (key === "type") ui.sessionFilterType = filterSel.value;
      const listEl = boundContainer.querySelector("#nb-sessions-list");
      if (listEl) listEl.innerHTML = renderSessionsListHtml();
      return;
    }

    const fileInput = event.target.closest('[data-nb-input="import-file"]');
    if (fileInput && fileInput.files?.[0]) {
      const file = fileInput.files[0];
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result || ""));
          const sanitized = sanitizeStore(parsed);
          ui.pendingImport = {
            filename: file.name,
            data: sanitized,
            summary: {
              bows: sanitized.bows.length,
              arrowSets: sanitized.arrowSets.length,
              sessions: sanitized.sessions.length,
            },
          };
          ui.notice = null;
        } catch {
          ui.pendingImport = null;
          setNotice("error", "Kunne ikke lese JSON-filen. Sjekk at filen er en gyldig backup fra Min notatblokk.");
        }
        fileInput.value = "";
        rerender();
      };
      reader.readAsText(file, "utf-8");
    }
  }

  function bindOnce(container) {
    if (boundContainer === container) return;
    boundContainer = container;
    container.addEventListener("click", handleClick);
    container.addEventListener("submit", handleSubmit);
    container.addEventListener("input", handleInput);
    container.addEventListener("change", handleChange);
  }

  function mount(container) {
    if (!container) return;
    store = loadStore();
    bindOnce(container);
    container.innerHTML = renderHtml();
    updateTabCount();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", updateTabCount);
  } else {
    updateTabCount();
  }

  window.ArcheryNotebook = {
    mount,
    getSummaryText,
    updateTabCount,
  };
})();