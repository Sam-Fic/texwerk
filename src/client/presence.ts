/** Pure presence grouping shared by the editor chrome and unit tests. */

export interface PresenceUser {
  name: string;
  color: string;
  colorLight: string;
  agent?: boolean;
  device?: string;
}

export interface PresenceStateLike {
  user?: PresenceUser;
  file?: string | null;
}

export interface PresenceFileDot {
  key: string;
  name: string;
  color: string;
}

export interface PresenceGroup<S extends PresenceStateLike = PresenceStateLike> {
  key: string;
  isMe: boolean;
  user: PresenceUser;
  sessions: Array<{ id: number; state: S }>;
  agent: boolean;
  files: string;
  active: S | null;
}

/**
 * Group sessions by persistent device id (same browser profile in two tabs = one
 * person), never by name|color: colourFor(name) gives two people named "Sam" the
 * exact same colour, so name|color silently merged or hid distinct humans.
 * Peers without a device id fall back to their awareness clientId (kept separate
 * rather than guessed to be the same person).
 */
export function presencePersonKey(user: PresenceUser, clientId: number): string {
  const dev = typeof user.device === 'string' ? user.device.trim() : '';
  return dev ? `dev:${dev}` : `client:${clientId}`;
}

export function buildPresenceSummary<S extends PresenceStateLike>(
  states: Map<number, S>,
  selfClientId: number,
  lastUpdated: (id: number) => number,
): {
  groups: Array<PresenceGroup<S>>;
  byFile: Map<string, PresenceFileDot[]>;
  othersCount: number;
} {
  const selfDevice = typeof states.get(selfClientId)?.user?.device === 'string'
    ? states.get(selfClientId)!.user!.device!.trim() : '';
  const myKey = selfDevice ? `dev:${selfDevice}` : null;
  const people = new Map<string, { key: string; isMe: boolean; user: PresenceUser; sessions: Array<{ id: number; state: S }> }>();

  for (const [id, state] of states) {
    if (!state.user) continue;
    const key = presencePersonKey(state.user, id);
    const isMe = id === selfClientId || (myKey !== null && key === myKey);
    const existing = people.get(key);
    if (existing) existing.sessions.push({ id, state });
    else people.set(key, { key, isMe, user: state.user, sessions: [{ id, state }] });
  }

  const sorted = [...people.values()].sort((a, b) =>
    a.isMe ? -1 : b.isMe ? 1 : a.user.name.localeCompare(b.user.name));
  const byFile = new Map<string, PresenceFileDot[]>();
  const groups: Array<PresenceGroup<S>> = sorted.map((p) => {
    const activeSessions = p.sessions
      .filter((s) => s.id !== selfClientId && s.state.file)
      .sort((a, b) => lastUpdated(b.id) - lastUpdated(a.id));
    const files = [...new Set(p.sessions.map((s) => s.state.file).filter((f): f is string => Boolean(f)))].join(', ');
    if (!p.isMe) {
      for (const f of new Set(p.sessions.map((s) => s.state.file).filter((f): f is string => Boolean(f)))) {
        const list = byFile.get(f) ?? [];
        if (!list.some((d) => d.key === p.key)) list.push({ key: p.key, name: p.user.name, color: p.user.color });
        byFile.set(f, list);
      }
    }
    return {
      key: p.key,
      isMe: p.isMe,
      user: p.user,
      sessions: p.sessions,
      agent: Boolean(p.user.agent) || / · agent$/.test(p.user.name),
      files,
      active: activeSessions[0]?.state ?? null,
    };
  });
  return { groups, byFile, othersCount: groups.filter((g) => !g.isMe).length };
}
