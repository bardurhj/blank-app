const LOCAL_DATA_URL = "./data/drill_data.json";
const DEFAULT_CENTER = [62.0, -7.0];
const DEFAULT_ZOOM = 8;

const statusText = document.getElementById("statusText");
const statusPill = document.getElementById("statusPill");
const tableBody = document.querySelector("#drillTable tbody");
const tableInfo = document.getElementById("tableInfo");
const filterHeaders = document.querySelectorAll("#drillTable th.filterable");
const sortButtons = document.querySelectorAll(".header-sort-trigger");

const avgDepthEl = document.getElementById("avgDepth");
const maxDepthEl = document.getElementById("maxDepth");
const siteCountEl = document.getElementById("siteCount");
const holeCountEl = document.getElementById("holeCount");

const columnConfig = {
  address: { type: "string" },
  city: { type: "string" },
  depth: { type: "number" },
  activeDepth: { type: "number" },
  waterAmount: { type: "number" },
  drillDate: { type: "date" },
  holeCount: { type: "number" },
};

let allRows = [];
let tableRows = [];
let depthChart = null;
const markerByRowKey = new Map();
const headerFilterState = {};
Object.keys(columnConfig).forEach((key) => {
  headerFilterState[key] = { values: [], selected: new Set(), labels: new Map() };
});

const sortState = {
  key: "depth",
  direction: "desc",
};

const map = L.map("map", {
  center: DEFAULT_CENTER,
  zoom: DEFAULT_ZOOM,
});

L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: "&copy; OpenStreetMap contributors",
}).addTo(map);

function setStatus(kind, text) {
  statusPill.classList.remove("pill-loading", "pill-ok", "pill-error");
  if (kind === "ok") statusPill.classList.add("pill-ok");
  if (kind === "loading") statusPill.classList.add("pill-loading");
  if (kind === "error") statusPill.classList.add("pill-error");

  if (kind === "ok") statusPill.textContent = "Klart";
  if (kind === "loading") statusPill.textContent = "Innlesur...";
  if (kind === "error") statusPill.textContent = "Feilur";
  statusText.textContent = text;
}

function formatNumber(value, digits = 1) {
  if (!Number.isFinite(value)) return "-";
  return value.toLocaleString("da-DK", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function toDateString(msTimestamp) {
  if (!msTimestamp || !Number.isFinite(msTimestamp)) return "";
  const date = new Date(msTimestamp);
  if (Number.isNaN(date.getTime())) return "";
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function normalizeFeature(feature) {
  const attrs = feature?.attributes || {};
  const lat = Number(attrs.latitude_geo);
  const lon = Number(attrs.longitude_geo);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  return {
    lat,
    lon,
    address: attrs.address || "Unknown",
    city: attrs.city || "-",
    depth: Number(attrs.length) || 0,
    activeDepth: Number(attrs.active_length) || 0,
    waterAmount: Number(attrs.water_amount) || 0,
    drillDate: toDateString(Number(attrs.drill_date)),
    holeCount: Number(attrs.number_of_holes) || 1,
  };
}

function getColumnRawValue(row, key) {
  return row[key];
}

function normalizeCityValue(value) {
  const text = String(value || "-");
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/ð/g, "d")
    .replace(/þ/g, "th")
    .replace(/æ/g, "ae")
    .replace(/ø/g, "o")
    .replace(/œ/g, "oe")
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/(?:\s+\d+)+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function getFilterValue(row, key) {
  const value = getColumnRawValue(row, key);
  if (key === "city") return normalizeCityValue(value || "-");
  if (columnConfig[key].type === "number") return String(value);
  return value || "-";
}

function getFilterLabel(key, rawValue) {
  if (key === "city") {
    return headerFilterState.city.labels.get(rawValue) || rawValue;
  }
  if (key === "depth" || key === "activeDepth") {
    return `${formatNumber(Number(rawValue), 1)} m`;
  }
  if (key === "waterAmount") {
    return `${formatNumber(Number(rawValue), 1)} l/s`;
  }
  if (key === "holeCount") {
    return formatNumber(Number(rawValue), 0);
  }
  return rawValue || "-";
}

function formatCellValue(key, row) {
  const value = row[key];
  if (key === "depth" || key === "activeDepth") return `${formatNumber(value, 1)} m`;
  if (key === "waterAmount") return `${formatNumber(value, 1)} l/s`;
  if (key === "drillDate") return value || "-";
  return String(value ?? "-");
}

function getRowKey(row) {
  return [
    row.address || "",
    row.city || "",
    row.lat ?? "",
    row.lon ?? "",
    row.depth ?? "",
    row.activeDepth ?? "",
    row.drillDate || "",
  ].join("|");
}

function sortValuesForMenu(key, values) {
  const type = columnConfig[key].type;
  if (key === "city") {
    return values
      .slice()
      .sort((a, b) =>
        (headerFilterState.city.labels.get(a) || a).localeCompare(
          headerFilterState.city.labels.get(b) || b,
          "fo"
        )
      );
  }
  if (type === "number") return values.slice().sort((a, b) => Number(a) - Number(b));
  if (type === "date") return values.slice().sort((a, b) => (Date.parse(a) || 0) - (Date.parse(b) || 0));
  return values.slice().sort((a, b) => a.localeCompare(b, "fo"));
}

function rebuildHeaderFilterState(rows) {
  Object.keys(headerFilterState).forEach((key) => {
    const state = headerFilterState[key];
    state.labels = new Map();

    if (key === "city") {
      const groupedLabels = new Map();
      rows.forEach((row) => {
        const rawLabel = row.city || "-";
        const normalizedKey = normalizeCityValue(rawLabel);
        if (!groupedLabels.has(normalizedKey)) {
          groupedLabels.set(normalizedKey, new Map());
        }
        const labelCounts = groupedLabels.get(normalizedKey);
        labelCounts.set(rawLabel, (labelCounts.get(rawLabel) || 0) + 1);
      });

      groupedLabels.forEach((labelCounts, normalizedKey) => {
        let bestLabel = "-";
        let bestCount = -1;
        let bestHasDigits = true;
        labelCounts.forEach((count, label) => {
          const hasDigits = /\d/.test(label);
          if (
            (bestHasDigits && !hasDigits) ||
            (bestHasDigits === hasDigits && count > bestCount) ||
            (bestHasDigits === hasDigits && count === bestCount && label.length < bestLabel.length)
          ) {
            bestCount = count;
            bestHasDigits = hasDigits;
            bestLabel = label;
          }
        });
        state.labels.set(normalizedKey, bestLabel);
      });
    }

    const values = Array.from(new Set(rows.map((row) => getFilterValue(row, key))));
    const sortedValues = sortValuesForMenu(key, values);
    state.values = sortedValues;
    state.selected = new Set(sortedValues);
  });
}

function sortRows(rows) {
  const { key, direction } = sortState;
  const type = columnConfig[key].type;
  const mult = direction === "asc" ? 1 : -1;

  return rows.slice().sort((a, b) => {
    const av = getColumnRawValue(a, key);
    const bv = getColumnRawValue(b, key);

    if (type === "number") return (Number(av) - Number(bv)) * mult;
    if (type === "date") return ((Date.parse(av) || 0) - (Date.parse(bv) || 0)) * mult;
    return String(av).localeCompare(String(bv), "fo") * mult;
  });
}

function renderMap(rows) {
  markerByRowKey.clear();
  map.eachLayer((layer) => {
    if (layer instanceof L.CircleMarker) map.removeLayer(layer);
  });

  const bounds = [];
  rows.forEach((row) => {
    const marker = L.circleMarker([row.lat, row.lon], {
      radius: 5,
      color: "#0a66c2",
      fillColor: "#0a66c2",
      fillOpacity: 0.85,
      weight: 1,
    });
    marker.bindPopup(
      [
        `<strong>${row.address}${row.city ? `, ${row.city}` : ""}</strong>`,
        `Dypd: ${formatNumber(row.depth, 1)} m`,
        `Aktiv dypd: ${formatNumber(row.activeDepth, 1)} m`,
        `Vatnmongd: ${formatNumber(row.waterAmount, 1)} l/s`,
      ].join("<br>")
    );
    marker.addTo(map);
    markerByRowKey.set(getRowKey(row), marker);
    bounds.push([row.lat, row.lon]);
  });

  if (bounds.length > 0) {
    map.fitBounds(bounds, { padding: [30, 30] });
  } else {
    map.setView(DEFAULT_CENTER, DEFAULT_ZOOM);
  }
}

function renderStats(rows) {
  if (rows.length === 0) {
    avgDepthEl.textContent = "-";
    maxDepthEl.textContent = "-";
    siteCountEl.textContent = "0";
    holeCountEl.textContent = "0";
    return;
  }

  const depths = rows.map((r) => r.depth);
  const totalDepth = depths.reduce((sum, value) => sum + value, 0);
  const maxDepth = Math.max(...depths, 0);
  const totalHoles = rows.reduce((sum, r) => sum + (r.holeCount || 1), 0);

  avgDepthEl.textContent = formatNumber(totalDepth / rows.length, 1);
  maxDepthEl.textContent = formatNumber(maxDepth, 1);
  siteCountEl.textContent = rows.length.toLocaleString("da-DK");
  holeCountEl.textContent = totalHoles.toLocaleString("da-DK");
}

function renderDepthChart(rows) {
  const canvas = document.getElementById("depthChart");
  const depths = rows.map((r) => r.depth).filter((value) => Number.isFinite(value));

  if (depthChart) {
    depthChart.destroy();
    depthChart = null;
  }
  if (depths.length === 0) return;

  const bins = 10;
  const maxChartDepth = 700;
  const minDepth = Math.min(...depths);
  const boundedMax = Math.min(Math.max(...depths), maxChartDepth);
  const span = Math.max(boundedMax - minDepth, 1);
  const step = span / bins;

  const counts = new Array(bins).fill(0);
  let overflowCount = 0;

  depths.forEach((depth) => {
    if (depth > maxChartDepth) {
      overflowCount += 1;
      return;
    }

    let idx = Math.floor((depth - minDepth) / step);
    if (idx >= bins) idx = bins - 1;
    if (idx < 0) idx = 0;
    counts[idx] += 1;
  });

  const labels = counts.map((_, i) => {
    const start = minDepth + i * step;
    const end = start + step;
    return `${start.toFixed(0)}-${end.toFixed(0)} m`;
  });

  if (overflowCount > 0) {
    counts.push(overflowCount);
    labels.push(`>${maxChartDepth} m`);
  }

  depthChart = new Chart(canvas, {
    type: "bar",
    data: {
      labels,
      datasets: [
        {
          label: "Tal av holum",
          data: counts,
          backgroundColor: "rgba(10, 102, 194, 0.75)",
          borderColor: "rgba(10, 102, 194, 1)",
          borderWidth: 1,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: true,
      scales: {
        y: {
          beginAtZero: true,
          ticks: { precision: 0 },
        },
      },
    },
  });
}

function updateTableInfo(visibleRows, totalRows) {
  tableInfo.textContent = `Vísir ${visibleRows.toLocaleString(
    "da-DK"
  )} av ${totalRows.toLocaleString("da-DK")} røðum.`;
}

function renderTable(rows) {
  const fragment = document.createDocumentFragment();
  rows.forEach((row) => {
    const tr = document.createElement("tr");
    tr.dataset.rowKey = getRowKey(row);
    ["address", "city", "depth", "activeDepth", "waterAmount", "drillDate", "holeCount"].forEach(
      (key) => {
        const td = document.createElement("td");
        td.textContent = formatCellValue(key, row);
        tr.appendChild(td);
      }
    );
    fragment.appendChild(tr);
  });
  tableBody.innerHTML = "";
  tableBody.appendChild(fragment);
}

function updateSortButtons() {
  sortButtons.forEach((btn) => {
    const key = btn.dataset.sortKey;
    btn.classList.remove("active");
    if (key === sortState.key) {
      btn.classList.add("active");
      btn.textContent = sortState.direction === "asc" ? "↑" : "↓";
    } else {
      btn.textContent = "↕";
    }
  });
}

function openHeaderMenuByKey(key) {
  if (!key) return;
  closeAllMenus();
  const header = document.querySelector(`#drillTable th[data-filter-key="${key}"]`);
  const trigger = header?.querySelector(".header-filter-trigger");
  const menu = document.querySelector(
    `#drillTable th[data-filter-key="${key}"] .header-filter-menu`
  );
  if (menu) {
    if (trigger) {
      const triggerRect = trigger.getBoundingClientRect();
      const desiredWidth = 250;
      const viewportPadding = 8;
      const minMenuHeight = 180;
      const spaceBelow = window.innerHeight - triggerRect.bottom - viewportPadding;
      const spaceAbove = triggerRect.top - viewportPadding;
      const left = Math.min(
        Math.max(viewportPadding, triggerRect.left),
        window.innerWidth - desiredWidth - viewportPadding
      );
      const openAbove = spaceBelow < minMenuHeight && spaceAbove > spaceBelow;
      const top = openAbove
        ? Math.max(viewportPadding, triggerRect.top - Math.max(minMenuHeight, Math.min(280, spaceAbove)))
        : triggerRect.bottom + 6;
      const maxHeight = Math.max(
        120,
        openAbove ? spaceAbove - 6 : spaceBelow - 6
      );
      menu.style.left = `${Math.round(left)}px`;
      menu.style.top = `${Math.round(top)}px`;
      menu.style.maxHeight = `${Math.round(maxHeight)}px`;
    }
    menu.classList.add("open");
  }
}

function closeAllMenus() {
  document
    .querySelectorAll(".header-filter-menu.open")
    .forEach((menu) => menu.classList.remove("open"));
}

function setAllCheckboxesInMenu(menu, checked) {
  menu
    .querySelectorAll("input[type='checkbox'][data-filter-key]")
    .forEach((checkbox) => {
      checkbox.checked = checked;
    });
}

function renderHeaderFilterMenus() {
  filterHeaders.forEach((header) => {
    const key = header.dataset.filterKey;
    const state = headerFilterState[key];
    const menu = header.querySelector(".header-filter-menu");
    if (!key || !state || !menu) return;

    menu.innerHTML = "";
    const actions = document.createElement("div");
    actions.className = "header-filter-actions";

    const allBtn = document.createElement("button");
    allBtn.type = "button";
    allBtn.dataset.filterAction = "all";
    allBtn.dataset.filterKey = key;
    allBtn.textContent = "Vel alt";

    const noneBtn = document.createElement("button");
    noneBtn.type = "button";
    noneBtn.dataset.filterAction = "none";
    noneBtn.dataset.filterKey = key;
    noneBtn.textContent = "Vel einki";

    actions.appendChild(allBtn);
    actions.appendChild(noneBtn);
    menu.appendChild(actions);

    const list = document.createElement("div");
    list.className = "header-filter-list";
    state.values.forEach((rawValue) => {
      const label = document.createElement("label");
      label.className = "header-filter-item";

      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.dataset.filterKey = key;
      checkbox.dataset.filterValue = rawValue;
      checkbox.checked = state.selected.has(rawValue);

      label.appendChild(checkbox);
      label.appendChild(document.createTextNode(getFilterLabel(key, rawValue)));
      list.appendChild(label);
    });
    menu.appendChild(list);
  });
}

function getFilteredRows() {
  return allRows.filter((row) =>
    Object.keys(headerFilterState).every((key) =>
      headerFilterState[key].selected.has(getFilterValue(row, key))
    )
  );
}

function applyViewState() {
  const filteredRows = getFilteredRows();
  const sortedRows = sortRows(filteredRows);
  tableRows = sortedRows;

  renderTable(tableRows);
  renderMap(tableRows);
  renderStats(tableRows);
  renderDepthChart(tableRows);
  updateTableInfo(tableRows.length, allRows.length);
}

function setDataRows(rows) {
  allRows = rows;
  rebuildHeaderFilterState(allRows);
  renderHeaderFilterMenus();
  updateSortButtons();
  applyViewState();
}

function registerHeaderInteractions() {
  filterHeaders.forEach((header) => {
    const filterTrigger = header.querySelector(".header-filter-trigger");
    const sortTrigger = header.querySelector(".header-sort-trigger");
    const menu = header.querySelector(".header-filter-menu");
    const key = header.dataset.filterKey;
    if (!filterTrigger || !sortTrigger || !menu || !key) return;

    filterTrigger.addEventListener("click", (event) => {
      event.stopPropagation();
      // Always open on click to avoid accidental toggle-close states.
      openHeaderMenuByKey(key);
    });

    // Allow opening from header area too (not only tiny text).
    header.addEventListener("click", (event) => {
      const insideMenu = event.target.closest(".header-filter-menu");
      const onSortButton = event.target.closest(".header-sort-trigger");
      const onFilterButton = event.target.closest(".header-filter-trigger");
      if (insideMenu || onSortButton || onFilterButton) return;
      event.stopPropagation();
      openHeaderMenuByKey(key);
    });

    sortTrigger.addEventListener("click", (event) => {
      event.stopPropagation();
      if (sortState.key === key) {
        sortState.direction = sortState.direction === "asc" ? "desc" : "asc";
      } else {
        sortState.key = key;
        sortState.direction = columnConfig[key].type === "string" ? "asc" : "desc";
      }
      updateSortButtons();
      applyViewState();
    });

    menu.addEventListener("click", (event) => {
      event.stopPropagation();
      const actionButton = event.target.closest("button[data-filter-action]");
      if (!actionButton) return;

      const action = actionButton.dataset.filterAction;
      const filterKey = actionButton.dataset.filterKey;
      if (!filterKey || !headerFilterState[filterKey]) return;

      if (action === "all") {
        headerFilterState[filterKey].selected = new Set(headerFilterState[filterKey].values);
        setAllCheckboxesInMenu(menu, true);
      } else if (action === "none") {
        headerFilterState[filterKey].selected = new Set();
        setAllCheckboxesInMenu(menu, false);
      }
      // Keep current menu open after bulk actions.
      menu.classList.add("open");
      applyViewState();
    });

    menu.addEventListener("change", (event) => {
      event.stopPropagation();
      const checkbox = event.target.closest("input[type='checkbox'][data-filter-key]");
      if (!checkbox) return;
      const filterKey = checkbox.dataset.filterKey;
      const value = checkbox.dataset.filterValue;
      if (!filterKey || value === undefined || !headerFilterState[filterKey]) return;

      if (checkbox.checked) {
        headerFilterState[filterKey].selected.add(value);
      } else {
        headerFilterState[filterKey].selected.delete(value);
      }
      applyViewState();
    });
  });

  document.addEventListener("click", () => {
    closeAllMenus();
  });

  window.addEventListener("resize", () => {
    const openMenu = document.querySelector(".header-filter-menu.open");
    if (!openMenu) return;
    const parentHeader = openMenu.closest("th[data-filter-key]");
    const key = parentHeader?.dataset.filterKey;
    if (!key) return;
    openHeaderMenuByKey(key);
  });

  window.addEventListener(
    "scroll",
    () => {
      if (document.querySelector(".header-filter-menu.open")) {
        closeAllMenus();
      }
    },
    { passive: true }
  );

  tableBody.addEventListener("click", (event) => {
    const rowEl = event.target.closest("tr[data-row-key]");
    if (!rowEl) return;
    const key = rowEl.dataset.rowKey;
    const marker = markerByRowKey.get(key);
    if (!marker) return;
    const latLng = marker.getLatLng();
    map.setView(latLng, Math.max(map.getZoom(), 12), { animate: true });
    marker.openPopup();
  });
}

async function loadData() {
  setStatus("loading", "Innlesur lokala datafílu...");
  try {
    const response = await fetch(LOCAL_DATA_URL, { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = await response.json();
    const features = Array.isArray(payload?.features) ? payload.features : [];
    const rows = features.map(normalizeFeature).filter(Boolean);
    if (rows.length === 0) throw new Error("Lokal datafíla hevði ongar gyldugar features");

    setDataRows(rows);
    setStatus(
      "ok",
      `Visir ${rows.length.toLocaleString("da-DK")} stadsetingar úr lokalari datafílu.`
    );
  } catch (error) {
    console.error(error);
    setDataRows([]);
    setStatus("error", "Lokal datafíla kundi ikki lesast.");
  }
}

registerHeaderInteractions();
loadData();

