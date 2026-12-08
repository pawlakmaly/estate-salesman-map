'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');

function createApp(fetch, timeout = setTimeout) {
  const elements = new Map();
  function getElement(id) {
    if (!elements.has(id)) {
      elements.set(id, {
        listeners: {},
        classList: { add() {}, remove() {} },
        addEventListener(event, handler) { this.listeners[event] = handler; },
        appendChild() {},
      });
    }
    return elements.get(id);
  }
  const map = {
    setView(center, zoom) { this.initialView = { center, zoom }; return this; },
    on() {},
    removeLayer() {},
    distance(a, b) {
      const radians = Math.PI / 180;
      const dLat = (b[0] - a[0]) * radians;
      const dLon = (b[1] - a[1]) * radians;
      const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * radians) *
        Math.cos(b[0] * radians) * Math.sin(dLon / 2) ** 2;
      return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
    },
  };
  const context = vm.createContext({
    document: {
      getElementById: getElement,
      createElement() { return { appendChild() {} }; },
      querySelectorAll() { return []; },
    },
    L: {
      map() { return map; },
      tileLayer() { return { addTo() {} }; },
    },
    fetch,
    URL,
    AbortController,
    DOMException,
    setTimeout: timeout,
    clearTimeout,
  });
  vm.runInContext(source, context);
  return context;
}

test('starts the map near Golden Gate in Berlin', () => {
  const app = createApp(async () => {});
  const initialView = vm.runInContext('initMap(); state.map.initialView', app);

  assert.deepEqual(Array.from(initialView.center), [52.515, 13.4185]);
  assert.equal(initialView.zoom, 16);
});

test('uses the primary server when it returns POIs', async () => {
  const calls = [];
  const app = createApp(async (url) => {
    calls.push(url);
    return { ok: true, json: async () => ({ elements: [{ id: 1 }] }) };
  });

  const result = await app.requestOverpass('query');
  assert.equal(result.elements[0].id, 1);
  assert.deepEqual(calls, ['https://overpass-api.de/api/interpreter']);
});

test('retries on HTTP errors and invalid responses', async () => {
  for (const response of [
    { ok: false, status: 502 },
    { ok: true, json: async () => ({ remark: 'runtime error', elements: [] }) },
  ]) {
    const calls = [];
    const app = createApp(async (url) => {
      calls.push(url);
      return calls.length === 1
        ? response
        : { ok: true, json: async () => ({ elements: [{ id: 2 }] }) };
    });

    const result = await app.requestOverpass('query');
    assert.equal(result.elements[0].id, 2);
    assert.deepEqual(calls, [
      'https://overpass-api.de/api/interpreter',
      'https://overpass.openstreetmap.fr/api/interpreter',
    ]);
  }
});

test('reports both failures, including timeouts', async () => {
  let calls = 0;
  const app = createApp((url, options) => {
    calls += 1;
    if (calls === 2) return Promise.resolve({ ok: false, status: 503 });
    return new Promise((resolve, reject) => {
      options.signal.addEventListener('abort', () => {
        const error = new Error('aborted');
        error.name = 'AbortError';
        reject(error);
      });
    });
  }, (callback) => setTimeout(callback, 0));

  await assert.rejects(app.requestOverpass('query'), /overpass-api\.de: request timed out; overpass\.openstreetmap\.fr: HTTP 503/);
});

test('three minutes is used as a 200 metre search radius', () => {
  const app = createApp(() => {});
  const select = app.document.getElementById('range-select');
  select.selectedOptions = [{ value: '3', dataset: { unit: 'minutes' } }];
  select.listeners.change();

  const query = vm.runInContext(
    "buildOverpassQuery([POI_TYPES.find(p => p.id === 'clinic')], 52, 13, state.range, 'circle')",
    app
  );
  assert.match(query, /node\["amenity"="clinic"\]\(around:200,52,13\)/);
  assert.match(query, /way\["amenity"="clinic"\]\(around:200,52,13\)/);
});

test('new fitness and healthcare selections produce searchable tags', () => {
  const app = createApp(() => {});
  const query = vm.runInContext(
    "buildOverpassQuery(POI_TYPES.filter(p => ['gym', 'doctors', 'dentist'].includes(p.id)), 52, 13, 500, 'circle')",
    app
  );
  assert.match(query, /\["leisure"="fitness_centre"\]/);
  assert.match(query, /\["amenity"="doctors"\]/);
  assert.match(query, /\["amenity"="dentist"\]/);
});

test('coworking search includes nodes and ways', () => {
  const app = createApp(() => {});
  const query = vm.runInContext(
    "buildOverpassQuery([POI_TYPES.find(p => p.id === 'coworking')], 52, 13, 500, 'circle')",
    app
  );
  assert.match(query, /node\["office"="coworking"\]\(around:500,52,13\)/);
  assert.match(query, /way\["office"="coworking"\]\(around:500,52,13\)/);
});

test('office building search includes relation results with a centre', async () => {
  let query = '';
  const app = createApp(async (url, options) => {
    query = decodeURIComponent(options.body);
    return { ok: true, json: async () => ({ elements: [{
      type: 'relation',
      id: 20455629,
      center: { lat: 52.5162, lon: 13.4155 },
      tags: { building: 'office', name: 'Schicklerhaus' },
    }] }) };
  });
  app.document.querySelectorAll = () => [{ value: 'office_building' }];
  app.recorded = [];
  vm.runInContext(`
    state.center = [52.5159611, 13.4169199];
    addMarker = (lat, lon, poi, tags) => recorded.push({ lat, lon, id: poi.id, name: tags.name });
    buildLegend = () => {};
  `, app);

  await app.fetchPOIs();
  assert.match(query, /relation\["building"="office"\]\(around:1000,52\.5159611,13\.4169199\)/);
  assert.equal(app.recorded.length, 1);
  assert.equal(app.recorded[0].name, 'Schicklerhaus');
  assert.equal(app.recorded[0].id, 'office_building');
  assert.equal(app.recorded[0].lat, 52.5162);
  assert.equal(app.document.getElementById('status-msg').textContent, 'Found 1 POI.');
});

test('local cafés respect category, area shape and walking range', async () => {
  for (const [selected, shape, range, expected] of [
    ['cafe', 'circle', 333, 2],
    ['cafe', 'circle', 200, 0],
    ['cafe', 'square', 333, 2],
    ['cafe', 'square', 200, 0],
    ['restaurant', 'circle', 333, 0],
  ]) {
    const app = createApp(async () => ({ ok: true, json: async () => ({ elements: [] }) }));
    app.document.querySelectorAll = () => [{ value: selected }];
    app.recorded = [];
    vm.runInContext(`
      state.center = [52.5159611, 13.4169199];
      state.shape = '${shape}';
      state.range = ${range};
      addMarker = (lat, lon, poi, tags, options) => recorded.push({ name: tags.name, options });
      buildLegend = () => {};
    `, app);
    await app.fetchPOIs();
    assert.equal(app.recorded.length, expected, `${selected}, ${shape}, ${range}`);
    if (expected) {
      assert.equal(app.recorded[0].options.approximate, true);
      assert.notEqual(app.recorded[0].options.offset, app.recorded[1].options.offset);
      assert.equal(app.document.getElementById('status-msg').textContent, 'Found 2 POIs.');
    }
  }

  for (const [shape, expected] of [['circle', 0], ['square', 2]]) {
    const app = createApp(async () => ({ ok: true, json: async () => ({ elements: [] }) }));
    app.document.querySelectorAll = () => [{ value: 'cafe' }];
    app.recorded = [];
    vm.runInContext(`
      state.center = [52.51668, 13.41437];
      state.shape = '${shape}';
      state.range = 200;
      addMarker = (lat, lon, poi, tags) => recorded.push(tags.name);
      buildLegend = () => {};
    `, app);
    await app.fetchPOIs();
    assert.equal(app.recorded.length, expected, `corner of ${shape}`);
  }
});

test('a nearby matching OSM café replaces the local exception', async () => {
  const app = createApp(async () => ({ ok: true, json: async () => ({ elements: [{
    lat: 52.5180284, lon: 13.4165818, tags: { amenity: 'cafe', name: 'Cafe Grandaire' },
  }] }) }));
  app.document.querySelectorAll = () => [{ value: 'cafe' }];
  app.recorded = [];
  vm.runInContext(`
    state.center = [52.5159611, 13.4169199];
    addMarker = (lat, lon, poi, tags, options) => recorded.push({ name: tags.name, options });
    buildLegend = () => {};
  `, app);
  await app.fetchPOIs();

  assert.equal(app.recorded.length, 2);
  assert.equal(app.recorded[0].name, 'Cafe Grandaire');
  assert.equal(app.recorded[0].options, undefined);
  assert.equal(app.recorded[1].name, 'Nafora Café');
});

test('a distant OSM café with the same name does not hide a local exception', async () => {
  const app = createApp(async () => ({ ok: true, json: async () => ({ elements: [{
    lat: 52.5164, lon: 13.4165818, tags: { amenity: 'cafe', name: 'Café Grandaire' },
  }] }) }));
  app.document.querySelectorAll = () => [{ value: 'cafe' }];
  app.recorded = [];
  vm.runInContext(`
    state.center = [52.5159611, 13.4169199];
    addMarker = (lat, lon, poi, tags) => recorded.push(tags.name);
    buildLegend = () => {};
  `, app);
  await app.fetchPOIs();
  assert.equal(app.recorded.length, 3);
});

test('changing settings prevents an older search from restoring stale markers', async () => {
  for (const oldResponseFirst of [true, false]) {
    const pending = [];
    const app = createApp((url, options) => new Promise((resolve) => {
      pending.push({ resolve, signal: options.signal });
    }));
    let selected = 'restaurant';
    app.document.querySelectorAll = () => [{ value: selected }];
    vm.runInContext(`
      state.center = [52, 13];
      addMarker = (lat, lon, poi) => state.markers.push(poi.id);
      buildLegend = () => {};
    `, app);

    const oldSearch = app.fetchPOIs();
    selected = 'coworking';
    app.document.getElementById('poi-list').listeners.change();
    assert.equal(pending[0].signal.aborted, true);
    const newSearch = app.fetchPOIs();
    const response = (tags) => ({ ok: true, json: async () => ({
      elements: [{ lat: 52, lon: 13, tags }],
    }) });

    if (oldResponseFirst) {
      pending[0].resolve(response({ amenity: 'restaurant' }));
      await oldSearch;
      assert.equal(app.document.getElementById('find-btn').disabled, true);
    }
    pending[1].resolve(response({ office: 'coworking' }));
    await newSearch;
    if (!oldResponseFirst) {
      pending[0].resolve(response({ amenity: 'restaurant' }));
      await oldSearch;
    }

    assert.equal(vm.runInContext('state.markers.join(",")', app), 'coworking');
    assert.equal(app.document.getElementById('status-msg').textContent, 'Found 1 POI.');
    assert.equal(app.document.getElementById('find-btn').disabled, false);
  }
});

test('changing range clears previous markers', () => {
  const app = createApp(() => {});
  const removed = [];
  vm.runInContext('state.center = [52, 13]; state.markers = ["old"]; drawArea = () => {};', app);
  vm.runInContext('state.map', app).removeLayer = (marker) => removed.push(marker);
  const select = app.document.getElementById('range-select');
  select.selectedOptions = [{ value: '3', dataset: { unit: 'minutes' } }];
  select.listeners.change();

  assert.deepEqual(removed, ['old']);
  assert.equal(vm.runInContext('state.markers.length', app), 0);
});

test('cancelling an Overpass search does not retry another server', async () => {
  let calls = 0;
  const app = createApp((url, options) => {
    calls += 1;
    return new Promise((resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    });
  });
  const controller = new AbortController();
  const request = app.requestOverpass('query', controller.signal);
  controller.abort();

  await assert.rejects(request, { name: 'AbortError' });
  assert.equal(calls, 1);
});
