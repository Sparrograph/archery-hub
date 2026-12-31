(() => {
  "use strict";

  const TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
  const TILE_ATTRIBUTION =
    '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>-bidragsytere';

  const MONTHS_SHORT = [
    "jan.", "feb.", "mar.", "apr.", "mai", "jun.",
    "jul.", "aug.", "sep.", "okt.", "nov.", "des.",
  ];

  let allEvents = [];
  let dataLoaded = false;
  let loadPromise = null;

  let mapInstance = null;
  let tileLayer = null;
  let clusterGroup = null;
  let currentSourceFilter = "all"; // "all" | "nbf" | "wa"
  let lastFilters = null;
  let lastSummaryCb = null;
  let hasAutoFitted = false;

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

  function addDaysIso(days) {
    const d = new Date();
    d.setDate(d.getDate() + days);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function toIsoDate(val) {
    if (!val) return "";
    const m = String(val).match(/^(\d{4}-\d{2}-\d{2})/);
    return m ? m[1] : "";
  }

  function formatDateRange(startIso, endIso) {
    if (!startIso) return "Dato ikke oppgitt";
    const [sy, sm, sd] = startIso.split("-").map(Number);
    const startStr = `${sd}. ${MONTHS_SHORT[sm - 1]} ${sy}`;
    if (!endIso || endIso === startIso) return startStr;

    const [ey, em, ed] = endIso.split("-").map(Number);
    if (sy === ey && sm === em) {
      return `${sd}.–${ed}. ${MONTHS_SHORT[sm - 1]} ${sy}`;
    }
    if (sy === ey) {
      return `${sd}. ${MONTHS_SHORT[sm - 1]} – ${ed}. ${MONTHS_SHORT[em - 1]} ${sy}`;
    }
    return `${startStr} – ${ed}. ${MONTHS_SHORT[em - 1]} ${ey}`;
  }

  function extractItems(raw) {
    if (Array.isArray(raw)) return raw;
    if (raw && Array.isArray(raw.items)) return raw.items;
    return [];
  }

  function extractNbfPlace(raw) {
    if (raw.location && String(raw.location).trim()) {
      return String(raw.location).trim();
    }
    const desc = String(raw.description || "");
    const m = desc.match(/^\s*sted\s*:\s*(.+)$/im);
    if (m && m[1].trim()) return m[1].trim();

    const title = String(raw.title || "");
    if (title.includes(" - ")) {
      return title.split(" - ").slice(-1)[0].trim();
    }
    return "Norge";
  }

  function normalizeEvent(raw, isWa) {
    const lat = Number(raw.lat);
    const lon = Number(raw.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

    const start = toIsoDate(isWa ? (raw.DFrom || raw.start) : raw.start);
    const end = toIsoDate(isWa ? (raw.DTo || raw.end) : raw.end) || start;
    const tax = raw.taxonomy || {};

    if (isWa) {
      const placeParts = [raw.Place || raw.Venue, raw.CountryName || raw.Country]
        .map((v) => String(v || "").trim())
        .filter((v) => v && v.toLowerCase() !== "not defined");
      const uniquePlace = [...new Set(placeParts)].join(", ");
      const url = raw.url || (raw.ID ? `https://www.worldarchery.sport/competition/${raw.ID}` : "");
      return {
        kind: "wa",
        sourceLabel: "World Archery",
        title: raw.Name || raw.title || "World Archery-stevne",
        start,
        end,
        place: uniquePlace || "Internasjonalt",
        level: raw.Level || "",
        url,
        lat,
        lon,
        taxonomy: {
          bow_class: Array.isArray(tax.bow_class) ? tax.bow_class : [],
          discipline: Array.isArray(tax.discipline) ? tax.discipline : [],
          geography: Array.isArray(tax.geography) ? tax.geography : [],
        },
        searchBlob: [
          raw.Name, raw.Place, raw.Venue, raw.CountryName, raw.Country, raw.Level,
        ].filter(Boolean).join(" ").toLowerCase(),
      };
    }

    const place = extractNbfPlace(raw);
    return {
      kind: "nbf",
      sourceLabel: "NBF",
      title: raw.title || "NBF-stevne",
      start,
      end,
      place,
      level: "",
      url: raw.url || "",
      lat,
      lon,
      taxonomy: {
        bow_class: Array.isArray(tax.bow_class) ? tax.bow_class : [],
        discipline: Array.isArray(tax.discipline) ? tax.discipline : [],
        geography: Array.isArray(tax.geography) ? tax.geography : [],
      },
      searchBlob: [
        raw.title, raw.location, place, raw.description,
      ].filter(Boolean).join(" ").toLowerCase(),
    };
  }

  function loadData() {
    if (loadPromise) return loadPromise;
    loadPromise = Promise.all([
      fetch("./data/nbf_calendar.json").then((r) => (r.ok ? r.json() : [])).catch(() => []),
      fetch("./data/wa_competitions.json").then((r) => (r.ok ? r.json() : [])).catch(() => []),
    ]).then(([nbfRaw, waRaw]) => {
      const nbfEvents = extractItems(nbfRaw)
        .map((ev) => normalizeEvent(ev, false))
        .filter(Boolean);
      const waEvents = extractItems(waRaw)
        .map((ev) => normalizeEvent(ev, true))
        .filter(Boolean);

      allEvents = [...nbfEvents, ...waEvents].sort((a, b) =>
        (a.start || "9999").localeCompare(b.start || "9999")
      );
      dataLoaded = true;

      const countEl = document.getElementById("count-map");
      if (countEl) countEl.textContent = String(allEvents.length);
      return allEvents;
    });
    return loadPromise;
  }

  function isPastEvent(ev, today) {
    const compareDate = ev.end || ev.start;
    return Boolean(compareDate && compareDate < today);
  }

  function filterEvents(filters) {
    const today = todayIso();
    const in30 = addDaysIso(30);
    const in90 = addDaysIso(90);
    const q = (filters?.search || "").trim().toLowerCase();
    const bow = filters?.bow || "";
    const disc = filters?.discipline || "";
    const geo = filters?.geo || "";
    const period = filters?.period || "upcoming";

    return allEvents.filter((ev) => {
      if (currentSourceFilter !== "all" && ev.kind !== currentSourceFilter) {
        return false;
      }
      if (q && !ev.searchBlob.includes(q)) return false;
      if (bow && !ev.taxonomy.bow_class.includes(bow)) return false;
      if (disc && !ev.taxonomy.discipline.includes(disc)) return false;
      if (geo && !ev.taxonomy.geography.includes(geo)) return false;

      const compareEnd = ev.end || ev.start;
      if (period === "upcoming" && compareEnd && compareEnd < today) return false;
      if (period === "next-30d") {
        if (!ev.start || compareEnd < today || ev.start > in30) return false;
      }
      if (period === "next-90d") {
        if (!ev.start || compareEnd < today || ev.start > in90) return false;
      }
      if (period === "past" && (!compareEnd || compareEnd >= today)) return false;

      return true;
    });
  }

  function currentTheme() {
    return document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
  }

  function updateBasemap() {
    if (!mapInstance || typeof L === "undefined" || tileLayer) return;
    tileLayer = L.tileLayer(TILE_URL, {
      attribution: TILE_ATTRIBUTION,
      maxZoom: 19,
    }).addTo(mapInstance);
  }

  function createPinIcon(ev, isPast) {
    const cls = isPast
      ? "map-pin map-pin-past"
      : ev.kind === "wa"
        ? "map-pin map-pin-wa"
        : "map-pin map-pin-nbf";
    return L.divIcon({
      className: "map-pin-wrapper",
      html: `<span class="${cls}"></span>`,
      iconSize: [16, 16],
      iconAnchor: [8, 8],
      popupAnchor: [0, -8],
    });
  }

  function buildPopupHtml(ev, isPast) {
    const tags = [
      ...ev.taxonomy.bow_class.map((t) => `<span class="badge badge-bow">${escapeHtml(t)}</span>`),
      ...ev.taxonomy.discipline.map((t) => `<span class="badge badge-disc">${escapeHtml(t)}</span>`),
      ...ev.taxonomy.geography.map((t) => `<span class="badge badge-geo">${escapeHtml(t)}</span>`),
    ].join("");

    const sourceBadge =
      ev.kind === "wa"
        ? '<span class="badge badge-status-active">World Archery</span>'
        : '<span class="badge badge-bow">NBF</span>';

    const statusBadge = isPast
      ? '<span class="badge badge-status-historical">Historisk</span>'
      : "";

    const linkHtml = ev.url
      ? `<a class="map-popup-link" href="${escapeHtml(ev.url)}" target="_blank" rel="noopener noreferrer">Åpne stevne →</a>`
      : "";

    return `
      <div class="map-popup">
        <div class="map-popup-meta">${sourceBadge}${statusBadge}</div>
        <h3 class="map-popup-title">${escapeHtml(ev.title)}</h3>
        <p class="map-popup-info"><strong>Dato:</strong> ${escapeHtml(formatDateRange(ev.start, ev.end))}</p>
        <p class="map-popup-info"><strong>Sted:</strong> ${escapeHtml(ev.place)}</p>
        ${ev.level ? `<p class="map-popup-info"><strong>Nivå:</strong> ${escapeHtml(ev.level)}</p>` : ""}
        ${tags ? `<div class="badges">${tags}</div>` : ""}
        ${linkHtml}
      </div>
    `;
  }

  function fitToMarkers(animate = true) {
    if (!mapInstance || !clusterGroup) return;
    const layers = clusterGroup.getLayers();
    if (!layers.length) {
      mapInstance.setView([62.0, 10.5], 5, { animate });
      return;
    }
    const bounds = clusterGroup.getBounds();
    if (bounds.isValid()) {
      mapInstance.fitBounds(bounds, {
        padding: [42, 42],
        maxZoom: 11,
        animate,
      });
    }
  }

  function updateMarkers(shouldFit = false) {
    if (!mapInstance || !clusterGroup) return;
    const filtered = filterEvents(lastFilters);
    const today = todayIso();

    clusterGroup.clearLayers();
    const markers = filtered.map((ev) => {
      const past = isPastEvent(ev, today);
      const marker = L.marker([ev.lat, ev.lon], {
        icon: createPinIcon(ev, past),
        title: ev.title,
      });
      marker.bindPopup(buildPopupHtml(ev, past), { maxWidth: 300 });
      return marker;
    });
    clusterGroup.addLayers(markers);

    const nbfCount = filtered.filter((e) => e.kind === "nbf").length;
    const waCount = filtered.filter((e) => e.kind === "wa").length;
    if (typeof lastSummaryCb === "function") {
      lastSummaryCb(
        `Viser ${filtered.length} stevner på kartet (${nbfCount} NBF · ${waCount} World Archery)`
      );
    }

    if (shouldFit || !hasAutoFitted) {
      hasAutoFitted = true;
      fitToMarkers(false);
    }
  }

  function mountMapLayout(container) {
    container.innerHTML = `
      <div class="map-shell">
        <div class="map-bar">
          <div class="map-source-group" role="group" aria-label="Filtrer stevnekilde på kart">
            <button type="button" class="map-pill ${currentSourceFilter === "all" ? "active" : ""}" data-map-source="all">Alle kilder</button>
            <button type="button" class="map-pill ${currentSourceFilter === "nbf" ? "active" : ""}" data-map-source="nbf">Kun NBF (Norge)</button>
            <button type="button" class="map-pill ${currentSourceFilter === "wa" ? "active" : ""}" data-map-source="wa">Kun World Archery</button>
          </div>
          <div class="map-bar-right">
            <div class="map-legend">
              <span class="legend-item"><span class="legend-dot dot-nbf"></span>NBF</span>
              <span class="legend-item"><span class="legend-dot dot-wa"></span>World Archery</span>
              <span class="legend-item"><span class="legend-dot dot-media"></span>Historisk</span>
            </div>
            <button type="button" class="map-fit-btn" id="map-fit-btn">Tilpass utsnitt</button>
          </div>
        </div>
        <div id="archery-map-canvas" class="map-canvas" role="region" aria-label="Interaktivt stevnekart"></div>
      </div>
    `;

    container.querySelectorAll(".map-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        currentSourceFilter = btn.dataset.mapSource;
        container.querySelectorAll(".map-pill").forEach((b) =>
          b.classList.toggle("active", b.dataset.mapSource === currentSourceFilter)
        );
        updateMarkers(true);
      });
    });

    const fitBtn = container.querySelector("#map-fit-btn");
    if (fitBtn) {
      fitBtn.addEventListener("click", () => fitToMarkers(true));
    }

    const canvas = container.querySelector("#archery-map-canvas");
    mapInstance = L.map(canvas, {
      center: [61.5, 10.5],
      zoom: 5,
      worldCopyJump: true,
    });

    updateBasemap();

    clusterGroup = L.markerClusterGroup({
      showCoverageOnHover: false,
      maxClusterRadius: 42,
      spiderfyOnMaxZoom: true,
      iconCreateFunction(cluster) {
        const count = cluster.getChildCount();
        const size = count >= 30 ? "lg" : count >= 10 ? "md" : "sm";
        return L.divIcon({
          html: `<div><span>${count}</span></div>`,
          className: `map-cluster map-cluster-${size}`,
          iconSize: L.point(36, 36),
        });
      },
    });
    mapInstance.addLayer(clusterGroup);

    setTimeout(() => {
      if (mapInstance) mapInstance.invalidateSize();
    }, 50);
  }

  function render(container, filters, onSummary) {
    lastFilters = { ...filters };
    lastSummaryCb = onSummary;

    if (typeof L === "undefined") {
      container.innerHTML =
        '<div class="empty-state">Klarte ikke laste kartbiblioteket (Leaflet). Sjekk internettforbindelsen og last siden på nytt.</div>';
      return;
    }

    const isMounted = Boolean(mapInstance && container.querySelector("#archery-map-canvas"));
    if (!isMounted) {
      destroy();
      mountMapLayout(container);
    }

    if (!dataLoaded) {
      if (typeof onSummary === "function") onSummary("Laster stevnekoordinater…");
      loadData().then(() => {
        if (mapInstance) updateMarkers(true);
      });
      return;
    }

    updateMarkers(false);
  }

  function destroy() {
    if (mapInstance) {
      mapInstance.remove();
      mapInstance = null;
      tileLayer = null;
      clusterGroup = null;
      hasAutoFitted = false;
    }
  }

  // Skift bakgrunnskart automatisk når brukeren bytter Lys / Mørk / System
  const themeObserver = new MutationObserver(() => updateBasemap());
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });

  // Forhåndslast koordinater i bakgrunnen slik at fane-tallet vises med én gang
  loadData();

  window.ArcheryMap = { render, destroy };
})();