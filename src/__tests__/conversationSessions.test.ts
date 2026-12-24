import { describe, expect, it } from 'vitest';
import {
  CONVERSATION_SESSIONS_STORAGE_KEY,
  DEFAULT_CONVERSATION_SESSION_TITLE,
  MAX_CONVERSATION_SESSIONS,
  MAX_CONVERSATION_SESSION_TITLE_LENGTH,
  beginNewConversationSession,
  createConversationSession,
  loadConversationSessions,
  normalizeConversationSession,
  normalizeConversationSessions,
  removeConversationSession,
  saveConversationSessions,
  saveConversationSessionsWithQuotaRecovery,
  sessionContentChanged,
  titleFromFirstUserMessage,
  upsertConversationSession,
  type ConversationSession,
  type ConversationSessionStorage,
} from '../ui/conversationSessions';

function session(id: string, updatedAt: number, overrides: Partial<ConversationSession> = {}): ConversationSession {
  return {
    id,
    title: `Session ${id}`,
    createdAt: updatedAt,
    updatedAt,
    mode: 'free',
    messages: [],
    ...overrides,
  };
}

function memoryStorage(initial: string | null = null): ConversationSessionStorage & { value: string | null } {
  return {
    value: initial,
    getItem(key) {
      expect(key).toBe(CONVERSATION_SESSIONS_STORAGE_KEY);
      return this.value;
    },
    setItem(key, value) {
      expect(key).toBe(CONVERSATION_SESSIONS_STORAGE_KEY);
      this.value = value;
    },
  };
}

describe('conversation sessions', () => {
  it('creates a deterministic session and derives a short title from the first user message', () => {
    const firstUserContent = `  ${'A'.repeat(MAX_CONVERSATION_SESSION_TITLE_LENGTH)}\nmore words  `;
    const created = createConversationSession({
      id: ' session-1 ',
      mode: 'consult',
      now: 123,
      messages: [
        { id: 'ai-1', role: 'ai', content: 'AI preface', provider: 'claude' },
        { id: 'user-1', role: 'user', content: firstUserContent, authorLabel: ' You ' },
        { id: 'user-2', role: 'user', content: 'Do not use this title' },
      ],
    });

    expect(created).toMatchObject({
      id: 'session-1',
      mode: 'consult',
      createdAt: 123,
      updatedAt: 123,
    });
    expect(created.title).toHaveLength(MAX_CONVERSATION_SESSION_TITLE_LENGTH);
    expect(created.title.endsWith('…')).toBe(true);
    expect(created.messages[1]).toMatchObject({ authorLabel: 'You' });
  });

  it('uses a normalized first user message title and falls back for missing content', () => {
    expect(titleFromFirstUserMessage([{ role: 'user', content: '  Explain\n  this\tcode  ' }])).toBe(
      'Explain this code',
    );
    expect(titleFromFirstUserMessage([{ role: 'ai', content: 'Only AI' }])).toBe(
      DEFAULT_CONVERSATION_SESSION_TITLE,
    );
  });

  it('normalizes untrusted sessions and message metadata defensively', () => {
    expect(
      normalizeConversationSession({
        id: ' saved ',
        title: DEFAULT_CONVERSATION_SESSION_TITLE,
        createdAt: 20,
        updatedAt: 10,
        mode: 'unknown',
        messages: [
          {
            id: ' user ',
            role: 'user',
            content: 'Recovered title',
            provider: ' custom-provider ',
            authorLabel: ' Person ',
            modeRole: ' Reviewer ',
            final: false,
            truncated: true,
            ignored: 'field',
          },
          { id: 'bad-role', role: 'system', content: 'drop me' },
          { id: 'bad-content', role: 'ai', content: 12 },
          null,
        ],
      }),
    ).toEqual({
      id: 'saved',
      title: 'Recovered title',
      createdAt: 20,
      updatedAt: 20,
      mode: 'free',
      messages: [
        {
          id: 'user',
          role: 'user',
          content: 'Recovered title',
          provider: 'custom-provider',
          authorLabel: 'Person',
          modeRole: 'Reviewer',
          final: false,
          truncated: true,
        },
      ],
    });
    expect(normalizeConversationSession({ id: ' ' })).toBeUndefined();
    expect(normalizeConversationSessions({ sessions: [] })).toEqual([]);
  });

  it('reuses and fully resets an already-empty conversation instead of creating a duplicate', () => {
    const existing = session('blank', 10, {
      title: 'Old blank draft',
      mode: 'free',
      presetId: 'brainstorm',
      messages: [],
    });

    const result = beginNewConversationSession({
      sessions: [existing],
      activeSessionId: existing.id,
      messages: [],
      mode: 'free',
      presetId: 'brainstorm',
      now: 20,
    });

    expect(result.sessions).toHaveLength(1);
    expect(result.active).toEqual({
      id: 'blank',
      title: DEFAULT_CONVERSATION_SESSION_TITLE,
      createdAt: 10,
      updatedAt: 20,
      mode: 'free',
      messages: [],
    });
  });

  it('archives a non-empty conversation and creates one fresh active session', () => {
    const existing = session('current', 10);
    const messages = [{ id: 'question', role: 'user' as const, content: 'How should this be fixed?' }];

    const result = beginNewConversationSession({
      sessions: [existing],
      activeSessionId: existing.id,
      messages,
      mode: 'consult',
      now: 20,
    });

    expect(result.sessions).toHaveLength(2);
    expect(result.active).toMatchObject({ mode: 'free', messages: [] });
    expect(result.active.id).not.toBe(existing.id);
    expect(result.sessions.find((entry) => entry.id === existing.id)).toMatchObject({
      title: 'How should this be fixed?',
      updatedAt: 20,
      mode: 'consult',
      messages,
    });
  });

  it('keeps new conversations and their answers when a full history is ahead of the clock', () => {
    const messages = [{ id: 'user', role: 'user' as const, content: 'question' }];
    const now = Date.now();
    const future = Array.from({ length: MAX_CONVERSATION_SESSIONS }, (_, index) =>
      session(`future-${index}`, now + 31_536_000_000 + index, { messages }));
    const { active, sessions } = beginNewConversationSession({
      sessions: future, activeSessionId: future[29].id, messages, mode: 'free', now,
    });
    expect(sessions).toHaveLength(MAX_CONVERSATION_SESSIONS + 1);
    expect(sessions).toContainEqual(active);
    const answered = [...messages, { id: 'reply', role: 'ai' as const, content: 'final answer', final: true }];
    const next = upsertConversationSession(sessions, { ...active, messages: answered });
    const storage = memoryStorage();
    const saved = saveConversationSessionsWithQuotaRecovery(next, storage, active.id);
    expect(saved.saved).toBe(true);
    const current = saved.sessions.find(({ id }) => id === active.id)!;
    expect(sessionContentChanged(current, answered, 'free')).toBe(false);
    const loaded = loadConversationSessions(storage);
    expect(loaded[0]).toEqual(current);
    const second = beginNewConversationSession({ sessions: loaded, activeSessionId: active.id, messages: answered, mode: 'free' });
    expect(second.sessions).toContainEqual(second.active);
    expect(second.sessions).toContainEqual(current);
  });

  it('persists the brainstorm preset only when it is backed by free mode', () => {
    expect(
      normalizeConversationSession({
        id: 'brainstorm',
        mode: 'free',
        presetId: 'brainstorm',
        messages: [],
      }),
    ).toMatchObject({ mode: 'free', presetId: 'brainstorm' });
    expect(
      normalizeConversationSession({
        id: 'invalid-preset',
        mode: 'debate',
        presetId: 'brainstorm',
        messages: [],
      }),
    ).not.toHaveProperty('presetId');
  });

  it('upserts immutably, replaces matching ids, sorts by recency, and caps at 30', () => {
    const original = [session('same', 1, { title: DEFAULT_CONVERSATION_SESSION_TITLE })];
    const replacement = session('same', 40, {
      title: DEFAULT_CONVERSATION_SESSION_TITLE,
      messages: [{ id: 'question', role: 'user', content: 'Generated after the first update' }],
    });
    const replaced = upsertConversationSession(original, replacement);

    expect(replaced).toHaveLength(1);
    expect(replaced[0]).toMatchObject({ id: 'same', title: 'Generated after the first update', updatedAt: 40 });
    expect(original[0].title).toBe(DEFAULT_CONVERSATION_SESSION_TITLE);

    const many = Array.from({ length: MAX_CONVERSATION_SESSIONS + 5 }, (_, index) => session(`s-${index}`, index));
    const normalized = normalizeConversationSessions([
      ...many,
      session('s-34', 2),
      session('s-34', 50, { title: 'newest duplicate' }),
    ]);

    expect(normalized).toHaveLength(MAX_CONVERSATION_SESSIONS);
    expect(normalized[0]).toMatchObject({ id: 's-34', title: 'newest duplicate', updatedAt: 50 });
    expect(normalized.at(-1)?.id).toBe('s-5');
  });

  it('keeps all 30 saved conversations until a new draft has a message', () => {
    const messages = [{ id: 'q', role: 'user' as const, content: 'saved' }];
    const full = Array.from({ length: MAX_CONVERSATION_SESSIONS }, (_, i) => session(String(i), 30 - i, { messages }));
    const active = session('blank', 50);
    const storage = memoryStorage();
    const saved = saveConversationSessionsWithQuotaRecovery(upsertConversationSession(full, active), storage, active.id);
    expect(saved.sessions).toContainEqual(active);
    expect(loadConversationSessions(storage)).toEqual(full);
    const next = upsertConversationSession(saved.sessions, { ...active, messages });
    expect(next).toHaveLength(30);
    expect(next[0].id).toBe(active.id);
    expect(next).not.toContainEqual(full.at(-1));
    expect(normalizeConversationSessions([active, ...full])).toEqual(full);
  });

  it('does not evict messages to save a mode change alone', () => {
    const messages = [{ id: 'q', role: 'user' as const, content: 'saved' }];
    const original = [session('active', 20, { messages }), session('older', 10, { messages })];
    const storage = memoryStorage(JSON.stringify(original));
    const quota = storage.value!.length;
    const limited = { ...storage, setItem(key: string, value: string) {
      if (value.length > quota) throw new DOMException('full', 'QuotaExceededError');
      storage.setItem(key, value);
    } };
    const next = [{ ...original[0], mode: 'roundtable' as const }, original[1]];
    expect(saveConversationSessionsWithQuotaRecovery(next, limited, 'active')).toMatchObject({
      saved: false, sessions: next, evictedSessionIds: [], reason: 'quota',
    });
    expect(loadConversationSessions(storage)).toEqual(original);
  });

  it('pins the active session at the count limit even when it sorts last', () => {
    const full = Array.from({ length: MAX_CONVERSATION_SESSIONS }, (_, i) => session(`other-${i}`, i + 1));
    const active = session('active', 0);
    expect(upsertConversationSession(full, active)).toContainEqual(active);
    const storage = memoryStorage();
    const saved = saveConversationSessionsWithQuotaRecovery([...full, active], storage, active.id);
    expect(saved.sessions).toContainEqual(active);
    expect(loadConversationSessions(storage)).toEqual(saved.sessions);
    expect(saved.sessions).toHaveLength(MAX_CONVERSATION_SESSIONS);
  });

  it('treats re-opening a conversation as unchanged so its sidebar date stays put', () => {
    const messages = [{ id: 'user-1', role: 'user' as const, content: 'Hello', authorLabel: 'Person', final: true }];
    const existing = session('s-1', 10, { mode: 'free', messages });

    expect(sessionContentChanged(existing, [...messages], 'free')).toBe(false);
    expect(sessionContentChanged(existing, [...messages, { id: 'ai-1', role: 'ai', content: 'Reply' }], 'free')).toBe(true);
    expect(sessionContentChanged(existing, [...messages], 'debate')).toBe(true);
    expect(sessionContentChanged(existing, [...messages], 'free', 'brainstorm')).toBe(true);
    expect(sessionContentChanged({ ...existing, presetId: 'brainstorm' }, [...messages], 'free', 'brainstorm')).toBe(false);
    expect(sessionContentChanged(existing, [{ ...messages[0], authorLabel: 'Someone else' }], 'free')).toBe(true);
  });

  it('removes only the named session and leaves the others intact', () => {
    const original = [session('keep', 20), session('drop', 10)];
    const remaining = removeConversationSession(original, 'drop');

    expect(remaining.map((entry) => entry.id)).toEqual(['keep']);
    expect(original).toHaveLength(2);
    expect(removeConversationSession(original, 'missing').map((entry) => entry.id)).toEqual(['keep', 'drop']);
  });

  it('round-trips through injected storage and only persists the newest 30 sessions', () => {
    const storage = memoryStorage();
    const sessions = Array.from({ length: MAX_CONVERSATION_SESSIONS + 2 }, (_, index) => session(`s-${index}`, index));

    expect(saveConversationSessions(sessions, storage)).toBe(true);
    expect(loadConversationSessions(storage)).toEqual(normalizeConversationSessions(sessions));
    expect(JSON.parse(storage.value ?? '[]')).toHaveLength(MAX_CONVERSATION_SESSIONS);
  });

  it('saves a full final answer beyond the old per-session cap, with or without a prior partial', () => {
    const partial = { id: 'reply', role: 'ai' as const, content: 'x'.repeat(2 * 1024 * 1024 - 500), final: false };
    const prior = session('active', 10, { messages: [partial] });
    const complete = session('active', 20, {
      messages: [{ ...partial, content: partial.content + 'y'.repeat(600), final: true }],
    });
    for (const initial of [JSON.stringify([prior]), null]) {
      const storage = memoryStorage(initial);
      expect(saveConversationSessionsWithQuotaRecovery([complete], storage).saved).toBe(true);
      expect(loadConversationSessions(storage)).toEqual([complete]);
    }
  });

  it('evicts oldest first only after a full write hits quota and pins the active id', () => {
    const storage = memoryStorage();
    const messages = [{ id: 'q', role: 'user' as const, content: 'question' }];
    const sessions = [session('newest', 30, { messages }), session('middle', 20, { messages }), session('oldest', 10, { messages })];
    const twoSessionLength = JSON.stringify(normalizeConversationSessions(sessions.slice(0, 2))).length;
    const quotaStorage: ConversationSessionStorage = {
      getItem: (key) => storage.getItem(key),
      setItem: (key, value) => {
        if (value.length > twoSessionLength) throw new DOMException('Storage quota exceeded', 'QuotaExceededError');
        storage.setItem(key, value);
      },
    };

    expect(saveConversationSessions(sessions.slice(1), quotaStorage)).toBe(true);
    expect(saveConversationSessionsWithQuotaRecovery(sessions, quotaStorage)).toEqual({
      saved: true,
      sessions: sessions.slice(0, 2),
      evictedSessionIds: ['oldest'],
      reason: 'quota',
    });
    expect(loadConversationSessions(storage)).toEqual(sessions.slice(0, 2));
    expect(saveConversationSessionsWithQuotaRecovery(sessions, quotaStorage, 'oldest')).toEqual({
      saved: true,
      sessions: [sessions[0], sessions[2]],
      evictedSessionIds: ['middle'],
      reason: 'quota',
    });
    expect(loadConversationSessions(storage)).toEqual([sessions[0], sessions[2]]);
  });

  it('preserves the last good history and the full in-memory answer when even the active session cannot fit', () => {
    const original = [session('active', 20), session('older', 10)];
    const storage = memoryStorage(JSON.stringify(original));
    const next = [session('active', 30, { messages: [{ id: 'reply', role: 'ai', content: 'x'.repeat(1024) }] }), original[1]];
    const limited = {
      getItem: () => storage.value,
      setItem: (key: string, value: string) => {
        if (value.length > 512) throw new DOMException('full', 'QuotaExceededError');
        storage.setItem(key, value);
      },
    };
    expect(saveConversationSessionsWithQuotaRecovery(next, limited)).toEqual({
      saved: false, sessions: next, evictedSessionIds: [], reason: 'quota',
    });
    expect(loadConversationSessions(storage)).toEqual(original);
  });

  it.each([true, false])('keeps the only stored chat when an empty new chat cannot fit (grew: %s)', (grew) => {
    const reply = { id: 'reply', role: 'ai' as const, content: 'partial' };
    const prior = session('a', 10, { messages: [reply] });
    const current = grew ? session('a', 20, { messages: [{ ...reply, content: 'x'.repeat(512) }] }) : prior;
    const empty = session('new', 30);
    const storage = memoryStorage(JSON.stringify([prior]));
    const quota = storage.value!.length + 1;
    const writes: string[][] = [];
    const limited = {
      getItem: () => storage.value,
      setItem: (key: string, value: string) => {
        writes.push((JSON.parse(value) as ConversationSession[]).map(({ id }) => id));
        if (value.length > quota) throw new DOMException('full', 'QuotaExceededError');
        storage.setItem(key, value);
      },
    };
    const result = saveConversationSessionsWithQuotaRecovery([empty, current], limited, empty.id);
    expect(loadConversationSessions(storage)).toEqual([prior]);
    expect(result).toEqual({
      saved: !grew, sessions: [empty, current], evictedSessionIds: [], ...(grew ? { reason: 'quota' } : {}),
    });
    expect(writes).toEqual([['new', 'a'], ['a']]);
  });

  it('omits all placeholders on quota, including an empty prior copy during recovery', () => {
    const active = session('active', 30, { messages: [{ id: 'q', role: 'user', content: 'keep' }] });
    const prior = session('older', 10);
    const updated = { ...prior, messages: [{ id: 'r', role: 'ai' as const, content: 'x'.repeat(512) }] };
    const sessions = [active, session('blank', 20), updated, session('empty', 5)];
    const storage = memoryStorage(JSON.stringify([active, prior]));
    const quota = storage.value!.length;
    const limited = {
      getItem: () => storage.value,
      setItem: (key: string, value: string) => {
        if (value.length > quota) throw new DOMException('full', 'QuotaExceededError');
        storage.setItem(key, value);
      },
    };
    expect(saveConversationSessionsWithQuotaRecovery(sessions, limited, active.id)).toEqual({
      saved: false, sessions, evictedSessionIds: [], reason: 'quota',
    });
    expect(loadConversationSessions(storage)).toEqual([active]);
  });

  it('preserves other sessions and the last good copy after starting over with an oversized chat', () => {
    const messagesBefore = [{ id: 'a', role: 'ai' as const, content: 'partial' }];
    const original = [session('active', 20, { messages: messagesBefore }), session('older', 10, { messages: messagesBefore })];
    const storage = memoryStorage(JSON.stringify(original));
    const messages = [{ id: 'a', role: 'ai' as const, content: 'x'.repeat(2 * 1024 * 1024) }];
    const { sessions, active } = beginNewConversationSession({
      sessions: original, activeSessionId: 'active', messages, mode: 'free', now: 30,
    });
    const limited = {
      getItem: () => storage.value,
      setItem: (key: string, value: string) => {
        if (value.length > 512) throw new DOMException('full', 'QuotaExceededError');
        storage.setItem(key, value);
      },
    };
    const result = saveConversationSessionsWithQuotaRecovery(sessions, limited, active.id);
    expect(result.saved).toBe(false);
    expect(result.sessions).toEqual(sessions);
    expect(result.evictedSessionIds).toEqual([]);
    expect(loadConversationSessions(storage)).toEqual(original);
  });

  it('keeps a large legacy record loadable and saves other conversations alongside it', () => {
    const legacy = session('legacy', 20, {
      messages: [{ id: 'a', role: 'ai', content: 'x'.repeat(2 * 1024 * 1024) }],
    });
    const storage = memoryStorage(JSON.stringify([legacy]));
    const next = [session('new', 30), ...loadConversationSessions(storage)];
    expect(saveConversationSessionsWithQuotaRecovery(next, storage).saved).toBe(true);
    expect(loadConversationSessions(storage)).toEqual(next);
  });

  it('backs up the newest unreadable value before saving and supports later saves after a restart', () => {
    const key = CONVERSATION_SESSIONS_STORAGE_KEY;
    const backup = key + ':corrupt';
    const data = new Map<string, string>();
    const writes: string[] = [];
    const storage = {
      getItem: (name: string) => data.get(name) ?? null,
      setItem: (name: string, value: string) => {
        writes.push(name);
        data.set(name, value);
      },
    };
    const first = session('first', 10, { messages: [{ id: 'user', role: 'user', content: 'saved' }] });
    const fragment = '[{"messages":[{"content":"recoverable answer"}';
    for (const raw of ['{broken', '{"unexpected":"data"}', '  "not an array"  ', fragment]) {
      data.set(key, raw);
      writes.length = 0;
      expect(loadConversationSessions(storage)).toEqual([]);
      expect(saveConversationSessions([first], storage)).toBe(true);
      expect(writes).toEqual([backup, key]);
      expect(data.get(backup)).toBe(raw);
      const next = [session('next', 20), ...loadConversationSessions(storage)];
      expect(saveConversationSessions(next, storage)).toBe(true);
      expect(loadConversationSessions(storage)).toEqual([session('next', 20), first]);
      expect(writes).toEqual([backup, key, key]);
      expect(data.size).toBe(2);
    }
    for (const placeholder of ['', '  \n', 'null', 'false', 'true', '42', '""', '"  "', ' { } ']) {
      data.set(key, placeholder);
      writes.length = 0;
      expect(saveConversationSessions([first], storage)).toBe(true);
      expect(writes).toEqual([key]);
      expect(data.get(backup)).toBe(fragment);
      expect(loadConversationSessions(storage)).toEqual([first]);
    }
    data.set(key, 'null');
    expect(saveConversationSessions([first], {
      getItem: storage.getItem,
      setItem: (name, value) => {
        if (name === key) throw new Error('write failed');
        storage.setItem(name, value);
      },
    })).toBe(false);
    expect(data.get(backup)).toBe(fragment);
  });

  it.each(['quota', 'permission'])('saves fresh messages when backing up damaged history fails (%s)', (failure) => {
    const storage = memoryStorage('[{"content":"' + 'x'.repeat(700));
    const attempts: string[] = [];
    const limited = {
      getItem: (key: string) => storage.getItem(key),
      setItem: (key: string, value: string) => {
        attempts.push(key);
        const backup = key !== CONVERSATION_SESSIONS_STORAGE_KEY;
        if (backup && failure === 'permission') throw new Error('backup denied');
        if (value.length + (backup ? storage.value!.length : 0) > 1000) throw new DOMException('full', 'QuotaExceededError');
        storage.setItem(key, value);
      },
    };
    const fresh = session('fresh', 10, { messages: [{ id: 'q', role: 'user', content: 'save me' }] });
    expect(saveConversationSessionsWithQuotaRecovery([fresh], limited)).toEqual({
      saved: true, sessions: [fresh], evictedSessionIds: [],
    });
    expect(attempts).toEqual([CONVERSATION_SESSIONS_STORAGE_KEY + ':corrupt', CONVERSATION_SESSIONS_STORAGE_KEY]);
    expect(loadConversationSessions(storage)).toEqual([fresh]);
  });

  it.each(['quota', 'permission'])('keeps damaged history that cannot be backed up until there are messages to save (%s)', (failure) => {
    const damaged = '[{"content":"' + 'x'.repeat(700);
    const storage = memoryStorage(damaged);
    const attempts: string[] = [];
    const limited = {
      getItem: (key: string) => storage.getItem(key),
      setItem: (key: string, value: string) => {
        attempts.push(key);
        const backup = key !== CONVERSATION_SESSIONS_STORAGE_KEY;
        if (backup && failure === 'permission') throw new Error('backup denied');
        if (value.length + (backup ? storage.value!.length : 0) > 1000) throw new DOMException('full', 'QuotaExceededError');
        storage.setItem(key, value);
      },
    };
    // A new or mode-changed chat without messages is not worth the only copy of the damaged value.
    const blank = [session('blank', 20), session('older-blank', 10)];
    expect(saveConversationSessionsWithQuotaRecovery(blank, limited)).toEqual({
      saved: false, sessions: blank, evictedSessionIds: [], reason: failure === 'quota' ? 'quota' : 'write-error',
    });
    expect(attempts).toEqual([CONVERSATION_SESSIONS_STORAGE_KEY + ':corrupt']);
    expect(storage.value).toBe(damaged);
  });

  it('reports the live write error when both the backup and the save fail', () => {
    const storage = {
      getItem: () => '{broken',
      setItem: (key: string) => {
        if (key !== CONVERSATION_SESSIONS_STORAGE_KEY) throw new DOMException('full', 'QuotaExceededError');
        throw new Error('write denied');
      },
    };
    const fresh = session('fresh', 10, { messages: [{ id: 'q', role: 'user', content: 'save me' }] });
    expect(saveConversationSessionsWithQuotaRecovery([fresh], storage)).toMatchObject({
      saved: false, reason: 'write-error', evictedSessionIds: [],
    });
  });

  it('does not evict history for non-quota storage failures', () => {
    let attempts = 0;
    const storage: ConversationSessionStorage = {
      getItem: () => null,
      setItem: () => {
        attempts += 1;
        throw new Error('storage permission denied');
      },
    };
    const sessions = [session('newest', 20), session('oldest', 10)];

    expect(saveConversationSessionsWithQuotaRecovery(sessions, storage)).toEqual({
      saved: false,
      sessions: normalizeConversationSessions(sessions),
      evictedSessionIds: [],
      reason: 'write-error',
    });
    expect(attempts).toBe(1);
  });

  it('does not crash on broken JSON or storage failures', () => {
    expect(loadConversationSessions(memoryStorage('{not json'))).toEqual([]);

    const throwingRead: ConversationSessionStorage = {
      getItem: () => {
        throw new Error('storage denied');
      },
      setItem: () => undefined,
    };
    const throwingWrite: ConversationSessionStorage = {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota exceeded');
      },
    };

    expect(loadConversationSessions(throwingRead)).toEqual([]);
    expect(saveConversationSessions([], throwingWrite)).toBe(false);
  });
});
