import assert from 'node:assert/strict';
import test from 'node:test';
import { consumeUrlName, storedName } from '../src/client/ui.ts';

function withBrowser(initialUrl: string, stored: string | null, run: () => void): string {
  const store = new Map<string, string>();
  if (stored !== null) store.set('texwerk-name', stored);
  const u = new URL(initialUrl);
  let current = u.href;
  const locationObj = {
    get href() { return current; },
    set href(v: string) { current = v; },
  };
  const localStorageObj = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => { store.set(k, String(v)); },
    removeItem: (k: string) => { store.delete(k); },
  };
  const historyObj = {
    replaceState: (_state: unknown, _title: string, next?: string | URL | null) => {
      if (next !== undefined && next !== null) current = new URL(String(next), current).href;
    },
  };
  const g = globalThis as Record<string, unknown>;
  const saved = { location: g.location, localStorage: g.localStorage, history: g.history };
  g.location = locationObj;
  g.localStorage = localStorageObj;
  g.history = historyObj;
  try {
    run();
    return current;
  } finally {
    g.location = saved.location;
    g.localStorage = saved.localStorage;
    g.history = saved.history;
  }
}

test('?name= is adopted when browser has no stored name and stripped from URL', () => {
  const url = 'http://192.168.31.107:1234/?project=paper&name=%E5%BC%A0%E4%B8%89%20Sam&file=a.tex';
  let finalUrl = '';
  withBrowser(url, null, () => {
    finalUrl = (function () {
      consumeUrlName();
      return location.href;
    })();
    assert.equal(storedName(), '张三 Sam');
  });
  const parsed = new URL(finalUrl);
  assert.equal(parsed.searchParams.get('project'), 'paper');
  assert.equal(parsed.searchParams.get('file'), 'a.tex');
  assert.equal(parsed.searchParams.get('name'), null);
});

test('existing stored name is never overwritten by URL parameter', () => {
  withBrowser('http://h:1/?project=paper&name=Alice', 'Bob', () => {
    consumeUrlName();
    assert.equal(storedName(), 'Bob');
  });
});

test('blank or overlong names are handled safely', () => {
  withBrowser('http://h:1/?project=paper&name=%20%20', null, () => {
    consumeUrlName();
    assert.equal(storedName(), '');
  });
  withBrowser(`http://h:1/?name=${'x'.repeat(120)}`, null, () => {
    consumeUrlName();
    assert.equal(storedName().length, 60);
  });
});

test('URL without name parameter is untouched', () => {
  const original = 'http://h:1/?project=paper';
  withBrowser(original, null, () => {
    consumeUrlName();
    assert.equal(location.href, original);
  });
});
