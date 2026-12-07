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
  const map = { setView() { return this; }, on() {}, removeLayer() {} };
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
