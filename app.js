(() => {
  "use strict";

  const PAGE_SIZE = 30;
  const UTF8_ENCODER = new TextEncoder();

  const DATA_SOURCES = {
    media: "./data/media_feed.json",
    calendar: "./data/nbf_calendar.json",
    wa: "./data/wa_competitions.json",
    records: "./data/nbf_records.json",
  };

  const BOW_CATEGORIES = [
    { key: "barebow", label: "Barebow" },
    { key: "recurve", label: "Recurve" },
    { key: "compound", label: "Compound" },
    { key: "tradisjonell", label: "Tradisjonell" },
  ];

  const DISCIPLINE_CATEGORIES = [
    { key: "skive", label: "Skive" },
    { key: "felt", label: "Felt" },
    { key: "3d", label: "3D" },
    { key: "inne", label: "Inne" },
  ];

  const PERIOD_OPTIONS = {
    media: [
      { value: "all", label: "Alle tider" },
      { value: "7d", label: "Siste 7 dager" },
      { value: "30d", label: "Siste 30 dager" },
      { value: "90d", label: "Siste 90 dager" },
      { value: "this-year", label: "I år" },
      { value: "older", label: "Eldre enn i år" },
    ],
    calendar: [
      { value: "upcoming", label: "Kommende stevner" },
      { value: "next-30d", label: "Neste 30 dager" },
      { value: "past", label: "Historiske stevner" },
      { value: "all", label: "Alle stevner" },
    ],
    wa: [
      { value: "upcoming", label: "Kommende stevner" },
      { value: "next-90d", label: "Neste 90 dager" },
      { value: "past", label: "Historiske stevner" },
      { value: "all", label: "Alle stevner" },
    ],
    events: [
    { value: "upcoming", label: "Kommende stevner" },
    { value: "next-30d", label: "Neste 30 dager" },
    { value: "next-90d", label: "Neste 90 dager" },
    { value: "past", label: "Historiske stevner" },
    { value: "all", label: "Alle stevner" },
  ],
    map: [
  { value: "upcoming", label: "Kommende stevner" },
  { value: "next-30d", label: "Neste 30 dager" },
  { value: "next-90d", label: "Neste 90 dager" },
  { value: "past", label: "Historiske stevner" },
  { value: "all", label: "Alle stevner" },],
    records: [
      { value: "active", label: "Gjeldende rekorder" },
      { value: "historical", label: "Historiske (slåtte)" },
      { value: "last-12m", label: "Satt siste 12 mnd" },
      { value: "all", label: "Alle rekorder" },
    ],
  };

  const DEFAULT_PERIOD = {
    media: "all",
    calendar: "upcoming",
    wa: "upcoming",
    records: "active",
    map: "upcoming",
    events: "upcoming",
  };

  const state = {
    activeTab: "media",
    data: { media: [], calendar: [], wa: [], records: [] },
    loadErrors: { media: null, calendar: null, wa: null, records: null },
    filters: {
      search: "",
      bow: "",
      discipline: "",
      geo: "",
      period: DEFAULT_PERIOD.media,
    },
    visibleCount: PAGE_SIZE,
    eventSource: "all", // "all" | "nbf" | "wa"
  eventView: window.innerWidth >= 1024 ? "split" : "list", // "list" | "map" | "split"
  selectedEventKey: null,
  };

  let exportFeedbackTimer = null;

  // DOM-referanser
  const elTabs = document.querySelectorAll(".tab");
  const elFiltersPanel = document.getElementById("filters-panel");
  const elToolbar = document.getElementById("toolbar");
  const elLoadMoreWrap = document.getElementById("load-more-wrap");
  const elSearch = document.getElementById("filter-search");
  const elBow = document.getElementById("filter-bow");
  const elDiscipline = document.getElementById("filter-discipline");
  const elGeo = document.getElementById("filter-geo");
  const elPeriod = document.getElementById("filter-period");
  const elContent = document.getElementById("content");
  const elSummary = document.getElementById("results-summary");
  const elExportIcs = document.getElementById("export-ics");
  const elReset = document.getElementById("reset-filters");
  const elLoadMore = document.getElementById("load-more");
  const elMetaStatus = document.getElementById("meta-status");

  // --- Hjelpefunksjoner ---
  function escapeHtml(str) {
    return String(str ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function safeUrl(url) {
    if (!url) return "";
    try {
      const parsed = new URL(url, window.location.href);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        return parsed.href;
      }
    } catch {
      return "";
    }
    return "";
  }

  function isDateOnlyString(value) {
    return /^\d{4}-\d{2}-\d{2}$/.test(String(value ?? "").trim());
  }

  function parseDate(value) {
    if (!value) return null;
    const str = String(value).trim();
    const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
    if (dateOnly) {
      return new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]));
    }
    const parsed = new Date(str);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  function startOfToday() {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }

  function addDays(dateObj, days) {
    return new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate() + days);
  }

  function formatDateNo(value) {
    const d = parseDate(value);
    if (!d) return "Ukjent dato";
    return d.toLocaleDateString("nb-NO", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  }

  // --- iCalendar (.ics) generering ---
  function pad2(num) {
    return String(num).padStart(2, "0");
  }

  function formatIcsDate(d) {
    return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}`;
  }

  function formatIcsUtc(d) {
    return (
      `${d.getUTCFullYear()}${pad2(d.getUTCMonth() + 1)}${pad2(d.getUTCDate())}` +
      `T${pad2(d.getUTCHours())}${pad2(d.getUTCMinutes())}${pad2(d.getUTCSeconds())}Z`
    );
  }

  function escapeIcsText(value) {
    return String(value ?? "")
      .replaceAll("\\", "\\\\")
      .replaceAll(";", "\\;")
      .replaceAll(",", "\\,")
      .replace(/\r\n|\r|\n/g, "\\n");
  }

  function foldIcsLine(line) {
    // RFC 5545 krever linjebryting på maks 75 oktetter (UTF-8-bytes)
    const maxOctets = 75;
    const chunks = [];
    let current = "";
    let currentBytes = 0;

    for (const ch of line) {
      const charBytes = UTF8_ENCODER.encode(ch).length;
      if (currentBytes + charBytes > maxOctets) {
        chunks.push(current);
        current = " " + ch;
        currentBytes = 1 + charBytes;
      } else {
        current += ch;
        currentBytes += charBytes;
      }
    }
    if (current) chunks.push(current);
    return chunks.join("\r\n");
  }

  function buildEventUid(ev, tab, index) {
    const raw = String(ev.uid || ev.id || `${tab}-${ev.start || "nodate"}-${index}`)
      .replace(/\s+/g, "-")
      .replace(/[^\w.@:-]/g, "");
    return raw.includes("@") ? raw : `${raw}@bueskytter-hub`;
  }

  function buildIcsCalendar(events, tab) {
    const dtStamp = formatIcsUtc(new Date());
    const calName =
      tab === "wa"
        ? "Bueskytter-hub – World Archery"
        : "Bueskytter-hub – NBF Terminliste";

    const lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Bueskytter-hub//Terminliste//NO",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      `X-WR-CALNAME:${escapeIcsText(calName)}`,
    ];

    events.forEach((ev, index) => {
      const start = parseDate(ev.start);
      if (!start) return;

      const end = parseDate(ev.end);
      const isAllDay = isDateOnlyString(ev.start);

      let dtStartLine;
      let dtEndLine;

      if (isAllDay) {
        // I RFC 5545 er DTEND eksklusiv for heldagshendelser.
        // NBF-kilden kommer fra iCal (allerede eksklusiv når end > start),
        // mens WA API bruker inklusiv sluttdato (DTo) og trenger +1 dag.
        let endExclusive;
        if (!end || end <= start) {
          endExclusive = addDays(start, 1);
        } else if (tab === "wa") {
          endExclusive = addDays(end, 1);
        } else {
          endExclusive = end;
        }
        dtStartLine = `DTSTART;VALUE=DATE:${formatIcsDate(start)}`;
        dtEndLine = `DTEND;VALUE=DATE:${formatIcsDate(endExclusive)}`;
      } else {
        const endDateTime =
          end && end > start ? end : new Date(start.getTime() + 2 * 3_600_000);
        dtStartLine = `DTSTART:${formatIcsUtc(start)}`;
        dtEndLine = `DTEND:${formatIcsUtc(endDateTime)}`;
      }

      const href = safeUrl(ev.url);
      const descParts = [];
      if (ev.description) descParts.push(ev.description);
      if (ev.source) descParts.push(`Kilde: ${ev.source}`);
      // Google Kalender ignorerer URL-feltet ved .ics-import, så lenken legges også i beskrivelsen
      if (href && !String(ev.description || "").includes(href)) {
        descParts.push(`Lenke: ${href}`);
      }

      const categories = [
        ...getTaxonomyList(ev, "bow_class"),
        ...getTaxonomyList(ev, "discipline"),
        ...getTaxonomyList(ev, "geography"),
      ];

      lines.push("BEGIN:VEVENT");
      lines.push(`UID:${buildEventUid(ev, tab, index)}`);
      lines.push(`DTSTAMP:${dtStamp}`);
      lines.push(dtStartLine);
      lines.push(dtEndLine);
      lines.push(`SUMMARY:${escapeIcsText(ev.title || "Bueskytterstevne")}`);
      if (ev.location) {
        lines.push(`LOCATION:${escapeIcsText(ev.location)}`);
      }
      if (descParts.length) {
        lines.push(`DESCRIPTION:${escapeIcsText(descParts.join("\n\n"))}`);
      }
      if (href) {
        lines.push(`URL:${href}`);
      }
      if (categories.length) {
        lines.push(
          `CATEGORIES:${categories.map((c) => escapeIcsText(c)).join(",")}`
        );
      }
      lines.push("END:VEVENT");
    });

    lines.push("END:VCALENDAR");
    return lines.map(foldIcsLine).join("\r\n") + "\r\n";
  }

  function buildIcsFilename(tab) {
    const slug = (str) =>
      String(str)
        .toLowerCase()
        .replaceAll("æ", "ae")
        .replaceAll("ø", "o")
        .replaceAll("å", "a")
        .replace(/[^a-z0-9-]+/g, "-")
        .replace(/^-+|-+$/g, "");

    const parts = ["bueskyting", tab === "wa" ? "world-archery" : "nbf"];
    if (state.filters.bow) parts.push(slug(state.filters.bow));
    if (state.filters.discipline) parts.push(slug(state.filters.discipline));
    if (state.filters.geo) parts.push(slug(state.filters.geo));
    if (state.filters.period && state.filters.period !== "all") {
      parts.push(slug(state.filters.period));
    }
    return `${parts.filter(Boolean).join("-")}.ics`;
  }

  function downloadFilteredIcs() {
    if (state.activeTab !== "events") return;

    const exportable = getFilteredItems().filter((ev) => parseDate(ev.start));
    if (exportable.length === 0) return;

    const icsKey = state.eventSource === "wa" ? "wa" : "calendar";
    const icsContent = buildIcsCalendar(exportable, icsKey);
    const blob = new Blob([icsContent], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");
    link.href = url;
    link.download = buildIcsFilename(state.eventSource === "all" ? "stevner" : icsKey);
    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1000);

    if (exportFeedbackTimer) clearTimeout(exportFeedbackTimer);
    elExportIcs.textContent = `Lastet ned (${exportable.length})`;
    exportFeedbackTimer = setTimeout(() => {
      exportFeedbackTimer = null;
      updateExportButton(exportable.length);
    }, 2000);
  }

  function updateExportButton(exportableCount) {
    if (!elExportIcs) return;
    const isEventTab = state.activeTab === "events";
    elExportIcs.hidden = !isEventTab || exportableCount === 0;
    if (!elExportIcs.hidden && !exportFeedbackTimer) {
      elExportIcs.textContent = `Eksporter .ics (${exportableCount})`;
    }
  }

  // --- Normalisering og taksonomi ---
  function normalizeWaCompetition(raw) {
    const id = raw.ID ?? raw.Id ?? raw.id ?? raw.CompId ?? "";
    const title = raw.Name || raw.Title || raw.title || "Uten navn";
    const start = raw.DFrom || raw.StartDate || raw.start || "";
    const end = raw.DTo || raw.EndDate || raw.end || "";
    const place = raw.Place || raw.City || raw.location || "";
    const country = raw.CountryName || raw.Country || raw.NOC || "";
    const location = [place, country].filter(Boolean).join(", ");
    const level = raw.LevelName || raw.Category || raw.Type || "";
    const rawUrl = raw.Url || raw.WebSite || raw.url || "";
    const fallbackUrl = id
      ? `https://www.worldarchery.sport/competition/${encodeURIComponent(id)}`
      : "";

    const baseTags = Array.isArray(raw.tags) ? raw.tags : ["internasjonalt", "world-archery"];
    const taxonomy = raw.taxonomy || {
      bow_class: [],
      discipline: [],
      geography: ["internasjonalt"],
    };

    return {
      ...raw,
      id: `wa:${id || title}`,
      title,
      start,
      end,
      location,
      level,
      description: raw.description || level,
      source: "World Archery",
      url: rawUrl || fallbackUrl,
      tags: baseTags,
      taxonomy,
    };
  }

  function getTaxonomyList(item, field) {
    const list = item?.taxonomy?.[field];
    if (Array.isArray(list)) return list.map((x) => String(x).toLowerCase());
    return [];
  }

  function hasTaxonomyMatch(item, field, wanted) {
    if (!wanted) return true;
    const taxList = getTaxonomyList(item, field);
    if (taxList.includes(wanted)) return true;

    const tags = Array.isArray(item.tags) ? item.tags.map((t) => String(t).toLowerCase()) : [];
    return tags.includes(wanted);
  }

  function matchesSearch(item, query) {
    if (!query) return true;
    const haystack = [
      item.title,
      item.summary,
      item.description,
      item.location,
      item.level,
      item.source,
      item.archer,
      item.club,
      item.division,
      item.class_name,
      item.round,
      ...(item.tags || []),
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    return query
      .toLowerCase()
      .split(/\s+/)
      .every((term) => haystack.includes(term));
  }

  function matchesPeriod(item, tab, period) {
    if (!period || period === "all") return true;

    const today = startOfToday();
    const msPerDay = 86_400_000;

    if (tab === "media") {
      const d = parseDate(item.published);
      if (!d) return false;
      const diffDays = (today.getTime() - d.getTime()) / msPerDay;
      if (period === "7d") return diffDays <= 7;
      if (period === "30d") return diffDays <= 30;
      if (period === "90d") return diffDays <= 90;
      if (period === "this-year") return d.getFullYear() === today.getFullYear();
      if (period === "older") return d.getFullYear() < today.getFullYear();
    }

    if (tab === "calendar" || tab === "wa") {
      const start = parseDate(item.start);
      const end = parseDate(item.end) || start;
      if (!start) return period === "all";
      if (period === "upcoming") return end >= today;
      if (period === "next-30d") {
        const limit = new Date(today.getTime() + 30 * msPerDay);
        return end >= today && start <= limit;
      }
      if (period === "next-90d") {
        const limit = new Date(today.getTime() + 90 * msPerDay);
        return end >= today && start <= limit;
      }
      if (period === "past") return end < today;
    }

    if (tab === "records") {
      if (period === "active") return (item.status || "active") === "active";
      if (period === "historical") return item.status === "historical";
      if (period === "last-12m") {
        const d = parseDate(item.record_date);
        if (!d) return false;
        return (today.getTime() - d.getTime()) / msPerDay <= 365;
      }
    }

    return true;
  }

  function renderTaxonomyBadges(item) {
    const bows = getTaxonomyList(item, "bow_class");
    const discs = getTaxonomyList(item, "discipline");
    const geos = getTaxonomyList(item, "geography").slice(0, 3);

    const html = [
      ...bows.map((t) => `<span class="badge badge-bow">${escapeHtml(t)}</span>`),
      ...discs.map((t) => `<span class="badge badge-disc">${escapeHtml(t)}</span>`),
      ...geos.map((t) => `<span class="badge badge-geo">${escapeHtml(t)}</span>`),
    ];

    return html.length ? `<div class="badges">${html.join("")}</div>` : "";
  }

  // --- Datainnlasting ---
  async function loadJson(key, url) {
    try {
      const res = await fetch(url, { cache: "no-cache" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const payload = await res.json();
      const rawList = Array.isArray(payload)
        ? payload
        : Array.isArray(payload?.items)
          ? payload.items
          : [];

      state.data[key] =
        key === "wa" ? rawList.map(normalizeWaCompetition) : rawList;
    } catch (err) {
      state.data[key] = [];
      state.loadErrors[key] = err.message;
    }
  }

  async function initData() {
    await Promise.all(
      Object.entries(DATA_SOURCES).map(([key, url]) => loadJson(key, url))
    );

    document.getElementById("count-media").textContent = state.data.media.length;
    document.getElementById("count-calendar").textContent = state.data.calendar.length;
    document.getElementById("count-wa").textContent = state.data.wa.length;
    document.getElementById("count-records").textContent = state.data.records.length;

    const total =
      state.data.media.length +
      state.data.calendar.length +
      state.data.wa.length +
      state.data.records.length;

    const latestMedia = state.data.media.find((x) => x.published)?.published;
    elMetaStatus.textContent = latestMedia
      ? `${total} oppføringer · Siste sak ${formatDateNo(latestMedia)}`
      : `${total} oppføringer i arkivet`;

    syncPeriodSelect();
    render();
  }

  // --- Filtrering og sortering ---
  function getEventMapKey(ev) {
    const kind = ev._kind || (ev.source === "World Archery" ? "wa" : "nbf");
    return `${kind}:${ev.uid || ev.id || ev.ID || `${ev.title}|${ev.start}`}`;
  }

  function getFilteredItems() {
    const tab = state.activeTab;
    const { search, bow, discipline, geo, period } = state.filters;

    if (tab === "events") {
      const nbfItems = state.data.calendar.map((ev) => ({
        ...ev,
        _kind: "nbf",
        _mapKey: getEventMapKey({ ...ev, _kind: "nbf" }),
      }));
      const waItems = state.data.wa.map((ev) => ({
        ...ev,
        _kind: "wa",
        _mapKey: getEventMapKey({ ...ev, _kind: "wa" }),
      }));

      const pool =
        state.eventSource === "nbf"
          ? nbfItems
          : state.eventSource === "wa"
            ? waItems
            : [...nbfItems, ...waItems];

      const periodTab = period === "next-90d" ? "wa" : "calendar";
      const items = pool.filter(
        (item) =>
          hasTaxonomyMatch(item, "bow_class", bow) &&
          hasTaxonomyMatch(item, "discipline", discipline) &&
          hasTaxonomyMatch(item, "geography", geo) &&
          matchesPeriod(item, periodTab, period) &&
          matchesSearch(item, search)
      );

      const desc = period === "past";
      return [...items].sort((a, b) => {
        const cmp = String(a.start || "").localeCompare(String(b.start || ""));
        return desc ? -cmp : cmp;
      });
    }

    const items = state.data[tab].filter(
      (item) =>
        hasTaxonomyMatch(item, "bow_class", bow) &&
        hasTaxonomyMatch(item, "discipline", discipline) &&
        hasTaxonomyMatch(item, "geography", geo) &&
        matchesPeriod(item, tab, period) &&
        matchesSearch(item, search)
    );

    return items;
  }

  // --- Rendering per fane ---
  function renderMedia(items) {
    const cards = items
      .map((item) => {
        const href = safeUrl(item.url);
        const thumb = safeUrl(item.thumbnail);
        const typeLabel = item.type === "video" ? "Video" : "Artikkel";
        const titleHtml = href
          ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(item.title)}</a>`
          : escapeHtml(item.title);

        return `
          <article class="card">
            ${thumb ? `<img class="card-thumb" src="${escapeHtml(thumb)}" alt="" loading="lazy" />` : ""}
            <div class="card-body">
              <div class="card-meta">
                <span>${escapeHtml(item.source || "Ukjent kilde")} · ${typeLabel}</span>
                <time>${escapeHtml(formatDateNo(item.published))}</time>
              </div>
              <h2 class="card-title">${titleHtml}</h2>
              ${item.summary ? `<p class="card-summary">${escapeHtml(item.summary)}</p>` : ""}
              ${renderTaxonomyBadges(item)}
            </div>
          </article>
        `;
      })
      .join("");

    return `<div class="card-grid">${cards}</div>`;
  }

  function renderEventList(items, { compact = false } = {}) {
    const today = startOfToday();

    const rows = items
      .map((ev) => {
        const isWa = ev._kind === "wa" || ev.source === "World Archery";
        const start = parseDate(ev.start);
        const end = parseDate(ev.end) || start;
        const isPast = end && end < today;
        const href = safeUrl(ev.url);
        const hasCoords = Number.isFinite(Number(ev.lat)) && Number.isFinite(Number(ev.lon));
        const mapKey = ev._mapKey || getEventMapKey(ev);
        const isSelected = state.selectedEventKey === mapKey;

        const dayStr = start
          ? start.toLocaleDateString("nb-NO", { day: "numeric", month: "short" })
          : "Ukjent";
        const yearStr = start ? String(start.getFullYear()) : "";

        const dateRange =
          ev.end && ev.end !== ev.start
            ? `${formatDateNo(ev.start)} – ${formatDateNo(ev.end)}`
            : formatDateNo(ev.start);

        const placeFallback =
          ev.location ||
          (!isWa && String(ev.description || "").match(/^\s*sted\s*:\s*(.+)$/im)?.[1]?.trim()) ||
          "";
        const subtitleParts = [placeFallback, dateRange].filter(Boolean);
        const linkText = isWa ? "WA-stevne →" : "Stevneside →";
        const sourceBadge = isWa
          ? '<span class="badge badge-status-active">World Archery</span>'
          : '<span class="badge badge-bow">NBF</span>';

        return `
          <article
            class="event-row ${isWa ? "is-wa" : ""} ${isPast ? "is-past" : ""} ${compact ? "is-compact" : ""} ${isSelected ? "is-selected" : ""}"
            data-event-key="${escapeHtml(mapKey)}"
          >
            <div class="event-date-box">
              <span class="event-day">${escapeHtml(dayStr)}</span>
              <span class="event-year">${escapeHtml(yearStr)}</span>
            </div>
            <div class="event-main">
              <div class="event-title-row">
                ${sourceBadge}
                <h3>${escapeHtml(ev.title || "Uten tittel")}</h3>
              </div>
              <p class="event-sub">${escapeHtml(subtitleParts.join(" · "))}</p>
              ${ev.description ? `<p class="card-summary">${escapeHtml(ev.description)}</p>` : ""}
              ${renderTaxonomyBadges(ev)}
            </div>
            <div class="event-actions">
              ${
                hasCoords
                  ? `<button type="button" class="event-map-btn" data-focus-key="${escapeHtml(mapKey)}">Vis på kart</button>`
                  : ""
              }
              ${
                href
                  ? `<a class="event-link" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${linkText}</a>`
                  : ""
              }
            </div>
          </article>
        `;
      })
      .join("");

    return `<div class="event-list">${rows}</div>`;
  }

  function renderRecords(items) {
    const rows = items
      .map((rec) => {
        const isHistorical = rec.status === "historical";
        const statusBadge = isHistorical
          ? `<span class="badge badge-status-historical">Slått</span>`
          : `<span class="badge badge-status-active">Gjeldende</span>`;

        const archerLine = [rec.archer, rec.club].filter(Boolean).join(" · ");
        const categoryLine = [rec.division, rec.class_name].filter(Boolean).join(" / ");

        return `
          <tr>
            <td>
              <strong>${escapeHtml(categoryLine || rec.title || "–")}</strong>
              ${renderTaxonomyBadges(rec)}
            </td>
            <td>${escapeHtml(rec.round || "–")}</td>
            <td class="score-cell">${escapeHtml(rec.score || "–")}</td>
            <td>${escapeHtml(archerLine || "–")}</td>
            <td>${escapeHtml(rec.record_date ? formatDateNo(rec.record_date) : "–")}</td>
            <td>${statusBadge}</td>
          </tr>
        `;
      })
      .join("");

    return `
      <div class="table-wrap">
        <table class="records-table">
          <thead>
            <tr>
              <th>Divisjon / Klasse</th>
              <th>Runde</th>
              <th>Poeng</th>
              <th>Skytter &amp; Klubb</th>
              <th>Dato</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `;
  }

  // --- Statistikk-oversikt ---
  function countCategory(items, field, key) {
    if (key === "__none__") {
      return items.filter((item) => getTaxonomyList(item, field).length === 0).length;
    }
    return items.filter((item) => hasTaxonomyMatch(item, field, key)).length;
  }

  function renderComparisonPanel(title, field, categories) {
    const media = state.data.media;
    const nbf = state.data.calendar;
    const wa = state.data.wa;

    const rowsData = [
      ...categories,
      { key: "__none__", label: "Ikke spesifisert" },
    ].map((cat) => {
      const mediaCount = countCategory(media, field, cat.key);
      const nbfCount = countCategory(nbf, field, cat.key);
      const waCount = countCategory(wa, field, cat.key);
      return {
        ...cat,
        mediaCount,
        nbfCount,
        waCount,
        eventsTotal: nbfCount + waCount,
      };
    });

    const maxVal = Math.max(
      1,
      ...rowsData.map((r) => Math.max(r.mediaCount, r.eventsTotal))
    );

    const rowsHtml = rowsData
      .map((r) => {
        const mediaPct = (r.mediaCount / maxVal) * 100;
        const nbfPct = (r.nbfCount / maxVal) * 100;
        const waPct = (r.waCount / maxVal) * 100;
        const canJump = r.key !== "__none__";

        const countsHtml = canJump
          ? `
            <button type="button" class="stat-jump stat-jump-media" data-jump-tab="media" data-jump-field="${field}" data-jump-value="${escapeHtml(r.key)}" title="Vis i Nyheter & Video">Nyheter: ${r.mediaCount}</button>
            <button type="button" class="stat-jump stat-jump-nbf" data-jump-tab="calendar" data-jump-field="${field}" data-jump-value="${escapeHtml(r.key)}" title="Vis i NBF-terminlisten">NBF: ${r.nbfCount}</button>
            <button type="button" class="stat-jump stat-jump-wa" data-jump-tab="wa" data-jump-field="${field}" data-jump-value="${escapeHtml(r.key)}" title="Vis i World Archery">WA: ${r.waCount}</button>
          `
          : `
            <span class="badge">Nyheter: ${r.mediaCount}</span>
            <span class="badge">NBF: ${r.nbfCount}</span>
            <span class="badge">WA: ${r.waCount}</span>
          `;

        return `
          <div class="stat-row">
            <div class="stat-row-top">
              <span class="stat-name">${escapeHtml(r.label)}</span>
              <div class="stat-counts">${countsHtml}</div>
            </div>
            <div class="bar-stack">
              <div class="bar-track" title="Nyheter & Video: ${r.mediaCount}">
                <div class="bar-fill bar-media" style="width: ${mediaPct.toFixed(1)}%"></div>
              </div>
              <div class="bar-track" title="Stevner – NBF: ${r.nbfCount}, WA: ${r.waCount}">
                <div class="bar-fill bar-nbf" style="width: ${nbfPct.toFixed(1)}%"></div>
                <div class="bar-fill bar-wa" style="width: ${waPct.toFixed(1)}%"></div>
              </div>
            </div>
          </div>
        `;
      })
      .join("");

    return `
      <section class="stat-panel">
        <div class="stat-panel-head">
          <h2>${escapeHtml(title)}</h2>
          <p class="stat-note">Klikk på et tall for å filtrere</p>
        </div>
        <div class="stat-legend">
          <span class="legend-item"><span class="legend-dot dot-media"></span>Nyheter &amp; Video</span>
          <span class="legend-item"><span class="legend-dot dot-nbf"></span>NBF-stevner</span>
          <span class="legend-item"><span class="legend-dot dot-wa"></span>WA-stevner</span>
        </div>
        <div class="stat-rows">${rowsHtml}</div>
      </section>
    `;
  }

  function renderTopListPanel(title, entries, barClass) {
    if (entries.length === 0) {
      return `
        <section class="stat-panel">
          <h2>${escapeHtml(title)}</h2>
          <p class="stat-note">Ingen data lastet ennå.</p>
        </section>
      `;
    }

    const maxVal = Math.max(1, ...entries.map(([, count]) => count));
    const rowsHtml = entries
      .map(([label, count]) => {
        const pct = (count / maxVal) * 100;
        return `
          <div class="stat-row">
            <div class="stat-row-top">
              <span class="stat-name">${escapeHtml(label)}</span>
              <span class="stat-counts">${count}</span>
            </div>
            <div class="bar-track">
              <div class="bar-fill ${barClass}" style="width: ${pct.toFixed(1)}%"></div>
            </div>
          </div>
        `;
      })
      .join("");

    return `
      <section class="stat-panel">
        <h2>${escapeHtml(title)}</h2>
        <div class="stat-rows">${rowsHtml}</div>
      </section>
    `;
  }

  function renderStats() {
    const today = startOfToday();
    const media = state.data.media;
    const nbf = state.data.calendar;
    const wa = state.data.wa;
    const records = state.data.records;

    const articlesCount = media.filter((m) => m.type !== "video").length;
    const videosCount = media.filter((m) => m.type === "video").length;

    const upcomingNbf = nbf.filter((e) => {
      const end = parseDate(e.end) || parseDate(e.start);
      return end && end >= today;
    }).length;

    const upcomingWa = wa.filter((e) => {
      const end = parseDate(e.end) || parseDate(e.start);
      return end && end >= today;
    }).length;

    const activeRecords = records.filter((r) => (r.status || "active") === "active").length;
    const historicalRecords = records.length - activeRecords;

    const sourceMap = new Map();
    for (const item of media) {
      const src = item.source || "Ukjent";
      sourceMap.set(src, (sourceMap.get(src) || 0) + 1);
    }
    const topSources = [...sourceMap.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 7);

    const geoMap = new Map();
    for (const item of [...media, ...nbf, ...wa]) {
      for (const geo of getTaxonomyList(item, "geography")) {
        geoMap.set(geo, (geoMap.get(geo) || 0) + 1);
      }
    }
    const topGeos = [...geoMap.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 7);

    return `
      <div class="stats-layout">
        <div class="kpi-grid">
          <div class="kpi-card">
            <div class="kpi-label">Nyheter &amp; Video</div>
            <div class="kpi-value">${media.length}</div>
            <div class="kpi-sub">${articlesCount} artikler · ${videosCount} videoer</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Terminliste NBF</div>
            <div class="kpi-value">${nbf.length}</div>
            <div class="kpi-sub">${upcomingNbf} kommende · ${nbf.length - upcomingNbf} historiske</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">World Archery</div>
            <div class="kpi-value">${wa.length}</div>
            <div class="kpi-sub">${upcomingWa} kommende · ${wa.length - upcomingWa} historiske</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Norske rekorder</div>
            <div class="kpi-value">${records.length}</div>
            <div class="kpi-sub">${activeRecords} gjeldende · ${historicalRecords} slåtte</div>
          </div>
        </div>

        <div class="stats-grid">
          ${renderComparisonPanel("Fordeling per bueklasse", "bow_class", BOW_CATEGORIES)}
          ${renderComparisonPanel("Fordeling per gren", "discipline", DISCIPLINE_CATEGORIES)}
        </div>

        <div class="stats-grid">
          ${renderTopListPanel("Topp kilder (Nyheter & Video)", topSources, "bar-media")}
          ${renderTopListPanel("Geografisk dekning (Nyheter & Stevner)", topGeos, "bar-wa")}
        </div>
      </div>
    `;
  }

  // --- Hovedvisning ---
  function setActiveTabUI(tabName) {
    elTabs.forEach((t) => {
      const active = t.dataset.tab === tabName;
      t.classList.toggle("active", active);
      t.setAttribute("aria-selected", String(active));
    });
  }

  function syncMergedCounts() {
    const nbfLen = state.data.calendar.length;
    const waLen = state.data.wa.length;
    const elEv = document.getElementById("count-events");
    const elFm = document.getElementById("footer-count-media");
    const elFr = document.getElementById("footer-count-records");
    const elCal = document.getElementById("count-calendar");
    const elWa = document.getElementById("count-wa");
    if (elEv) elEv.textContent = String(nbfLen + waLen);
    if (elFm) elFm.textContent = String(state.data.media.length);
    if (elFr) elFr.textContent = String(state.data.records.length);
    if (elCal) elCal.textContent = String(nbfLen);
    if (elWa) elWa.textContent = String(waLen);
  }

  function buildEventsShellHtml(view) {
    const mapPane = `
      <div class="events-map-pane">
        <div class="events-map-head">
          <div class="map-legend">
            <span class="legend-item"><span class="legend-dot dot-nbf"></span>NBF</span>
            <span class="legend-item"><span class="legend-dot dot-wa"></span>World Archery</span>
            <span class="legend-item"><span class="legend-dot dot-media"></span>Historisk</span>
          </div>
          <button type="button" class="map-fit-btn" id="map-fit-btn">Tilpass utsnitt</button>
        </div>
        <div id="archery-map-canvas" class="map-canvas ${view === "split" ? "map-canvas-split" : ""}" role="region" aria-label="Interaktivt stevnekart"></div>
      </div>
    `;

    let bodyHtml = "";
    if (view === "list") {
      bodyHtml = `<div class="events-list-slot"></div>`;
    } else if (view === "map") {
      bodyHtml = `<div class="map-shell">${mapPane}</div>`;
    } else {
      bodyHtml = `
        <div class="events-split">
          <div class="events-split-list">
            <div class="events-list-slot"></div>
          </div>
          <div class="events-split-map">
            <div class="map-shell">${mapPane}</div>
          </div>
        </div>
      `;
    }

    return `
      <div class="events-shell" data-view="${view}">
        <div class="events-controls-bar">
          <div class="events-control-group" role="group" aria-label="Filtrer stevnekilde">
            <button type="button" class="map-pill event-source-pill ${state.eventSource === "all" ? "active" : ""}" data-event-source="all">Alle kilder</button>
            <button type="button" class="map-pill event-source-pill ${state.eventSource === "nbf" ? "active" : ""}" data-event-source="nbf">NBF (Norge)</button>
            <button type="button" class="map-pill event-source-pill ${state.eventSource === "wa" ? "active" : ""}" data-event-source="wa">World Archery</button>
          </div>
          <div class="events-view-switch" role="group" aria-label="Velg stevnevisning">
            <button type="button" class="view-btn event-view-pill ${view === "list" ? "active" : ""}" data-event-view="list">Liste</button>
            <button type="button" class="view-btn event-view-pill ${view === "map" ? "active" : ""}" data-event-view="map">Kart</button>
            <button type="button" class="view-btn event-view-pill ${view === "split" ? "active" : ""}" data-event-view="split">Delt visning</button>
          </div>
        </div>
        ${bodyHtml}
      </div>
    `;
  }

  function renderEventsTab({ fitMap = false } = {}) {
    const view = state.eventView;
    const totalEvents = state.data.calendar.length + state.data.wa.length;
    const filtered = getFilteredItems();
    const visible = filtered.slice(0, state.visibleCount);

    const exportableCount = filtered.filter((ev) => parseDate(ev.start)).length;
    updateExportButton(exportableCount);

    const hasCustomFilter =
      state.filters.search !== "" ||
      state.filters.bow !== "" ||
      state.filters.discipline !== "" ||
      state.filters.geo !== "" ||
      state.filters.period !== DEFAULT_PERIOD.events ||
      state.eventSource !== "all";
    elReset.hidden = !hasCustomFilter;

    const nbfHits = filtered.filter((e) => e._kind === "nbf").length;
    const waHits = filtered.filter((e) => e._kind === "wa").length;
    if (view === "map") {
      elSummary.textContent = `Viser ${filtered.length} stevner på kartet (${nbfHits} NBF · ${waHits} World Archery)`;
    } else {
      elSummary.textContent = `Viser ${visible.length} av ${filtered.length} stevner (${nbfHits} NBF · ${waHits} World Archery · ${totalEvents} totalt)`;
    }

    const existingShell = elContent.querySelector(".events-shell");
    const needsRemount = !existingShell || existingShell.dataset.view !== view;

    if (needsRemount) {
      if (window.ArcheryMap) window.ArcheryMap.destroy();
      elContent.innerHTML = buildEventsShellHtml(view);
      if (view !== "list" && window.ArcheryMap) {
        const canvas = elContent.querySelector("#archery-map-canvas");
        window.ArcheryMap.mount(canvas);
      }
    } else {
      elContent.querySelectorAll(".event-source-pill").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.eventSource === state.eventSource);
      });
      elContent.querySelectorAll(".event-view-pill").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.eventView === view);
      });
    }

    if (view !== "map") {
      const listSlot = elContent.querySelector(".events-list-slot");
      if (listSlot) {
        listSlot.innerHTML =
          filtered.length === 0
            ? `<div class="empty-state">Ingen stevner matcher gjeldende filtre. Prøv en annen kilde, bredere tidsperiode eller nullstill filtrene.</div>`
            : renderEventList(visible, { compact: view === "split" });
      }
    }

    if (view !== "list" && window.ArcheryMap) {
      window.ArcheryMap.update(filtered, { fit: fitMap || needsRemount });
      window.ArcheryMap.invalidateSize();
    }

    const showLoadMore = view !== "map" && visible.length < filtered.length;
    elLoadMoreWrap.hidden = !showLoadMore;
    elLoadMore.hidden = !showLoadMore;
    if (showLoadMore) {
      elLoadMore.textContent = `Vis flere (${filtered.length - visible.length} gjenstår)`;
    }
  }

  function render(options = {}) {
    syncMergedCounts();

    const tab = state.activeTab;
    elFiltersPanel.hidden = false;
    elToolbar.hidden = false;

    if (tab === "events") {
      renderEventsTab(options);
      return;
    }

    if (window.ArcheryMap) {
      window.ArcheryMap.destroy();
    }

    elLoadMoreWrap.hidden = false;

    const totalInTab = state.data[tab].length;
    const filtered = getFilteredItems();
    const visible = filtered.slice(0, state.visibleCount);

    updateExportButton(0);

    const hasCustomFilter =
      state.filters.search !== "" ||
      state.filters.bow !== "" ||
      state.filters.discipline !== "" ||
      state.filters.geo !== "" ||
      state.filters.period !== DEFAULT_PERIOD[tab];

    elReset.hidden = !hasCustomFilter;
    elSummary.textContent = `Viser ${visible.length} av ${filtered.length} treff (${totalInTab} totalt i fanen)`;

    if (state.loadErrors[tab] && totalInTab === 0) {
      elContent.innerHTML = `
        <div class="empty-state">
          Fant ikke <code>${escapeHtml(DATA_SOURCES[tab])}</code> ennå (${escapeHtml(state.loadErrors[tab])}).<br />
          Kjør Python-skriptene først for å generere datafilene.
        </div>`;
      elLoadMore.hidden = true;
      return;
    }

    if (filtered.length === 0) {
      elContent.innerHTML = `
        <div class="empty-state">
          Ingen treff med gjeldende filtre. Prøv å velge en bredere tidsperiode eller nullstille filtrene.
        </div>`;
      elLoadMore.hidden = true;
      return;
    }

    if (tab === "media") elContent.innerHTML = renderMedia(visible);
    else elContent.innerHTML = renderRecords(visible);

    elLoadMore.hidden = visible.length >= filtered.length;
    if (!elLoadMore.hidden) {
      elLoadMore.textContent = `Vis flere (${filtered.length - visible.length} gjenstår)`;
    }
  }

  function syncPeriodSelect() {
    const options = PERIOD_OPTIONS[state.activeTab];
    if (!options) return;
    elPeriod.innerHTML = options
      .map((opt) => `<option value="${opt.value}">${opt.label}</option>`)
      .join("");
    elPeriod.value = state.filters.period;
  }

  function switchToTab(nextTab, preset = null) {
    if (exportFeedbackTimer) {
      clearTimeout(exportFeedbackTimer);
      exportFeedbackTimer = null;
    }

    let resolvedTab = nextTab;
    let presetSource = preset?.eventSource || null;
    if (nextTab === "calendar") {
      resolvedTab = "events";
      presetSource = "nbf";
    } else if (nextTab === "wa") {
      resolvedTab = "events";
      presetSource = "wa";
    }

    state.activeTab = resolvedTab;
    state.visibleCount = PAGE_SIZE;

    if (presetSource) {
      state.eventSource = presetSource;
    }

    if (preset) {
      state.filters = {
        search: "",
        bow: preset.field === "bow_class" ? preset.value : "",
        discipline: preset.field === "discipline" ? preset.value : "",
        geo: "",
        period: "all",
      };
      elSearch.value = "";
      elBow.value = state.filters.bow;
      elDiscipline.value = state.filters.discipline;
      elGeo.value = "";
    } else {
      state.filters.period = DEFAULT_PERIOD[resolvedTab];
    }

    setActiveTabUI(resolvedTab);
    syncPeriodSelect();
    render({ fitMap: true });
  }

  // --- Hendelser ---
  elTabs.forEach((btn) => {
    btn.addEventListener("click", () => {
      const nextTab = btn.dataset.tab;
      if (nextTab === state.activeTab) return;
      switchToTab(nextTab);
    });
  });

  elContent.addEventListener("click", (event) => {
    const sourceBtn = event.target.closest(".event-source-pill");
    if (sourceBtn) {
      const nextSource = sourceBtn.dataset.eventSource;
      if (nextSource && nextSource !== state.eventSource) {
        state.eventSource = nextSource;
        state.visibleCount = PAGE_SIZE;
        state.selectedEventKey = null;
        render({ fitMap: true });
      }
      return;
    }

    const viewBtn = event.target.closest(".event-view-pill");
    if (viewBtn) {
      const nextView = viewBtn.dataset.eventView;
      if (nextView && nextView !== state.eventView) {
        state.eventView = nextView;
        render({ fitMap: true });
      }
      return;
    }

    if (event.target.closest("#map-fit-btn")) {
      if (window.ArcheryMap) window.ArcheryMap.fitToMarkers(true);
      return;
    }

    const focusBtn = event.target.closest(".event-map-btn");
    if (focusBtn) {
      const key = focusBtn.dataset.focusKey;
      if (!key) return;
      state.selectedEventKey = key;

      if (state.eventView === "list") {
        state.eventView = window.innerWidth >= 1024 ? "split" : "map";
        render({ fitMap: false });
        setTimeout(() => {
          if (window.ArcheryMap) window.ArcheryMap.focusEvent(key);
        }, 120);
      } else {
        elContent.querySelectorAll(".event-row.is-selected").forEach((r) => r.classList.remove("is-selected"));
        const row = focusBtn.closest(".event-row");
        if (row) row.classList.add("is-selected");
        if (window.ArcheryMap) window.ArcheryMap.focusEvent(key);
      }
      return;
    }
  });

  // --- Statistikk-modal (bunnlinje + status-pille) ---
  const elStatsModal = document.getElementById("stats-modal");
  const elStatsBody = document.getElementById("stats-modal-body");
  const elOpenStats = document.getElementById("open-stats-btn");
  const elCloseStats = document.getElementById("close-stats-btn");

  function openStatsModal() {
    if (!elStatsModal || !elStatsBody) return;
    elStatsBody.innerHTML = renderStats();
    elStatsModal.hidden = false;
    document.body.style.overflow = "hidden";
  }

  function closeStatsModal() {
    if (!elStatsModal) return;
    elStatsModal.hidden = true;
    document.body.style.overflow = "";
  }

  if (elOpenStats) elOpenStats.addEventListener("click", openStatsModal);
  if (elCloseStats) elCloseStats.addEventListener("click", closeStatsModal);
  if (elMetaStatus) {
    elMetaStatus.classList.add("is-clickable");
    elMetaStatus.title = "Klikk for arkivstatistikk";
    elMetaStatus.addEventListener("click", openStatsModal);
  }
  if (elStatsModal) {
    elStatsModal.addEventListener("click", (event) => {
      if (event.target === elStatsModal) {
        closeStatsModal();
        return;
      }
      const jumpBtn = event.target.closest(".stat-jump");
      if (jumpBtn) {
        const targetTab = jumpBtn.dataset.jumpTab;
        const field = jumpBtn.dataset.jumpField;
        const value = jumpBtn.dataset.jumpValue;
        closeStatsModal();
        if (targetTab && field && value) {
          switchToTab(targetTab, { field, value });
        }
      }
    });
  }
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && elStatsModal && !elStatsModal.hidden) {
      closeStatsModal();
    }
  });
  // --- Hendelser ---
  elTabs.forEach((btn) => {
    btn.addEventListener("click", () => {
      const nextTab = btn.dataset.tab;
      if (nextTab === state.activeTab) return;
      switchToTab(nextTab);
    });
  });

  elContent.addEventListener("click", (event) => {
    const jumpBtn = event.target.closest(".stat-jump");
    if (!jumpBtn) return;

    const targetTab = jumpBtn.dataset.jumpTab;
    const field = jumpBtn.dataset.jumpField;
    const value = jumpBtn.dataset.jumpValue;
    if (targetTab && field && value) {
      switchToTab(targetTab, { field, value });
    }
  });

  function onFilterChange() {
    if (exportFeedbackTimer) {
      clearTimeout(exportFeedbackTimer);
      exportFeedbackTimer = null;
    }
    state.filters.search = elSearch.value.trim();
    state.filters.bow = elBow.value;
    state.filters.discipline = elDiscipline.value;
    state.filters.geo = elGeo.value;
    state.filters.period = elPeriod.value;
    state.visibleCount = PAGE_SIZE;
    render();
  }

  elSearch.addEventListener("input", onFilterChange);
  elBow.addEventListener("change", onFilterChange);
  elDiscipline.addEventListener("change", onFilterChange);
  elGeo.addEventListener("change", onFilterChange);
  elPeriod.addEventListener("change", onFilterChange);

  if (elExportIcs) {
    elExportIcs.addEventListener("click", downloadFilteredIcs);
  }

  elReset.addEventListener("click", () => {
    if (exportFeedbackTimer) {
      clearTimeout(exportFeedbackTimer);
      exportFeedbackTimer = null;
    }
    elSearch.value = "";
    elBow.value = "";
    elDiscipline.value = "";
    elGeo.value = "";
    state.filters = {
      search: "",
      bow: "",
      discipline: "",
      geo: "",
      period: DEFAULT_PERIOD[state.activeTab],
    };
    state.eventSource = "all";
    elPeriod.value = state.filters.period;
    state.visibleCount = PAGE_SIZE;
    render();
  });

  elLoadMore.addEventListener("click", () => {
    state.visibleCount += PAGE_SIZE;
    render();
  });

  initData();
})();

// --- Temavelger (lys / mørk / systemstandard) ---
(function initThemeSwitcher() {
  const STORAGE_KEY = "archery-hub-theme";
  const root = document.documentElement;
  const buttons = Array.from(document.querySelectorAll(".theme-btn[data-theme-value]"));
  if (!buttons.length) return;

  const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");

  function getSavedPreference() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === "light" || saved === "dark" || saved === "system") {
        return saved;
      }
    } catch {}
    return "system";
  }

  function applyPreference(pref) {
    const resolved = pref === "system" ? (mediaQuery.matches ? "dark" : "light") : pref;
    root.setAttribute("data-theme", resolved);

    buttons.forEach((btn) => {
      const isActive = btn.dataset.themeValue === pref;
      btn.classList.toggle("active", isActive);
      btn.setAttribute("aria-pressed", String(isActive));
    });
  }

  let currentPref = getSavedPreference();
  applyPreference(currentPref);

  buttons.forEach((btn) => {
    btn.addEventListener("click", () => {
      currentPref = btn.dataset.themeValue;
      try {
        localStorage.setItem(STORAGE_KEY, currentPref);
      } catch {}
      applyPreference(currentPref);
    });
  });

  mediaQuery.addEventListener("change", () => {
    if (currentPref === "system") {
      applyPreference("system");
    }
  });
})();// --- Sammenleggbare filterkategorier og aktiv-teller ---
(function initFilterDrawer() {
  const toggleBtn = document.getElementById("toggle-filters");
  const groups = document.getElementById("filter-groups");
  const badge = document.getElementById("active-filter-count");
  if (!toggleBtn || !groups) return;

  const selects = ["filter-bow", "filter-discipline", "filter-geo", "filter-period"]
    .map((id) => document.getElementById(id))
    .filter(Boolean);

  function updateCount() {
    if (!badge) return;
    let count = 0;
    const bow = document.getElementById("filter-bow");
    const disc = document.getElementById("filter-discipline");
    const geo = document.getElementById("filter-geo");
    const period = document.getElementById("filter-period");

    if (bow && bow.value) count += 1;
    if (disc && disc.value) count += 1;
    if (geo && geo.value) count += 1;
    if (period && period.selectedIndex > 0) count += 1;

    badge.textContent = String(count);
    badge.hidden = count === 0;
  }

  toggleBtn.addEventListener("click", () => {
    const collapsed = groups.classList.toggle("is-collapsed");
    toggleBtn.setAttribute("aria-expanded", String(!collapsed));
  });

  selects.forEach((el) => el.addEventListener("change", updateCount));

  const resetBtn = document.getElementById("reset-filters");
  if (resetBtn) {
    resetBtn.addEventListener("click", () => setTimeout(updateCount, 0));
  }
  document.querySelectorAll(".tab").forEach((tab) => {
    tab.addEventListener("click", () => setTimeout(updateCount, 0));
  });

  updateCount();
})();