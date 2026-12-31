(() => {
  "use strict";

  const TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
  const TILE_ATTRIBUTION =
    '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>-bidragsytere';

  const MONTHS_SHORT = [
    "jan.", "feb.", "mar.", "apr.", "mai", "jun.",
    "jul.", "aug.", "sep.", "okt.", "nov.", "des.",
  ];

  let mapInstance = null;
  let tileLayer = null;
  let clusterGroup = null;
  let radiusLayer = null;
  let radiusCircle = null;
  let pickCallback = null;
  let markerIndex = new Map();
  let hasFittedOnce = false;

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatKm(km) {
    if (!Number.isFinite(km)) return "";
    if (km < 10) return `${km.toFixed(1).replace(".", ",")} km`;
    return `${Math.round(km)} km`;
  }

  function todayIso() {
    const d = new Date();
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

  function resolvePlace(ev, isWa) {
    if (ev.location && String(ev.location).trim()) {
      return String(ev.location).trim();
    }
    if (!isWa) {
      const desc = String(ev.description || "");
      const m = desc.match(/^\s*sted\s*:\s*(.+)$/im);
      if (m && m[1].trim()) return m[1].trim();
      const title = String(ev.title || "");
      if (title.includes(" - ")) return title.split(" - ").slice(-1)[0].trim();
      return "Norge";
    }
    return "Internasjonalt";
  }

  function getEventKey(ev) {
    if (ev._mapKey) return ev._mapKey;
    const kind = ev._kind || (ev.source === "World Archery" ? "wa" : "nbf");
    return `${kind}:${ev.uid || ev.id || ev.ID || `${ev.title}|${ev.start}`}`;
  }

  function createPinIcon(isWa, isPast) {
    const cls = isPast
      ? "map-pin map-pin-past"
      : isWa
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

  function buildPopupHtml(ev, isWa, isPast) {
    const tax = ev.taxonomy || {};
    const tags = [
      ...(tax.bow_class || []).map((t) => `<span class="badge badge-bow">${escapeHtml(t)}</span>`),
      ...(tax.discipline || []).map((t) => `<span class="badge badge-disc">${escapeHtml(t)}</span>`),
      ...(tax.geography || []).map((t) => `<span class="badge badge-geo">${escapeHtml(t)}</span>`),
    ].join("");

    const sourceBadge = isWa
      ? '<span class="badge badge-status-active">World Archery</span>'
      : '<span class="badge badge-bow">NBF</span>';
    const statusBadge = isPast
      ? '<span class="badge badge-status-historical">Historisk</span>'
      : "";
    const distBadge = Number.isFinite(ev._distanceKm)
      ? `<span class="badge badge-distance">${escapeHtml(formatKm(ev._distanceKm))}</span>`
      : "";

    const startIso = toIsoDate(ev.start);
    const endIso = toIsoDate(ev.end) || startIso;
    const place = resolvePlace(ev, isWa);
    const linkHtml = ev.url
      ? `<a class="map-popup-link" href="${escapeHtml(ev.url)}" target="_blank" rel="noopener noreferrer">${isWa ? "Åpne WA-stevne →" : "Åpne stevneside →"}</a>`
      : "";

    return `
      <div class="map-popup">
        <div class="map-popup-meta">${sourceBadge}${distBadge}${statusBadge}</div>
        <h3 class="map-popup-title">${escapeHtml(ev.title || "Uten tittel")}</h3>
        <p class="map-popup-info"><strong>Dato:</strong> ${escapeHtml(formatDateRange(startIso, endIso))}</p>
        <p class="map-popup-info"><strong>Sted:</strong> ${escapeHtml(place)}</p>
        ${Number.isFinite(ev._distanceKm) ? `<p class="map-popup-info"><strong>Avstand:</strong> ca. ${escapeHtml(formatKm(ev._distanceKm))} (luftlinje)</p>` : ""}
        ${ev.level ? `<p class="map-popup-info"><strong>Nivå:</strong> ${escapeHtml(ev.level)}</p>` : ""}
        ${tags ? `<div class="badges">${tags}</div>` : ""}
        ${linkHtml}
      </div>
    `;
  }

  function setPickMode(enabled, onPick = null) {
    pickCallback = enabled && typeof onPick === "function" ? onPick : null;
    if (mapInstance) {
      mapInstance.getContainer().classList.toggle("is-picking", Boolean(pickCallback));
    }
  }

  function mount(canvasEl) {
    if (!canvasEl || typeof L === "undefined") return false;
    if (mapInstance && mapInstance.getContainer() === canvasEl) {
      mapInstance.invalidateSize();
      return true;
    }

    destroy();

    mapInstance = L.map(canvasEl, {
      center: [61.5, 10.5],
      zoom: 5,
      worldCopyJump: true,
    });

    tileLayer = L.tileLayer(TILE_URL, {
      attribution: TILE_ATTRIBUTION,
      maxZoom: 19,
    }).addTo(mapInstance);

    radiusLayer = L.layerGroup().addTo(mapInstance);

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

    mapInstance.on("click", (e) => {
      if (typeof pickCallback === "function") {
        const cb = pickCallback;
        setPickMode(false, null);
        cb(e.latlng.lat, e.latlng.lng);
      }
    });

    setTimeout(() => {
      if (mapInstance) mapInstance.invalidateSize();
    }, 60);

    return true;
  }

  function fitToMarkers(animate = true) {
    if (!mapInstance || !clusterGroup) return;

    if (radiusCircle) {
      const circleBounds = radiusCircle.getBounds();
      if (circleBounds.isValid()) {
        mapInstance.fitBounds(circleBounds, {
          padding: [32, 32],
          maxZoom: 11,
          animate,
        });
        return;
      }
    }

    const layers = clusterGroup.getLayers();
    if (!layers.length) {
      mapInstance.setView([61.5, 10.5], 5, { animate });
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

  function renderRadiusOverlay(distance) {
    if (!radiusLayer) return;
    radiusLayer.clearLayers();
    radiusCircle = null;

    if (!distance || !distance.active) return;
    const lat = Number(distance.lat);
    const lon = Number(distance.lon);
    const radiusKm = Number(distance.radiusKm) || 100;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;

    radiusCircle = L.circle([lat, lon], {
      radius: radiusKm * 1000,
      color: "#2d60a3",
      weight: 2,
      dashArray: "6 6",
      fillColor: "#2d60a3",
      fillOpacity: 0.09,
      interactive: false,
    }).addTo(radiusLayer);

    const originIcon = L.divIcon({
      className: "map-origin-wrapper",
      html: '<span class="map-origin-pin"></span>',
      iconSize: [18, 18],
      iconAnchor: [9, 9],
    });

    const originMarker = L.marker([lat, lon], {
      icon: originIcon,
      zIndexOffset: 1000,
    }).addTo(radiusLayer);

    originMarker.bindTooltip(
      `${distance.label || "Utgangspunkt"} (${radiusKm} km)`,
      { direction: "top", offset: [0, -8] }
    );
  }

  function update(events, { fit = false, distance = null } = {}) {
    if (!mapInstance || !clusterGroup) return 0;
    const today = todayIso();

    renderRadiusOverlay(distance);

    clusterGroup.clearLayers();
    markerIndex.clear();

    const markers = [];
    for (const ev of events) {
      const lat = Number(ev.lat);
      const lon = Number(ev.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

      const isWa = ev._kind === "wa" || ev.source === "World Archery";
      const endIso = toIsoDate(ev.end) || toIsoDate(ev.start);
      const isPast = Boolean(endIso && endIso < today);

      const marker = L.marker([lat, lon], {
        icon: createPinIcon(isWa, isPast),
        title: ev.title || "",
      });
      marker.bindPopup(buildPopupHtml(ev, isWa, isPast), { maxWidth: 300 });

      markerIndex.set(getEventKey(ev), marker);
      markers.push(marker);
    }

    clusterGroup.addLayers(markers);

    if (fit || !hasFittedOnce) {
      hasFittedOnce = true;
      fitToMarkers(false);
    }

    return markers.length;
  }

  function focusEvent(eventKey) {
    if (!mapInstance || !clusterGroup) return false;
    const marker = markerIndex.get(eventKey);
    if (!marker) return false;

    clusterGroup.zoomToShowLayer(marker, () => {
      mapInstance.panTo(marker.getLatLng(), { animate: true });
      marker.openPopup();
    });
    return true;
  }

  function invalidateSize() {
    if (mapInstance) {
      setTimeout(() => {
        if (mapInstance) mapInstance.invalidateSize();
      }, 60);
    }
  }

  function destroy() {
    if (mapInstance) {
      pickCallback = null;
      mapInstance.remove();
      mapInstance = null;
      tileLayer = null;
      clusterGroup = null;
      radiusLayer = null;
      radiusCircle = null;
      markerIndex.clear();
      hasFittedOnce = false;
    }
  }

  window.ArcheryMap = {
    mount,
    update,
    focusEvent,
    fitToMarkers,
    setPickMode,
    invalidateSize,
    destroy,
  };
})();