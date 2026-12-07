'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');

function createApp(fetch, timeout = setTimeout) {
  const element = {
    addEventListener() {},
    appendChild() {},
  };
  const map = { setView() { return this; }, on() {} };
  const context = vm.createContext({
    document: {
      getElementById() { return element; },
      createElement() { return element; },
      querySelectorAll() { return []; },
    },
    L: {
      map() { return map; },
      tileLayer() { return { addTo() {} }; },
    },
    fetch,
    URL,
    AbortController,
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
