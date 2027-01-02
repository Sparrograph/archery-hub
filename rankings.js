(() => {
  "use strict";

  const NBF_URL = "./data/nbf_ranking.json";
  const WA_URL = "./data/wa_ranking.json";

  const store = {
    loaded: false,
    loading: null,
    nbf: { seasons: [], rounds: [], items: [], updated_at: "", source_url: "" },
    wa: { categories: [], items: [], issued_date: "", updated_at: "", source_url: "" },
    errors: { nbf: null, wa: null },
    nbfSeason: "",
    nbfRound: "",
    waNoc: "",
    waNorOnly: false,
    nbfSort: { key: "rank", dir: "asc" },
    waSort: { key: "rank", dir: "asc" },
  };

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
      if (parsed.protocol === "http:" || parsed.protocol === "https:") return parsed.href;
    } catch {}
    return "";
  }

  function formatDateNo(iso) {
    if (!iso) return "";
    const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return iso;
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return d.toLocaleDateString("nb-NO", { day: "numeric", month: "short", year: "numeric" });
  }

  async function ensureLoaded() {
    if (store.loaded) return store;
    if (store.loading) return store.loading;

    store.loading = (async () => {
      const [nbfRes, waRes] = await Promise.allSettled([
        fetch(NBF_URL, { cache: "no-cache" }).then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json();
        }),
        fetch(WA_URL, { cache: "no-cache" }).then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json();
        }),
      ]);

      if (nbfRes.status === "fulfilled" && nbfRes.value) {
        store.nbf = {
          seasons: nbfRes.value.seasons || [],
          rounds: nbfRes.value.rounds || [],
          items: Array.isArray(nbfRes.value.items) ? nbfRes.value.items : [],
          updated_at: nbfRes.value.updated_at || "",
          source_url: nbfRes.value.source_url || "https://resultat.bueskyting.no/Ranking/RankingWA",
        };
        if (!store.nbfSeason && store.nbf.seasons.length) {
          store.nbfSeason = store.nbf.seasons[0].value;
        }
        // Standard: velg første runde som har treff i valgt sesong
        if (!store.nbfRound && store.nbf.rounds.length) {
          const hitRound = store.nbf.rounds.find((r) =>
            store.nbf.items.some((x) => x.season === store.nbfSeason && x.round_id === r.id)
          );
          store.nbfRound = hitRound ? hitRound.id : store.nbf.rounds[0].id;
        }
      } else {
        store.errors.nbf = nbfRes.reason?.message || "Kunne ikke laste Norgesranking (NBF)";
      }

      if (waRes.status === "fulfilled" && waRes.value) {
        store.wa = {
          categories: waRes.value.categories || [],
          items: Array.isArray(waRes.value.items) ? waRes.value.items : [],
          issued_date: waRes.value.issued_date || "",
          updated_at: waRes.value.updated_at || "",
          source_url: waRes.value.source_url || "https://www.worldarchery.sport/world-ranking",
        };
      } else {
        store.errors.wa = waRes.reason?.message || "Kunne ikke laste Verdensranking (WA)";
      }

      store.loaded = true;
      return store;
    })();

    return store.loading;
  }

  function getFilteredNbf(filters) {
    const q = (filters.search || "").trim().toLowerCase();
    const clubQ = (filters.club || "").trim().toLowerCase();

    return store.nbf.items.filter((item) => {
      if (store.nbfSeason && item.season !== store.nbfSeason) return false;
      if (store.nbfRound && item.round_id !== store.nbfRound) return false;
      if (filters.bow && item.bow_class !== filters.bow) return false;
      if (filters.discipline && item.discipline !== filters.discipline) return false;
      if (filters.gender && item.gender !== filters.gender) return false;
      if (filters.age && item.age !== filters.age) return false;
      if (clubQ && !String(item.club || "").toLowerCase().includes(clubQ)) return false;
      if (q) {
        const hay = `${item.archer} ${item.club} ${item.class_label} ${item.round_name}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    }).sort(compareNbf);
  }

  function getFilteredWa(filters) {
    const q = (filters.search || "").trim().toLowerCase();
    const noc = store.waNorOnly ? "NOR" : store.waNoc;

    return store.wa.items.filter((item) => {
      if (filters.bow && item.bow_class !== filters.bow) return false;
      if (filters.gender && item.gender !== filters.gender) return false;
      if (noc && item.noc !== noc) return false;
      if (q) {
        const hay = `${item.archer} ${item.noc} ${item.cat_label}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    }).sort(compareWa);
  }

  function renderRankBadge(rank) {
    const medal = rank === 1 ? "is-gold" : rank === 2 ? "is-silver" : rank === 3 ? "is-bronze" : "";
    return `<span class="rank-pill ${medal}">#${rank}</span>`;
  }

  function renderDeltaBadge(delta, rankOld) {
    if (rankOld == null) return '<span class="rank-delta is-new">NY</span>';
    if (delta > 0) return `<span class="rank-delta is-up" title="Opp ${delta} fra #${rankOld}">▲ ${delta}</span>`;
    if (delta < 0) return `<span class="rank-delta is-down" title="Ned ${Math.abs(delta)} fra #${rankOld}">▼ ${Math.abs(delta)}</span>`;
    return '<span class="rank-delta is-flat" title="Uendret">–</span>';
  }
  function parseNum(val) {
    if (val === null || val === undefined || val === "") return NaN;
    const m = String(val).replace(",", ".").match(/-?\d+(?:\.\d+)?/);
    return m ? Number(m[0]) : NaN;
  }

  function compareNullableNumber(a, b, dir) {
    const aOk = Number.isFinite(a);
    const bOk = Number.isFinite(b);
    if (!aOk && !bOk) return 0;
    if (!aOk) return 1;
    if (!bOk) return -1;
    return dir === "asc" ? a - b : b - a;
  }

  function compareStr(a, b, dir) {
    const cmp = String(a || "").localeCompare(String(b || ""), "nb", {
      numeric: true,
      sensitivity: "base",
    });
    return dir === "asc" ? cmp : -cmp;
  }

  function compareNbf(a, b) {
    const { key, dir } = store.nbfSort;
    let cmp = 0;

    if (key === "rank") {
      cmp = compareNullableNumber(parseNum(a.rank), parseNum(b.rank), dir);
    } else if (key === "archer") {
      cmp = compareStr(a.archer, b.archer, dir) || compareStr(a.club, b.club, dir);
    } else if (key === "class") {
      cmp =
        compareStr(a.class_label, b.class_label, dir) ||
        compareStr(a.round_name, b.round_name, dir);
    } else if (key === "best") {
      cmp =
        compareNullableNumber(parseNum(a.best_score), parseNum(b.best_score), dir) ||
        compareNullableNumber(parseNum(a.best_avg), parseNum(b.best_avg), dir);
    } else if (key === "results") {
      cmp = compareNullableNumber(parseNum(a.results_count), parseNum(b.results_count), dir);
    }

    if (cmp !== 0) return cmp;
    return (
      compareNullableNumber(parseNum(a.rank), parseNum(b.rank), "asc") ||
      compareStr(a.class_label, b.class_label, "asc") ||
      compareNullableNumber(parseNum(a.best_score), parseNum(b.best_score), "desc") ||
      compareStr(a.archer, b.archer, "asc")
    );
  }

  function compareWa(a, b) {
    const { key, dir } = store.waSort;
    let cmp = 0;

    if (key === "rank") {
      cmp = compareNullableNumber(parseNum(a.rank), parseNum(b.rank), dir);
    } else if (key === "delta") {
      cmp = compareNullableNumber(parseNum(a.delta), parseNum(b.delta), dir);
    } else if (key === "archer") {
      cmp = compareStr(a.archer, b.archer, dir);
    } else if (key === "noc") {
      cmp = compareStr(a.noc, b.noc, dir);
    } else if (key === "cat") {
      cmp = compareStr(a.cat_label, b.cat_label, dir);
    } else if (key === "points") {
      cmp = compareNullableNumber(parseNum(a.points), parseNum(b.points), dir);
    }

    if (cmp !== 0) return cmp;
    return (
      compareNullableNumber(parseNum(a.rank), parseNum(b.rank), "asc") ||
      compareNullableNumber(parseNum(a.points), parseNum(b.points), "desc") ||
      compareStr(a.archer, b.archer, "asc")
    );
  }

  function sortTh(mode, key, label) {
    const sortState = mode === "nbf-ranking" ? store.nbfSort : store.waSort;
    const active = sortState.key === key;
    const dir = active ? sortState.dir : "";
    const arrow = active ? (dir === "asc" ? "▲" : "▼") : "⇅";
    const ariaSort = active ? (dir === "asc" ? "ascending" : "descending") : "none";
    return `
      <th aria-sort="${ariaSort}">
        <button
          type="button"
          class="sort-th-btn${active ? " is-active" : ""}"
          data-ranking-mode="${escapeHtml(mode)}"
          data-ranking-sort="${escapeHtml(key)}"
        >
          <span>${label}</span>
          <span class="sort-arrow" aria-hidden="true">${arrow}</span>
        </button>
      </th>
    `;
  }

  function toggleSort(mode, key) {
    if (!key) return;
    const isNbf = mode === "nbf-ranking";
    const current = isNbf ? store.nbfSort : store.waSort;
    const defaultDescKeys = isNbf ? ["best", "results"] : ["delta", "points"];

    const next =
      current.key === key
        ? { key, dir: current.dir === "asc" ? "desc" : "asc" }
        : { key, dir: defaultDescKeys.includes(key) ? "desc" : "asc" };

    if (isNbf) {
      store.nbfSort = next;
    } else {
      store.waSort = next;
    }
  }
  function renderModeBar(mode) {
    let rightControls = "";

    if (mode === "nbf-ranking") {
      const seasonOpts = store.nbf.seasons
        .map(
          (s) =>
            `<option value="${escapeHtml(s.value)}" ${s.value === store.nbfSeason ? "selected" : ""}>Sesong ${escapeHtml(s.label)}</option>`
        )
        .join("");
      const roundOpts =
        `<option value="">Alle runder</option>` +
        store.nbf.rounds
          .map(
            (r) =>
              `<option value="${escapeHtml(r.id)}" ${r.id === store.nbfRound ? "selected" : ""}>${escapeHtml(r.name)}</option>`
          )
          .join("");

      rightControls = `
        <div class="ranking-subcontrols">
          <select id="nbf-rank-season" class="distance-select" aria-label="Velg sesong">${seasonOpts}</select>
          <select id="nbf-rank-round" class="distance-select" aria-label="Velg runde">${roundOpts}</select>
        </div>
      `;
    } else if (mode === "wa-ranking") {
      const nocs = [...new Set(store.wa.items.map((x) => x.noc).filter(Boolean))].sort();
      const nocOpts =
        `<option value="">Alle land (${nocs.length})</option>` +
        nocs
          .map(
            (n) =>
              `<option value="${escapeHtml(n)}" ${!store.waNorOnly && store.waNoc === n ? "selected" : ""}>${escapeHtml(n)}</option>`
          )
          .join("");
      const norCount = store.wa.items.filter((x) => x.noc === "NOR").length;
      const issuedTxt = store.wa.issued_date ? `Oppdatert ${formatDateNo(store.wa.issued_date)}` : "";

      rightControls = `
        <div class="ranking-subcontrols">
          <button
            type="button"
            id="wa-nor-toggle"
            class="map-pill ${store.waNorOnly ? "active" : ""}"
            aria-pressed="${String(store.waNorOnly)}"
          >
            Kun norske (NOR · ${norCount})
          </button>
          <select id="wa-rank-noc" class="distance-select" aria-label="Velg land" ${store.waNorOnly ? "disabled" : ""}>
            ${nocOpts}
          </select>
          ${issuedTxt ? `<span class="ranking-issued">${escapeHtml(issuedTxt)}</span>` : ""}
        </div>
      `;
    }

    return `
      <div class="events-controls-bar records-controls-bar">
        <div class="events-control-group" role="group" aria-label="Velg visning under Rekorder og Ranking">
          <button type="button" class="map-pill records-mode-pill ${mode === "records" ? "active" : ""}" data-records-mode="records">Norske rekorder</button>
<button type="button" class="map-pill records-mode-pill ${mode === "nbf-ranking" ? "active" : ""}" data-records-mode="nbf-ranking">Norgesranking (NBF)</button>          <button type="button" class="map-pill records-mode-pill ${mode === "wa-ranking" ? "active" : ""}" data-records-mode="wa-ranking">Verdensranking (WA)</button>
        </div>
        ${rightControls}
      </div>
    `;
  }

  function renderNbfTable(items) {
    if (store.errors.nbf && store.nbf.items.length === 0) {
      return `<div class="empty-state">Fant ikke <code>data/nbf_ranking.json</code> ennå (${escapeHtml(store.errors.nbf)}).<br />Kjør <code>python scripts/fetch_rankings.py</code> først.</div>`;
    }
    if (!items.length) {
      return `<div class="empty-state">Ingen skyttere på Norgesranking (NBF) matcher gjeldende filtre. Prøv en annen sesong, runde eller nullstill filtrene.</div>`;
    }

    const rows = items
      .map((item) => {
        const archerUrl = safeUrl(item.archer_url);
        const archerHtml = archerUrl
          ? `<a class="ranking-link" href="${escapeHtml(archerUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(item.archer)}</a>`
          : escapeHtml(item.archer);

        const chips = (item.top_results || [])
          .map((res) => {
            const label = res.score != null
              ? `${res.score}${res.avg ? ` (${res.avg})` : ""}`
              : res.text;
            const u = safeUrl(res.url);
            return u
              ? `<a class="score-chip" href="${escapeHtml(u)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`
              : `<span class="score-chip">${escapeHtml(label)}</span>`;
          })
          .join("");

        const extraCount = item.results_count > 3 ? `<span class="score-chip-more">+${item.results_count - 3}</span>` : "";

        return `
          <tr>
            <td class="col-rank">${renderRankBadge(item.rank)}</td>
            <td>
              <div class="ranking-archer">${archerHtml}</div>
              <div class="ranking-club">${escapeHtml(item.club || "Uten klubb")}</div>
            </td>
            <td>
              <div class="ranking-class">${escapeHtml(item.class_label)}</div>
              <div class="ranking-sub">${escapeHtml(item.round_name)}</div>
            </td>
            <td class="col-score">
              <span class="ranking-score">${item.best_score != null ? escapeHtml(String(item.best_score)) : "–"}</span>
              ${item.best_avg ? `<span class="ranking-avg">(${escapeHtml(item.best_avg)})</span>` : ""}
            </td>
            <td class="col-results">
              <div class="score-chips">${chips}${extraCount}</div>
            </td>
          </tr>
        `;
      })
      .join("");

    return `
      <div class="table-wrap ranking-table-wrap">
        <table class="records-table ranking-table">
         <thead>
            <tr>
              ${sortTh("nbf-ranking", "rank", "#")}
              ${sortTh("nbf-ranking", "archer", "Skytter &amp; klubb")}
              ${sortTh("nbf-ranking", "class", "Klasse &amp; runde")}
              ${sortTh("nbf-ranking", "best", "Beste")}
              ${sortTh("nbf-ranking", "results", "Topp resultater")}
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `;
  }

  function renderWaTable(items) {
    if (store.errors.wa && store.wa.items.length === 0) {
      return `<div class="empty-state">Fant ikke <code>data/wa_ranking.json</code> ennå (${escapeHtml(store.errors.wa)}).<br />Kjør <code>python scripts/fetch_rankings.py</code> først.</div>`;
    }
    if (!items.length) {
      return `<div class="empty-state">Ingen skyttere på Verdensranking (WA) matcher gjeldende filtre.</div>`;
    }

    const rows = items
      .map((item) => {
        const isNor = item.noc === "NOR";
        const url = safeUrl(item.url);
        const archerHtml = url
          ? `<a class="ranking-link" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(item.archer)}</a>`
          : escapeHtml(item.archer);

        return `
          <tr class="${isNor ? "is-nor-row" : ""}">
            <td class="col-rank">${renderRankBadge(item.rank)}</td>
            <td class="col-delta">${renderDeltaBadge(item.delta, item.rank_old)}</td>
            <td>
              <div class="ranking-archer">${archerHtml}</div>
            </td>
            <td class="col-noc">
              <span class="noc-badge ${isNor ? "is-nor" : ""}">${escapeHtml(item.noc || "—")}</span>
            </td>
            <td><span class="ranking-class">${escapeHtml(item.cat_label)}</span></td>
            <td class="col-score">
              <span class="ranking-score">${escapeHtml(item.points.toFixed(2).replace(/\.00$/, ""))}</span>
            </td>
          </tr>
        `;
      })
      .join("");

    return `
      <div class="table-wrap ranking-table-wrap">
        <table class="records-table ranking-table">
          <thead>
            <tr>
              ${sortTh("wa-ranking", "rank", "#")}
              ${sortTh("wa-ranking", "delta", "Endring")}
              ${sortTh("wa-ranking", "archer", "Skytter")}
              ${sortTh("wa-ranking", "noc", "Land")}
              ${sortTh("wa-ranking", "cat", "Klasse")}
              ${sortTh("wa-ranking", "points", "Poeng")}
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `;
  }

  function hasCustomRankingFilter(mode) {
    if (mode === "wa-ranking") return Boolean(store.waNorOnly || store.waNoc);
    return false;
  }

  function resetRankingFilters() {
    store.waNorOnly = false;
    store.waNoc = "";
    if (store.nbf.seasons.length) store.nbfSeason = store.nbf.seasons[0].value;
    store.nbfSort = { key: "rank", dir: "asc" };
    store.waSort = { key: "rank", dir: "asc" };
  }

  window.ArcheryRankings = {
    store,
    ensureLoaded,
    getFilteredNbf,
    getFilteredWa,
    renderModeBar,
    renderNbfTable,
    renderWaTable,
    hasCustomRankingFilter,
    resetRankingFilters,
    toggleSort,
  };
})();