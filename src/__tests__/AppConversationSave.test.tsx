import { Children, isValidElement, useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import App, { ChatArea } from '../App';
import { ConversationSidebar } from '../ui/ConversationSidebar';
import * as history from '../ui/conversationSessions';

vi.mock('react', async (importOriginal) => ({
  ...await importOriginal<typeof import('react')>(),
  useCallback: (fn: unknown) => fn,
  useMemo: (fn: () => unknown) => fn(),
  useEffect: vi.fn(),
  useRef: vi.fn(),
  useState: vi.fn(),
}));
vi.mock('../i18n/context', () => ({
  useI18n: () => ({ t: (key: string) => key, setLanguage: vi.fn(), locale: 'en' }),
}));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// Render just the App state and save effect, without mounting provider webviews.
function conversationApp(initial: history.ConversationSession[], quota = Infinity) {
  vi.useFakeTimers();
  let stored = JSON.stringify(initial);
  const localStorage = {
    getItem: (key: string) => key === history.CONVERSATION_SESSIONS_STORAGE_KEY ? stored : null,
    setItem: (key: string, value: string) => {
      if (key !== history.CONVERSATION_SESSIONS_STORAGE_KEY) return;
      if (value.length > quota) throw new DOMException('full', 'QuotaExceededError');
      stored = value;
    },
  };
  vi.stubGlobal('window', {
    localStorage, innerWidth: 1280, setTimeout, clearTimeout,
    addEventListener: vi.fn(), removeEventListener: vi.fn(),
  });
  const states: unknown[] = [];
  const refs: { current: unknown }[] = [];
  let cleanup: ReturnType<Parameters<typeof useEffect>[0]>;
  return () => {
    cleanup?.();
    let index = 0;
    let refIndex = 0;
    vi.mocked(useState).mockImplementation((initial?: unknown) => {
      const i = index++;
      if (!(i in states)) states[i] = typeof initial === 'function' ? initial() : initial;
      return [states[i], (next: unknown) => {
        states[i] = typeof next === 'function' ? next(states[i]) : next;
      }];
    });
    vi.mocked(useRef).mockImplementation((initial) => refs[refIndex++] ?? (refs[refIndex - 1] = { current: initial }));
    vi.mocked(useEffect).mockClear();
    let sidebar!: ComponentProps<typeof ConversationSidebar>;
    let messages!: ComponentProps<typeof ChatArea>['messages'];
    function visit(node: ReactNode) {
      if (!isValidElement<{ children?: ReactNode }>(node)) return;
      if (node.type === ConversationSidebar) sidebar = node.props as typeof sidebar;
      if (node.type === ChatArea) messages = (node.props as ComponentProps<typeof ChatArea>).messages;
      Children.forEach(node.props.children, visit);
    }
    visit(App());
    const [save] = vi.mocked(useEffect).mock.calls.find(([, deps]) => deps?.includes(sidebar.sessions))!;
    cleanup = save();
    return {
      ...sidebar,
      answer: () => {
        states[states.indexOf(messages)] = [...messages, { id: 'reply', role: 'ai', content: 'final answer', final: true }];
      },
    };
  };
}

const question = { id: 'q', role: 'user' as const, content: 'question' };

it('keeps both conversations when opening the older one before the final answer is saved', () => {
  const a = history.createConversationSession({ id: 'a', now: 20, messages: [question] });
  const b = history.createConversationSession({ id: 'b', now: 10, messages: [question] });
  const quota = JSON.stringify([a, b]).length;
  const render = conversationApp([a, b], quota);
  const save = vi.spyOn(history, 'saveConversationSessionsWithQuotaRecovery');
  render().answer();
  const pending = render();
  vi.advanceTimersByTime(299);
  pending.onSelectSession(b);
  const opened = render();
  vi.advanceTimersByTime(300);
  const after = render();
  expect(after.activeSessionId).toBe(b.id);
  expect(after.sessions.map(({ id }) => id)).toEqual([a.id, b.id]);
  expect(after.sessions[0].messages.at(-1)?.content).toBe('final answer');
  expect(JSON.stringify([after.sessions[0]]).length).toBeLessThanOrEqual(quota);
  expect(opened.sessions).toEqual(after.sessions);
  expect(history.loadConversationSessions()).toEqual([a, b]);
  expect(save.mock.results[0].value).toMatchObject({ saved: false, evictedSessionIds: [], reason: 'quota' });
  const next = history.saveConversationSessionsWithQuotaRecovery(after.sessions, undefined, b.id);
  expect(next.sessions).toEqual(after.sessions);
  expect(history.loadConversationSessions()).toEqual([a, b]);
});

it.each([299, 301])('retains an answered future-dated chat when starting over after %i ms', (delay) => {
  const ordinary = Array.from({ length: history.MAX_CONVERSATION_SESSIONS - 1 }, (_, i) =>
    history.createConversationSession({ id: `chat-${i}`, now: i, messages: [question] }));
  const future = history.createConversationSession({ id: 'future', now: Date.now() + 86_400_000, messages: [question] });
  const render = conversationApp([...ordinary, future]);
  const initial = render();
  expect(initial.sessions.at(-1)).toEqual(future);
  initial.onSelectSession(future);
  render().answer();
  render();
  vi.advanceTimersByTime(delay);
  render().onNewConversation();
  const { sessions, activeSessionId } = render();
  expect(sessions).toHaveLength(history.MAX_CONVERSATION_SESSIONS + 1);
  const stored = history.loadConversationSessions();
  expect(stored).toHaveLength(history.MAX_CONVERSATION_SESSIONS);
  expect(stored).toEqual(sessions.filter(({ id }) => id !== activeSessionId));
  expect(sessions.find(({ id }) => id === activeSessionId)?.messages).toEqual([]);
  const answered = sessions.find(({ id }) => id === future.id);
  expect(answered?.messages.at(-1)?.content).toBe('final answer');
  expect(answered?.createdAt).toBe(answered?.updatedAt);
  expect(answered?.updatedAt).toBeLessThanOrEqual(Date.now());
  expect(history.loadConversationSessions()).toContainEqual(answered);
});
