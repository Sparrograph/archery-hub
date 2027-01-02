(() => {
  "use strict";

  const PAGE_SIZE = 30;
  const UTF8_ENCODER = new TextEncoder();

  const DATA_SOURCES = {
    media: "./data/media_feed.json",
    calendar: "./data/nbf_calendar.json",
    wa: "./data/wa_competitions.json",
    records: "./data/nbf_records.json",
    nordic: "./data/nordic_calendar.json",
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
    ],notebook: [
      { value: "all", label: "Alle notater" },
    ],
  };

  const DEFAULT_PERIOD = {
    media: "all",
    calendar: "upcoming",
    wa: "upcoming",
    records: "active",
    map: "upcoming",
    events: "upcoming",
    notebook: "all",
  };

  const state = {
    activeTab: "media",
    data: { media: [], calendar: [], wa: [], records: [], nordic: [] },
    loadErrors: { media: null, calendar: null, wa: null, records: null },
    filters: {
      search: "",
      bow: "",
      discipline: "",
      geo: "",
      gender: "",
      age: "",
      club: "",
      mediaRegion: "",
      mediaSource: "",
      mediaTopic: "",
      period: DEFAULT_PERIOD.media,
    },
    visibleCount: PAGE_SIZE,
    mediaType: "no_core", // "no_core" | "nordic" | "intl_pro" | "media_other" | "video" | "all"
  eventView: window.innerWidth >= 1024 ? "split" : "list", // "list" | "map" | "split"
  selectedEventKey: null,
  recordsMode: "records",
  recordSort: { key: "date", dir: "desc" }, // "date" | "category" | "round" | "score" | "archer" | "status"
  //  // "records" | "nbf-ranking" | "wa-ranking"
  distance: {
      active: false,
      lat: null,
      lon: null,
      label: "",
      radiusKm: 100,
      sortBy: "date", // "date" | "distance"
      pickingOnMap: false,
      statusText: "",
    },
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
  const elMediaRegion = document.getElementById("filter-media-region");
  const elMediaSource = document.getElementById("filter-media-source");
  const elMediaTopic = document.getElementById("filter-media-topic");
  const elNextStrip = document.getElementById("next-events-strip");
  const elRecordBanner = document.getElementById("record-banner");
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

    const icsKey =
    state.eventSource === "wa"
      ? "wa"
      : state.eventSource === "se"
        ? "sverige"
        : state.eventSource === "dk"
          ? "danmark"
          : state.eventSource === "nordic"
            ? "norden"
            : "calendar";
  link.download = buildIcsFilename(state.eventSource === "all" ? "stevner" : icsKey);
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
      elExportIcs.textContent = `Legg i kalender (${exportableCount})`;
      elExportIcs.title = "Last ned .ics-fil til kalenderen din";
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

  function formatGeoLabel(value) {
    const raw = String(value || "").trim();
    if (!raw) return "";
    const special = { usa: "USA", uk: "UK" };
    const lower = raw.toLowerCase();
    if (special[lower]) return special[lower];
    return lower.replace(
      /(^|[\s-])(\p{L})/gu,
      (_, sep, ch) => sep + ch.toLocaleUpperCase("nb-NO")
    );
  }

  function renderTaxonomyBadges(item) {
    const bows = getTaxonomyList(item, "bow_class");
    const discs = getTaxonomyList(item, "discipline");
    const geos = getTaxonomyList(item, "geography").slice(0, 3);

    const html = [
      ...bows.map((t) => `<span class="badge badge-bow">${escapeHtml(t)}</span>`),
      ...discs.map((t) => `<span class="badge badge-disc">${escapeHtml(t)}</span>`),
      ...geos.map((t) => `<span class="badge badge-geo">${escapeHtml(formatGeoLabel(t))}</span>`),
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
// --- Delbare URL-lenker og lokalt "Mitt oppsett" ---
  const PRESET_STORAGE_KEY = "archery-hub-user-preset-v1";
  const PRESET_FIELDS = [
    "bow",
    "discipline",
    "geo",
    "gender",
    "age",
    "club",
    "mediaRegion",
    "mediaSource",
    "mediaTopic",
  ];
  let hasHydratedFromUrl = false;
  let defaultEventView = null;
  let copyLinkTimer = null;

  function setSelectIfValid(el, value) {
    if (!el) return false;
    const val = String(value || "");
    if (!val) {
      el.value = "";
      return true;
    }
    const exists = Array.from(el.options).some((opt) => opt.value === val);
    if (exists) {
      el.value = val;
      return true;
    }
    return false;
  }

  function syncFilterInputsFromState() {
    if (elSearch) elSearch.value = state.filters.search || "";
    setSelectIfValid(elBow, state.filters.bow);
    setSelectIfValid(elDiscipline, state.filters.discipline);
    setSelectIfValid(elGeo, state.filters.geo);
    setSelectIfValid(elMediaRegion, state.filters.mediaRegion);
    setSelectIfValid(elMediaSource, state.filters.mediaSource);
    setSelectIfValid(elMediaTopic, state.filters.mediaTopic);
    setSelectIfValid(document.getElementById("filter-gender"), state.filters.gender);
    setSelectIfValid(document.getElementById("filter-age"), state.filters.age);
    setSelectIfValid(document.getElementById("filter-club"), state.filters.club);
    if (!setSelectIfValid(elPeriod, state.filters.period)) {
      state.filters.period = DEFAULT_PERIOD[state.activeTab];
      setSelectIfValid(elPeriod, state.filters.period);
    }
  }

  function applyUrlState() {
    defaultEventView = state.eventView || "split";
    const params = new URLSearchParams(window.location.search);
    if ([...params.keys()].length === 0) {
      syncPeriodSelect();
      return;
    }

    const rawTab = (params.get("tab") || "").toLowerCase();
    if (rawTab === "calendar") {
      state.activeTab = "events";
      state.eventSource = "nbf";
    } else if (rawTab === "wa") {
      state.activeTab = "events";
      state.eventSource = "wa";
    } else if (["media", "events", "records"].includes(rawTab)) {
      state.activeTab = rawTab;
    } else if (tab === "notebook") 
  params.set("tab", "notebook");

    const rawType = (params.get("type") || "").toLowerCase();
    if (["all", "article", "video"].includes(rawType)) {
      state.mediaType = rawType === "article" ? "no_core" : rawType;
    }

    const rawSrc = (params.get("src") || "").toLowerCase();
    if (["all","se","dk","nordic", "nbf", "wa"].includes(rawSrc)) {
      state.eventSource = rawSrc;
    }

    const rawView = (params.get("view") || "").toLowerCase();
    if (["split", "list", "map"].includes(rawView)) {
      state.eventView = rawView;
    }

    const rawMode = (params.get("mode") || "").toLowerCase();
    if (["records", "nbf-ranking", "wa-ranking"].includes(rawMode)) {
      state.recordsMode = rawMode;
    }

    state.filters.search = (params.get("q") || "").trim();
    state.filters.bow = params.get("bow") || "";
    state.filters.discipline = params.get("disc") || "";
    state.filters.geo = params.get("geo") || "";
    state.filters.gender = params.get("gender") || "";
    state.filters.age = params.get("age") || "";
    state.filters.club = params.get("club") || "";
    state.filters.mediaRegion = params.get("region") || "";
    state.filters.mediaSource = params.get("source") || "";
    state.filters.mediaTopic = params.get("topic") || "";
    state.filters.period = params.get("period") || DEFAULT_PERIOD[state.activeTab];

    setActiveTabUI(state.activeTab);
    const elGroups = document.getElementById("filter-groups");
    const elToggle = document.getElementById("toggle-filters");
    if (elGroups && elToggle) {
      const shouldCollapse = state.activeTab === "media" || state.activeTab === "records";
      elGroups.classList.toggle("is-collapsed", shouldCollapse);
      elToggle.setAttribute("aria-expanded", String(!shouldCollapse));
    }

    syncPeriodSelect();
    syncFilterInputsFromState();
  }

  function syncUrlFromState() {
    if (!hasHydratedFromUrl) return;
    const params = new URLSearchParams();
    const tab = state.activeTab;

    if (tab !== "media") params.set("tab", tab);

    if (tab === "media") {
      if (state.mediaType && state.mediaType !== "no_core") params.set("type", state.mediaType);
      if (state.filters.mediaRegion) params.set("region", state.filters.mediaRegion);
      if (state.filters.mediaSource) params.set("source", state.filters.mediaSource);
      if (state.filters.mediaTopic) params.set("topic", state.filters.mediaTopic);
    } else if (tab === "events") {
      if (state.eventSource && state.eventSource !== "nbf") params.set("src", state.eventSource);
      if (state.eventView && state.eventView !== (defaultEventView || "split")) {
        params.set("view", state.eventView);
      }
      if (state.filters.bow) params.set("bow", state.filters.bow);
      if (state.filters.discipline) params.set("disc", state.filters.discipline);
      if (state.filters.geo) params.set("geo", state.filters.geo);
    } else if (tab === "records") {
      if (state.recordsMode && state.recordsMode !== "records") params.set("mode", state.recordsMode);
      if (state.filters.bow) params.set("bow", state.filters.bow);
      if (state.filters.discipline) params.set("disc", state.filters.discipline);
      if (state.filters.gender) params.set("gender", state.filters.gender);
      if (state.filters.age) params.set("age", state.filters.age);
      if (state.filters.club) params.set("club", state.filters.club);
    }

    if (state.filters.search) params.set("q", state.filters.search);
    if (state.filters.period && state.filters.period !== DEFAULT_PERIOD[tab]) {
      params.set("period", state.filters.period);
    }

    const qs = params.toString();
    const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`;
    try {
      window.history.replaceState(null, "", nextUrl);
    } catch {}
  }

  function loadUserPreset() {
    try {
      const raw = localStorage.getItem(PRESET_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return null;
      const clean = {};
      for (const key of PRESET_FIELDS) {
        if (typeof parsed[key] === "string" && parsed[key].trim()) {
          clean[key] = parsed[key].trim();
        }
      }
      return Object.keys(clean).length ? clean : null;
    } catch {
      return null;
    }
  }

  function getCurrentPersonalPreset() {
    const clean = {};
    for (const key of PRESET_FIELDS) {
      const val = String(state.filters[key] || "").trim();
      if (val) clean[key] = val;
    }
    return Object.keys(clean).length ? clean : null;
  }

  function presetsEqual(a, b) {
    const objA = a || {};
    const objB = b || {};
    return PRESET_FIELDS.every((k) => (objA[k] || "") === (objB[k] || ""));
  }

  function formatPresetSummary(preset) {
    if (!preset) return "";
    return PRESET_FIELDS.map((k) => preset[k]).filter(Boolean).join(" · ");
  }

  function syncPresetButtons() {
    const btnApply = document.getElementById("preset-apply");
    const btnSave = document.getElementById("preset-save");
    if (!btnApply || !btnSave) return;

    const saved = loadUserPreset();
    const current = getCurrentPersonalPreset();
    const isActive = Boolean(saved && presetsEqual(saved, current));

    if (saved) {
      btnApply.hidden = false;
      btnApply.classList.toggle("is-active", isActive);
      btnApply.textContent = isActive ? "Mine valg ✓" : "Mine valg";
      btnApply.title = `Bruk lagrede valg (${formatPresetSummary(saved)})`;
    } else {
      btnApply.hidden = true;
      btnApply.classList.remove("is-active");
    }

    if (saved && isActive) {
      btnSave.hidden = false;
      btnSave.dataset.mode = "clear";
      btnSave.textContent = "Fjern valg";
      btnSave.title = "Slett lagret oppsett fra denne nettleseren";
    } else if (current) {
      btnSave.hidden = false;
      btnSave.dataset.mode = "save";
      btnSave.textContent = saved ? "Oppdater valg" : "Lagre mine valg";
      btnSave.title = `Lagre valgene lokalt i nettleseren (${formatPresetSummary(current)})`;
    } else {
      btnSave.hidden = true;
      delete btnSave.dataset.mode;
    }
  }

  function applyUserPreset() {
    const saved = loadUserPreset();
    if (!saved) return;

    for (const key of PRESET_FIELDS) {
      state.filters[key] = saved[key] || "";
    }

    const hasMediaPrefs = Boolean(saved.mediaRegion || saved.mediaSource || saved.mediaTopic);
    const hasEventPrefs = Boolean(saved.bow || saved.discipline || saved.geo);
    const hasRecordPrefs = Boolean(saved.club || saved.gender || saved.age);

    if (state.activeTab === "media" && !hasMediaPrefs) {
      const nextTab = hasEventPrefs ? "events" : hasRecordPrefs ? "records" : "media";
      if (nextTab !== state.activeTab) {
        state.activeTab = nextTab;
        state.filters.period = DEFAULT_PERIOD[nextTab];
        setActiveTabUI(nextTab);
        const elGroups = document.getElementById("filter-groups");
        const elToggle = document.getElementById("toggle-filters");
        if (elGroups && elToggle) {
          elGroups.classList.remove("is-collapsed");
          elToggle.setAttribute("aria-expanded", "true");
        }
        syncPeriodSelect();
      }
    }

    state.visibleCount = PAGE_SIZE;
    syncFilterInputsFromState();
    render({ fitMap: true });
  }
  async function initData() {
    await Promise.all(
      Object.entries(DATA_SOURCES).map(([key, url]) => loadJson(key, url))
    );

    document.getElementById("count-media").textContent = getCleanMedia().length;
    document.getElementById("count-calendar").textContent = state.data.calendar.length;
    document.getElementById("count-wa").textContent = state.data.wa.length;
    document.getElementById("count-records").textContent = state.data.records.length;

    const total =
      getCleanMedia().length +
      state.data.calendar.length +
      state.data.wa.length +
      state.data.records.length;

    const latestMedia = getCleanMedia().find((x) => x.published)?.published;
    elMetaStatus.textContent = latestMedia
      ? `${total} oppføringer · Siste sak ${formatDateNo(latestMedia)}`
      : `${total} oppføringer i arkivet`;

    syncPeriodSelect();
    render();
  }
const DISTANCE_RADII = [25, 50, 100, 150, 200, 300, 500];

  function haversineKm(lat1, lon1, lat2, lon2) {
    const toRad = (deg) => (deg * Math.PI) / 180;
    const R = 6371;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function formatKm(km) {
    if (!Number.isFinite(km)) return "";
    if (km < 10) return `${km.toFixed(1).replace(".", ",")} km`;
    return `${Math.round(km)} km`;
  }

  function formatCoordLabel(lat, lon) {
    const ns = lat >= 0 ? "N" : "S";
    const ew = lon >= 0 ? "Ø" : "V";
    return `${Math.abs(lat).toFixed(2)}°${ns}, ${Math.abs(lon).toFixed(2)}°${ew}`;
  }

  async function geocodeOriginPlace(rawQuery) {
    const q = String(rawQuery || "").trim();
    if (!q) return null;

    // 1. Norsk 4-sifret postnummer via Kartverket
    if (/^\d{4}$/.test(q)) {
      try {
        const res = await fetch(
          `https://ws.geonorge.no/adresser/v1/sok?postnummer=${encodeURIComponent(q)}&treffPerSide=1&utkoordsys=4258`
        );
        if (res.ok) {
          const data = await res.json();
          const hit = data.adresser?.[0];
          const pt = hit?.representasjonspunkt;
          if (pt && Number.isFinite(Number(pt.lat)) && Number.isFinite(Number(pt.lon))) {
            const label = [q, hit.poststed || hit.kommunenavn].filter(Boolean).join(" ");
            return { lat: Number(pt.lat), lon: Number(pt.lon), label };
          }
        }
      } catch {}
    }

    // 2. Norsk stedsnavn via Kartverket
    try {
      const res = await fetch(
        `https://ws.geonorge.no/stedsnavn/v1/navn?sok=${encodeURIComponent(q)}&fuzzy=true&treffPerSide=1&utkoordsys=4258`
      );
      if (res.ok) {
        const data = await res.json();
        const hit = data.navn?.[0];
        const pt = hit?.representasjonspunkt;
        const lat = Number(pt?.nord);
        const lon = Number(pt?.øst ?? pt?.aust);
        if (Number.isFinite(lat) && Number.isFinite(lon)) {
          const name = hit.skrivemåte || q;
          const kommune = hit.kommuner?.[0]?.kommunenavn || "";
          const label =
            kommune && kommune.toLowerCase() !== name.toLowerCase()
              ? `${name} (${kommune})`
              : name;
          return { lat, lon, label };
        }
      }
    } catch {}

    // 3. Norsk gateadresse via Kartverket
    try {
      const res = await fetch(
        `https://ws.geonorge.no/adresser/v1/sok?sok=${encodeURIComponent(q)}&fuzzy=true&treffPerSide=1&utkoordsys=4258`
      );
      if (res.ok) {
        const data = await res.json();
        const hit = data.adresser?.[0];
        const pt = hit?.representasjonspunkt;
        if (pt && Number.isFinite(Number(pt.lat)) && Number.isFinite(Number(pt.lon))) {
          const label = [hit.adressetekst, hit.poststed].filter(Boolean).join(", ") || q;
          return { lat: Number(pt.lat), lon: Number(pt.lon), label };
        }
      }
    } catch {}

    // 4. Utland / fallback via OpenStreetMap Nominatim
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`,
        { headers: { Accept: "application/json" } }
      );
      if (res.ok) {
        const list = await res.json();
        if (Array.isArray(list) && list.length > 0) {
          const lat = Number(list[0].lat);
          const lon = Number(list[0].lon);
          if (Number.isFinite(lat) && Number.isFinite(lon)) {
            const label = String(list[0].display_name || q)
              .split(",")
              .slice(0, 2)
              .join(",")
              .trim();
            return { lat, lon, label };
          }
        }
      }
    } catch {}

    return null;
  }

  function clearDistanceSearch({ rerender = true } = {}) {
    state.distance.active = false;
    state.distance.lat = null;
    state.distance.lon = null;
    state.distance.label = "";
    state.distance.pickingOnMap = false;
    state.distance.statusText = "";
    if (window.ArcheryMap) window.ArcheryMap.setPickMode(false, null);
    if (rerender) {
      state.visibleCount = PAGE_SIZE;
      render({ fitMap: true });
    }
  }

  function applyDistanceOrigin(lat, lon, label) {
    state.distance.active = true;
    state.distance.lat = lat;
    state.distance.lon = lon;
    state.distance.label = label;
    state.distance.pickingOnMap = false;
    state.distance.statusText = "";
    state.visibleCount = PAGE_SIZE;
    if (window.ArcheryMap) window.ArcheryMap.setPickMode(false, null);
    render({ fitMap: true });
  }
 // --- Filtrering og sortering ---
  function getEventMapKey(ev) {
    const kind =
    ev._kind ||
    (ev.source === "World Archery"
      ? "wa"
      : ev.country === "SE"
        ? "se"
        : ev.country === "DK"
          ? "dk"
          : "nbf");
    return `${kind}:${ev.uid || ev.id || ev.ID || `${ev.title}|${ev.start}`}`;
  }

  const AGE_ORDER = [
    "Rekrutt", "Ungdom", "U14", "U15", "U16", "Kadett", "U18",
    "Junior", "U21", "Senior", "50+", "60+", "70+", "Lag",
  ];
  let recordFiltersPopulated = false;

  function parseRecordClass(rawClassName) {
    const raw = String(rawClassName || "").trim();
    if (!raw) return { gender: "", age: "" };
    const lower = raw.toLowerCase();

    let gender = "annet";
    if (/\b(mix|mixed)\b/i.test(lower)) {
      gender = "mixed";
    } else if (/\b(damer|dame|jenter|jente|kvinner|kvinne)\b/i.test(lower)) {
      gender = "damer";
    } else if (/\b(herrer|herre|gutter|gutt|menn|mann)\b/i.test(lower)) {
      gender = "herrer";
    }

    let age = raw
      .replace(/\b(damer|dame|jenter|jente|kvinner|kvinne|herrer|herre|gutter|gutt|menn|mann)\b/gi, "")
      .replace(/[-–/]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    if (!age) {
      if (/\b(jenter|jente|gutter|gutt)\b/i.test(lower)) age = "Ungdom";
      else if (gender === "damer" || gender === "herrer") age = "Senior";
      else age = raw;
    } else if (/^senior$/i.test(age)) {
      age = "Senior";
    } else if (/^(50|60|70)\+?$/i.test(age)) {
      age = `${age.replace("+", "")}+`;
    } else if (/^u\d+$/i.test(age)) {
      age = age.toUpperCase();
    } else {
      age = age.charAt(0).toUpperCase() + age.slice(1);
    }

    return { gender, age };
  }

  function populateRecordFilterOptions() {
    if (recordFiltersPopulated || !state.data.records.length) return;
    recordFiltersPopulated = true;

    const ageSet = new Set();
    const clubSet = new Set();
    const genderSet = new Set();

    for (const rec of state.data.records) {
      const parsed = parseRecordClass(rec.class_name);
      if (parsed.age) ageSet.add(parsed.age);
      if (parsed.gender) genderSet.add(parsed.gender);
      const club = String(rec.club || "").trim();
      if (club) clubSet.add(club);
    }

    const sortedAges = [...ageSet].sort((a, b) => {
      const ia = AGE_ORDER.indexOf(a);
      const ib = AGE_ORDER.indexOf(b);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.localeCompare(b, "nb-NO");
    });

    const elAge = document.getElementById("filter-age");
    if (elAge) {
      elAge.innerHTML =
        `<option value="">Alle aldre</option>` +
        sortedAges
          .map((age) => `<option value="${escapeHtml(age)}">${escapeHtml(age)}</option>`)
          .join("");
      elAge.value = state.filters.age;
    }

    const elGender = document.getElementById("filter-gender");
    if (elGender) {
      const labels = [
        { val: "damer", label: "Damer / Jenter" },
        { val: "herrer", label: "Herrer / Gutter" },
        { val: "mixed", label: "Mixed" },
        { val: "annet", label: "Åpen / Annet" },
      ].filter((g) => genderSet.has(g.val));
      elGender.innerHTML =
        `<option value="">Alle kjønn</option>` +
        labels
          .map((g) => `<option value="${g.val}">${g.label}</option>`)
          .join("");
      elGender.value = state.filters.gender;
    }

    const clubList = document.getElementById("record-clubs-list");
    if (clubList) {
      const sortedClubs = [...clubSet].sort((a, b) => a.localeCompare(b, "nb-NO"));
      clubList.innerHTML = sortedClubs
        .map((c) => `<option value="${escapeHtml(c)}"></option>`)
        .join("");
    }
  }
const MAJOR_MEDIA_SOURCES = new Set([
    "NBF Nyheter",
    "Bueskydning Danmark",
    "Bow International",
    "Archery 360",
    "Archery Historian",
    "World Archery",
    "Lancaster Archery Supply",
    "Jake Kaminski",
    "NUSensei",
  ]);

  function isVideoItem(item) {
    return item?.type === "video";
  }

  function getMediaTags(item) {
    const raw = Array.isArray(item?.tags) ? item.tags : [];
    return raw.map((t) => String(t).toLowerCase().trim());
  }

  function isNorwegianMedia(item) {
    const src = String(item?.source || "").toLowerCase();
    const tags = getMediaTags(item);
    return src === "nbf nyheter" || tags.includes("norge") || tags.includes("nbf");
  }

  function isNorwegianPressSource(item) {
    if (isVideoItem(item)) return false;
    const src = String(item?.source || "").trim();
    if (!src) return false;
    return isNorwegianMedia(item);
  }

  const OPEN_NO_SOURCES = new Set([
    "nrk",
    "nrk.no",
    "tv 2",
    "tv2",
    "tv2.no",
    "norges idrettsforbund",
    "idrettsforbundet",
    "idrettsforbundet.no",
    "bueskyting.no",
    "regjeringen.no",
    "forskning.no",
    "ung.no",
    "frvr",
  ]);

  const OPEN_NO_SOURCE_PATTERN =
    /\b(kommune|fylkeskommune|idrettslag|idrettskrets|bueskytter|bueskyttere|forbund|museum|universitet|høgskole|statsforvalter|politiet|kartverket)\b/i;

  function isLikelyPaywalled(item) {
    if (!isNorwegianPressSource(item)) return false;
    const src = String(item?.source || "").trim();
    if (!src) return false;
    if (OPEN_NO_SOURCES.has(src.toLowerCase())) return false;
    if (OPEN_NO_SOURCE_PATTERN.test(src)) return false;
    return true;
  }

  function matchesMediaRegion(item, region) {
    if (!region) return true;
    const src = String(item?.source || "").toLowerCase();
    const tags = getMediaTags(item);
    if (region === "norge") return isNorwegianMedia(item);
    if (region === "norden") {
      return tags.includes("norden") || src === "bueskydning danmark";
    }
    if (region === "internasjonalt") {
      return !isNorwegianMedia(item) || tags.includes("internasjonalt");
    }
    return true;
  }

  function matchesMediaSource(item, wantedSource) {
    if (!wantedSource) return true;
    if (wantedSource === "__norsk_presse__") return isNorwegianPressSource(item);
    return String(item?.source || "").trim() === wantedSource;
  }

  function matchesMediaTopic(item, topic) {
    if (!topic) return true;
    const tags = getMediaTags(item);
    const text = `${item?.title || ""} ${item?.summary || ""}`.toLowerCase();

    if (topic === "nyheter") {
      return (
        tags.includes("nyheter") ||
        tags.includes("nbf") ||
        !isVideoItem(item)
      );
    }
    if (topic === "utstyr") {
      return (
        tags.some((t) => ["utstyr", "tester", "produktnytt", "gear", "tuning"].includes(t)) ||
        /\b(riser|limbs|test|review|bue|pil|piler|sikte|plunger|utstyr|release)\b/i.test(text)
      );
    }
    if (topic === "teknikk") {
      return (
        tags.some((t) => ["teknikk", "guide", "tuning", "trening"].includes(t)) ||
        /\b(teknikk|trening|form|release|anchor|tuning|tips|guide|how to)\b/i.test(text)
      );
    }
    if (topic === "konkurranse") {
      return (
        tags.some((t) => ["konkurranse", "world-archery", "stevne"].includes(t)) ||
        /\b(nm|vm|em|world cup|norgescup|mesterskap|finale|medalje|gull|sølv|bronse|kvalifisering)\b/i.test(text)
      );
    }
    if (topic === "historie") {
      return (
        tags.some((t) => ["historie", "tradisjonell", "langbue"].includes(t)) ||
        /\b(historie|historisk|longbow|langbue|tradisjonell|medieval|viking)\b/i.test(text)
      );
    }
    return true;
  }

  let mediaSourcePopulated = false;
  function populateMediaSourceOptions() {
    if (mediaSourcePopulated || !elMediaSource || getCleanMedia().length === 0) return;

    const articleCounts = new Map();
    const videoCounts = new Map();
    let pressCount = 0;

    for (const item of getCleanMedia()) {
      const src = String(item?.source || "").trim();
      if (!src) continue;
      if (isVideoItem(item)) {
        videoCounts.set(src, (videoCounts.get(src) || 0) + 1);
      } else if (isNorwegianPressSource(item)) {
        pressCount += 1;
      } else {
        articleCounts.set(src, (articleCounts.get(src) || 0) + 1);
      }
    }

    const sortEntries = (map) =>
      Array.from(map.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "nb"));

    const articleOpts = sortEntries(articleCounts)
      .map(([name, count]) => `<option value="${escapeHtml(name)}">${escapeHtml(name)} (${count})</option>`)
      .join("");

    const pressOpt =
      pressCount > 0
        ? `<option value="__norsk_presse__">Norsk presse – aviser m.fl. (${pressCount})</option>`
        : "";

    const videoOpts = sortEntries(videoCounts)
      .map(([name, count]) => `<option value="${escapeHtml(name)}">${escapeHtml(name)} (${count})</option>`)
      .join("");

    elMediaSource.innerHTML = `
      <option value="">Alle kilder</option>
      <optgroup label="Artikler &amp; nyheter">
        ${articleOpts}
        ${pressOpt}
      </optgroup>
      <optgroup label="YouTube-kanaler">
        ${videoOpts}
      </optgroup>
    `;
    mediaSourcePopulated = true;
  }

  function interleaveMedia6040(items) {
    const byDateDesc = (a, b) =>
      String(b?.published || "").localeCompare(String(a?.published || ""));

    const articles = items.filter((x) => !isVideoItem(x)).sort(byDateDesc);
    const videos = items.filter((x) => isVideoItem(x)).sort(byDateDesc);

    // Fast 3:2-fletting (60 % artikler, 40 % video)
    const result = [];
    let ai = 0;
    let vi = 0;
    while (ai < articles.length || vi < videos.length) {
      for (let i = 0; i < 3 && ai < articles.length; i += 1) {
        result.push(articles[ai++]);
      }
      for (let i = 0; i < 2 && vi < videos.length; i += 1) {
        result.push(videos[vi++]);
      }
    }
    return result;
  }

  function getMediaBaseItems() {
    const { search, mediaRegion, mediaSource, mediaTopic, period } = state.filters;
    return getCleanMedia().filter((item) => {
      if (!matchesMediaRegion(item, mediaRegion)) return false;
      if (!matchesMediaSource(item, mediaSource)) return false;
      if (!matchesMediaTopic(item, mediaTopic)) return false;
      if (!matchesPeriod(item, "media", period)) return false;
      if (!matchesSearch(item, search)) return false;
      return true;
    });
  }const REGION_COUNTRIES = {
    nordic: [
      { code: "SE", label: "Sverige", title: "Svensk" },
      { code: "DK", label: "Danmark", title: "Dansk" },
      { code: "FI", label: "Finland", title: "Finsk" },
      { code: "IS", label: "Island", title: "Islandsk" },
    ],
    baltic: [
      { code: "EE", label: "Estland", title: "Estisk" },
      { code: "LV", label: "Latvia", title: "Latvisk" },
      { code: "LT", label: "Litauen", title: "Litauisk" },
    ],
  };

  const COUNTRY_PREFS_KEY = "bueskytterhub-hidden-countries-v1";

  function loadHiddenCountries() {
    try {
      const raw = JSON.parse(localStorage.getItem(COUNTRY_PREFS_KEY) || "[]");
      return new Set(Array.isArray(raw) ? raw.map((x) => String(x).toUpperCase()) : []);
    } catch {
      return new Set();
    }
  }

  const hiddenCountries = loadHiddenCountries();

  function saveHiddenCountries() {
    try {
      localStorage.setItem(COUNTRY_PREFS_KEY, JSON.stringify([...hiddenCountries]));
    } catch {}
  }

  function urlHasHost(url, domain) {
    if (!url) return false;
    try {
      const h = new URL(url).hostname.toLowerCase();
      return h === domain || h.endsWith(`.${domain}`);
    } catch {
      return false;
    }
  }

  function getItemCountryCode(item) {
    if (!item) return null;
    const src = String(item.source || "").toLowerCase();
    const url = String(item.url || "");
    if (src.includes("svenska bågskytte") || src.includes("bågskytteförbundet") || urlHasHost(url, "bagskytte.se")) return "SE";
    if (src.includes("bueskydning danmark") || urlHasHost(url, "bueskydningdanmark.dk")) return "DK";
    if (src.includes("suomen jousiampujain") || src.includes("jousiammunta") || src.includes("sjal.fi") || urlHasHost(url, "sjal.fi")) return "FI";
    if (src.includes("bogfimisamband") || src.includes("archery.is") || urlHasHost(url, "bogfimi.is") || urlHasHost(url, "archery.is")) return "IS";
    if (src.includes("eesti vibuliit") || src.includes("eesti maastikuvibu") || urlHasHost(url, "vibuliit.ee") || urlHasHost(url, "faae.ee")) return "EE";
    if (src.includes("latvijas loka") || urlHasHost(url, "archery.lv")) return "LV";
    if (src.includes("lietuvos lankinink") || urlHasHost(url, "archery.lt")) return "LT";
    return null;
  }

  function isCountryHidden(item) {
    const tier = getNewsTier(item);
    if (tier !== "nordic" && tier !== "baltic") return false;
    const code = getItemCountryCode(item);
    return Boolean(code && hiddenCountries.has(code));
  }

  const MEDIA_TIER_META = {
    no_core: {
      label: "Norsk bueskyting",
      hint: "NBF, norske klubber og lokalaviser med stevne- eller klubbinfo",
    },
    nordic: {
      label: "Norden",
      hint: "Nordiske bueskytterforbund (velg land/språk under)",
    },
    baltic: {
      label: "Baltikum",
      hint: "Baltiske bueskytterforbund (velg land/språk under)",
    },
    intl_pro: {
      label: "Internasjonalt fag",
      hint: "Bow International, Archery 360 og Archery Historian",
    },
    media_other: {
      label: "Øvrig i media",
      hint: "Indirekte omtale, portretter og breddepresse",
    },
    video: {
      label: "Video",
      hint: "YouTube-kanaler om bueskyting",
    },
    all: {
      label: "Alle",
      hint: "60/40 miks (støy og spill filtrert ut)",
    },
  };

  function getNewsTier(item) {
    if (!item) return "media_other";
    if (isVideoItem(item)) return "video";
    const t = item.taxonomy?.news_tier?.[0];
    if (t) return t;
    const src = String(item.source || "").toLowerCase();
    if (src === "nbf" || src.startsWith("nbf ")) return "no_core";
    const code = getItemCountryCode(item);
    if (code === "SE" || code === "DK" || code === "FI" || code === "IS") return "nordic";
    if (code === "EE" || code === "LV" || code === "LT") return "baltic";
    if (
      src.includes("bow international") ||
      src.includes("archery 360") ||
      src.includes("archery historian")
    ) {
      return "intl_pro";
    }
    return "media_other";
  }
  function getCleanMedia() {
  return (state.data.media || []).filter((x) => getNewsTier(x) !== "noise");
}
  function renderTierBadge(item) {
    const tier = getNewsTier(item);
    if (tier === "video") return "";
    const src = String(item?.source || "").toLowerCase();
    const code = getItemCountryCode(item);
    if (tier === "no_core") {
      return src === "nbf" || src.startsWith("nbf ")
        ? `<span class="tier-badge is-nbf">NBF</span>`
        : `<span class="tier-badge is-local">Lokalavis · sport</span>`;
    }
    if (tier === "nordic") {
      return `<span class="tier-badge is-nordic">Norden${code ? ` · ${code}` : ""}</span>`;
    }
    if (tier === "baltic") {
      return `<span class="tier-badge is-baltic">Baltikum${code ? ` · ${code}` : ""}</span>`;
    }
    if (tier === "intl_pro") return `<span class="tier-badge is-intl">Fagpresse</span>`;
    if (tier === "media_other") return `<span class="tier-badge is-other">I media</span>`;
    return "";
  }

  function renderCountryBar(activeTier, cleanBase) {
    const list = REGION_COUNTRIES[activeTier];
    if (!list) return "";

    const counts = {};
    cleanBase.forEach((x) => {
      if (getNewsTier(x) !== activeTier) return;
      const code = getItemCountryCode(x);
      if (code) counts[code] = (counts[code] || 0) + 1;
    });

    const hiddenInRegion = list.filter((c) => hiddenCountries.has(c.code)).length;

    const pills = list
      .map((c) => {
        const isOn = !hiddenCountries.has(c.code);
        return `
          <button
            type="button"
            class="country-toggle-pill${isOn ? " is-active" : ""}"
            data-country-code="${c.code}"
            aria-pressed="${isOn ? "true" : "false"}"
            title="${isOn ? "Klikk for å skjule" : "Klikk for å vise"} ${escapeHtml(c.label)} (${escapeHtml(c.title.toLowerCase())})"
          >
            <span class="country-check" aria-hidden="true">${isOn ? "✓" : "+"}</span>
            <span>${escapeHtml(c.label)}</span>
            <span class="country-toggle-count">${counts[c.code] || 0}</span>
          </button>
        `;
      })
      .join("");

    return `
      <div class="country-filter-bar" role="group" aria-label="Velg land å vise">
        <span class="country-filter-label">Land:</span>
        <div class="country-filter-pills">
          ${pills}
          ${hiddenInRegion > 0
            ? `<button type="button" class="country-reset-btn" data-country-reset="${activeTier}">Vis alle</button>`
            : ""}
        </div>
        <span class="country-filter-hint">Lagres i nettleseren</span>
      </div>
    `;
  }

  function renderMediaTypeBar(baseItems) {
    const cleanBase = baseItems.filter((x) => getNewsTier(x) !== "noise");
    const visibleBase = cleanBase.filter((x) => !isCountryHidden(x));

    const counts = {
      no_core: 0,
      nordic: 0,
      baltic: 0,
      intl_pro: 0,
      media_other: 0,
      video: 0,
      all: visibleBase.length,
    };

    visibleBase.forEach((x) => {
      const t = getNewsTier(x);
      if (t in counts) counts[t] += 1;
    });

    const active = MEDIA_TIER_META[state.mediaType] ? state.mediaType : "no_core";

    const btn = (val) => {
      const meta = MEDIA_TIER_META[val];
      return `
        <button
          type="button"
          class="media-type-pill${active === val ? " is-active" : ""}"
          data-media-type="${val}"
          aria-pressed="${active === val ? "true" : "false"}"
          title="${escapeHtml(meta.hint)}"
        >
          <span>${meta.label}</span>
          <span class="media-pill-count">${counts[val]}</span>
        </button>
      `;
    };

    let activeHint = MEDIA_TIER_META[active]?.hint || "";
    if (active === "all" && hiddenCountries.size > 0) {
      activeHint += ` · ${hiddenCountries.size} land skjult`;
    }

    return `
      <div class="media-type-bar" role="group" aria-label="Velg nyhetskategori">
        <div class="media-type-pills">
          ${btn("no_core")}
          ${btn("nordic")}
          ${btn("baltic")}
          ${btn("intl_pro")}
          ${btn("media_other")}
          ${btn("video")}
          ${btn("all")}
        </div>
        ${activeHint ? `<span class="media-ratio-hint">${escapeHtml(activeHint)}</span>` : ""}
        ${renderCountryBar(active, cleanBase)}
      </div>
    `;
  }
  function syncRecordFilterVisibility(tab) {
    const isRecordsTab = tab === "records";
    const mode = isRecordsTab ? state.recordsMode : "other";
    const isRecords = mode === "records";
    const isNbfRank = mode === "nbf-ranking";
    const isWaRank = mode === "wa-ranking";
    const isMedia = tab === "media";
    const elGroups = document.getElementById("filter-groups");
    const elEquipmentGroup = elBow?.closest(".filter-group");
    const elMediaSourceGroup = document.getElementById("group-media-source");
    const elAthleteGroup = document.getElementById("group-record-athlete");
    const elFieldGeo = document.getElementById("field-geo");
    const elFieldClub = document.getElementById("field-club");
    const elFieldMediaTopic = document.getElementById("field-media-topic");
    const elFieldPeriod = document.getElementById("field-period");
    const elPlaceGroup = elFieldGeo?.closest(".filter-group");
    const elDiscField = elDiscipline?.closest(".filter-field");
    const elAgeField = document.getElementById("filter-age")?.closest(".filter-field");
    const elPlaceLabel = document.getElementById("group-place-time-label");
    const elPeriodLabel = document.getElementById("label-period");

    if (elGroups) {
      elGroups.classList.toggle("has-record-filters", isRecords || isNbfRank);
    }
    if (elEquipmentGroup) elEquipmentGroup.hidden = isMedia;
    if (elMediaSourceGroup) elMediaSourceGroup.hidden = !isMedia;
    if (elAthleteGroup) elAthleteGroup.hidden = !isRecordsTab;
    if (elDiscField) elDiscField.hidden = isWaRank;
    if (elAgeField) elAgeField.hidden = isWaRank;

    if (elPlaceGroup) elPlaceGroup.hidden = isWaRank;
    if (elFieldGeo) elFieldGeo.hidden = isRecordsTab || isMedia;
    if (elFieldClub) elFieldClub.hidden = !(isRecords || isNbfRank);
    if (elFieldMediaTopic) elFieldMediaTopic.hidden = !isMedia;
    if (elFieldPeriod) elFieldPeriod.hidden = isNbfRank || isWaRank;

    if (elPlaceLabel) {
      elPlaceLabel.textContent = isMedia
        ? "Tema & tid"
        : isRecords
          ? "Klubb & status"
          : isNbfRank
            ? "Klubb"
            : "Sted & tid";
    }
    if (elPeriodLabel) elPeriodLabel.textContent = isRecords ? "Status" : "Tidsperiode";
  }

  function getFilteredItems() {
    const tab = state.activeTab;
    const { search, bow, discipline, geo, period, gender, age, club } = state.filters;
if (tab === "media") {
      const base = getMediaBaseItems().filter(
        (x) => getNewsTier(x) !== "noise" && !isCountryHidden(x)
      );
      const byDateDesc = (a, b) =>
        String(b?.published || "").localeCompare(String(a?.published || ""));

      if (state.mediaType === "all") {
        return interleaveMedia6040(base);
      }
      const targetTier = MEDIA_TIER_META[state.mediaType] ? state.mediaType : "no_core";
      return base.filter((x) => getNewsTier(x) === targetTier).sort(byDateDesc);
    }
    if (tab === "events") {
      const dist = state.distance;
      const useDistance =
        dist.active && Number.isFinite(dist.lat) && Number.isFinite(dist.lon);

      const nbfItems = state.data.calendar.map((ev) => ({
        ...ev,
        _kind: "nbf",
        _mapKey: getEventMapKey({ ...ev, _kind: "nbf" }),
      }));
      const nordicRaw = state.data.nordic || [];
    const seItems = nordicRaw
      .filter((ev) => String(ev.country || "").toUpperCase() === "SE")
      .map((ev) => ({
        ...ev,
        _kind: "se",
        _mapKey: getEventMapKey({ ...ev, _kind: "se" }),
      }));
    const dkItems = nordicRaw
      .filter((ev) => String(ev.country || "").toUpperCase() === "DK")
      .map((ev) => ({
        ...ev,
        _kind: "dk",
        _mapKey: getEventMapKey({ ...ev, _kind: "dk" }),
      }));
    const waItems = state.data.wa.map((ev) => ({
      ...ev,
      _kind: "wa",
      _mapKey: getEventMapKey({ ...ev, _kind: "wa" }),
    }));

    const pool =
      state.eventSource === "nbf"
        ? nbfItems
        : state.eventSource === "se"
          ? seItems
          : state.eventSource === "dk"
            ? dkItems
            : state.eventSource === "nordic"
              ? [...seItems, ...dkItems]
              : state.eventSource === "wa"
                ? waItems
                : [...nbfItems, ...seItems, ...dkItems, ...waItems];
      const periodTab = period === "next-90d" ? "wa" : "calendar";
      const items = [];
      for (const item of pool) {
        if (
          !hasTaxonomyMatch(item, "bow_class", bow) ||
          !hasTaxonomyMatch(item, "discipline", discipline) ||
          !hasTaxonomyMatch(item, "geography", geo) ||
          !matchesPeriod(item, periodTab, period) ||
          !matchesSearch(item, search)
        ) {
          continue;
        }

        if (useDistance) {
          const evLat = Number(item.lat);
          const evLon = Number(item.lon);
          if (!Number.isFinite(evLat) || !Number.isFinite(evLon)) continue;
          const km = haversineKm(dist.lat, dist.lon, evLat, evLon);
          if (km > dist.radiusKm) continue;
          items.push({ ...item, _distanceKm: km });
        } else {
          items.push(item);
        }
      }

      if (useDistance && dist.sortBy === "distance") {
        return items.sort((a, b) => {
          const diff = (a._distanceKm ?? Infinity) - (b._distanceKm ?? Infinity);
          if (Math.abs(diff) > 0.05) return diff;
          return String(a.start || "").localeCompare(String(b.start || ""));
        });
      }

      const desc = period === "past";
      return items.sort((a, b) => {
        const cmp = String(a.start || "").localeCompare(String(b.start || ""));
        return desc ? -cmp : cmp;
      });
    }

    const clubQuery = (club || "").trim().toLowerCase();

    return state.data[tab].filter((item) => {
      if (!hasTaxonomyMatch(item, "bow_class", bow)) return false;
      if (!hasTaxonomyMatch(item, "discipline", discipline)) return false;
      if (tab !== "records" && !hasTaxonomyMatch(item, "geography", geo)) return false;
      if (!matchesPeriod(item, tab, period)) return false;
      if (!matchesSearch(item, search)) return false;

      if (tab === "records") {
        if (gender || age) {
          const parsed = parseRecordClass(item.class_name);
          if (gender && parsed.gender !== gender) return false;
          if (age && parsed.age !== age) return false;
        }
        if (clubQuery && !String(item.club || "").toLowerCase().includes(clubQuery)) {
          return false;
        }
      }

      return true;
    });
  }

  // --- Rendering per fane ---
  function renderMedia(items) {
    const cards = items
      .map((item) => {
        const href = safeUrl(item.url);
        const thumb = safeUrl(item.thumbnail);
        const typeLabel = item.type === "video" ? "Video" : "Artikkel";
        const tierBadge = renderTierBadge(item);
        const paywallBadge = isLikelyPaywalled(item)
          ? `<span class="paywall-badge" title="Artikkelen kan kreve abonnement hos avisen"><svg viewBox="0 0 24 24" width="11" height="11" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"></rect><path d="M8 11V7a4 4 0 0 1 8 0v4"></path></svg>Mulig betalingsmur</span>`
          : "";
        const titleHtml = href
          ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(item.title)}</a>`
          : escapeHtml(item.title);

        return `
          <article class="card">
            ${thumb ? `<img class="card-thumb" src="${escapeHtml(thumb)}" alt="" loading="lazy" />` : ""}
            <div class="card-body">
              <div class="card-meta">
                <span class="card-meta-source">
                  <span>${escapeHtml(item.source || "Ukjent kilde")} · ${typeLabel}</span>
                  ${tierBadge}
                  ${paywallBadge}
                </span>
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
        const isSe = ev._kind === "se" || String(ev.country || "").toUpperCase() === "SE";
        const isDk = ev._kind === "dk" || String(ev.country || "").toUpperCase() === "DK";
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
        const linkText = isWa
        ? "WA-stevne →"
        : isSe
          ? "SBF-stevne →"
          : isDk
            ? "BDK-stevne →"
            : "Stevneside →";
      const sourceBadge = isWa
        ? '<span class="badge badge-status-active">World Archery</span>'
        : isSe
          ? '<span class="badge badge-nordic-se">Sverige · SBF</span>'
          : isDk
            ? '<span class="badge badge-nordic-dk">Danmark · BDK</span>'
            : '<span class="badge badge-bow">NBF</span>';
      const distBadge = Number.isFinite(Number(ev._distanceKm))
        ? `<span class="badge badge-distance">${escapeHtml(formatKm(ev._distanceKm))}</span>`
        : "";

        return `
          <article
            class="event-row ${isWa ? "is-wa" : ""} ${isSe ? "is-se" : ""} ${isDk ? "is-dk" : ""} ${isPast ? "is-past" : ""} ${compact ? "is-compact" : ""} ${isSelected ? "is-selected" : ""}"
            data-event-key="${escapeHtml(mapKey)}"
          >
            <div class="event-date-box">
              <span class="event-day">${escapeHtml(dayStr)}</span>
              <span class="event-year">${escapeHtml(yearStr)}</span>
            </div>
            <div class="event-main">
              <div class="event-title-row">
                ${sourceBadge}
                ${distBadge}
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
const EUROPE_COUNTRY_RE =
    /\b(norway|norge|sweden|sverige|denmark|danmark|finland|iceland|island|germany|tyskland|france|frankrike|spain|spania|italy|italia|uk|great britain|england|scotland|wales|ireland|netherlands|belgium|luxembourg|switzerland|austria|poland|czech|slovakia|hungary|slovenia|croatia|serbia|romania|bulgaria|greece|portugal|turkey|türkiye|estonia|latvia|lithuania|ukraine|cyprus|malta)\b/i;

  function toDayDate(dateObj) {
    return new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate());
  }

  function formatCountdown(startDate, endDate, today) {
    const startDay = toDayDate(startDate);
    const endDay = endDate ? toDayDate(endDate) : startDay;
    if (startDay <= today && endDay >= today) {
      return { text: "Pågår nå", isLive: true };
    }
    const diffDays = Math.round((startDay - today) / 86400000);
    if (diffDays <= 0) return { text: "I dag", isLive: true };
    if (diffDays === 1) return { text: "I morgen", isLive: false };
    return { text: `Om ${diffDays} dager`, isLive: false };
  }

  function isEuropeanWaEvent(ev) {
    if (hasTaxonomyMatch(ev, "geography", "europa") || hasTaxonomyMatch(ev, "geography", "norden")) {
      return true;
    }
    const hay = [ev.location, ev.city, ev.country, ev.region, ev.title]
      .filter(Boolean)
      .join(" ");
    return EUROPE_COUNTRY_RE.test(hay);
  }

  function pickNextEvent(list) {
    const today = startOfToday();
    const candidates = [];

    for (const ev of list) {
      const start = parseDate(ev.start);
      if (!start) continue;
      const end = parseDate(ev.end) || start;
      if (toDayDate(end) < today) continue;
      candidates.push({ ev, start, end });
    }

    candidates.sort((a, b) => a.start - b.start);
    if (candidates.length === 0) return null;

    const first = candidates[0];
    const firstKey = String(first.ev.start || "").slice(0, 10);
    const sameDayOthers = candidates
      .slice(1)
      .filter((c) => String(c.ev.start || "").slice(0, 10) === firstKey).length;

    return { ...first, sameDayOthers };
  }

  function renderNextEventsStrip() {
    if (!elNextStrip) return;
    if (state.activeTab !== "media") {
      elNextStrip.hidden = true;
      return;
    }

    const today = startOfToday();
    const nextNo = pickNextEvent(state.data.calendar || []);
    const waList = state.data.wa || [];
    const euWa = waList.filter(isEuropeanWaEvent);
    const nextEu = pickNextEvent(euWa);
    const nextWaFallback = nextEu ? null : pickNextEvent(waList);
    const intlPick = nextEu || nextWaFallback;
    const intlLabel = nextEu ? "Neste i Europa" : "Neste World Archery";

    if (!nextNo && !intlPick) {
      elNextStrip.hidden = true;
      return;
    }

    const renderCard = (label, targetTab, pick, accentClass) => {
      if (!pick) {
        return `
          <button type="button" class="next-event-card ${accentClass}" data-jump-tab="${targetTab}">
            <div class="next-event-top">
              <span class="next-event-kicker">${escapeHtml(label)}</span>
            </div>
            <div class="next-event-title">Ingen kommende stevner funnet</div>
            <div class="next-event-meta">Åpne stevnekalenderen →</div>
          </button>
        `;
      }

      const { ev, start, end, sameDayOthers } = pick;
      const cd = formatCountdown(start, end, today);
      const place =
        ev.location ||
        [ev.city, ev.country].filter(Boolean).join(", ") ||
        ev.club ||
        "";
      const dateText = formatDateNo(ev.start);
      const extraText = sameDayOthers > 0 ? `+${sameDayOthers} til samme dag` : "";
      const metaParts = [dateText, place, extraText].filter(Boolean);

      return `
        <button type="button" class="next-event-card ${accentClass}" data-jump-tab="${targetTab}">
          <div class="next-event-top">
            <span class="next-event-kicker">${escapeHtml(label)}</span>
            <span class="next-event-countdown${cd.isLive ? " is-live" : ""}">${escapeHtml(cd.text)}</span>
          </div>
          <div class="next-event-title">${escapeHtml(ev.title || ev.name || "Ukjent stevne")}</div>
          <div class="next-event-meta">${escapeHtml(metaParts.join(" · "))}</div>
        </button>
      `;
    };

    elNextStrip.innerHTML =
      renderCard("Neste i Norge", "calendar", nextNo, "is-nbf") +
      renderCard(intlLabel, "wa", intlPick, "is-wa");
    elNextStrip.hidden = false;
  }

  function isFreshRecord(rec, maxDays = 90) {
    if (!rec || rec.status === "historical" || !rec.record_date) return false;
    const recDate = parseDate(rec.record_date);
    if (!recDate) return false;
    const diffDays = (startOfToday() - toDayDate(recDate)) / 86400000;
    return diffDays >= -1 && diffDays <= maxDays;
  }
  const RECORD_BANNER_MAX_DAYS = 30;
  const RECORD_BANNER_DISMISS_KEY = "archery-hub-dismissed-record-v1";

  function getRecordBannerKey(rec) {
    return [rec.record_date, rec.archer, rec.score, rec.division, rec.class_name]
      .map((v) => String(v || "").trim())
      .join("|");
  }

  function renderRecordBanner() {
    if (!elRecordBanner) return;
    if (state.activeTab !== "media") {
      elRecordBanner.hidden = true;
      return;
    }

    const fresh = (state.data.records || [])
      .filter((rec) => isFreshRecord(rec, RECORD_BANNER_MAX_DAYS))
      .sort((a, b) => {
        const da = parseDate(a.record_date)?.getTime() || 0;
        const db = parseDate(b.record_date)?.getTime() || 0;
        return db - da;
      });

    if (fresh.length === 0) {
      elRecordBanner.hidden = true;
      return;
    }

    const latest = fresh[0];
    const bannerKey = getRecordBannerKey(latest);
    try {
      if (localStorage.getItem(RECORD_BANNER_DISMISS_KEY) === bannerKey) {
        elRecordBanner.hidden = true;
        return;
      }
    } catch {}

    const archer = [latest.archer, latest.club].filter(Boolean).join(" · ");
    const category = [latest.division, latest.class_name].filter(Boolean).join(" / ");
    const score = latest.score ? `${latest.score} p` : "";
    const metaParts = [
      category,
      latest.round,
      latest.record_date ? formatDateNo(latest.record_date) : "",
    ].filter(Boolean);
    const extraBadge =
      fresh.length > 1
        ? `<span class="record-banner-extra">+${fresh.length - 1} til siste ${RECORD_BANNER_MAX_DAYS} dager</span>`
        : "";

    elRecordBanner.dataset.recordKey = bannerKey;
    elRecordBanner.innerHTML = `
      <button type="button" class="record-banner-main" data-jump-records="true">
        <span class="record-banner-pill">Ny norgesrekord</span>
        <span class="record-banner-text">
          <strong>${escapeHtml(archer || "Ny rekord")}</strong>
          ${score ? `<span class="record-banner-score">${escapeHtml(score)}</span>` : ""}
          ${metaParts.length ? `<span class="record-banner-meta">${escapeHtml(metaParts.join(" · "))}</span>` : ""}
        </span>
        ${extraBadge}
        <span class="record-banner-cta" aria-hidden="true">Se rekorder →</span>
      </button>
      <button
        type="button"
        class="record-banner-close"
        data-dismiss-record="true"
        aria-label="Skjul rekordmelding"
        title="Skjul til neste nye rekord"
      >✕</button>
    `;
    elRecordBanner.hidden = false;
  }
  function renderRecords(items) {
    const sortTh = (key, label) => {
      const active = state.recordSort.key === key;
      const dir = active ? state.recordSort.dir : "";
      const arrow = active ? (dir === "asc" ? "▲" : "▼") : "⇅";
      const ariaSort = active ? (dir === "asc" ? "ascending" : "descending") : "none";
      return `
        <th aria-sort="${ariaSort}">
          <button type="button" class="sort-th-btn${active ? " is-active" : ""}" data-record-sort="${key}">
            <span>${label}</span>
            <span class="sort-arrow" aria-hidden="true">${arrow}</span>
          </button>
        </th>
      `;
    };

    const rows = items
      .map((rec) => {
        const isHistorical = rec.status === "historical";
        const statusBadge = isHistorical
          ? `<span class="badge badge-status-historical">Slått</span>`
          : `<span class="badge badge-status-active">Gjeldende</span>`;
        const freshBadge = isFreshRecord(rec)
          ? ` <span class="badge badge-record-new" title="Satt de siste 90 dagene">Ny rekord</span>`
          : "";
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
            <td>${statusBadge}${freshBadge}</td>
          </tr>
        `;
      })
      .join("");

    return `
      <div class="table-wrap">
        <table class="records-table">
          <thead>
            <tr>
              ${sortTh("category", "Divisjon / Klasse")}
              ${sortTh("round", "Runde")}
              ${sortTh("score", "Poeng")}
              ${sortTh("archer", "Skytter &amp; Klubb")}
              ${sortTh("date", "Dato")}
              ${sortTh("status", "Status")}
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `;
  }
function parseNumericScore(val) {
    const m = String(val ?? "").replace(",", ".").match(/-?\d+(\.\d+)?/);
    return m ? Number(m[0]) : -Infinity;
  }

  function compareRecords(a, b) {
    const { key, dir } = state.recordSort || { key: "date", dir: "desc" };
    const mul = dir === "asc" ? 1 : -1;

    let cmp = 0;
    if (key === "date") {
      const da = parseDate(a.record_date)?.getTime() || 0;
      const db = parseDate(b.record_date)?.getTime() || 0;
      cmp = da - db;
    } else if (key === "score") {
      cmp = parseNumericScore(a.score) - parseNumericScore(b.score);
    } else if (key === "category") {
      const ca = [a.division, a.class_name].filter(Boolean).join(" / ");
      const cb = [b.division, b.class_name].filter(Boolean).join(" / ");
      cmp = ca.localeCompare(cb, "nb", { numeric: true, sensitivity: "base" });
    } else if (key === "round") {
      cmp = String(a.round || "").localeCompare(String(b.round || ""), "nb", {
        numeric: true,
        sensitivity: "base",
      });
    } else if (key === "archer") {
      const aa = [a.archer, a.club].filter(Boolean).join(" ");
      const ab = [b.archer, b.club].filter(Boolean).join(" ");
      cmp = aa.localeCompare(ab, "nb", { numeric: true, sensitivity: "base" });
    } else if (key === "status") {
      const sa = a.status === "historical" ? 1 : 0;
      const sb = b.status === "historical" ? 1 : 0;
      cmp = sa - sb;
    }

    if (cmp !== 0) return cmp * mul;

    // Sekundærsortering: nyeste dato først, deretter høyeste poengsum
    const da = parseDate(a.record_date)?.getTime() || 0;
    const db = parseDate(b.record_date)?.getTime() || 0;
    if (db !== da) return db - da;
    return parseNumericScore(b.score) - parseNumericScore(a.score);
  }
  // --- Statistikk-oversikt ---
  function countCategory(items, field, key) {
    if (key === "__none__") {
      return items.filter((item) => getTaxonomyList(item, field).length === 0).length;
    }
    return items.filter((item) => hasTaxonomyMatch(item, field, key)).length;
  }

  function renderComparisonPanel(title, field, categories) {
    const media = getCleanMedia();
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
    const media = getCleanMedia();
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
  const nordicLen = (state.data.nordic || []).length;
  const waLen = state.data.wa.length;
  const cleanMediaLen = getCleanMedia().length;
  const elEv = document.getElementById("count-events");
  const elFm = document.getElementById("footer-count-media");
  const elFr = document.getElementById("footer-count-records");
  const elCal = document.getElementById("count-calendar");
  const elWa = document.getElementById("count-wa");
    if (elEv) elEv.textContent = String(nbfLen + nordicLen + waLen);
    if (elFm) elFm.textContent = String(cleanMediaLen);
    if (elFr) elFr.textContent = String(state.data.records.length);
    if (elCal) elCal.textContent = String(nbfLen);
    if (elWa) elWa.textContent = String(waLen);
  }

  function buildEventsShellHtml(view) {
    const dist = state.distance;
    const isDrawerOpen = Boolean(dist.panelOpen || dist.pickingOnMap || dist.statusText);
    const radiusOptions = DISTANCE_RADII.map(
      (km) =>
        `<option value="${km}" ${dist.radiusKm === km ? "selected" : ""}>${km} km</option>`
    ).join("");

    const mapPane = `
      <div class="events-map-pane">
        <div class="events-map-head">
          <div class="map-legend">
            <span class="legend-item"><span class="legend-dot dot-nbf"></span>NBF</span>
            <span class="legend-item"><span class="legend-dot dot-wa"></span>World Archery</span>
            <span class="legend-item"><span class="legend-dot dot-media"></span>Historisk</span>
          </div>
          <div class="map-head-actions">
            <div class="map-radius-control">
              <button
                type="button"
                id="distance-toggle-btn"
                class="map-fit-btn map-radius-toggle ${dist.active ? "has-radius" : ""}"
                aria-expanded="${String(isDrawerOpen)}"
                aria-controls="map-distance-drawer"
                title="Filtrer stevner etter avstand fra et sted"
              >
                <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <circle cx="12" cy="12" r="9"></circle>
                  <circle cx="12" cy="12" r="2.5"></circle>
                </svg>
                <span id="distance-toggle-label">${dist.active ? escapeHtml(`${dist.label} · ${dist.radiusKm} km`) : "Radius"}</span>
              </button>
              <button
                type="button"
                id="distance-quick-clear"
                class="map-radius-clear"
                title="Fjern avstandsfilter"
                aria-label="Fjern avstandsfilter"
                ${dist.active ? "" : "hidden"}
              >✕</button>
            </div>
            <button type="button" class="map-fit-btn" id="map-fit-btn">Tilpass</button>
          </div>
        </div>

        <div class="map-distance-drawer" id="map-distance-drawer" ${isDrawerOpen ? "" : "hidden"}>
          <form class="map-distance-form" id="distance-form" autocomplete="off">
            <input
              type="search"
              id="distance-input"
              placeholder="Sted, kommune eller postnr…"
              value="${escapeHtml(dist.label)}"
              aria-label="Utgangspunkt for avstandssøk"
            />
            <select id="distance-radius" class="distance-select" aria-label="Maksimal avstand">
              ${radiusOptions}
            </select>
            <button type="submit" class="distance-btn distance-btn-primary">Søk</button>
            <button type="button" id="distance-geo-btn" class="distance-btn" title="Bruk enhetens posisjon">
              Min pos.
            </button>
            <button type="button" id="distance-pick-btn" class="distance-btn ${dist.pickingOnMap ? "is-active" : ""}" title="Klikk et punkt rett i kartet">
              Velg i kart
            </button>
          </form>

          <div class="distance-meta" id="distance-meta" ${dist.active || dist.statusText || dist.pickingOnMap ? "" : "hidden"}>
            <span class="distance-status" id="distance-status"></span>
            <div class="distance-meta-actions" id="distance-active-controls" ${dist.active ? "" : "hidden"}>
              <div class="distance-sort-group" role="group" aria-label="Sorter stevner">
                <button type="button" class="distance-sort-btn ${dist.sortBy === "date" ? "active" : ""}" data-dist-sort="date">Dato</button>
                <button type="button" class="distance-sort-btn ${dist.sortBy === "distance" ? "active" : ""}" data-dist-sort="distance">Nærmest</button>
              </div>
              <button type="button" id="distance-clear-btn" class="distance-clear-btn">✕ Fjern</button>
            </div>
          </div>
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
          <button type="button" class="map-pill event-source-pill ${state.eventSource === "nbf" ? "active" : ""}" data-event-source="nbf">Norge (NBF)</button>
          <button type="button" class="map-pill event-source-pill ${state.eventSource === "se" ? "active" : ""}" data-event-source="se">Sverige</button>
          <button type="button" class="map-pill event-source-pill ${state.eventSource === "dk" ? "active" : ""}" data-event-source="dk">Danmark</button>
          <button type="button" class="map-pill event-source-pill ${state.eventSource === "wa" ? "active" : ""}" data-event-source="wa">Internasjonalt (WA)</button>
          <button type="button" class="map-pill event-source-pill ${state.eventSource === "all" ? "active" : ""}" data-event-source="all">Alle</button>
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

  function syncDistanceBarUI() {
    const dist = state.distance;
    const drawer = elContent.querySelector("#map-distance-drawer");
    const toggleBtn = elContent.querySelector("#distance-toggle-btn");
    const toggleLabel = elContent.querySelector("#distance-toggle-label");
    const quickClear = elContent.querySelector("#distance-quick-clear");
    const metaEl = elContent.querySelector("#distance-meta");
    const statusEl = elContent.querySelector("#distance-status");
    const activeControls = elContent.querySelector("#distance-active-controls");
    const pickBtn = elContent.querySelector("#distance-pick-btn");
    const radiusEl = elContent.querySelector("#distance-radius");
    const inputEl = elContent.querySelector("#distance-input");

    const isOpen = Boolean(dist.panelOpen || dist.pickingOnMap || dist.statusText);
    if (drawer) drawer.hidden = !isOpen;
    if (toggleBtn) {
      toggleBtn.classList.toggle("has-radius", dist.active);
      toggleBtn.classList.toggle("is-open", isOpen);
      toggleBtn.setAttribute("aria-expanded", String(isOpen));
    }
    if (toggleLabel) {
      toggleLabel.textContent = dist.active
        ? `${dist.label} · ${dist.radiusKm} km`
        : "Radius";
    }
    if (quickClear) quickClear.hidden = !dist.active;

    if (pickBtn) pickBtn.classList.toggle("is-active", dist.pickingOnMap);
    if (radiusEl && Number(radiusEl.value) !== dist.radiusKm) {
      radiusEl.value = String(dist.radiusKm);
    }
    if (inputEl && document.activeElement !== inputEl && dist.active && dist.label) {
      inputEl.value = dist.label;
    } else if (inputEl && document.activeElement !== inputEl && !dist.active && !dist.statusText) {
      inputEl.value = "";
    }

    elContent.querySelectorAll(".distance-sort-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.distSort === dist.sortBy);
    });

    if (activeControls) activeControls.hidden = !dist.active;

    if (metaEl && statusEl) {
      if (dist.pickingOnMap) {
        metaEl.hidden = false;
        statusEl.textContent = "Klikk et punkt i kartet…";
      } else if (dist.statusText) {
        metaEl.hidden = false;
        statusEl.textContent = dist.statusText;
      } else if (dist.active) {
        metaEl.hidden = false;
        statusEl.textContent = `Innen ${dist.radiusKm} km fra ${dist.label} (luftlinje)`;
      } else {
        metaEl.hidden = true;
        statusEl.textContent = "";
      }
    }
  }
  function renderEventsTab({ fitMap = false } = {}) {
    const view = state.eventView;
    const totalEvents = state.data.calendar.length + (state.data.nordic || []).length + state.data.wa.length;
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
      state.eventSource !== "all" ||
      state.distance.active;
    elReset.hidden = !hasCustomFilter;

    const nbfHits = filtered.filter((e) => e._kind === "nbf").length;
  const seHits = filtered.filter((e) => e._kind === "se").length;
  const dkHits = filtered.filter((e) => e._kind === "dk").length;
  const waHits = filtered.filter((e) => e._kind === "wa").length;
  const radiusSuffix = state.distance.active
    ? ` innen ${state.distance.radiusKm} km`
    : "";

  if (view === "map") {
    elSummary.textContent = `Viser ${filtered.length} stevner${radiusSuffix} på kartet (${nbfHits} NO · ${seHits} SE · ${dkHits} DK · ${waHits} WA)`;
  } else {
    elSummary.textContent = `Viser ${visible.length} av ${filtered.length} stevner${radiusSuffix} (${nbfHits} NO · ${seHits} SE · ${dkHits} DK · ${waHits} WA)`;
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

    syncDistanceBarUI();

    if (view !== "map") {
      const listSlot = elContent.querySelector(".events-list-slot");
      if (listSlot) {
        listSlot.innerHTML =
          filtered.length === 0
            ? `<div class="empty-state">Ingen stevner matcher gjeldende filtre${state.distance.active ? " eller radius" : ""}. Prøv en større radius, annen tidsperiode eller nullstill filtrene.</div>`
            : renderEventList(visible, { compact: view === "split" });
      }
    }

    if (view !== "list" && window.ArcheryMap) {
      window.ArcheryMap.update(filtered, {
        fit: fitMap || needsRemount,
        distance: state.distance,
      });
      if (state.distance.pickingOnMap) {
        window.ArcheryMap.setPickMode(true, (lat, lon) => {
          applyDistanceOrigin(lat, lon, formatCoordLabel(lat, lon));
        });
      }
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
    populateRecordFilterOptions();
    populateMediaSourceOptions();

 const isNotebook = tab === "notebook";
 document.body.classList.toggle("is-notebook-tab", isNotebook);
 if (typeof elFilterGroups !== "undefined" && elFilterGroups) {
   elFilterGroups.hidden = isNotebook;
 }
 const controlsSection =
   typeof elSearch !== "undefined" && elSearch
     ? elSearch.closest("section")
     : null;
 if (
   controlsSection &&
   !controlsSection.contains(elContent) &&
   !controlsSection.contains(document.querySelector(".tabs"))
 ) {
   controlsSection.hidden = isNotebook;
 }

 if (isNotebook && window.ArcheryNotebook) {
   if (typeof elNextStrip !== "undefined" && elNextStrip) elNextStrip.hidden = true;
   if (typeof elRecordBanner !== "undefined" && elRecordBanner) elRecordBanner.hidden = true;
   if (typeof elLoadMoreWrap !== "undefined" && elLoadMoreWrap) elLoadMoreWrap.hidden = true;
   if (typeof elReset !== "undefined" && elReset) elReset.hidden = true;
   if (typeof elSummary !== "undefined" && elSummary) {
     elSummary.textContent = window.ArcheryNotebook.getSummaryText();
   }
   if (typeof updateExportButton === "function") updateExportButton(0);
   window.ArcheryNotebook.mount(elContent);
   return;
 }

 syncRecordFilterVisibility(tab);
    syncRecordFilterVisibility(tab);
    renderRecordBanner();
    renderNextEventsStrip();
    syncUrlFromState();
    syncPresetButtons();

    elFiltersPanel.hidden = false;
    elToolbar.hidden = false;

    if (tab === "events") {
      renderEventsTab(options);
      return;
    }

    if (window.ArcheryMap) {
      window.ArcheryMap.destroy();
    }

    // NBF Ranking eller World Archery Ranking under "Rekorder & Ranking"-fanen
    if (tab === "records" && state.recordsMode !== "records" && window.ArcheryRankings) {
      updateExportButton(0);

      const rk = window.ArcheryRankings;
      if (!rk.store.loaded) {
        elContent.innerHTML = `${rk.renderModeBar(state.recordsMode)}<div class="empty-state">Laster rankingdata…</div>`;
        elLoadMoreWrap.hidden = true;
        rk.ensureLoaded().then(() => render());
        return;
      }

      const isNbf = state.recordsMode === "nbf-ranking";
      const allFiltered = isNbf
        ? rk.getFilteredNbf(state.filters)
        : rk.getFilteredWa(state.filters);
      const visible = allFiltered.slice(0, state.visibleCount);
      const totalInMode = isNbf ? rk.store.nbf.items.length : rk.store.wa.items.length;

      const hasCustom =
        state.filters.search !== "" ||
        state.filters.bow !== "" ||
        (isNbf &&
          (state.filters.discipline !== "" ||
            state.filters.age !== "" ||
            state.filters.club !== "")) ||
        state.filters.gender !== "" ||
        rk.hasCustomRankingFilter(state.recordsMode);
      elReset.hidden = !hasCustom;

      elSummary.textContent = `Viser ${visible.length} av ${allFiltered.length} skyttere (${totalInMode} på ${isNbf ? "Norgesrankingen" : "Verdensrankingen"})`;
      elContent.innerHTML =
        rk.renderModeBar(state.recordsMode) +
        (isNbf ? rk.renderNbfTable(visible) : rk.renderWaTable(visible));

      const showMore = visible.length < allFiltered.length;
      elLoadMoreWrap.hidden = !showMore;
      elLoadMore.hidden = !showMore;
      if (showMore) {
        elLoadMore.textContent = `Vis flere (${allFiltered.length - visible.length} gjenstår)`;
      }
      return;
    }

    elLoadMoreWrap.hidden = false;

    const totalInTab = tab === "media" ? getCleanMedia().length : state.data[tab].length;
    const filtered = getFilteredItems();
    if (tab === "records") {
      filtered.sort(compareRecords);
    }
    const visible = filtered.slice(0, state.visibleCount);

    updateExportButton(0);

    const mediaBase = tab === "media" ? getMediaBaseItems() : [];

 const hasCustomFilter =
   tab === "media"
     ? state.filters.search !== "" ||
       state.filters.mediaRegion !== "" ||
       state.filters.mediaSource !== "" ||
       state.filters.mediaTopic !== "" ||
       state.filters.period !== DEFAULT_PERIOD.media ||
       state.mediaType !== "no_core"
     : state.filters.search !== "" ||
       state.filters.bow !== "" ||
       state.filters.discipline !== "" ||
       (tab !== "records" && state.filters.geo !== "") ||
       (tab === "records" &&
         (state.filters.gender !== "" ||
           state.filters.age !== "" ||
           state.filters.club !== "")) ||
       state.filters.period !== DEFAULT_PERIOD[tab];

 elReset.hidden = !hasCustomFilter;
 elSummary.textContent = `Viser ${visible.length} av ${filtered.length} treff `;

 if (tab === "media") {
   const mediaBadgeCount = [
     state.filters.mediaRegion,
     state.filters.mediaSource,
     state.filters.mediaTopic,
     state.filters.period !== DEFAULT_PERIOD.media ? state.filters.period : "",
   ].filter(Boolean).length;
   const elBadge = document.getElementById("active-filter-count");
   if (elBadge) {
     elBadge.textContent = String(mediaBadgeCount);
     elBadge.hidden = mediaBadgeCount === 0;
   }
 }

 const modeBar =
   tab === "media"
     ? renderMediaTypeBar(mediaBase)
     : tab === "records" && window.ArcheryRankings
       ? window.ArcheryRankings.renderModeBar("records")
       : "";

    if (state.loadErrors[tab] && totalInTab === 0) {
      elContent.innerHTML =
        modeBar +
        `
        <div class="empty-state">
          Fant ikke <code>${escapeHtml(DATA_SOURCES[tab])}</code> ennå (${escapeHtml(state.loadErrors[tab])}).<br />
          Kjør Python-skriptene først for å generere datafilene.
        </div>`;
      elLoadMore.hidden = true;
      return;
    }

    if (filtered.length === 0) {
      elContent.innerHTML =
        modeBar +
        `
        <div class="empty-state">
          Ingen treff med gjeldende filtre. Prøv å velge en bredere tidsperiode eller nullstille filtrene.
        </div>`;
      elLoadMore.hidden = true;
      return;
    }

    if (tab === "media") {
      elContent.innerHTML = modeBar + renderMedia(visible);
    } else {
      elContent.innerHTML = modeBar + renderRecords(visible);
    }

    elLoadMore.hidden = visible.length >= filtered.length;
    if (!elLoadMore.hidden) {
      elLoadMore.textContent = `Vis flere (${filtered.length - visible.length} gjenstår)`;
    }
  }
  function syncPeriodSelect() {
    const options = PERIOD_OPTIONS[state.activeTab];
    if (!options || !options.length) return;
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
    const elFilterGroups = document.getElementById("filter-groups");
    const elToggleFilters = document.getElementById("toggle-filters");
    if (elFilterGroups && elToggleFilters) {
      const shouldCollapse = !preset && (nextTab === "media" || nextTab === "records");
      elFilterGroups.classList.toggle("is-collapsed", shouldCollapse);
      elToggleFilters.setAttribute("aria-expanded", String(!shouldCollapse));
    }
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

  elContent.addEventListener("submit", async (event) => {
    if (event.target.id !== "distance-form") return;
    event.preventDefault();

    const inputEl = elContent.querySelector("#distance-input");
    const query = inputEl ? inputEl.value.trim() : "";
    if (!query) {
      clearDistanceSearch();
      return;
    }

    state.distance.pickingOnMap = false;
    state.distance.statusText = `Søker etter «${query}»…`;
    syncDistanceBarUI();

    const hit = await geocodeOriginPlace(query);
    if (!hit) {
      state.distance.statusText = `Fant ikke «${query}». Prøv postnummer, kommune eller velg punkt i kartet.`;
      syncDistanceBarUI();
      return;
    }

    applyDistanceOrigin(hit.lat, hit.lon, hit.label);
  });

  elContent.addEventListener("change", (event) => {
    if (event.target.id === "distance-radius") {
      state.distance.radiusKm = Number(event.target.value) || 100;
      if (state.distance.active) {
        state.visibleCount = PAGE_SIZE;
        render({ fitMap: true });
      }
    }
    if (event.target.id === "nbf-rank-season" && window.ArcheryRankings) {
      window.ArcheryRankings.store.nbfSeason = event.target.value;
      state.visibleCount = PAGE_SIZE;
      render();
      return;
    }
    if (event.target.id === "nbf-rank-round" && window.ArcheryRankings) {
      window.ArcheryRankings.store.nbfRound = event.target.value;
      state.visibleCount = PAGE_SIZE;
      render();
      return;
    }
    if (event.target.id === "wa-rank-noc" && window.ArcheryRankings) {
      window.ArcheryRankings.store.waNoc = event.target.value;
      state.visibleCount = PAGE_SIZE;
      render();
      return;
    }
  });

  elContent.addEventListener("click", (event) => {
    const modeBtn = event.target.closest(".records-mode-pill");
    if (modeBtn) {
      const nextMode = modeBtn.dataset.recordsMode;
      if (nextMode && nextMode !== state.recordsMode) {
        state.recordsMode = nextMode;
        state.visibleCount = PAGE_SIZE;
        render();
      }
      return;
    }

    if (event.target.closest("#wa-nor-toggle") && window.ArcheryRankings) {
      window.ArcheryRankings.store.waNorOnly = !window.ArcheryRankings.store.waNorOnly;
      state.visibleCount = PAGE_SIZE;
      render();
      return;
    }
    if (event.target.closest("#distance-toggle-btn")) {
      state.distance.panelOpen = !state.distance.panelOpen;
      if (!state.distance.panelOpen) {
        state.distance.pickingOnMap = false;
        state.distance.statusText = "";
        if (window.ArcheryMap) window.ArcheryMap.setPickMode(false, null);
      }
      syncDistanceBarUI();
      if (window.ArcheryMap) window.ArcheryMap.invalidateSize();
      return;
    }

    if (event.target.closest("#distance-quick-clear")) {
      state.distance.panelOpen = false;
      clearDistanceSearch();
      return;
    }
    const sourceBtn = event.target.closest(".event-source-pill");
    if (sourceBtn) {
      const nextSource = sourceBtn.dataset.eventSource;
      if (nextSource && nextSource !== state.eventSource) {
        state.eventSource = nextSource;
        state.visibleCount = PAGE_SIZE;
        state.selectedEventKey = null;
        render({ fitMap: !state.distance.active });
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

    if (event.target.closest("#distance-geo-btn")) {
      if (!navigator.geolocation) {
        state.distance.statusText = "Nettleseren støtter ikke posisjonering.";
        syncDistanceBarUI();
        return;
      }
      state.distance.pickingOnMap = false;
      state.distance.statusText = "Henter posisjonen din…";
      syncDistanceBarUI();

      navigator.geolocation.getCurrentPosition(
        (pos) => {
          applyDistanceOrigin(pos.coords.latitude, pos.coords.longitude, "Min posisjon");
        },
        () => {
          state.distance.statusText = "Fikk ikke tilgang til posisjon. Søk etter sted eller velg i kartet.";
          syncDistanceBarUI();
        },
        { enableHighAccuracy: false, timeout: 10000 }
      );
      return;
    }

    if (event.target.closest("#distance-pick-btn")) {
      const nextPicking = !state.distance.pickingOnMap;
      state.distance.pickingOnMap = nextPicking;
      state.distance.statusText = "";

      if (nextPicking && state.eventView === "list") {
        state.eventView = window.innerWidth >= 1024 ? "split" : "map";
        render({ fitMap: false });
        return;
      }

      if (window.ArcheryMap) {
        window.ArcheryMap.setPickMode(
          nextPicking,
          nextPicking
            ? (lat, lon) => applyDistanceOrigin(lat, lon, formatCoordLabel(lat, lon))
            : null
        );
      }
      syncDistanceBarUI();
      return;
    }

    const sortBtn = event.target.closest(".distance-sort-btn");
    if (sortBtn) {
      const nextSort = sortBtn.dataset.distSort;
      if (nextSort && nextSort !== state.distance.sortBy) {
        state.distance.sortBy = nextSort;
        render({ fitMap: false });
      }
      return;
    }

    if (event.target.closest("#distance-clear-btn")) {
      clearDistanceSearch();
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
  }const elGenderFilter = document.getElementById("filter-gender");
const elAgeFilter = document.getElementById("filter-age");
const elClubFilter = document.getElementById("filter-club");

if (elGenderFilter) {
  elGenderFilter.addEventListener("change", () => {
    state.filters.gender = elGenderFilter.value;
    state.visibleCount = PAGE_SIZE;
    render();
  });
}
if (elAgeFilter) {
  elAgeFilter.addEventListener("change", () => {
    state.filters.age = elAgeFilter.value;
    state.visibleCount = PAGE_SIZE;
    render();
  });
}
if (elClubFilter) {
  elClubFilter.addEventListener("input", () => {
    state.filters.club = elClubFilter.value;
    state.visibleCount = PAGE_SIZE;
    render();
  });
}
if (elReset) {
  elReset.addEventListener("click", () => {
    const hadRecordFilter =
      state.filters.gender || state.filters.age || state.filters.club;
    const hadRankFilter = window.ArcheryRankings?.hasCustomRankingFilter(state.recordsMode);
      if (window.ArcheryRankings) window.ArcheryRankings.resetRankingFilters();
      state.filters.gender = "";
    state.filters.age = "";
    state.filters.club = "";
    if (elGenderFilter) elGenderFilter.value = "";
    if (elAgeFilter) elAgeFilter.value = "";
    if (elClubFilter) elClubFilter.value = "";
    if (hadRecordFilter) render();
    if (hadRecordFilter || hadRankFilter) render();
  });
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
    state.filters.mediaRegion = elMediaRegion?.value || "";
    state.filters.mediaSource = elMediaSource?.value || "";
    state.filters.mediaTopic = elMediaTopic?.value || "";
    state.filters.period = elPeriod.value;
    state.visibleCount = PAGE_SIZE;
    render();
  }

  elSearch.addEventListener("input", onFilterChange);
  elBow.addEventListener("change", onFilterChange);
  elDiscipline.addEventListener("change", onFilterChange);
  elGeo.addEventListener("change", onFilterChange);
  elPeriod.addEventListener("change", onFilterChange);
  if (elMediaRegion) elMediaRegion.addEventListener("change", onFilterChange);
  if (elMediaSource) elMediaSource.addEventListener("change", onFilterChange);
  if (elMediaTopic) elMediaTopic.addEventListener("change", onFilterChange);

  elContent.addEventListener("click", (event) => {
    const pill = event.target.closest(".media-type-pill");
    if (!pill) return;
    const nextType = pill.dataset.mediaType;
    if (!nextType || nextType === state.mediaType) return;
    state.mediaType = nextType;
    state.visibleCount = PAGE_SIZE;
    render();
    const countryBtn = event.target.closest(".country-toggle-pill");
    if (countryBtn) {
      const code = countryBtn.dataset.countryCode;
      if (!code) return;
      if (hiddenCountries.has(code)) hiddenCountries.delete(code);
      else hiddenCountries.add(code);
      saveHiddenCountries();
      state.visibleCount = PAGE_SIZE;
      render();
      return;
    }

    const resetBtn = event.target.closest(".country-reset-btn");
    if (resetBtn) {
      const region = resetBtn.dataset.countryReset;
      (REGION_COUNTRIES[region] || []).forEach((c) => hiddenCountries.delete(c.code));
      saveHiddenCountries();
      state.visibleCount = PAGE_SIZE;
      render();
      return;
    }
  });
if (elNextStrip) {
    elNextStrip.addEventListener("click", (event) => {
      const btn = event.target.closest(".next-event-card");
      if (!btn) return;
      const targetTab = btn.dataset.jumpTab;
      if (targetTab) switchToTab(targetTab);
    });
  }
  if (elRecordBanner) {
    elRecordBanner.addEventListener("click", (event) => {
      if (event.target.closest("[data-dismiss-record]")) {
        const key = elRecordBanner.dataset.recordKey || "";
        if (key) {
          try {
            localStorage.setItem(RECORD_BANNER_DISMISS_KEY, key);
          } catch {}
        }
        elRecordBanner.hidden = true;
        return;
      }

      if (event.target.closest("[data-jump-records]")) {
        state.recordsMode = "records";
        state.recordSort = { key: "date", dir: "desc" };
        switchToTab("records");
      }
    });
  }

  elContent.addEventListener("click", (event) => {
    const sortBtn = event.target.closest("[data-record-sort]");
    if (!sortBtn) return;
    const key = sortBtn.dataset.recordSort;
    if (!key) return;

    if (state.recordSort.key === key) {
      state.recordSort.dir = state.recordSort.dir === "asc" ? "desc" : "asc";
    } else {
      const defaultDesc = key === "date" || key === "score";
      state.recordSort = { key, dir: defaultDesc ? "desc" : "asc" };
    }
    state.visibleCount = PAGE_SIZE;
    render();
    const rankSortBtn = event.target.closest("[data-ranking-sort]");
    if (rankSortBtn && window.ArcheryRankings) {
      window.ArcheryRankings.toggleSort(
        rankSortBtn.dataset.rankingMode,
        rankSortBtn.dataset.rankingSort
      );
      state.visibleCount = PAGE_SIZE;
      render();
      return;
    }
  });
  const elPresetApply = document.getElementById("preset-apply");
  if (elPresetApply) {
    elPresetApply.addEventListener("click", applyUserPreset);
  }

  const elPresetSave = document.getElementById("preset-save");
  if (elPresetSave) {
    elPresetSave.addEventListener("click", () => {
      if (elPresetSave.dataset.mode === "clear") {
        try {
          localStorage.removeItem(PRESET_STORAGE_KEY);
        } catch {}
        syncPresetButtons();
        return;
      }
      const current = getCurrentPersonalPreset();
      if (!current) return;
      try {
        localStorage.setItem(PRESET_STORAGE_KEY, JSON.stringify(current));
      } catch {}
      syncPresetButtons();
    });
  }

  const elCopyLink = document.getElementById("copy-link");
  if (elCopyLink) {
    elCopyLink.addEventListener("click", async () => {
      syncUrlFromState();
      const url = window.location.href;
      let copied = false;
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(url);
          copied = true;
        }
      } catch {}
      if (!copied) {
        const tmp = document.createElement("textarea");
        tmp.value = url;
        tmp.setAttribute("readonly", "");
        tmp.style.position = "fixed";
        tmp.style.opacity = "0";
        document.body.appendChild(tmp);
        tmp.select();
        try {
          copied = document.execCommand("copy");
        } catch {}
        document.body.removeChild(tmp);
      }
      const label = elCopyLink.querySelector(".copy-link-label");
      if (label) {
        if (copyLinkTimer) clearTimeout(copyLinkTimer);
        label.textContent = copied ? "Lenke kopiert!" : "Kunne ikke kopiere";
        elCopyLink.classList.toggle("is-copied", copied);
        copyLinkTimer = setTimeout(() => {
          label.textContent = "Del lenke";
          elCopyLink.classList.remove("is-copied");
          copyLinkTimer = null;
        }, 2000);
      }
    });
  }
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
    if (elMediaRegion) elMediaRegion.value = "";
    if (elMediaSource) elMediaSource.value = "";
    if (elMediaTopic) elMediaTopic.value = "";
    state.filters = {
      search: "",
      bow: "",
      discipline: "",
      geo: "",
      gender: "",
      age: "",
      club: "",
      mediaRegion: "",
      mediaSource: "",
      mediaTopic: "",
      period: DEFAULT_PERIOD[state.activeTab],
    };
    state.mediaType = "article";
    state.eventSource = "nbf";
    elPeriod.value = state.filters.period;
    state.visibleCount = PAGE_SIZE;
    clearDistanceSearch({ rerender: false });
    render();
  });

  elLoadMore.addEventListener("click", () => {
    state.visibleCount += PAGE_SIZE;
    render();
  });

  initData();
})();
const elGlossaryToggle = document.getElementById("glossary-toggle");
  const elGlossaryBox = document.getElementById("archery-glossary");
  if (elGlossaryToggle && elGlossaryBox) {
    elGlossaryToggle.addEventListener("click", () => {
      const willOpen = elGlossaryBox.hidden;
      elGlossaryBox.hidden = !willOpen;
      elGlossaryToggle.setAttribute("aria-expanded", String(willOpen));
      elGlossaryToggle.classList.toggle("is-open", willOpen);
    });
  }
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
})();

// --- Sammenleggbare filterkategorier og aktiv-teller ---
(function initFilterDrawer() {
  const toggleBtn = document.getElementById("toggle-filters");
  const groups = document.getElementById("filter-groups");
  const badge = document.getElementById("active-filter-count");
  if (!toggleBtn || !groups) return;

  const filterIds = [
    "filter-bow", "filter-discipline", "filter-geo",
    "filter-media-region", "filter-media-source", "filter-media-topic",
    "filter-period", "filter-gender", "filter-age", "filter-club",
  ];
  const controls = filterIds.map((id) => document.getElementById(id)).filter(Boolean);

  function updateCount() {
    if (!badge) return;
    const activeTab = document.querySelector(".tab.active")?.dataset.tab || "media";
    const isMedia = activeTab === "media";
    const isRecords = groups.classList.contains("has-record-filters");
    let count = 0;

    const val = (id) => (document.getElementById(id)?.value || "").trim();
    const period = document.getElementById("filter-period");

    if (isMedia) {
      if (val("filter-media-region")) count += 1;
      if (val("filter-media-source")) count += 1;
      if (val("filter-media-topic")) count += 1;
      if (period && period.selectedIndex > 0) count += 1;
    } else {
      if (val("filter-bow")) count += 1;
      if (val("filter-discipline")) count += 1;
      if (!isRecords && val("filter-geo")) count += 1;
      if (isRecords && val("filter-gender")) count += 1;
      if (isRecords && val("filter-age")) count += 1;
      if (isRecords && val("filter-club")) count += 1;
      if (period && period.selectedIndex > 0) count += 1;
    }

    badge.textContent = String(count);
    badge.hidden = count === 0;
  }

  toggleBtn.addEventListener("click", () => {
    const collapsed = groups.classList.toggle("is-collapsed");
    toggleBtn.setAttribute("aria-expanded", String(!collapsed));
  });

  controls.forEach((el) => {
    el.addEventListener("change", updateCount);
    if (el.tagName === "INPUT") el.addEventListener("input", updateCount);
  });

  const resetBtn = document.getElementById("reset-filters");
  if (resetBtn) resetBtn.addEventListener("click", () => setTimeout(updateCount, 0));
  document.querySelectorAll(".tab").forEach((tab) => {
    tab.addEventListener("click", () => setTimeout(updateCount, 0));
  });

  updateCount();
})();