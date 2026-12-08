/* global L */
'use strict';

// ── POI type catalogue ────────────────────────────────────────────────────────
// Each entry maps to an Overpass tag (key=value).
// Colors are chosen to be visually distinct.
const POI_TYPES = [
  { id: 'restaurant',   label: 'Restaurants',      key: 'amenity',  val: 'restaurant',     color: '#e74c3c', defaultOn: true  },
  { id: 'school',       label: 'Schools',           key: 'amenity',  val: 'school',         color: '#3498db', defaultOn: true  },
  { id: 'atm',          label: 'ATMs',              key: 'amenity',  val: 'atm',            color: '#2ecc71', defaultOn: true  },
  { id: 'cafe',         label: 'Cafés',             key: 'amenity',  val: 'cafe',           color: '#e67e22', defaultOn: false },
  { id: 'hospital',     label: 'Hospitals',         key: 'amenity',  val: 'hospital',       color: '#9b59b6', defaultOn: false },
  { id: 'clinic',       label: 'Medical Clinics',   key: 'amenity',  val: 'clinic',         color: '#d63060', defaultOn: false },
  { id: 'doctors',      label: 'Doctors',           key: 'amenity',  val: 'doctors',        color: '#b83280', defaultOn: false },
  { id: 'dentist',      label: 'Dentists',          key: 'amenity',  val: 'dentist',        color: '#8854d0', defaultOn: false },
  { id: 'pharmacy',     label: 'Pharmacies',        key: 'amenity',  val: 'pharmacy',       color: '#1abc9c', defaultOn: false },
  { id: 'supermarket',  label: 'Supermarkets',      key: 'shop',     val: 'supermarket',    color: '#f39c12', defaultOn: false },
  { id: 'convenience',  label: 'Convenience Stores', key: 'shop',    val: 'convenience',    color: '#d68910', defaultOn: false },
  { id: 'bakery',       label: 'Bakeries',          key: 'shop',     val: 'bakery',         color: '#a65e2e', defaultOn: false, singular: 'Bakery' },
  { id: 'park',         label: 'Parks',             key: 'leisure',  val: 'park',           color: '#27ae60', defaultOn: false },
  { id: 'playground',   label: 'Playgrounds',       key: 'leisure',  val: 'playground',     color: '#6ab04c', defaultOn: false },
  { id: 'hotel',        label: 'Hotels',            key: 'tourism',  val: 'hotel',          color: '#c0392b', defaultOn: false },
  { id: 'coworking',    label: 'Coworking Spaces',  key: 'office',   val: 'coworking',      color: '#a44ac2', defaultOn: false },
  { id: 'office_building', label: 'Office Buildings', key: 'building', val: 'office',        color: '#455a64', defaultOn: false, includeRelations: true },
  { id: 'bank',         label: 'Banks',             key: 'amenity',  val: 'bank',           color: '#2980b9', defaultOn: false },
  { id: 'bus_stop',     label: 'Bus Stops',         key: 'highway',  val: 'bus_stop',       color: '#8e44ad', defaultOn: false },
  { id: 'tram_stop',    label: 'Tram Stops',        key: 'railway',  val: 'tram_stop',      color: '#5f27cd', defaultOn: false },
  { id: 'station',      label: 'Train Stations',    key: 'railway',  val: 'station',        color: '#34495e', defaultOn: false },
  { id: 'fuel',         label: 'Petrol Stations',   key: 'amenity',  val: 'fuel',           color: '#d35400', defaultOn: false },
  { id: 'gym',          label: 'Fitness Centres',   key: 'leisure',  val: 'fitness_centre', color: '#16a085', defaultOn: false },
  { id: 'sports_centre', label: 'Sports Centres',   key: 'leisure',  val: 'sports_centre',  color: '#0984e3', defaultOn: false },
  { id: 'swimming_pool', label: 'Swimming Pools',   key: 'leisure',  val: 'swimming_pool',  color: '#00a8cc', defaultOn: false },
  { id: 'post_office',  label: 'Post Offices',      key: 'amenity',  val: 'post_office',    color: '#7f8c8d', defaultOn: false },
  { id: 'kindergarten', label: 'Kindergartens',     key: 'amenity',  val: 'kindergarten',   color: '#fd79a8', defaultOn: false },
  { id: 'library',      label: 'Libraries',         key: 'amenity',  val: 'library',        color: '#6c5ce7', defaultOn: false },
];

const WALKING_SPEED_METERS_PER_MINUTE = 4000 / 60;
const LOCAL_CAFES = [
  { name: 'Café Grandaire', lat: 52.5180284, lon: 13.4165818, offset: -12 },
  { name: 'Nafora Café',    lat: 52.5180284, lon: 13.4165818, offset:  12 },
];
const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.openstreetmap.fr/api/interpreter',
];
const OVERPASS_REQUEST_TIMEOUT_MS = 35000;

// ── Application state ─────────────────────────────────────────────────────────
const state = {
  map:        null,
  center:     null,   // [lat, lon]
  range:      1000,   // metres
  shape:      'circle',
  markers:    [],
  areaLayer:  null,
  centerPin:  null,
  poiCounts:  {},
  activeSearch: null,
};

// ── DOM refs ──────────────────────────────────────────────────────────────────
const locationInput = document.getElementById('location-input');
const searchBtn     = document.getElementById('search-btn');
const rangeSelect   = document.getElementById('range-select');
const findBtn       = document.getElementById('find-btn');
const statusMsg     = document.getElementById('status-msg');
const legendDiv     = document.getElementById('legend');
const poiListDiv    = document.getElementById('poi-list');

// ── Initialise Leaflet map ────────────────────────────────────────────────────
function initMap() {
  state.map = L.map('map').setView([52.515, 13.4185], 16); // Golden Gate, Berlin

  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    maxZoom: 19,
  }).addTo(state.map);

  // Allow clicking map to pick a location
  state.map.on('click', (e) => {
    const { lat, lng } = e.latlng;
    setCenter(lat, lng);
    showStatus(`Location set to ${lat.toFixed(5)}, ${lng.toFixed(5)}`, 'success');
  });
}

// ── Build POI checkbox list ───────────────────────────────────────────────────
function buildPoiList() {
  poiListDiv.innerHTML = '';
  POI_TYPES.forEach((poi) => {
    const label = document.createElement('label');
    label.className = 'poi-checkbox-label';
    label.innerHTML = `
      <input type="checkbox" value="${poi.id}" ${poi.defaultOn ? 'checked' : ''} />
      <span class="poi-color-dot" style="background:${poi.color}"></span>
      <span>${poi.label}</span>
    `;
    poiListDiv.appendChild(label);
  });
}

// ── Geocode an address with Nominatim ─────────────────────────────────────────
async function searchLocation() {
  const query = locationInput.value.trim();
  if (!query) { showStatus('Please enter a location.', 'error'); return; }

  showStatus('Searching…', 'loading');
  searchBtn.disabled = true;

  try {
    const url =
      `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}` +
      `&format=json&limit=1&accept-language=en`;
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();

    if (!data.length) {
      showStatus('Location not found – try a different search.', 'error');
      return;
    }

    const { lat, lon, display_name } = data[0];
    // Show a shortened version in the input
    locationInput.value = display_name;
    setCenter(parseFloat(lat), parseFloat(lon));
    showStatus(`📍 ${display_name.split(',').slice(0, 2).join(',')}`, 'success');
  } catch (err) {
    showStatus('Geocoding error: ' + err.message, 'error');
  } finally {
    searchBtn.disabled = false;
  }
}

// ── Set map centre and refresh overlay ───────────────────────────────────────
function setCenter(lat, lon) {
  invalidatePoiResults();
  state.center = [lat, lon];
  state.map.setView([lat, lon], 15);
  findBtn.disabled = false;
  drawCenterPin(lat, lon);
  drawArea();
}

// ── Small red pin at the chosen centre ───────────────────────────────────────
function drawCenterPin(lat, lon) {
  if (state.centerPin) {
    state.map.removeLayer(state.centerPin);
  }
  const icon = L.divIcon({
    className: '',
    html: '<div class="center-pin"></div>',
    iconSize:   [14, 14],
    iconAnchor: [7, 7],
  });
  state.centerPin = L.marker([lat, lon], { icon, zIndexOffset: 2000 })
    .bindTooltip('Search centre', { direction: 'top', offset: [0, -10] })
    .addTo(state.map);
}

// ── Draw circle or square overlay ────────────────────────────────────────────
function drawArea() {
  if (state.areaLayer) {
    state.map.removeLayer(state.areaLayer);
    state.areaLayer = null;
  }
  if (!state.center) return;

  const [lat, lon] = state.center;
  const r = state.range;
  const style = {
    color:       '#3498db',
    weight:      2,
    fillColor:   '#3498db',
    fillOpacity: 0.07,
    dashArray:   '6 4',
  };

  if (state.shape === 'circle') {
    state.areaLayer = L.circle([lat, lon], { radius: r, ...style }).addTo(state.map);
  } else {
    const bounds = computeSquareBounds(lat, lon, r);
    state.areaLayer = L.rectangle(bounds, style).addTo(state.map);
    state.map.fitBounds(bounds, { padding: [40, 40] });
  }
}

// Return [[sw_lat, sw_lon], [ne_lat, ne_lon]] for a square with half-side r
function computeSquareBounds(lat, lon, r) {
  const latDelta = r / 111320;
  const lonDelta = r / (111320 * Math.cos((lat * Math.PI) / 180));
  return [
    [lat - latDelta, lon - lonDelta],
    [lat + latDelta, lon + lonDelta],
  ];
}

function normalizePoiName(name) {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
}

function isInSearchArea(lat, lon, center, range, shape) {
  if (shape === 'circle') return state.map.distance(center, [lat, lon]) <= range;
  const [[south, west], [north, east]] = computeSquareBounds(center[0], center[1], range);
  return lat >= south && lat <= north && lon >= west && lon <= east;
}

// ── Build Overpass QL query ───────────────────────────────────────────────────
function buildOverpassQuery(selectedPois, lat, lon, range, shape) {
  let filter;
  if (shape === 'circle') {
    filter = `(around:${range},${lat},${lon})`;
  } else {
    const [[sLat, wLon], [nLat, eLon]] = computeSquareBounds(lat, lon, range);
    // Overpass bounding box format: (south, west, north, east)
    filter = `(${sLat},${wLon},${nLat},${eLon})`;
  }

  const statements = selectedPois
    .map(
      (poi) =>
        `node["${poi.key}"="${poi.val}"]${filter};\n` +
        `  way["${poi.key}"="${poi.val}"]${filter};` +
        (poi.includeRelations ? `\n  relation["${poi.key}"="${poi.val}"]${filter};` : '')
    )
    .join('\n  ');

  return `[out:json][timeout:30];\n(\n  ${statements}\n);\nout center;`;
}

async function requestOverpass(query, signal) {
  const errors = [];
  for (const [index, endpoint] of OVERPASS_ENDPOINTS.entries()) {
    if (signal?.aborted) throw new DOMException('Search cancelled', 'AbortError');
    if (index > 0) showStatus('Overpass server unavailable; trying another server…', 'loading');
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(() => controller.abort(), OVERPASS_REQUEST_TIMEOUT_MS);
    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'data=' + encodeURIComponent(query),
        signal: controller.signal,
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      if (!Array.isArray(data.elements) || data.remark) {
        throw new Error(data.remark || 'Invalid response');
      }
      return data;
    } catch (err) {
      if (signal?.aborted) throw err;
      errors.push(`${new URL(endpoint).hostname}: ${err.name === 'AbortError' ? 'request timed out' : err.message}`);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
  }
  throw new Error(`Overpass servers unavailable (${errors.join('; ')}). Please try again later.`);
}

// ── Fetch POIs from Overpass API ──────────────────────────────────────────────
async function fetchPOIs() {
  const checkedIds = [...document.querySelectorAll('#poi-list input:checked')].map(
    (cb) => cb.value
  );
  const selectedPois = POI_TYPES.filter((p) => checkedIds.includes(p.id));

  if (!selectedPois.length) {
    showStatus('Please select at least one POI type.', 'error');
    return;
  }
  if (!state.center) {
    showStatus('Please set a location first.', 'error');
    return;
  }

  showStatus('Fetching POI data…', 'loading');
  findBtn.disabled = true;
  state.activeSearch?.abort();
  const search = new AbortController();
  state.activeSearch = search;
  clearMarkers();

  const [lat, lon] = state.center;
  const query = buildOverpassQuery(selectedPois, lat, lon, state.range, state.shape);

  try {
    const data = await requestOverpass(query, search.signal);
    if (state.activeSearch !== search) return;

    // Reset counts
    state.poiCounts = {};
    selectedPois.forEach((p) => { state.poiCounts[p.id] = 0; });

    data.elements.forEach((el) => {
      const elLat = el.lat ?? el.center?.lat;
      const elLon = el.lon ?? el.center?.lon;
      if (elLat == null || elLon == null) return;

      // Match element to the first POI type whose tag it satisfies
      const matched = selectedPois.find(
        (poi) => el.tags?.[poi.key] === poi.val
      );
      if (!matched) return;

      addMarker(elLat, elLon, matched, el.tags);
      state.poiCounts[matched.id] += 1;
    });

    const cafe = selectedPois.find((poi) => poi.id === 'cafe');
    if (cafe) {
      LOCAL_CAFES.forEach((local) => {
        if (!isInSearchArea(local.lat, local.lon, [lat, lon], state.range, state.shape)) return;
        const alreadyMapped = data.elements.some((el) => {
          const elLat = el.lat ?? el.center?.lat;
          const elLon = el.lon ?? el.center?.lon;
          return el.tags?.amenity === 'cafe' && typeof el.tags.name === 'string' &&
            normalizePoiName(el.tags.name) === normalizePoiName(local.name) &&
            elLat != null && elLon != null &&
            state.map.distance([elLat, elLon], [local.lat, local.lon]) <= 100;
        });
        if (alreadyMapped) return;
        addMarker(local.lat, local.lon, cafe, {
          name: local.name,
          'addr:street': 'Voltairestraße',
          'addr:housenumber': '11',
        }, { approximate: true, offset: local.offset });
        state.poiCounts[cafe.id] += 1;
      });
    }

    const total = Object.values(state.poiCounts).reduce((a, b) => a + b, 0);
    showStatus(`Found ${total} POI${total !== 1 ? 's' : ''}.`, 'success');
    buildLegend(selectedPois);
  } catch (err) {
    if (state.activeSearch === search) showStatus('Error: ' + err.message, 'error');
  } finally {
    if (state.activeSearch === search) {
      state.activeSearch = null;
      findBtn.disabled = !state.center;
    }
  }
}

// ── Markers ───────────────────────────────────────────────────────────────────
function createPoiIcon(color, offset = 0) {
  return L.divIcon({
    className: '',
    html: `<div class="poi-marker" style="background:${color}"></div>`,
    iconSize:    [16, 16],
    iconAnchor:  [8 - offset, 8],
    popupAnchor: [offset, -10],
  });
}

function addMarker(lat, lon, poi, tags, options = {}) {
  const name    = tags?.name || poi.singular || poi.label.replace(/s$/, '');
  const address = [tags?.['addr:street'], tags?.['addr:housenumber']]
    .filter(Boolean)
    .join(' ');

  const popup = `
    <strong>${escapeHtml(name)}</strong>
    <br/><em style="color:#7f8c8d">${poi.label}</em>
    ${address ? `<br/><small>${escapeHtml(address)}</small>` : ''}
    ${options.approximate ? '<br/><small>Approximate location (building)</small>' : ''}
  `.trim();

  const marker = L.marker([lat, lon], { icon: createPoiIcon(poi.color, options.offset) })
    .bindPopup(popup)
    .addTo(state.map);
  state.markers.push(marker);
}

function clearMarkers() {
  state.markers.forEach((m) => state.map.removeLayer(m));
  state.markers = [];
  legendDiv.classList.add('hidden');
}

function invalidatePoiResults() {
  const hadResults = state.markers.length > 0 || state.activeSearch !== null;
  state.activeSearch?.abort();
  state.activeSearch = null;
  clearMarkers();
  findBtn.disabled = !state.center;
  if (hadResults) showStatus('Search settings changed. Click Find POIs to update.', '');
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ── Legend ────────────────────────────────────────────────────────────────────
function buildLegend(selectedPois) {
  const activePois = selectedPois.filter((p) => state.poiCounts[p.id] > 0);
  if (!activePois.length) {
    legendDiv.classList.add('hidden');
    return;
  }

  legendDiv.innerHTML = '<h3>Legend</h3>';
  activePois.forEach((poi) => {
    const item = document.createElement('div');
    item.className = 'legend-item';
    item.innerHTML = `
      <span class="legend-dot" style="background:${poi.color}"></span>
      <span>${poi.label}</span>
      <span class="legend-count">${state.poiCounts[poi.id]}</span>
    `;
    legendDiv.appendChild(item);
  });

  legendDiv.classList.remove('hidden');
}

// ── Status helper ─────────────────────────────────────────────────────────────
function showStatus(msg, type) {
  statusMsg.textContent = msg;
  statusMsg.className   = `status-msg ${type || ''}`;
}

// ── Event listeners ───────────────────────────────────────────────────────────
searchBtn.addEventListener('click', searchLocation);
locationInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') searchLocation();
});
findBtn.addEventListener('click', fetchPOIs);

rangeSelect.addEventListener('change', () => {
  invalidatePoiResults();
  const selectedOption = rangeSelect.selectedOptions[0];
  const value = Number(selectedOption.value);
  state.range = selectedOption.dataset.unit === 'minutes'
    ? Math.round(value * WALKING_SPEED_METERS_PER_MINUTE)
    : value;
  drawArea();
});

document.querySelectorAll('input[name="shape"]').forEach((radio) => {
  radio.addEventListener('change', () => {
    invalidatePoiResults();
    state.shape = radio.value;
    drawArea();
  });
});

poiListDiv.addEventListener('change', invalidatePoiResults);

// ── Boot ──────────────────────────────────────────────────────────────────────
buildPoiList();
initMap();
