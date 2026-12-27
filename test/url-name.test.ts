import assert from 'node:assert/strict';
import test from 'node:test';
import { consumeUrlName, deviceId, storedName, storeName, withName } from '../src/client/ui.ts';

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

/**
 * Simulate two ports on the same phone (same host, different origin ports):
 * each origin gets its own empty localStorage, while host-only cookies are shared.
 */
function withTwoPortOrigins(host: string, portA: number, portB: number, run: (port: number) => void): void {
  const localByPort = new Map<number, Map<string, string>>([[portA, new Map()], [portB, new Map()]]);
  const cookieJar = new Map<string, string>(); // host-only cookie jar (ignores port)
  let currentHref = `http://${host}:${portA}/?project=paper`;
  const localObj = {
    getItem: (k: string) => {
      const port = Number(new URL(currentHref).port);
      return localByPort.get(port)!.get(k) ?? null;
    },
    setItem: (k: string, v: string) => {
      const port = Number(new URL(currentHref).port);
      localByPort.get(port)!.set(k, String(v));
    },
    removeItem: (k: string) => {
      const port = Number(new URL(currentHref).port);
      localByPort.get(port)!.delete(k);
    },
  };
  const docObj = {
    get cookie(): string {
      return [...cookieJar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
    },
    set cookie(raw: string) {
      const first = raw.split(';')[0]!;
      const eq = first.indexOf('=');
      if (eq < 0) return;
      cookieJar.set(first.slice(0, eq).trim(), first.slice(eq + 1).trim());
    },
  };
  const g = globalThis as Record<string, unknown>;
  const saved = { location: g.location, localStorage: g.localStorage, document: g.document };
  Object.defineProperty(g, 'location', { configurable: true, get: () => new URL(currentHref) });
  Object.defineProperty(g, 'localStorage', { configurable: true, get: () => localObj });
  Object.defineProperty(g, 'document', { configurable: true, get: () => docObj });
  try {
    currentHref = `http://${host}:${portA}/?project=paper`;
    run(portA);
    currentHref = `http://${host}:${portB}/?project=paper`;
    run(portB);
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete g[k];
      else Object.defineProperty(g, k, { configurable: true, value: v, writable: true });
    }
  }
}

test('typed name survives NeoSetzer share restarting on a different port (same host)', () => {
  const visited: Array<{ port: number; storedBeforeBoot: string; nameParam: string }> = [];
  withTwoPortOrigins('192.168.31.50', 41823, 40917, (port) => {
    const remembered = storedName();
    visited.push({
      port,
      storedBeforeBoot: remembered,
      nameParam: new URL('http://x' + withName('/ws?project=paper')).searchParams.get('name') ?? '',
    });
    if (port === 41823 && !remembered) storeName('手机协作者 Sam');
  });
  assert.deepEqual(visited, [
    { port: 41823, storedBeforeBoot: '', nameParam: '' },
    { port: 40917, storedBeforeBoot: '手机协作者 Sam', nameParam: '手机协作者 Sam' },
  ]);
});

test('localStorage choice still wins over stale cookie and rewrites cleanly', () => {
  withTwoPortOrigins('192.168.31.50', 41823, 41824, (port) => {
    if (port === 41823) {
      storeName('Old Name');
      localStorage.setItem('texwerk-name', 'New Local');
      assert.equal(storedName(), 'New Local');
    } else {
      // Port B has only the cookie mirror ('Old Name'); new explicit store updates both.
      assert.equal(storedName(), 'Old Name');
      storeName('Renamed Device');
      assert.equal(storedName(), 'Renamed Device');
      assert.equal(localStorage.getItem('texwerk-name'), 'Renamed Device');
    }
  });
});

test('deviceId is generated once and shared across ports via host-only cookie', () => {
  let first = '';
  withTwoPortOrigins('192.168.31.50', 41823, 40917, (port) => {
    const id = deviceId();
    assert.match(id, /^[A-Za-z0-9_-]{8,80}$/);
    assert.equal(deviceId(), id, 'repeated calls return stable id');
    if (port === 41823) {
      first = id;
      assert.equal(localStorage.getItem('texwerk-device-id'), id);
    } else {
      assert.equal(id, first, 'port B adopts cookie deviceId into empty localStorage');
      assert.equal(localStorage.getItem('texwerk-device-id'), id);
    }
  });
});
