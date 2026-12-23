import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import App, { ChatArea } from '../../App';
import { t } from '../../i18n/t';
import { I18nProvider } from '../../i18n/context';
import { buildConversationReplayContext } from '../../ui/conversationContinuity';
import * as sessions from '../../ui/conversationSessions';

type Messages = sessions.ConversationSessionMessage[];

// Capture the actual Stop callback and defer its transcript update until refs have been cleared.
const pane = vi.hoisted(() => ({
  stop: () => {},
  maps: [] as Map<string, unknown>[],
  update: (messages: Messages) => messages,
}));
vi.mock('../../ui/InputBar', () => ({
  InputBar: ({ onCancel }: { onCancel: () => void }) => { pane.stop = onCancel; return null; },
}));
vi.mock('react', async (importOriginal) => {
  const react = await importOriginal<typeof import('react')>();
  return {
    ...react,
    useRef(initial: unknown) {
      if (initial instanceof Map) pane.maps.push(initial);
      return react.useRef(initial);
    },
    useState(initial: unknown) {
      const state = react.useState(initial);
      if (Array.isArray(state[0]) && state[0][0]?.id === 'partial') {
        return [state[0], (update: typeof pane.update) => { pane.update = update; }];
      }
      return state;
    },
  };
});

afterEach(() => {
  pane.maps.length = 0;
  pane.update = (messages) => messages;
  vi.restoreAllMocks();
});

it.each(['en', 'zh-TW', 'ja', 'de'] as const)('excludes interrupted %s role replies from restored prompt context', (locale) => {
  for (const key of ['stepTimeout.title', 'processTrace.skipped', 'chat.cancelled'] as const) {
    const label = t(key, locale);
    const session = sessions.createConversationSession({ messages: [
      { id: 'free', role: 'ai', provider: 'claude', modeRole: label, content: 'unfinished', final: true },
      { id: 'role', role: 'ai', provider: 'grok', modeRole: `Reviewer · ${label}`, content: 'partial', final: true },
      { id: 'peer', role: 'ai', provider: 'gemini', content: label, final: true },
    ] });
    expect(buildConversationReplayContext(session.messages)).toBe(`Gemini:\n${label}`);
  }
});

it('Stop finalizes only the interrupted reply and keeps it out of replay after history restoration', () => {
  const session = sessions.createConversationSession({ messages: [
    { id: 'partial', role: 'ai', provider: 'claude', modeRole: 'Reviewer', content: 'partial text', final: false },
    { id: 'peer', role: 'ai', provider: 'grok', content: 'complete text', final: true },
  ] });
  vi.spyOn(sessions, 'loadConversationSessions').mockReturnValue([session]);
  renderToStaticMarkup(createElement(I18nProvider, { language: 'en', children: createElement(App) }));
  // Seed the response ref without relying on hook ordering.
  for (const map of pane.maps) map.set('claude', { id: 'partial', label: 'Reviewer' });
  pane.stop();
  const messages = pane.update(session.messages);
  expect(messages[0]).toMatchObject({ id: 'partial', content: 'partial text', final: true });
  expect(messages[1]).toEqual(session.messages[1]);

  const restored = sessions.normalizeConversationSessions(JSON.parse(JSON.stringify([{ ...session, messages }])))[0];
  const html = renderToStaticMarkup(createElement(ChatArea, {
    locale: 'en',
    messages: restored.messages,
    states: { claude: { thinking: true } } as ComponentProps<typeof ChatArea>['states'],
  }));
  expect(html).toContain('Reviewer');
  expect(html).toContain('Cancelled');
  expect(html).toContain('partial text');
  expect(html).not.toMatch(/streaming|Thinking…/);
  expect(buildConversationReplayContext(restored.messages)).toBe('Grok:\ncomplete text');
});
