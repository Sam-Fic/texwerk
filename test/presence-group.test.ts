import assert from 'node:assert/strict';
import test from 'node:test';
import { colorFor } from '../src/shared/files.ts';
import { buildPresenceSummary } from '../src/client/presence.ts';

interface FakeState {
  user?: { name: string; color: string; colorLight: string; device?: string };
  file?: string | null;
  mark: string;
}

test('two collaborators with the same name (hence identical color) never merge into one or into me', () => {
  const c = colorFor('Sam');
  assert.equal(c, colorFor('Sam'));
  const states = new Map<number, FakeState>([
    [10, { user: { name: 'Sam', color: c, colorLight: c + '33', device: 'dev-self' }, file: 'self.tex', mark: 'me' }],
    [11, { user: { name: 'Sam', color: c, colorLight: c + '33', device: 'dev-a' }, file: 'a.tex', mark: 'a' }],
    [12, { user: { name: 'Sam', color: c, colorLight: c + '33', device: 'dev-b' }, file: 'b.tex', mark: 'b' }],
  ]);
  const summary = buildPresenceSummary(states, 10, (id) => id * 100);
  assert.equal(summary.othersCount, 2);
  assert.equal(summary.groups.filter((g) => !g.isMe).length, 2);
  assert.equal(summary.groups[0].isMe, true, 'self sorts first');
  assert.deepEqual(summary.byFile.get('a.tex')?.map((d) => d.name), ['Sam']);
  assert.deepEqual(summary.byFile.get('b.tex')?.map((d) => d.name), ['Sam']);

  // Mobile menu filters !p.isMe; previously key === myKey made this list empty.
  const mobileOthers = summary.groups.filter((g) => !g.isMe);
  assert.deepEqual(mobileOthers.map((g) => g.active?.file).sort(), ['a.tex', 'b.tex']);
});

test('same browser device with two tabs stays one person, while legacy peers without device stay separate', () => {
  const c = colorFor('Alex');
  const states = new Map<number, FakeState>([
    [11, { user: { name: 'Alex', color: c, colorLight: c + '33', device: 'dev-tabbed' }, file: 'a.tex', mark: 'old-tab' }],
    [12, { user: { name: 'Alex', color: c, colorLight: c + '33', device: 'dev-tabbed' }, file: 'b.tex', mark: 'fresh-tab' }],
    // Two bridge agents (no device field) sharing name|color must not collapse into one.
    [21, { user: { name: 'Bot · agent', color: '#123456', colorLight: '#12345633' }, file: 'x.tex', mark: 'bot1' }],
    [22, { user: { name: 'Bot · agent', color: '#123456', colorLight: '#12345633' }, file: 'y.tex', mark: 'bot2' }],
  ]);
  const summary = buildPresenceSummary(states, 999, (id) => (id === 12 ? 500 : id * 10));
  assert.equal(summary.groups.length, 3);
  const alex = summary.groups.find((g) => g.key === 'dev:dev-tabbed')!;
  assert.equal(alex.sessions.length, 2);
  assert.equal(alex.active?.mark, 'fresh-tab');
  assert.equal(summary.byFile.get('a.tex')?.length, 1);
  const bots = summary.groups.filter((g) => g.agent);
  assert.equal(bots.length, 2);
  assert.deepEqual(bots.map((g) => g.key).sort(), ['client:21', 'client:22']);
});
