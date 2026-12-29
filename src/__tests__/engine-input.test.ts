import { afterEach, describe, expect, it, vi } from 'vitest';
import chatgptAdapterSeed from '../../adapters/chatgpt.json';
import claudeAdapterSeed from '../../adapters/claude.json';
import geminiAdapterSeed from '../../adapters/gemini.json';
import grokAdapterSeed from '../../adapters/grok.json';
import type { AIProvider, BridgeMessage } from '../../shared/types';

const PRE_SEND_DELAY_MS = 800;
const INPUT_SELECTOR_TIMEOUT_MS = 2500;
const SELECTOR_RETRY_INTERVAL_MS = 250;
const SEND_BUTTON_SELECTOR_TIMEOUT_MS = 800;
const SEND_RETRY_DELAY_MS = 1500;
const SEND_FINAL_VERIFY_DELAY_MS = 1500;
const CHATGPT_INITIAL_SEND_CONFIRMATION_DELAY_MS = 10_000;
const CHATGPT_FALLBACK_SEND_CONFIRMATION_DELAY_MS = 4_000;
const CHATGPT_COMPOSER_SUBMIT_SELECTOR = 'button[data-testid="composer-submit-button"]';
const CHATGPT_USER_MESSAGE_TESTID_SELECTOR = '[data-testid="user-message"]';
const GROK_CHAT_STOP_BUTTON_SELECTOR = 'button[data-testid="chat-stop-button"]';
const CHATGPT_STOP_BUTTON_SELECTOR = '[data-testid="stop-button"]';
const CHATGPT_TURN_SELECTOR = '[data-testid^="conversation-turn-"]';
const CHATGPT_REASONING_SIDECAR_SELECTOR = '[data-testid*="reasoning"]';
const CHATGPT_COPY_BUTTON_TEST_ID = 'copy-turn-action-button';
const CHATGPT_TERMINAL_SAMPLE_INTERVAL_MS = 400;
const CHATGPT_TERMINAL_STABLE_MS = 1_200;
const LEGACY_GROK_EDITOR_SELECTOR = '.ProseMirror[contenteditable="true"]';
const GROK_TEXTAREA_SELECTORS = [
  '[data-testid="chat-input"] textarea[aria-label="Ask Grok anything"]',
  'textarea[aria-label="Ask Grok anything"]',
  '[data-testid="chat-input"] textarea',
] as const;
const META_INPUT_SELECTOR = 'input[aria-label="Ask Meta AI"]';
const META_TEXTAREA_SELECTOR = 'textarea[data-ecto-composer-prehydration-input]';
const META_SEND_BUTTON_SELECTOR = '[data-testid="composer-send-button"]';
const META_STOP_BUTTON_SELECTOR = '[data-testid="composer-stop-button"]';
const META_INERT_INPUT_SELECTOR = '[inert] input[aria-label="Ask Meta AI"]';
const META_INERT_TEXTAREA_SELECTOR = '[inert] textarea[data-ecto-composer-prehydration-input]';

type InputStrategyName = 'default' | 'prosemirror-paste' | 'quill-angular';
type SendStrategy = 'click' | 'enter';
type TestDetector = string | { selector: string; textIncludes?: string; textExcludes?: string };

interface TestAdapter {
  provider: AIProvider;
  adapterVersion: number;
  inputSelectors: string[];
  sendButtonSelectors: string[];
  responseSelectors: string[];
  loginDetectors: string[];
  loggedOutDetectors?: TestDetector[];
  thinkingDetectors?: TestDetector[];
  stopButtonSelectors?: string[];
  inputStrategy: InputStrategyName;
  sendStrategy?: SendStrategy;
  timing: {
    doneDelayMs: number;
    chunkDebounceMs: number;
    statusIntervalMs: number;
    backupPollMs: number;
  };
}

interface FakeDomEnv {
  document: FakeDocument;
  emitted: BridgeMessage[];
  titleEmits: Array<{ action: string; payload?: unknown; options?: { immediate?: boolean } }>;
  handlers: Array<(message: BridgeMessage) => void>;
  input: FakeElement;
  sendButton: FakeElement | null;
  responses: FakeElement[];
  userMessages: FakeElement[];
  detectorElements: Map<string, FakeElement[]>;
  thinking: boolean;
  cloudflareChallenge: boolean;
}

function grokAdapterWithoutTextarea(overrides: Partial<TestAdapter> = {}): Partial<TestAdapter> {
  return {
    inputSelectors: [LEGACY_GROK_EDITOR_SELECTOR],
    loginDetectors: [LEGACY_GROK_EDITOR_SELECTOR],
    inputStrategy: 'prosemirror-paste',
    ...overrides,
  };
}

function metaAdapter(overrides: Partial<TestAdapter> = {}): Partial<TestAdapter> {
  return {
    provider: 'meta',
    inputSelectors: [META_INPUT_SELECTOR, META_TEXTAREA_SELECTOR],
    sendButtonSelectors: [META_SEND_BUTTON_SELECTOR, 'button[aria-label="Send"]'],
    responseSelectors: ['[data-message-item]:not([data-user-message])', '[data-testid="assistant-message"]'],
    loginDetectors: [META_INPUT_SELECTOR, META_TEXTAREA_SELECTOR, 'button[aria-label="Send"]'],
    loggedOutDetectors: [META_INERT_INPUT_SELECTOR, META_INERT_TEXTAREA_SELECTOR, '[data-testid="login-button"]'],
    thinkingDetectors: [META_STOP_BUTTON_SELECTOR, 'button[aria-label="Stop"]'],
    stopButtonSelectors: [META_STOP_BUTTON_SELECTOR, 'button[aria-label="Stop"]'],
    inputStrategy: 'default',
    sendStrategy: 'click',
    ...overrides,
  };
}

describe('injected engine input hardening', () => {
  afterEach(() => {
    FakeMutationObserver.instances = [];
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.clearAllMocks();
    vi.resetModules();
  });

  it('accepts a host-authorized downgrade and ignores stale adapter pushes', async () => {
    vi.useFakeTimers();
    const handler = await installEngine(createEnv({ inputKind: 'textarea' }));
    const engine = (window as unknown as { __MAC_ENGINE__: { adapterVersion: number } }).__MAC_ENGINE__;
    const install = (adapterVersion: number, hostRevision: number) =>
      dispatchAdapter(handler, { adapterVersion, hostRevision } as Partial<TestAdapter>);
    install(9, 1);
    install(8, 1);
    expect(engine.adapterVersion).toBe(9);
    install(4, 2);
    expect(engine.adapterVersion).toBe(4);
    install(9, 1);
    expect(engine.adapterVersion).toBe(4);
  });

  it('reports a Grok challenge before a stale composer can claim logged-in', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    env.cloudflareChallenge = true;
    const handler = await installEngine(env);

    dispatchAdapter(handler);

    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'STATUS_REPORT',
      provider: 'grok',
      payload: { dom: 'ready', login: 'blocked', thinking: false, bootId: 'boot1' },
    });
  });

  it('refuses SEND_MESSAGE without mutating the challenge document', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler);
    env.cloudflareChallenge = true;

    send(handler, 'must not land');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS + SEND_RETRY_DELAY_MS);

    expect(env.input.textContent).toBe('');
    expect(env.sendButton?.clickCount).toBe(0);
    expect(keyEventCount(env.input)).toBe(0);
    expect(errorDone(env)?.payload).toBe('[Error: grok security challenge is active]');
    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'STATUS_REPORT',
      provider: 'grok',
      payload: { dom: 'ready', login: 'blocked', thinking: false, bootId: 'boot1' },
    });
  });

  it('emits one challenge error for two queued SEND_MESSAGE commands', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler);
    env.cloudflareChallenge = true;

    send(handler, 'first queued send');
    send(handler, 'second queued send');
    await flushMicrotasks();

    expect(
      env.emitted.filter(
        (message) => message.action === 'RESPONSE_DONE' && message.payload === '[Error: grok security challenge is active]',
      ),
    ).toHaveLength(1);
    expect(env.input.textContent).toBe('');
  });

  it('rejects an overlapping SEND_MESSAGE while the first send is being staged', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler);

    send(handler, 'first queued send');
    send(handler, 'second queued send');
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);

    expect(env.input.textContent).toBe('first queued send');
    expect(env.sendButton?.clickCount).toBe(1);
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(0);
  });

  it('serializes same-tick SEND_MESSAGE and FILL_DRAFT staging', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler);

    send(handler, 'send wins');
    fill(handler, 'fill must wait');
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);

    expect(env.input.textContent).toBe('send wins');
    expect(env.sendButton?.clickCount).toBe(1);
  });

  it('serializes same-tick FILL_DRAFT and SEND_MESSAGE staging', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler);

    fill(handler, 'fill wins');
    send(handler, 'send must wait');
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);

    expect(env.input.textContent).toBe('fill wins');
    expect(env.sendButton?.clickCount).toBe(0);
  });

  it('refuses FILL_DRAFT without mutation and completes the native waiter with one challenge error', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler);
    env.cloudflareChallenge = true;

    fill(handler, 'must not land');
    await flushMicrotasks();

    expect(env.input.textContent).toBe('');
    expect(env.sendButton?.clickCount).toBe(0);
    expect(keyEventCount(env.input)).toBe(0);
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE').map((message) => message.payload))
      .toEqual(['[Error: grok security challenge is active]']);
  });

  it('does not click or press Enter when a challenge appears during the pre-send delay', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler);

    send(handler, 'staged before challenge');
    await flushMicrotasks();
    expect(env.input.textContent).toBe('staged before challenge');

    env.cloudflareChallenge = true;
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);

    expect(env.sendButton?.clickCount).toBe(0);
    expect(keyEventCount(env.input)).toBe(0);
    expect(errorDone(env)?.payload).toBe('[Error: grok security challenge is active]');
  });

  it('stops async input fallbacks when a challenge appears at a strategy yield', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'contenteditable' });
    env.input.onDispatch = (event) => {
      if (event.type === 'paste') {
        void Promise.resolve().then(() => {
          env.cloudflareChallenge = true;
        });
      }
    };
    const handler = await installEngine(env);
    dispatchAdapter(handler, { inputStrategy: 'prosemirror-paste' });

    send(handler, 'must not reach a fallback');
    await drainUntilSettled(env);

    expect(env.input.textContent).toBe('');
    expect(env.sendButton?.clickCount).toBe(0);
    expect(keyEventCount(env.input)).toBe(0);
    expect(
      env.emitted.filter(
        (message) => message.action === 'RESPONSE_DONE' && message.payload === '[Error: grok security challenge is active]',
      ),
    ).toHaveLength(1);
  });

  it('releases a FILL_DRAFT response wait when a challenge appears at a strategy yield', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'contenteditable' });
    env.input.onDispatch = (event) => {
      if (event.type === 'paste') {
        void Promise.resolve().then(() => {
          env.cloudflareChallenge = true;
        });
      }
    };
    const handler = await installEngine(env);
    dispatchAdapter(handler, { inputStrategy: 'prosemirror-paste' });

    fill(handler, 'blocked fill');
    await drainUntilSettled(env);
    expect(env.input.textContent).toBe('');
    expect(env.sendButton?.clickCount).toBe(0);
    expect(keyEventCount(env.input)).toBe(0);
    expect(errorDone(env)?.payload).toBe('[Error: grok security challenge is active]');
    env.cloudflareChallenge = false;
    env.input.onDispatch = undefined;

    send(handler, 'later send');
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);

    expect(env.input.textContent).toBe('later send');
    expect(env.sendButton?.clickCount).toBe(1);
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(1);
  });

  it('reports ChatGPT logged out when the login form and a stale composer coexist', async () => {
    const env = createEnv({ inputKind: 'textarea' });
    env.detectorElements.set('[data-testid="login-form"]', [new FakeElement(env.document, 'form')]);
    const handler = await installEngine(env);

    dispatchAdapter(handler, {
      provider: 'chatgpt',
      loggedOutDetectors: ['[data-testid="login-form"]'],
    });

    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'STATUS_REPORT',
      provider: 'chatgpt',
      payload: { dom: 'ready', login: 'logged_out', thinking: false, bootId: 'boot1' },
    });
  });

  it('reports localized Grok login buttons before a stale composer', async () => {
    const env = createEnv({ inputKind: 'textarea' });
    env.detectorElements.set('button', [new FakeElement(env.document, 'button', '請先登入')]);
    const handler = await installEngine(env);

    dispatchAdapter(handler, {
      loggedOutDetectors: [{ selector: 'button', textIncludes: '登入' }],
    });

    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'STATUS_REPORT',
      provider: 'grok',
      payload: { dom: 'ready', login: 'logged_out', thinking: false, bootId: 'boot1' },
    });
  });

  it.each(GROK_TEXTAREA_SELECTORS)(
    'recognizes a visible current Grok textarea as logged in without adapter selector %s',
    async (selector) => {
      const env = createEnv({ inputKind: 'textarea' });
      env.input.setAttribute('aria-label', 'Ask Grok anything');
      env.detectorElements.set(selector, [env.input]);
      const handler = await installEngine(env);

      dispatchAdapter(handler, grokAdapterWithoutTextarea());

      expect(env.emitted.at(-1)).toEqual({
        v: 1,
        action: 'STATUS_REPORT',
        provider: 'grok',
        payload: { dom: 'ready', login: 'logged_in', thinking: false, bootId: 'boot1' },
      });
    },
  );

  it('ignores a hidden current Grok textarea for login and input injection', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const textarea = env.input as FakeTextAreaElement;
    textarea.hidden = true;
    textarea.setAttribute('aria-label', 'Ask Grok anything');
    env.detectorElements.set(GROK_TEXTAREA_SELECTORS[0], [textarea]);
    const handler = await installEngine(env);

    dispatchAdapter(handler, grokAdapterWithoutTextarea());
    expect(env.emitted.at(-1)).toEqual({
      v: 1,
      action: 'STATUS_REPORT',
      provider: 'grok',
      payload: { dom: 'ready', login: 'logged_out', thinking: false, bootId: 'boot1' },
    });

    send(handler, 'must not enter a hidden textarea');
    await vi.advanceTimersByTimeAsync(INPUT_SELECTOR_TIMEOUT_MS);
    await flushMicrotasks();

    expect(textarea.value).toBe('');
    expect(textarea.events).not.toContain('input');
    expect(env.sendButton?.clickCount).toBe(0);
    expect(errorDone(env)?.payload).toBe('[Error: grok input element not found]');
  });

  it('ignores a hidden legacy Grok composer as a login detector', async () => {
    const env = createEnv({ inputKind: 'textarea' });
    const hiddenLegacyComposer = new FakeElement(env.document, 'div');
    hiddenLegacyComposer.hidden = true;
    env.detectorElements.set(LEGACY_GROK_EDITOR_SELECTOR, [hiddenLegacyComposer]);
    const handler = await installEngine(env);

    dispatchAdapter(handler, grokAdapterWithoutTextarea());

    expect(env.emitted.at(-1)).toEqual({
      v: 1,
      action: 'STATUS_REPORT',
      provider: 'grok',
      payload: { dom: 'ready', login: 'logged_out', thinking: false, bootId: 'boot1' },
    });
  });

  it('ignores and never clicks a hidden legacy Grok stop detector', async () => {
    const env = createEnv({ inputKind: 'textarea' });
    env.input.setAttribute('aria-label', 'Ask Grok anything');
    env.detectorElements.set(GROK_TEXTAREA_SELECTORS[0], [env.input]);
    const legacyStopSelector = 'button[data-testid="chat-stop"]';
    const hiddenLegacyStop = new FakeElement(env.document, 'button');
    hiddenLegacyStop.hidden = true;
    env.detectorElements.set(legacyStopSelector, [hiddenLegacyStop]);
    const handler = await installEngine(env);

    dispatchAdapter(
      handler,
      grokAdapterWithoutTextarea({
        thinkingDetectors: [legacyStopSelector],
        stopButtonSelectors: [legacyStopSelector],
      }),
    );

    expect(env.emitted.at(-1)).toMatchObject({
      action: 'STATUS_REPORT',
      provider: 'grok',
      payload: { login: 'logged_in', thinking: false },
    });

    const engine = (window as unknown as { __MAC_ENGINE__?: { stop?: () => void } }).__MAC_ENGINE__;
    engine?.stop?.();

    expect(hiddenLegacyStop.clickCount).toBe(0);
  });

  it('keeps Grok logged in while its current textarea transitions to the exact live stop button', async () => {
    const env = createEnv({ inputKind: 'textarea' });
    env.input.setAttribute('aria-label', 'Ask Grok anything');
    env.detectorElements.set(GROK_TEXTAREA_SELECTORS[0], [env.input]);
    const handler = await installEngine(env);
    dispatchAdapter(handler, grokAdapterWithoutTextarea());

    expect(env.emitted.at(-1)).toMatchObject({
      action: 'STATUS_REPORT',
      provider: 'grok',
      payload: { login: 'logged_in', thinking: false },
    });

    env.detectorElements.set(GROK_TEXTAREA_SELECTORS[0], []);
    env.detectorElements.set(GROK_CHAT_STOP_BUTTON_SELECTOR, [new FakeElement(env.document, 'button')]);
    handler({ v: 1, action: 'CHECK_STATUS', provider: 'grok' } as BridgeMessage);

    expect(env.emitted.at(-1)).toEqual({
      v: 1,
      action: 'STATUS_REPORT',
      provider: 'grok',
      payload: { dom: 'ready', login: 'logged_in', thinking: true, bootId: 'boot1' },
    });
  });

  it('injects an exact Unicode Markdown prompt into the current Grok textarea and clicks SEND once', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const textarea = env.input as FakeTextAreaElement;
    textarea.setAttribute('aria-label', 'Ask Grok anything');
    env.detectorElements.set(GROK_TEXTAREA_SELECTORS[0], [textarea]);
    const prompt = '# 深度比較 🚀\n\n請保留 **粗體**、`inline-code` 與「完整標點」。';
    const inputEventValues: string[] = [];
    textarea.onDispatch = (event) => {
      if (event.type === 'input') inputEventValues.push(textarea.value);
    };
    let submitted = '';
    if (env.sendButton) {
      env.sendButton.onClick = () => {
        submitted = textarea.value;
        textarea.setVisibleText('');
      };
    }
    const handler = await installEngine(env);
    dispatchAdapter(handler, grokAdapterWithoutTextarea());

    send(handler, prompt);
    await flushMicrotasks();

    expect(textarea.value).toBe(prompt);
    expect(inputEventValues).toEqual([prompt]);

    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS + SEND_RETRY_DELAY_MS + 1);

    expect(submitted).toBe(prompt);
    expect(env.sendButton?.clickCount).toBe(1);
    expect(errorDone(env)).toBeUndefined();
  });

  it('reports Meta AI logged out while its pre-login composer remains inert', async () => {
    const env = createEnv({ inputKind: 'input' });
    const inertComposerSelector = '[inert] input[aria-label="Ask Meta AI"]';
    env.detectorElements.set(inertComposerSelector, [env.input]);
    const handler = await installEngine(env);

    dispatchAdapter(handler, {
      provider: 'meta',
      inputSelectors: ['input[aria-label="Ask Meta AI"]'],
      loginDetectors: ['input[aria-label="Ask Meta AI"]'],
      loggedOutDetectors: [inertComposerSelector, '[data-testid="login-button"]'],
    });

    expect(env.emitted.at(-1)).toEqual({
      v: 1,
      action: 'STATUS_REPORT',
      provider: 'meta',
      payload: { dom: 'ready', login: 'logged_out', thinking: false, bootId: 'boot1' },
    });
  });

  it('injects and verifies Meta AI native input composers before clicking SEND', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'input' });
    const input = env.input as FakeInputElement;
    input.setAttribute('aria-label', 'Ask Meta AI');
    const prompt = '請用 Meta AI 比較 **A** 與 `B`。';
    const inputEventValues: string[] = [];
    input.onDispatch = (event) => {
      if (event.type === 'input') inputEventValues.push(input.value);
    };
    let submitted = '';
    if (env.sendButton) {
      env.sendButton.onClick = () => {
        submitted = input.value;
        input.setVisibleText('');
      };
    }
    const handler = await installEngine(env);
    dispatchAdapter(handler, { provider: 'meta' });

    send(handler, prompt, 'meta');
    await flushMicrotasks();

    expect(input.value).toBe(prompt);
    expect(inputEventValues).toEqual([prompt]);

    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS + SEND_RETRY_DELAY_MS + 1);

    expect(submitted).toBe(prompt);
    expect(env.sendButton?.clickCount).toBe(1);
    expect(errorDone(env)).toBeUndefined();
  });

  it.each([true, false])('checks ancestor gating on hydrated Meta composers (blocked=%s)', async (blocked) => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const wrapper = new FakeElement(env.document, 'div');
    wrapper.setAttribute('aria-disabled', String(blocked));
    env.input.setAttribute('data-testid', 'composer-input');
    wrapper.appendChild(env.input);
    env.document.body.appendChild(wrapper);
    env.detectorElements.set(META_SEND_BUTTON_SELECTOR, env.sendButton ? [env.sendButton] : []);
    const handler = await installEngine(env);
    dispatchAdapter(handler, metaAdapter({ adapterVersion: 3 }));
    expect(env.emitted.at(-1)?.payload).toMatchObject({ login: blocked ? 'logged_out' : 'logged_in' });
    send(handler, 'test hydrated composer', 'meta');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    expect(env.sendButton?.clickCount).toBe(blocked ? 0 : 1);
    expect((env.input as FakeTextAreaElement).value).toBe(blocked ? '' : 'test hydrated composer');
  });

  it.each(['ur-markdown', 'legacy'])('keeps prose around embedded Meta code in a %s row', async (layout) => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      provider: 'meta',
      timing: { doneDelayMs: 50, chunkDebounceMs: 0, backupPollMs: 100, statusIntervalMs: 10000 },
    });
    send(handler, 'explain the example', 'meta');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    env.input.setVisibleText('');
    const row = new ReplyElement(env.document, 'div');
    row.setAttribute('class', layout);
    row.setAttribute('data-testid', 'assistant-message');
    row.appendChild(new ReplyElement(env.document, 'p', 'Before the example'));
    const preview = new ReplyElement(env.document, 'pre', 'folded preview');
    preview.setAttribute('class', 'hidden');
    row.appendChild(preview);
    row.appendChild(new ReplyElement(env.document, 'pre', 'return 42;'));
    row.appendChild(new ReplyElement(env.document, 'p', 'Important caveat'));
    env.responses = [row];
    await vi.advanceTimersByTimeAsync(300);
    const reply = env.emitted.find(message => message.action === 'RESPONSE_DONE')?.payload;
    expect(reply).toMatch(/^Before the example[\s\S]+return 42;[\s\S]+Important caveat$/);
    expect(reply).not.toContain('folded preview');
  });

  it.each(['owner', 'descendant', 'thinking-status'])('waits for the Meta %s streaming marker on a nested reply', async (marker) => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      provider: 'meta',
      responseSelectors: metaAdapter().responseSelectors,
      timing: { doneDelayMs: 5000, chunkDebounceMs: 0, backupPollMs: 100, statusIntervalMs: 10000 },
    });
    send(handler, 'question', 'meta');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    expect(env.sendButton?.clickCount).toBe(1);
    env.input.setVisibleText('');
    const row = new ReplyElement(env.document, 'div');
    row.setAttribute('data-message-item', '');
    row.setAttribute('data-streaming-state', 'DONE');
    const body = new ReplyElement(env.document, 'div');
    body.setAttribute('data-testid', 'assistant-message');
    body.setAttribute('data-streaming-state', 'DONE');
    const text = new ReplyElement(env.document, 'p', 'Partial');
    body.appendChild(text);
    row.appendChild(body);
    let active = marker === 'owner' ? row : text;
    if (marker === 'thinking-status') {
      active = new ReplyElement(env.document, 'div', 'Thinking…');
      active.setAttribute('data-testid', 'thinking-status');
      row.appendChild(active);
    }
    active.setAttribute('data-streaming-state', 'STREAMING');
    env.document.body.appendChild(row);
    await vi.advanceTimersByTimeAsync(6500);
    expect(env.emitted.filter(m => m.action === 'RESPONSE_CHUNK').map(m => m.payload)).toEqual(['Partial']);
    expect(env.emitted.filter(m => m.action === 'RESPONSE_DONE')).toEqual([]);
    text.setVisibleText('Complete');
    active.setAttribute('data-streaming-state', 'DONE');
    await vi.advanceTimersByTimeAsync(6500);
    expect(env.emitted.filter(m => m.action === 'RESPONSE_DONE').map(m => m.payload)).toEqual(['Complete']);
  });

  it('waits for the live Meta fragment and ignores stale markers in omitted copies', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      provider: 'meta', responseSelectors: metaAdapter().responseSelectors,
      timing: { doneDelayMs: 50, chunkDebounceMs: 0, backupPollMs: 100, statusIntervalMs: 10000 },
    });
    send(handler, 'question', 'meta');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    env.input.setVisibleText('');
    const row = new ReplyElement(env.document, 'div');
    row.setAttribute('data-message-item', '');
    row.setAttribute('data-streaming-state', 'DONE');
    const body = new ReplyElement(env.document, 'div', 'Answer');
    body.setAttribute('data-testid', 'assistant-message');
    body.setAttribute('data-streaming-state', 'DONE');
    row.appendChild(body);
    const live = new ReplyElement(env.document, 'div');
    live.setAttribute('data-streaming-state', 'STREAMING');
    row.appendChild(live);
    for (const kind of ['empty', 'invisible', 'hidden', 'hidden-label', 'unrendered-label']) {
      const status = new ReplyElement(env.document, 'div', kind === 'empty' ? '  ' : 'Thinking…');
      status.setAttribute('data-testid', 'thinking-status');
      status.setAttribute('data-streaming-state', 'STREAMING');
      if (kind === 'invisible') Object.assign(status, { getClientRects: () => [] });
      if (kind === 'hidden') status.setAttribute('class', 'hidden');
      if (kind.endsWith('-label')) {
        // The wrapper keeps its box, but the page no longer shows its label.
        const label = new ReplyElement(env.document, 'span', 'Thinking…');
        if (kind === 'hidden-label') label.setAttribute('hidden', '');
        else Object.assign(label, { getClientRects: () => [] });
        status.appendChild(label);
      }
      row.appendChild(status);
    }
    for (const [key, value] of [['hidden', ''], ['class', 'hidden'], ['aria-hidden', 'true'], ['data-testid', 'thinking-status']]) {
      const preview = new ReplyElement(env.document, 'div');
      preview.setAttribute(key, value);
      const stale = new ReplyElement(env.document, 'span', 'Preview');
      stale.setAttribute('data-streaming-state', 'STREAMING');
      preview.appendChild(stale);
      row.appendChild(preview);
    }
    env.document.body.appendChild(row);
    await vi.advanceTimersByTimeAsync(1500);
    expect(env.emitted.filter(m => m.action === 'RESPONSE_DONE')).toEqual([]);
    live.setAttribute('data-streaming-state', 'DONE');
    await vi.advanceTimersByTimeAsync(1500);
    expect(env.emitted.filter(m => m.action === 'RESPONSE_DONE').map(m => m.payload)).toEqual(['Answer']);
  });

  it('keeps the Meta streaming owner while its text temporarily disappears', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      provider: 'meta', responseSelectors: metaAdapter().responseSelectors,
      timing: { doneDelayMs: 5000, chunkDebounceMs: 0, backupPollMs: 100, statusIntervalMs: 10000 },
    });
    send(handler, 'question', 'meta');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    env.input.setVisibleText('');
    const row = new ReplyElement(env.document, 'div');
    row.setAttribute('data-message-item', '');
    row.setAttribute('data-streaming-state', 'STREAMING');
    const wrapper = new ReplyElement(env.document, 'div');
    const body = new ReplyElement(env.document, 'div', 'Partial');
    body.setAttribute('data-testid', 'assistant-message');
    body.setAttribute('data-streaming-state', 'STREAMING');
    wrapper.appendChild(body);
    row.appendChild(wrapper);
    env.document.body.appendChild(row);
    await vi.advanceTimersByTimeAsync(200);
    expect(env.emitted.filter(m => m.action === 'RESPONSE_CHUNK').map(m => m.payload)).toEqual(['Partial']);
    wrapper.setAttribute('class', 'hidden');
    await vi.advanceTimersByTimeAsync(6500);
    expect(env.emitted.filter(m => m.action === 'RESPONSE_DONE')).toEqual([]);
    wrapper.setAttribute('class', '');
    body.setVisibleText('Complete');
    body.setAttribute('data-streaming-state', 'DONE');
    row.setAttribute('data-streaming-state', 'DONE');
    await vi.advanceTimersByTimeAsync(6500);
    expect(env.emitted.filter(m => m.action === 'RESPONSE_DONE').map(m => m.payload)).toEqual(['Complete']);
  });

  it.each(['body', 'thinking-status'])('bounds Meta completion confirmation when a live %s marker never clears', async (marker) => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      provider: 'meta',
      timing: { doneDelayMs: 5000, chunkDebounceMs: 0, backupPollMs: 3000, statusIntervalMs: 10000 },
    });
    send(handler, 'question', 'meta');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    env.input.setVisibleText('');
    const row = new ReplyElement(env.document, 'div', 'Partial');
    let active = row;
    if (marker === 'thinking-status') {
      row.appendChild(new ReplyElement(env.document, 'p', 'Partial'));
      active = new ReplyElement(env.document, 'div', 'Thinking…');
      active.setAttribute('data-testid', 'thinking-status');
      row.appendChild(active);
    }
    active.setAttribute('data-streaming-state', 'STREAMING');
    env.responses = [row];
    FakeMutationObserver.notify();
    await vi.advanceTimersByTimeAsync(599_999);
    expect(env.emitted.filter(m => m.action === 'RESPONSE_DONE')).toEqual([]);
    await vi.advanceTimersByTimeAsync(1001);
    expect(errorDone(env)?.payload).toBe('[Error: meta response completion could not be confirmed]');
  });

  it('keeps Meta hidden previews out of code, tables, lists and link labels', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      provider: 'meta',
      timing: { doneDelayMs: 50, chunkDebounceMs: 0, backupPollMs: 100, statusIntervalMs: 10000 },
    });
    send(handler, 'show the details', 'meta');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    expect(env.sendButton?.clickCount).toBe(1);
    env.input.setVisibleText('');
    const node = (tag: string, ...children: (string | ReplyElement)[]) => {
      const element = new ReplyElement(env.document, tag);
      for (const child of children) {
        element.appendChild(typeof child === 'string' ? new ReplyElement(env.document, 'span', child) : child);
      }
      return element;
    };
    const hidden = (element: ReplyElement) => {
      element.setAttribute('class', 'hidden');
      return element;
    };
    const preview = () => hidden(node('span', 'folded'));
    const code = node('code', '  first()\n', preview(), '    second()');
    code.setAttribute('class', 'language-ts');
    const pre = node('pre', hidden(node('div', node('code', 'obsolete'))), code);
    const table = node('table',
      hidden(node('thead', node('tr', node('th', 'old header')))),
      node('tbody',
        hidden(node('tr', node('td', 'old row'))),
        node('tr', hidden(node('td', 'old cell')), node('td', 'Value', preview()))));
    const list = node('ol', hidden(node('li', 'old item')), node('li', 'new item', hidden(node('ul', node('li', 'old')))));
    const row = node('div', pre, node('pre', preview(), '  visible'), table, list,
      node('p', node('code', preview(), 'inline')), node('p', node('a', 'label', preview())));
    env.responses = [row];
    await vi.advanceTimersByTimeAsync(300);
    const expected = [
      '```ts\n  first()\n    second()\n```', '```\n  visible\n```', '| Value |\n| --- |', '1. new item', '`inline`', 'label',
    ].join('\n\n');
    expect(env.emitted.filter(m => m.action.startsWith('RESPONSE_')).map(m => m.payload))
      .toEqual([expected, expected]);
  });

  it.each(['thinking', 'loading', 'broken', 'invisible'])('ignores a %s Meta image until a finished asset appears', async (phase) => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      provider: 'meta', responseSelectors: metaAdapter().responseSelectors,
      timing: { doneDelayMs: 50, chunkDebounceMs: 0, backupPollMs: 100, statusIntervalMs: 10000 },
    });
    send(handler, 'draw a beach', 'meta');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    env.input.setVisibleText('');
    const row = new ReplyElement(env.document, 'div');
    row.setAttribute('data-message-item', '');
    const status = new ReplyElement(env.document, 'div', phase === 'thinking' ? 'Thinking...' : '');
    status.setAttribute('data-testid', 'thinking-status');
    row.appendChild(status);
    const body = new ReplyElement(env.document, 'div');
    body.setAttribute('data-testid', 'assistant-message');
    const placeholder = new FakeImageElement(env.document, 'Placeholder', {
      complete: phase !== 'loading', naturalWidth: phase === 'broken' ? 0 : 100,
    });
    if (phase === 'invisible') Object.assign(placeholder, { getClientRects: () => [] });
    body.appendChild(placeholder);
    row.appendChild(body);
    env.document.body.appendChild(row);
    await vi.advanceTimersByTimeAsync(300);
    expect(env.emitted.filter(m => m.action.startsWith('RESPONSE_'))).toEqual([]);
    status.setVisibleText(' ');
    if (phase === 'thinking') placeholder.remove();
    body.appendChild(new FakeImageElement(env.document, 'Beach'));
    await vi.advanceTimersByTimeAsync(300);
    expect(env.emitted.filter(m => m.action.startsWith('RESPONSE_')).map(m => m.payload))
      .toEqual(['[Image generated: Beach]', '[Image generated: Beach]']);
  });

  it('captures a finished Meta image next to a status whose label is hidden', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      provider: 'meta', responseSelectors: metaAdapter().responseSelectors,
      timing: { doneDelayMs: 50, chunkDebounceMs: 0, backupPollMs: 100, statusIntervalMs: 10000 },
    });
    send(handler, 'draw a beach', 'meta');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    env.input.setVisibleText('');
    const row = new ReplyElement(env.document, 'div');
    row.setAttribute('data-message-item', '');
    const status = new ReplyElement(env.document, 'div', 'Thinking…');
    status.setAttribute('data-testid', 'thinking-status');
    status.setAttribute('data-streaming-state', 'STREAMING');
    const label = new ReplyElement(env.document, 'span', 'Thinking…');
    label.setAttribute('hidden', '');
    status.appendChild(label);
    row.appendChild(status);
    const body = new ReplyElement(env.document, 'div');
    body.setAttribute('data-testid', 'assistant-message');
    body.appendChild(new FakeImageElement(env.document, 'Beach'));
    row.appendChild(body);
    env.document.body.appendChild(row);
    await vi.advanceTimersByTimeAsync(300);
    // The image check and the completion check must agree on what a showing status is.
    expect(env.emitted.filter(m => m.action.startsWith('RESPONSE_')).map(m => m.payload))
      .toEqual(['[Image generated: Beach]', '[Image generated: Beach]']);
  });

  it.each(['button', 'div'])('captures a Meta image in a %s zoom control', async (tag) => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      provider: 'meta',
      timing: { doneDelayMs: 50, chunkDebounceMs: 0, backupPollMs: 100, statusIntervalMs: 10000 },
    });
    send(handler, 'draw a beach', 'meta');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    env.input.setVisibleText('');
    const row = new ReplyElement(env.document, 'div');
    const zoom = new ReplyElement(env.document, tag);
    if (tag === 'div') zoom.setAttribute('role', 'button');
    zoom.appendChild(new FakeImageElement(env.document, 'Beach'));
    row.appendChild(zoom);
    env.responses = [row];
    await vi.advanceTimersByTimeAsync(300);
    expect(env.emitted.filter(m => m.action === 'RESPONSE_DONE').map(m => m.payload)).toEqual(['[Image generated: Beach]']);
  });

  it('finds Meta image-only replies outside hidden previews and thinking controls', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      provider: 'meta',
      timing: { doneDelayMs: 50, chunkDebounceMs: 0, backupPollMs: 100, statusIntervalMs: 10000 },
    });
    send(handler, 'draw a shoreline', 'meta');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    expect(env.sendButton?.clickCount).toBe(1);
    env.input.setVisibleText('');
    const row = new ReplyElement(env.document, 'div');
    row.setAttribute('data-streaming-state', 'DONE');
    const status = new ReplyElement(env.document, 'div');
    status.setAttribute('data-testid', 'thinking-status');
    status.appendChild(new FakeImageElement(env.document, 'Spinner'));
    row.appendChild(status);
    const hidden = new ReplyElement(env.document, 'div');
    hidden.setAttribute('hidden', '');
    hidden.appendChild(new FakeImageElement(env.document, 'Preview'));
    row.appendChild(hidden);
    const action = new ReplyElement(env.document, 'button');
    action.setAttribute('class', 'turn-action-controls');
    action.appendChild(new FakeImageElement(env.document, 'Action icon'));
    row.appendChild(action);
    env.responses = [row];
    await vi.advanceTimersByTimeAsync(300);
    expect(env.emitted.filter(m => m.action.startsWith('RESPONSE_'))).toEqual([]);
    row.appendChild(new FakeImageElement(env.document, 'Beach'));
    await vi.advanceTimersByTimeAsync(300);
    expect(env.emitted.filter(m => m.action === 'RESPONSE_CHUNK').map(m => m.payload)).toEqual(['[Image generated: Beach]']);
    expect(env.emitted.filter(m => m.action === 'RESPONSE_DONE').map(m => m.payload)).toEqual(['[Image generated: Beach]']);
  });

  it('waits for Meta streaming to end and captures visible answer fragments without thinking UI', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      provider: 'meta',
      timing: { doneDelayMs: 50, chunkDebounceMs: 0, backupPollMs: 100, statusIntervalMs: 10000 },
    });
    send(handler, 'question', 'meta');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    env.input.setVisibleText('');
    const row = new ReplyElement(env.document, 'div');
    row.setAttribute('data-streaming-state', 'STREAMING');
    const status = new ReplyElement(env.document, 'div', 'Thinking');
    status.setAttribute('data-testid', 'thinking-status');
    row.appendChild(status);
    env.responses = [row];
    await vi.advanceTimersByTimeAsync(200);
    expect(env.emitted.filter(m => m.action.startsWith('RESPONSE_'))).toEqual([]);
    for (const text of ['First', 'Second']) {
      const body = new ReplyElement(env.document, 'div', text);
      body.setAttribute('class', 'ur-markdown');
      row.appendChild(body);
    }
    await vi.advanceTimersByTimeAsync(1500);
    expect(env.emitted.filter(m => m.action === 'RESPONSE_DONE')).toEqual([]);
    row.setAttribute('data-streaming-state', 'DONE');
    await vi.advanceTimersByTimeAsync(1500);
    expect(env.emitted.filter(m => m.action === 'RESPONSE_DONE').map(m => m.payload))
      .toEqual(['First\n\nSecond']);
  });

  it('reports Meta AI logged in when a usable composer remains beside a visible login control', async () => {
    const env = createEnv({ inputKind: 'input' });
    const input = env.input as FakeInputElement;
    input.setAttribute('aria-label', 'Ask Meta AI');
    const loginButton = new FakeElement(env.document, 'button', 'Log in');
    loginButton.setAttribute('data-testid', 'login-button');
    const inertPlaceholder = new FakeElement(env.document, 'textarea');
    inertPlaceholder.inert = true;
    inertPlaceholder.setAttribute('inert', '');
    env.detectorElements.set(META_INPUT_SELECTOR, [input]);
    env.detectorElements.set('[data-testid="login-button"]', [loginButton]);
    env.detectorElements.set(META_INERT_TEXTAREA_SELECTOR, [inertPlaceholder]);
    const handler = await installEngine(env);

    dispatchAdapter(handler, metaAdapter());

    expect(env.emitted.at(-1)).toEqual({
      v: 1,
      action: 'STATUS_REPORT',
      provider: 'meta',
      payload: { dom: 'ready', login: 'logged_in', thinking: false, bootId: 'boot1' },
    });
  });

  it('reports Meta AI logged in for an enabled visible editable guest composer and sends through it', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'input' });
    const input = env.input as FakeInputElement;
    input.setAttribute('aria-label', 'Ask Meta AI');
    env.detectorElements.set(META_INPUT_SELECTOR, [input]);
    env.detectorElements.set(META_SEND_BUTTON_SELECTOR, env.sendButton ? [env.sendButton] : []);
    const prompt = 'guest Meta composer should send';
    let submitted = '';
    if (env.sendButton) {
      env.sendButton.onClick = () => {
        submitted = input.value;
        input.setVisibleText('');
      };
    }
    const handler = await installEngine(env);
    dispatchAdapter(handler, metaAdapter());

    expect(env.emitted.at(-1)).toEqual({
      v: 1,
      action: 'STATUS_REPORT',
      provider: 'meta',
      payload: { dom: 'ready', login: 'logged_in', thinking: false, bootId: 'boot1' },
    });

    send(handler, prompt, 'meta');
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS + SEND_RETRY_DELAY_MS + 1);

    expect(submitted).toBe(prompt);
    expect(env.sendButton?.clickCount).toBe(1);
    expect(errorDone(env)).toBeUndefined();
  });

  it('reports Meta AI logged in for an enabled visible editable prehydration textarea', async () => {
    const env = createEnv({ inputKind: 'textarea' });
    const textarea = env.input as FakeTextAreaElement;
    textarea.setAttribute('data-ecto-composer-prehydration-input', '');
    env.detectorElements.set(META_TEXTAREA_SELECTOR, [textarea]);
    const handler = await installEngine(env);

    dispatchAdapter(handler, metaAdapter());

    expect(env.emitted.at(-1)).toEqual({
      v: 1,
      action: 'STATUS_REPORT',
      provider: 'meta',
      payload: { dom: 'ready', login: 'logged_in', thinking: false, bootId: 'boot1' },
    });
  });

  it.each([
    [
      'disabled',
      (input: FakeInputElement) => {
        input.disabled = true;
        input.setAttribute('disabled', '');
      },
    ],
    [
      'readonly',
      (input: FakeInputElement) => {
        input.readOnly = true;
        input.setAttribute('readonly', '');
      },
    ],
    [
      'aria-disabled',
      (input: FakeInputElement) => {
        input.setAttribute('aria-disabled', 'true');
      },
    ],
    [
      'aria-readonly',
      (input: FakeInputElement) => {
        input.setAttribute('aria-readonly', 'true');
      },
    ],
    [
      'hidden',
      (input: FakeInputElement) => {
        input.hidden = true;
      },
    ],
    [
      'inert',
      (input: FakeInputElement) => {
        input.inert = true;
        input.setAttribute('inert', '');
      },
    ],
    [
      'inert ancestor',
      (input: FakeInputElement, env: FakeDomEnv) => {
        const shell = new FakeElement(env.document, 'div');
        shell.inert = true;
        shell.setAttribute('inert', '');
        shell.appendChild(input);
      },
    ],
  ] as const)(
    'does not treat a %s Meta composer as a usable guest session',
    async (kind, gate) => {
      vi.useFakeTimers();
      const env = createEnv({ inputKind: 'input' });
      const input = env.input as FakeInputElement;
      input.setAttribute('aria-label', 'Ask Meta AI');
      gate(input, env);
      env.detectorElements.set(META_INPUT_SELECTOR, [input]);
      env.detectorElements.set(META_SEND_BUTTON_SELECTOR, env.sendButton ? [env.sendButton] : []);
      const handler = await installEngine(env);

      dispatchAdapter(handler, metaAdapter());

      expect(env.emitted.at(-1)).toEqual({
        v: 1,
        action: 'STATUS_REPORT',
        provider: 'meta',
        payload: { dom: 'ready', login: 'logged_out', thinking: false, bootId: 'boot1' },
      });

      send(handler, `must not use a ${kind} Meta composer`, 'meta');
      await vi.advanceTimersByTimeAsync(INPUT_SELECTOR_TIMEOUT_MS);
      await flushMicrotasks();

      expect(input.value).toBe('');
      expect(input.events).not.toContain('input');
      expect(env.sendButton?.clickCount).toBe(0);
      expect(errorDone(env)?.payload).toBe('[Error: meta input element not found]');
    },
  );

  it('does not treat a Meta send button as guest-usable when the composer is gated', async () => {
    const env = createEnv({ inputKind: 'input' });
    const input = env.input as FakeInputElement;
    input.setAttribute('aria-label', 'Ask Meta AI');
    input.disabled = true;
    input.setAttribute('disabled', '');
    env.detectorElements.set(META_INPUT_SELECTOR, [input]);
    env.detectorElements.set(META_SEND_BUTTON_SELECTOR, env.sendButton ? [env.sendButton] : []);
    env.detectorElements.set('button[aria-label="Send"]', env.sendButton ? [env.sendButton] : []);
    const handler = await installEngine(env);

    dispatchAdapter(handler, metaAdapter());

    expect(env.emitted.at(-1)).toEqual({
      v: 1,
      action: 'STATUS_REPORT',
      provider: 'meta',
      payload: { dom: 'ready', login: 'logged_out', thinking: false, bootId: 'boot1' },
    });
  });

  it('reports Meta AI blocked for a challenge and refuses send without mutating the composer', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'input' });
    const input = env.input as FakeInputElement;
    input.setAttribute('aria-label', 'Ask Meta AI');
    env.detectorElements.set(META_INPUT_SELECTOR, [input]);
    env.cloudflareChallenge = true;
    const handler = await installEngine(env);

    dispatchAdapter(handler, metaAdapter());

    expect(env.emitted.at(-1)).toEqual({
      v: 1,
      action: 'STATUS_REPORT',
      provider: 'meta',
      payload: { dom: 'ready', login: 'blocked', thinking: false, bootId: 'boot1' },
    });

    send(handler, 'must not land on a blocked Meta composer', 'meta');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS + SEND_RETRY_DELAY_MS);

    expect(input.value).toBe('');
    expect(env.sendButton?.clickCount).toBe(0);
    expect(errorDone(env)?.payload).toBe('[Error: meta security challenge is active]');
  });

  it('does not treat a Meta stop control as proof of an editable composer', async () => {
    const env = createEnv({ inputKind: 'input' });
    const input = env.input as FakeInputElement;
    input.setAttribute('aria-label', 'Ask Meta AI');
    env.detectorElements.set(META_INPUT_SELECTOR, [input]);
    const handler = await installEngine(env);
    dispatchAdapter(handler, metaAdapter());

    expect(env.emitted.at(-1)).toMatchObject({
      action: 'STATUS_REPORT',
      provider: 'meta',
      payload: { login: 'logged_in', thinking: false },
    });

    env.detectorElements.set(META_INPUT_SELECTOR, []);
    env.detectorElements.set(META_STOP_BUTTON_SELECTOR, [new FakeElement(env.document, 'button')]);
    handler({ v: 1, action: 'CHECK_STATUS', provider: 'meta' } as BridgeMessage);

    expect(env.emitted.at(-1)).toEqual({
      v: 1,
      action: 'STATUS_REPORT',
      provider: 'meta',
      payload: { dom: 'ready', login: 'logged_out', thinking: true, bootId: 'boot1' },
    });
  });

  it('refuses Meta activation when the composer becomes readonly after draft staging', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'input' });
    const input = env.input as FakeInputElement;
    env.detectorElements.set(META_INPUT_SELECTOR, [input]);
    env.detectorElements.set(META_SEND_BUTTON_SELECTOR, env.sendButton ? [env.sendButton] : []);
    const handler = await installEngine(env);
    dispatchAdapter(handler, metaAdapter());

    send(handler, 'draft before composer locks', 'meta');
    await flushMicrotasks();
    expect(input.value).toBe('draft before composer locks');
    input.readOnly = true;
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS + INPUT_SELECTOR_TIMEOUT_MS + 1);

    expect(env.sendButton?.clickCount).toBe(0);
    expect(keyEventCount(input)).toBe(0);
    expect(errorDone(env)?.payload).toBe('[Error: meta input disappeared before send]');
  });

  it('clicks Meta AI stop when the host stops the provider', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'input' });
    const input = env.input as FakeInputElement;
    input.setAttribute('aria-label', 'Ask Meta AI');
    env.detectorElements.set(META_INPUT_SELECTOR, [input]);
    const stopButton = new FakeElement(env.document, 'button');
    env.detectorElements.set(META_STOP_BUTTON_SELECTOR, [stopButton]);
    const handler = await installEngine(env);
    dispatchAdapter(handler, metaAdapter());

    send(handler, 'long-running Meta request', 'meta');
    await flushMicrotasks();
    const engine = (window as unknown as { __MAC_ENGINE__?: { stop?: () => void } }).__MAC_ENGINE__;
    engine?.stop?.();

    expect(stopButton.clickCount).toBe(1);
  });

  it('fills the current Grok textarea without clicking SEND', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const textarea = env.input as FakeTextAreaElement;
    textarea.setAttribute('aria-label', 'Ask Grok anything');
    env.detectorElements.set(GROK_TEXTAREA_SELECTORS[1], [textarea]);
    const prompt = '草稿：**不要送出** 🧪';
    const inputEventValues: string[] = [];
    textarea.onDispatch = (event) => {
      if (event.type === 'input') inputEventValues.push(textarea.value);
    };
    const handler = await installEngine(env);
    dispatchAdapter(handler, grokAdapterWithoutTextarea());

    fill(handler, prompt);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS + SEND_RETRY_DELAY_MS + SEND_BUTTON_SELECTOR_TIMEOUT_MS + 1);

    expect(textarea.value).toBe(prompt);
    expect(inputEventValues).toEqual([prompt]);
    expect(env.sendButton?.clickCount).toBe(0);
    expect(errorDone(env)).toBeUndefined();
  });

  it('restores the exact prompt into a remounted current Grok textarea before activation', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const original = env.input as FakeTextAreaElement;
    original.setAttribute('aria-label', 'Ask Grok anything');
    env.detectorElements.set(GROK_TEXTAREA_SELECTORS[0], [original]);
    const prompt = '重新掛載後仍保留 **Markdown** 與 emoji 🌌';
    const handler = await installEngine(env);
    dispatchAdapter(handler, grokAdapterWithoutTextarea());

    send(handler, prompt);
    await flushMicrotasks();
    expect(original.value).toBe(prompt);

    const remounted = new FakeTextAreaElement(env.document, 'textarea');
    remounted.setAttribute('aria-label', 'Ask Grok anything');
    const remountedInputValues: string[] = [];
    remounted.onDispatch = (event) => {
      if (event.type === 'input') remountedInputValues.push(remounted.value);
    };
    env.input = remounted;
    env.detectorElements.set(GROK_TEXTAREA_SELECTORS[0], [remounted]);
    let submitted = '';
    if (env.sendButton) {
      env.sendButton.onClick = () => {
        submitted = remounted.value;
        remounted.setVisibleText('');
      };
    }

    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS + SEND_RETRY_DELAY_MS + 1);

    expect(submitted).toBe(prompt);
    expect(remountedInputValues).toEqual([prompt]);
    expect(env.sendButton?.clickCount).toBe(1);
    expect(errorDone(env)).toBeUndefined();
  });

  it('restores the exact Grok prompt when the textarea remounts during send-button lookup', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea', sendButton: null });
    const original = env.input as FakeTextAreaElement;
    original.setAttribute('aria-label', 'Ask Grok anything');
    env.detectorElements.set(GROK_TEXTAREA_SELECTORS[0], [original]);
    const prompt = '按鈕等待期間重掛載：**完整保留** 🌠';
    const handler = await installEngine(env);
    dispatchAdapter(handler, grokAdapterWithoutTextarea());

    send(handler, prompt);
    await flushMicrotasks();
    expect(original.value).toBe(prompt);

    // Activation has validated the original textarea and is now waiting for a send button.
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);

    const remounted = new FakeTextAreaElement(env.document, 'textarea');
    remounted.setAttribute('aria-label', 'Ask Grok anything');
    const remountedInputValues: string[] = [];
    remounted.onDispatch = (event) => {
      if (event.type === 'input') remountedInputValues.push(remounted.value);
    };
    env.input = remounted;
    env.detectorElements.set(GROK_TEXTAREA_SELECTORS[0], [remounted]);

    let submitted = '';
    const lateButton = new FakeElement(env.document, 'button');
    lateButton.onClick = () => {
      submitted = remounted.value;
      remounted.setVisibleText('');
    };
    env.sendButton = lateButton;

    await vi.advanceTimersByTimeAsync(SELECTOR_RETRY_INTERVAL_MS);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(SEND_RETRY_DELAY_MS + 1);

    expect(submitted).toBe(prompt);
    expect(remountedInputValues).toEqual([prompt]);
    expect(lateButton.clickCount).toBe(1);
    expect(errorDone(env)).toBeUndefined();
  });

  it('uses the newest of two overlapping visible Grok textareas', async () => {
    const env = createEnv({ inputKind: 'textarea' });
    const older = env.input as FakeTextAreaElement;
    older.setAttribute('aria-label', 'Ask Grok anything');
    const newest = new FakeTextAreaElement(env.document, 'textarea');
    newest.setAttribute('aria-label', 'Ask Grok anything');
    env.input = newest;
    env.detectorElements.set(GROK_TEXTAREA_SELECTORS[0], [older, newest]);
    const handler = await installEngine(env);
    dispatchAdapter(handler, grokAdapterWithoutTextarea());

    fill(handler, '只應寫入最新的 composer');
    await flushMicrotasks();

    expect(older.value).toBe('');
    expect(older.events).not.toContain('input');
    expect(newest.value).toBe('只應寫入最新的 composer');
    expect(newest.events).toContain('input');
    expect(env.sendButton?.clickCount).toBe(0);
  });

  it('reports the Gemini Google sorry page as blocked', async () => {
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    vi.stubGlobal('location', {
      href: 'https://www.google.com/sorry/index?continue=https%3A%2F%2Fgemini.google.com%2Fapp',
      hostname: 'www.google.com',
      pathname: '/sorry/index',
    });

    dispatchAdapter(handler, { provider: 'gemini', loginDetectors: ['.ql-editor'], loggedOutDetectors: [] });

    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'STATUS_REPORT',
      provider: 'gemini',
      payload: { dom: 'ready', login: 'blocked', thinking: false, bootId: 'boot1' },
    });
  });

  it('retryLookup polls until a lookup succeeds', async () => {
    vi.useFakeTimers();
    vi.resetModules();
    const { retryLookup } = await import('../../injected/engine');
    let attempts = 0;

    const result = retryLookup(
      () => {
        attempts += 1;
        return attempts === 3 ? 'ready' : null;
      },
      { intervalMs: 10, timeoutMs: 50 },
    );

    await vi.advanceTimersByTimeAsync(20);
    await expect(result).resolves.toBe('ready');
    expect(attempts).toBe(3);
  });

  it('retryLookup returns null after the bounded timeout', async () => {
    vi.useFakeTimers();
    vi.resetModules();
    const { retryLookup } = await import('../../injected/engine');
    let attempts = 0;

    const result = retryLookup(
      () => {
        attempts += 1;
        return null;
      },
      { intervalMs: 10, timeoutMs: 25 },
    );

    await vi.advanceTimersByTimeAsync(25);
    await expect(result).resolves.toBeNull();
    expect(attempts).toBeGreaterThan(1);
  });

  it('recognizes a rendered copy of the pending prompt without hiding a substantive answer', async () => {
    vi.resetModules();
    const { isLikelyPromptEcho } = await import('../../injected/engine');

    expect(
      isLikelyPromptEcho(
        '請比較 A 與 B。\n\n完整內容',
        '請比較 **A** 與 `B`。\n\n---\n\n完整內容',
      ),
    ).toBe(true);
    expect(isLikelyPromptEcho('你好', '你好')).toBe(true);
    expect(isLikelyPromptEcho('結論：A 較適合，原因是成本較低。', '請比較 A 與 B。')).toBe(false);
  });

  it('lets assertInputLanded pass when the injected text is visible', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler);

    send(handler, 'hello');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);

    expect(env.input.textContent).toBe('hello');
    expect(env.sendButton?.clickCount).toBe(1);
    expect(errorDone(env)).toBeUndefined();
  });

  it('routes assertInputLanded failure through error-as-DONE', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'contenteditable' });
    env.document.execCommandResult = true;
    env.document.execCommandMutates = false;
    const handler = await installEngine(env);
    dispatchAdapter(handler);

    send(handler, 'hello');
    await flushMicrotasks();

    expect(errorDone(env)?.payload).toBe('[Error: grok input injection failed: default left editor empty after injection]');
    expect(env.sendButton?.clickCount).toBe(0);
  });

  it('routes execCommand injection failure through error-as-DONE', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'contenteditable' });
    env.document.execCommandResult = false;
    const handler = await installEngine(env);
    dispatchAdapter(handler);

    send(handler, 'hello');
    await flushMicrotasks();

    expect(errorDone(env)?.payload).toBe('[Error: grok input injection failed: execCommand insertText returned false]');
  });

  it('keeps the original pre-send budget while async strategies finish', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'contenteditable' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, { inputStrategy: 'quill-angular' });

    send(handler, 'hello');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS - 1);
    expect(env.sendButton?.clickCount).toBe(0);

    await vi.advanceTimersByTimeAsync(1);
    expect(env.sendButton?.clickCount).toBe(1);
  });

  it('uses the ProseMirror paste result once without duplicating the prompt', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'contenteditable' });
    env.input.onDispatch = (event) => {
      if (event.type === 'paste') {
        const clipboardEvent = event as unknown as FakeClipboardEvent;
        env.input.setVisibleText(`${env.input.textContent}${clipboardEvent.clipboardData?.getData('text/plain') ?? ''}`);
      }
    };
    const handler = await installEngine(env);
    dispatchAdapter(handler, { inputStrategy: 'prosemirror-paste' });

    send(handler, 'one prompt');
    await flushMicrotasks();

    expect(env.input.textContent).toBe('one prompt');
  });

  it('falls back to one direct ProseMirror draft when synthetic paste is ignored', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'contenteditable' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, { inputStrategy: 'prosemirror-paste' });

    send(handler, 'fallback prompt');
    await flushMicrotasks();

    expect(env.input.textContent).toBe('fallback prompt');
  });

  it('replaces mismatched stale editor text before sending with the ProseMirror strategy', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'contenteditable' });
    env.input.setVisibleText('stale editor draft');
    const handler = await installEngine(env);
    dispatchAdapter(handler, { provider: 'chatgpt', inputStrategy: 'prosemirror-paste' });

    send(handler, 'fresh ChatGPT prompt', 'chatgpt');
    await flushMicrotasks();

    expect(env.input.textContent).toBe('fresh ChatGPT prompt');
    expect(errorDone(env)).toBeUndefined();

    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    expect(env.sendButton?.clickCount).toBe(1);
  });

  it('falls back from a missing send button to one Enter target on the shortened budget', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea', sendButton: null });
    const activeChild = new FakeElement(env.document, 'span');
    env.input.appendChild(activeChild);
    env.input.focusTarget = activeChild;
    const handler = await installEngine(env);
    dispatchAdapter(handler);

    send(handler, 'hello');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS + SEND_BUTTON_SELECTOR_TIMEOUT_MS - 1);
    expect(keyEventCount(activeChild)).toBe(0);
    expect(keyEventCount(env.input)).toBe(0);

    await vi.advanceTimersByTimeAsync(1);
    expect(keyEventCount(activeChild)).toBe(3);
    expect(keyEventCount(env.input)).toBe(0);
  });

  it('does not dispatch Enter to another editor that took focus', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea', sendButton: null });
    const other = new FakeTextAreaElement(env.document, 'textarea');
    env.input.focusTarget = other;
    const handler = await installEngine(env);
    dispatchAdapter(handler);
    send(handler, 'hello');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS + SEND_BUTTON_SELECTOR_TIMEOUT_MS);
    expect(keyEventCount(other)).toBe(0);
    expect(keyEventCount(env.input)).toBe(3);
  });

  it('uses the current ChatGPT composer submit control when the frozen adapter selector misses', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea', sendButton: null });
    const liveSubmit = new FakeElement(env.document, 'button');
    env.detectorElements.set(CHATGPT_COMPOSER_SUBMIT_SELECTOR, [liveSubmit]);
    const handler = await installEngine(env);
    dispatchAdapter(handler, { provider: 'chatgpt' });

    send(handler, 'submit through the current composer control', 'chatgpt');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);

    expect(liveSubmit.clickCount).toBe(1);
    expect(keyEventCount(env.input)).toBe(0);
  });

  it('tries the input Enter target only if the active target dispatch fails', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea', sendButton: null });
    const activeChild = new FakeElement(env.document, 'span');
    activeChild.dispatchThrowTypes.add('keydown');
    env.input.appendChild(activeChild);
    env.input.focusTarget = activeChild;
    const handler = await installEngine(env);
    dispatchAdapter(handler);

    send(handler, 'hello');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS + SEND_BUTTON_SELECTOR_TIMEOUT_MS);

    expect(keyEventCount(activeChild)).toBe(1);
    expect(keyEventCount(env.input)).toBe(3);
  });

  it('keeps waiting when ChatGPT consumes the final Enter fallback and starts sending', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const prompt = 'long ChatGPT prompt';
    let sendStarted = false;
    env.input.dispatchReturn = false;
    env.input.onDispatch = (event) => {
      if (event.type !== 'keydown' || sendStarted) return;
      sendStarted = true;
      env.input.setVisibleText('');
      env.userMessages = [new FakeElement(env.document, 'div', prompt)];
      env.responses = [new FakeElement(env.document, 'div', 'answer started')];
    };
    const handler = await installEngine(env);
    dispatchAdapter(handler, { provider: 'chatgpt' });

    send(handler, prompt, 'chatgpt');
    await vi.advanceTimersByTimeAsync(
      PRE_SEND_DELAY_MS + CHATGPT_INITIAL_SEND_CONFIRMATION_DELAY_MS + CHATGPT_FALLBACK_SEND_CONFIRMATION_DELAY_MS,
    );

    expect(env.sendButton?.clickCount).toBe(2);
    expect(keyEventCount(env.input)).toBe(3);
    expect(env.input.textContent).toBe('');
    expect(errorDone(env)).toBeUndefined();

    await vi.advanceTimersByTimeAsync(CHATGPT_FALLBACK_SEND_CONFIRMATION_DELAY_MS);
    expect(errorDone(env)).toBeUndefined();
  });

  it('restores a staged ChatGPT prompt into a composer that remounts before activation', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const originalInput = env.input;
    const handler = await installEngine(env);
    dispatchAdapter(handler, { provider: 'chatgpt' });

    send(handler, 'prompt survives remount', 'chatgpt');
    await flushMicrotasks();
    const remountedInput = new FakeTextAreaElement(env.document, 'textarea');
    env.input = remountedInput;
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);

    expect(originalInput.textContent).toBe('prompt survives remount');
    expect(remountedInput.textContent).toBe('prompt survives remount');
    expect(env.sendButton?.clickCount).toBe(1);
    expect(errorDone(env)).toBeUndefined();
  });

  it('fails closed when ChatGPT clears the composer without a matching user turn', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    if (env.sendButton) env.sendButton.onClick = () => env.input.setVisibleText('');
    const handler = await installEngine(env);
    dispatchAdapter(handler, { provider: 'chatgpt' });

    send(handler, 'unconfirmed prompt', 'chatgpt');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS + 4_000);

    expect(errorDone(env)).toBeUndefined();

    await vi.advanceTimersByTimeAsync(CHATGPT_INITIAL_SEND_CONFIRMATION_DELAY_MS - 4_000);

    expect(env.sendButton?.clickCount).toBe(1);
    expect(keyEventCount(env.input)).toBe(0);
    expect(errorDone(env)?.payload).toBe(
      '[Error: chatgpt send could not be confirmed; composer cleared before a matching user turn appeared]',
    );
  });

  it('accepts a cleared ChatGPT composer only after the matching user turn appears', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const prompt = 'confirmed prompt';
    if (env.sendButton) {
      env.sendButton.onClick = () => {
        env.input.setVisibleText('');
        env.userMessages = [new FakeElement(env.document, 'div', prompt)];
      };
    }
    const handler = await installEngine(env);
    dispatchAdapter(handler, { provider: 'chatgpt' });

    send(handler, prompt, 'chatgpt');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS + CHATGPT_INITIAL_SEND_CONFIRMATION_DELAY_MS);

    expect(env.sendButton?.clickCount).toBe(1);
    expect(errorDone(env)).toBeUndefined();
  });

  it('retries an optimistic ChatGPT user turn while an idle exact draft remains in the composer', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const prompt = 'optimistic bubble must not confirm an unconsumed draft';
    if (env.sendButton) {
      env.sendButton.onClick = () => {
        if (env.sendButton?.clickCount === 1) {
          env.userMessages = [new FakeElement(env.document, 'div', prompt)];
          return;
        }
        env.input.setVisibleText('');
      };
    }
    const handler = await installEngine(env);
    dispatchAdapter(handler, { provider: 'chatgpt' });

    send(handler, prompt, 'chatgpt');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    expect(env.sendButton?.clickCount).toBe(1);
    expect(env.input.textContent).toBe(prompt);

    await vi.advanceTimersByTimeAsync(CHATGPT_INITIAL_SEND_CONFIRMATION_DELAY_MS);

    expect(env.sendButton?.clickCount).toBe(2);
    expect(env.input.textContent).toBe('');
    expect(errorDone(env)).toBeUndefined();

    await vi.advanceTimersByTimeAsync(CHATGPT_FALLBACK_SEND_CONFIRMATION_DELAY_MS);
    expect(env.sendButton?.clickCount).toBe(2);
    expect(keyEventCount(env.input)).toBe(0);
    expect(errorDone(env)).toBeUndefined();
  });

  it('never retries an optimistic ChatGPT draft while native generation is visible', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const prompt = 'do not interrupt an accepted Astra turn';
    if (env.sendButton) {
      env.sendButton.onClick = () => {
        env.userMessages = [new FakeElement(env.document, 'div', prompt)];
        const turn = new FakeElement(env.document, 'article');
        const response = new FakeElement(env.document, 'p', 'Pro thinking');
        turn.appendChild(response);
        env.detectorElements.set(CHATGPT_TURN_SELECTOR, [turn]);
        env.responses = [response];
      };
    }
    const handler = await installEngine(env);
    dispatchAdapter(handler, { provider: 'chatgpt' });

    send(handler, prompt, 'chatgpt');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS + CHATGPT_INITIAL_SEND_CONFIRMATION_DELAY_MS);

    expect(env.sendButton?.clickCount).toBe(1);
    expect(env.input.textContent).toBe(prompt);
    expect(errorDone(env)).toBeUndefined();

    await vi.advanceTimersByTimeAsync(CHATGPT_FALLBACK_SEND_CONFIRMATION_DELAY_MS * 3);
    expect(env.sendButton?.clickCount).toBe(1);
    expect(keyEventCount(env.input)).toBe(0);
    expect(errorDone(env)).toBeUndefined();
  });

  it('accepts a ChatGPT user turn rendered from the Markdown prompt', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const prompt = '# Review\nUse **the source** at [Docs](https://example.com/docs).';
    if (env.sendButton) {
      env.sendButton.onClick = () => {
        env.input.setVisibleText('');
        env.userMessages = [new FakeElement(env.document, 'div', 'Review\nUse the source at Docs.')];
      };
    }
    const handler = await installEngine(env);
    dispatchAdapter(handler, { provider: 'chatgpt' });

    send(handler, prompt, 'chatgpt');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS + CHATGPT_INITIAL_SEND_CONFIRMATION_DELAY_MS);

    expect(env.sendButton?.clickCount).toBe(1);
    expect(errorDone(env)).toBeUndefined();
  });

  it('anchors a long ChatGPT handoff whose live user turn is collapsed behind Show more', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const prompt = `<response-language-policy version="1">${'Keep the exact long handoff context. '.repeat(80)}</response-language-policy>`;
    const collapsedPrompt = `${prompt.slice(0, 240)}Show more`;
    if (env.sendButton) {
      env.sendButton.onClick = () => {
        env.input.setVisibleText('');
        env.userMessages = [new FakeElement(env.document, 'div', collapsedPrompt)];
      };
    }
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      provider: 'chatgpt',
      timing: {
        doneDelayMs: 10,
        chunkDebounceMs: 0,
        statusIntervalMs: 1_000_000,
        backupPollMs: 10,
      },
    });

    send(handler, prompt, 'chatgpt');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);

    const turn = new FakeElement(env.document, 'article');
    const copyButton = new FakeElement(env.document, 'button');
    copyButton.setAttribute('data-testid', CHATGPT_COPY_BUTTON_TEST_ID);
    const response = new FakeElement(env.document, 'div', 'answer after the collapsed long handoff');
    turn.appendChild(response);
    turn.appendChild(copyButton);
    env.detectorElements.set(CHATGPT_TURN_SELECTOR, [turn]);
    env.responses = [response];

    await vi.advanceTimersByTimeAsync(
      CHATGPT_TERMINAL_STABLE_MS + CHATGPT_TERMINAL_SAMPLE_INTERVAL_MS + 100,
    );

    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'RESPONSE_DONE',
      provider: 'chatgpt',
      payload: 'answer after the collapsed long handoff',
    });
    expect(errorDone(env)).toBeUndefined();
  });

  it('anchors the current ChatGPT user-message testid when the legacy role selector is absent', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const prompt = 'anchor the current ChatGPT user turn';
    if (env.sendButton) {
      env.sendButton.onClick = () => {
        env.input.setVisibleText('');
        env.detectorElements.set(CHATGPT_USER_MESSAGE_TESTID_SELECTOR, [
          new FakeElement(env.document, 'div', prompt),
        ]);
      };
    }
    const handler = await installEngine(env);
    dispatchAdapter(handler, { provider: 'chatgpt' });

    send(handler, prompt, 'chatgpt');
    await vi.advanceTimersByTimeAsync(
      PRE_SEND_DELAY_MS + CHATGPT_INITIAL_SEND_CONFIRMATION_DELAY_MS,
    );

    expect(env.sendButton?.clickCount).toBe(1);
    expect(errorDone(env)).toBeUndefined();
  });

  it('injects and confirms the exact 15,917-character ChatGPT handoff after a composer remount', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const markdownPrefix =
      '# 長篇交接測試\n請核對 **Unicode 中文**、`inline-code`、引號「完整」與 [官方文件](https://example.com/docs?q=1)。\n```ts\nconst quote = "保留";\n```\n';
    const renderedPrefix =
      '長篇交接測試\n請核對 Unicode 中文、inline-code、引號「完整」與 官方文件。\nconst quote = "保留";\n';
    const targetLength = 15_917;
    const filler = '多語內容ABC123\n'.repeat(Math.ceil((targetLength - markdownPrefix.length) / 11));
    const suffix = filler.slice(0, targetLength - markdownPrefix.length);
    const prompt = markdownPrefix + suffix;
    const renderedPrompt = renderedPrefix + suffix;
    expect(prompt).toHaveLength(targetLength);

    let submitted = '';
    if (env.sendButton) {
      env.sendButton.onClick = () => {
        submitted = env.input.textContent;
        env.input.setVisibleText('');
        env.userMessages = [new FakeElement(env.document, 'div', renderedPrompt)];
      };
    }
    const originalInput = env.input;
    const handler = await installEngine(env);
    dispatchAdapter(handler, { provider: 'chatgpt' });

    send(handler, prompt, 'chatgpt');
    await flushMicrotasks();
    env.input = new FakeTextAreaElement(env.document, 'textarea');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);

    expect(originalInput.textContent).toBe(prompt);
    expect(submitted).toBe(prompt);
    expect(submitted).toHaveLength(targetLength);
    expect(env.sendButton?.clickCount).toBe(1);

    await vi.advanceTimersByTimeAsync(CHATGPT_INITIAL_SEND_CONFIRMATION_DELAY_MS);
    expect(env.sendButton?.clickCount).toBe(1);
    expect(errorDone(env)).toBeUndefined();
  });

  it('anchors a ChatGPT retry response after its new matching user turn', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const prompt = 'retry after stopped response';
    env.responses = [new FakeElement(env.document, 'div', 'stopped previous answer')];
    let stoppedResponseRemount: FakeElement | undefined;
    if (env.sendButton) {
      env.sendButton.onClick = () => {
        if (env.sendButton?.clickCount === 1) {
          stoppedResponseRemount = new FakeElement(env.document, 'div', 'stopped previous answer keeps mutating');
          env.responses = [stoppedResponseRemount];
          return;
        }
        env.input.setVisibleText('');
        env.userMessages = [new FakeElement(env.document, 'div', prompt)];
      };
    }
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      provider: 'chatgpt',
      timing: {
        doneDelayMs: 10,
        chunkDebounceMs: 0,
        statusIntervalMs: 1_000_000,
        backupPollMs: 10,
      },
    });

    send(handler, prompt, 'chatgpt');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    expect(env.sendButton?.clickCount).toBe(1);

    await vi.advanceTimersByTimeAsync(CHATGPT_INITIAL_SEND_CONFIRMATION_DELAY_MS);
    expect(env.sendButton?.clickCount).toBe(2);
    expect(env.emitted.some((message) => message.payload === stoppedResponseRemount?.textContent)).toBe(false);

    const turn = new FakeElement(env.document, 'article');
    const copyButton = new FakeElement(env.document, 'button');
    copyButton.setAttribute('data-testid', CHATGPT_COPY_BUTTON_TEST_ID);
    const retriedResponse = new FakeElement(env.document, 'div', 'answer for the retried prompt');
    turn.appendChild(retriedResponse);
    turn.appendChild(copyButton);
    env.detectorElements.set(CHATGPT_TURN_SELECTOR, [turn]);
    env.responses = [
      stoppedResponseRemount as FakeElement,
      retriedResponse,
    ];
    await vi.advanceTimersByTimeAsync(CHATGPT_TERMINAL_STABLE_MS + CHATGPT_TERMINAL_SAMPLE_INTERVAL_MS + 100);

    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'RESPONSE_DONE',
      provider: 'chatgpt',
      payload: 'answer for the retried prompt',
    });
    expect(env.emitted.some((message) => message.payload === 'stopped previous answer keeps mutating')).toBe(false);
  });

  it('does not activate a retry when the first ChatGPT send is confirmed during lookup', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const prompt = 'confirmation races retry lookup';
    const firstButton = env.sendButton;
    const handler = await installEngine(env);
    dispatchAdapter(handler, { provider: 'chatgpt' });

    send(handler, prompt, 'chatgpt');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    expect(firstButton?.clickCount).toBe(1);

    // Make the retry's send-button lookup wait. While it is awaiting, the first click finally
    // commits and ChatGPT mounts the matching user turn.
    env.sendButton = null;
    await vi.advanceTimersByTimeAsync(CHATGPT_INITIAL_SEND_CONFIRMATION_DELAY_MS);
    env.input.setVisibleText('');
    env.userMessages = [new FakeElement(env.document, 'div', prompt)];
    await vi.advanceTimersByTimeAsync(SEND_BUTTON_SELECTOR_TIMEOUT_MS);

    expect(firstButton?.clickCount).toBe(1);
    expect(keyEventCount(env.input)).toBe(0);
    expect(env.input.textContent).toBe('');
    expect(errorDone(env)).toBeUndefined();
  });

  it('does not treat a remounted old matching ChatGPT user turn as a new send', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const prompt = 'same prompt';
    env.userMessages = [new FakeElement(env.document, 'div', prompt)];
    if (env.sendButton) {
      env.sendButton.onClick = () => {
        env.input.setVisibleText('');
        env.userMessages = [new FakeElement(env.document, 'div', prompt)];
      };
    }
    const handler = await installEngine(env);
    dispatchAdapter(handler, { provider: 'chatgpt' });

    send(handler, prompt, 'chatgpt');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS + CHATGPT_INITIAL_SEND_CONFIRMATION_DELAY_MS);

    expect(errorDone(env)?.payload).toBe(
      '[Error: chatgpt send could not be confirmed; composer cleared before a matching user turn appeared]',
    );
  });

  it('bounds ChatGPT stuck-draft recovery to an 18.8-second normal path', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, { provider: 'chatgpt' });

    send(handler, 'draft that never leaves', 'chatgpt');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS + CHATGPT_INITIAL_SEND_CONFIRMATION_DELAY_MS);

    expect(env.sendButton?.clickCount).toBe(2);
    expect(errorDone(env)).toBeUndefined();

    await vi.advanceTimersByTimeAsync(CHATGPT_FALLBACK_SEND_CONFIRMATION_DELAY_MS);
    expect(keyEventCount(env.input)).toBe(3);
    expect(errorDone(env)).toBeUndefined();

    await vi.advanceTimersByTimeAsync(CHATGPT_FALLBACK_SEND_CONFIRMATION_DELAY_MS - 1);
    expect(errorDone(env)).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);

    expect(errorDone(env)?.payload).toBe('[Error: chatgpt send was not accepted; draft is still in composer]');
  });

  it('reads a ChatGPT reply after the latched user-turn anchor detaches', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    // Older turns share this prefix, the same way the language-policy preamble matches every
    // later round, so removing the optimistic bubble does not grow the live match count.
    const prompt = `Keep the exact long handoff context. ${'context '.repeat(120)}round two question`;
    const priorTurn = new FakeElement(env.document, 'div', prompt.slice(0, 240));
    const staleAnswer = new FakeElement(env.document, 'div', 'answer already on screen before this send');
    env.userMessages = [priorTurn];
    env.responses = [staleAnswer];
    let optimistic: FakeElement | undefined;
    if (env.sendButton) {
      env.sendButton.onClick = () => {
        env.input.setVisibleText('');
        optimistic = new FakeElement(env.document, 'div', prompt);
        env.userMessages = [priorTurn, optimistic];
      };
    }
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      provider: 'chatgpt',
      thinkingDetectors: ['.thinking'],
      timing: { doneDelayMs: 100, chunkDebounceMs: 0, statusIntervalMs: 1_000_000, backupPollMs: 1_000_000 },
    });

    send(handler, prompt, 'chatgpt');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS + CHATGPT_INITIAL_SEND_CONFIRMATION_DELAY_MS);

    expect(env.sendButton?.clickCount).toBe(1);
    expect(errorDone(env)).toBeUndefined();
    expect(optimistic?.isConnected).toBe(true);

    optimistic!.isConnected = false;
    env.userMessages = [priorTurn];
    env.thinking = true;
    FakeMutationObserver.notify();
    env.thinking = false;
    FakeMutationObserver.notify();

    expect(env.emitted.some((message) => message.payload === staleAnswer.textContent)).toBe(false);
    expect(env.emitted.some((message) => message.action === 'RESPONSE_CHUNK')).toBe(false);

    const turn = new FakeElement(env.document, 'article');
    const copyButton = new FakeElement(env.document, 'button');
    copyButton.setAttribute('data-testid', CHATGPT_COPY_BUTTON_TEST_ID);
    const response = new FakeElement(env.document, 'div', 'reply that stayed visible after the bubble detached');
    turn.appendChild(response);
    turn.appendChild(copyButton);
    env.detectorElements.set(CHATGPT_TURN_SELECTOR, [turn]);
    env.responses = [staleAnswer, response];
    FakeMutationObserver.notify();

    await vi.advanceTimersByTimeAsync(CHATGPT_TERMINAL_STABLE_MS - 1);
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(CHATGPT_TERMINAL_SAMPLE_INTERVAL_MS + 1);

    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'RESPONSE_CHUNK',
      provider: 'chatgpt',
      payload: 'reply that stayed visible after the bubble detached',
    });
    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'RESPONSE_DONE',
      provider: 'chatgpt',
      payload: 'reply that stayed visible after the bubble detached',
    });
    expect(env.emitted.some((message) => message.payload === staleAnswer.textContent)).toBe(false);
    expect(errorDone(env)).toBeUndefined();
  });

  it('completes a ChatGPT reply when generation is observed and no user-turn anchor resolves', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      provider: 'chatgpt',
      thinkingDetectors: ['.thinking'],
      timing: { doneDelayMs: 100, chunkDebounceMs: 0, statusIntervalMs: 1_000_000, backupPollMs: 1_000_000 },
    });

    send(handler, 'question whose user turn never mounts', 'chatgpt');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    expect(env.sendButton?.clickCount).toBe(1);
    expect(env.userMessages).toHaveLength(0);

    env.thinking = true;
    FakeMutationObserver.notify();
    env.thinking = false;

    const turn = new FakeElement(env.document, 'article');
    const copyButton = new FakeElement(env.document, 'button');
    copyButton.setAttribute('data-testid', CHATGPT_COPY_BUTTON_TEST_ID);
    const response = new FakeElement(env.document, 'div', 'reply captured without a user-turn anchor');
    turn.appendChild(response);
    turn.appendChild(copyButton);
    env.detectorElements.set(CHATGPT_TURN_SELECTOR, [turn]);
    env.responses = [response];
    FakeMutationObserver.notify();

    await vi.advanceTimersByTimeAsync(CHATGPT_TERMINAL_STABLE_MS - 1);
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(CHATGPT_TERMINAL_SAMPLE_INTERVAL_MS + 1);

    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'RESPONSE_CHUNK',
      provider: 'chatgpt',
      payload: 'reply captured without a user-turn anchor',
    });
    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'RESPONSE_DONE',
      provider: 'chatgpt',
      payload: 'reply captured without a user-turn anchor',
    });
    expect(errorDone(env)).toBeUndefined();
  });

  it.each([
    { stage: 'first click', elapsed: 0, delay: CHATGPT_INITIAL_SEND_CONFIRMATION_DELAY_MS, clicks: 1, keys: 0 },
    { stage: 'retry click', elapsed: CHATGPT_INITIAL_SEND_CONFIRMATION_DELAY_MS, delay: CHATGPT_FALLBACK_SEND_CONFIRMATION_DELAY_MS, clicks: 2, keys: 0 },
    { stage: 'Enter fallback', elapsed: CHATGPT_INITIAL_SEND_CONFIRMATION_DELAY_MS + CHATGPT_FALLBACK_SEND_CONFIRMATION_DELAY_MS, delay: CHATGPT_FALLBACK_SEND_CONFIRMATION_DELAY_MS, clicks: 2, keys: 3 },
  ])('keeps an anchorless ChatGPT reply alive across the $stage confirmation deadline', async ({ elapsed, delay, clicks, keys }) => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      provider: 'chatgpt',
      thinkingDetectors: ['.thinking'],
      timing: { doneDelayMs: 3_000, chunkDebounceMs: 0, statusIntervalMs: 1_000_000, backupPollMs: 1_000_000 },
    });

    send(handler, 'question without a matching user bubble', 'chatgpt');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS + elapsed);
    env.input.setVisibleText('');
    env.thinking = true;
    FakeMutationObserver.notify();
    await vi.advanceTimersByTimeAsync(delay - 400);

    const turn = new FakeElement(env.document, 'article');
    const response = new FakeElement(env.document, 'div', 'Answer visible before final controls');
    turn.appendChild(response);
    env.detectorElements.set(CHATGPT_TURN_SELECTOR, [turn]);
    env.responses = [response];
    env.thinking = false;
    FakeMutationObserver.notify();
    await vi.advanceTimersByTimeAsync(400);

    expect(env.userMessages).toHaveLength(0);
    expect(env.emitted).toContainEqual({ v: 1, action: 'RESPONSE_CHUNK', provider: 'chatgpt', payload: response.textContent });
    expect(errorDone(env)).toBeUndefined();
    expect(env.emitted.filter(message => message.action === 'RESPONSE_DONE')).toHaveLength(0);
    expect(env.sendButton?.clickCount).toBe(clicks);
    expect(keyEventCount(env.input)).toBe(keys);

    response.setVisibleText('Final answer survives send confirmation');
    const copyButton = new FakeElement(env.document, 'button');
    copyButton.setAttribute('data-testid', CHATGPT_COPY_BUTTON_TEST_ID);
    turn.appendChild(copyButton);
    FakeMutationObserver.notify();
    await vi.advanceTimersByTimeAsync(3_000 + CHATGPT_TERMINAL_STABLE_MS + CHATGPT_TERMINAL_SAMPLE_INTERVAL_MS);

    expect(env.emitted.filter(message => message.action === 'RESPONSE_DONE')).toEqual([
      { v: 1, action: 'RESPONSE_DONE', provider: 'chatgpt', payload: 'Final answer survives send confirmation' },
    ]);
    expect(env.sendButton?.clickCount).toBe(clicks);
    expect(keyEventCount(env.input)).toBe(keys);
  });

  it.each(['existing element', 'remounted history', 'prompt echo', 'user message', 'no generation'] as const)(
    'does not confirm an anchorless ChatGPT send from %s', async (kind) => {
      vi.useFakeTimers();
      const env = createEnv({ inputKind: 'textarea' });
      const oldReply = new FakeElement(env.document, 'div', 'Previously displayed answer');
      env.responses = [oldReply];
      const handler = await installEngine(env);
      dispatchAdapter(handler, {
        provider: 'chatgpt',
        thinkingDetectors: ['.thinking'],
        timing: { doneDelayMs: 3_000, chunkDebounceMs: 0, statusIntervalMs: 1_000_000, backupPollMs: 1_000_000 },
      });
      const prompt = 'Current prompt must not be an answer';
      send(handler, prompt, 'chatgpt');
      await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
      env.input.setVisibleText('');
      if (kind !== 'no generation') {
        env.thinking = true;
        FakeMutationObserver.notify();
        env.thinking = false;
      }
      const candidate = kind === 'existing element' ? oldReply : new FakeElement(env.document, 'div',
        kind === 'remounted history' ? 'Previously displayed answer' : kind === 'prompt echo' ? prompt : 'Untrusted new text');
      if (kind === 'existing element') candidate.setVisibleText('Historical answer changed after send');
      if (kind === 'user message') candidate.setAttribute('data-message-author-role', 'user');
      env.responses = [candidate];
      FakeMutationObserver.notify();
      await vi.advanceTimersByTimeAsync(CHATGPT_INITIAL_SEND_CONFIRMATION_DELAY_MS);

      expect(env.emitted.filter(message => message.action === 'RESPONSE_CHUNK')).toHaveLength(0);
      expect(errorDone(env)?.payload).toBe('[Error: chatgpt send could not be confirmed; composer cleared before a matching user turn appeared]');
      expect(env.sendButton?.clickCount).toBe(1);
      expect(keyEventCount(env.input)).toBe(0);
    },
  );

  it('does not emit a pre-send ChatGPT assistant message through the anchorless fallback', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const staleAnswer = new FakeElement(env.document, 'div', 'answer that already existed at send time');
    const turn = new FakeElement(env.document, 'article');
    const copyButton = new FakeElement(env.document, 'button');
    copyButton.setAttribute('data-testid', CHATGPT_COPY_BUTTON_TEST_ID);
    turn.appendChild(copyButton);
    turn.appendChild(staleAnswer);
    env.detectorElements.set(CHATGPT_TURN_SELECTOR, [turn]);
    env.responses = [staleAnswer];
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      provider: 'chatgpt',
      thinkingDetectors: ['.thinking'],
      timing: { doneDelayMs: 100, chunkDebounceMs: 0, statusIntervalMs: 1_000_000, backupPollMs: 1_000_000 },
    });

    send(handler, 'a new question with no mounted user turn', 'chatgpt');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    env.thinking = true;
    FakeMutationObserver.notify();
    env.thinking = false;
    FakeMutationObserver.notify();
    await vi.advanceTimersByTimeAsync(CHATGPT_TERMINAL_STABLE_MS + CHATGPT_TERMINAL_SAMPLE_INTERVAL_MS + 500);

    expect(env.emitted.some((message) => message.payload === staleAnswer.textContent)).toBe(false);
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_CHUNK')).toHaveLength(0);
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(0);
  });

  it('skips retry when the composer has cleared', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler);

    send(handler, 'hello');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    env.input.setVisibleText('');
    await vi.advanceTimersByTimeAsync(SEND_RETRY_DELAY_MS);

    expect(env.sendButton?.clickCount).toBe(1);
    expect(keyEventCount(env.input)).toBe(0);
    expect(errorDone(env)).toBeUndefined();
  });

  it('skips retry when a new response has started', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler);

    send(handler, 'hello');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    env.responses = [new FakeElement(env.document, 'div', 'answer started')];
    await vi.advanceTimersByTimeAsync(SEND_RETRY_DELAY_MS);

    expect(env.sendButton?.clickCount).toBe(1);
    expect(keyEventCount(env.input)).toBe(0);
    expect(errorDone(env)).toBeUndefined();
  });

  it('retries a false-positive click, falls back to Enter, then reports the stuck draft', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler);

    send(handler, 'hello');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    await vi.advanceTimersByTimeAsync(SEND_RETRY_DELAY_MS);

    expect(env.sendButton?.clickCount).toBe(2);
    await vi.advanceTimersByTimeAsync(SEND_FINAL_VERIFY_DELAY_MS);
    expect(keyEventCount(env.input)).toBe(3);
    expect(errorDone(env)).toBeUndefined();

    await vi.advanceTimersByTimeAsync(SEND_FINAL_VERIFY_DELAY_MS);
    expect(errorDone(env)?.payload).toBe('[Error: grok send was not accepted; draft is still in composer]');
  });

  it('does not force Enter or emit error when retry sees a disabled button after a successful click', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler);

    send(handler, 'hello');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    if (env.sendButton) env.sendButton.disabled = true;
    await vi.advanceTimersByTimeAsync(SEND_RETRY_DELAY_MS);

    expect(env.sendButton?.clickCount).toBe(1);
    expect(keyEventCount(env.input)).toBe(0);
    expect(errorDone(env)).toBeUndefined();
  });

  it('surfaces send failure only after the first failed attempt and failed retry', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea', sendButton: null });
    env.input.dispatchThrowTypes.add('keydown');
    const handler = await installEngine(env);
    dispatchAdapter(handler);

    send(handler, 'hello');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS + SEND_BUTTON_SELECTOR_TIMEOUT_MS);
    expect(errorDone(env)).toBeUndefined();

    await vi.advanceTimersByTimeAsync(SEND_RETRY_DELAY_MS + SEND_BUTTON_SELECTOR_TIMEOUT_MS - 1);
    expect(errorDone(env)).toBeUndefined();

    await vi.advanceTimersByTimeAsync(1);
    expect(errorDone(env)?.payload).toBe('[Error: grok send activation failed: enter key dispatch failed]');
  });

  it('emits only one terminal error when a challenge appears during retry lookup', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea', sendButton: null });
    const handler = await installEngine(env);
    dispatchAdapter(handler);

    send(handler, 'hello');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS + SEND_BUTTON_SELECTOR_TIMEOUT_MS);
    await vi.advanceTimersByTimeAsync(SEND_RETRY_DELAY_MS);
    env.cloudflareChallenge = true;
    await vi.advanceTimersByTimeAsync(SEND_BUTTON_SELECTOR_TIMEOUT_MS);
    await flushMicrotasks();

    expect(
      env.emitted.filter(
        (message) => message.action === 'RESPONSE_DONE' && message.payload === '[Error: grok security challenge is active]',
      ),
    ).toHaveLength(1);
  });

  it('does not let a stale pre-send timer act on a later send operation', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      timing: {
        doneDelayMs: 10,
        chunkDebounceMs: 0,
        statusIntervalMs: 1_000_000,
        backupPollMs: 10,
      },
    });

    send(handler, 'first draft');
    await flushMicrotasks();
    env.responses = [new FakeElement(env.document, 'div', 'first answer')];
    await vi.advanceTimersByTimeAsync(20);
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(1);

    send(handler, 'second draft');
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);

    expect(env.input.textContent).toBe('second draft');
    expect(env.sendButton?.clickCount).toBe(1);
  });

  it('invalidates a pending native draft when stop arrives before the composer lookup resolves', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler);
    fill(handler, 'cancelled native draft');
    (window as unknown as { __MAC_ENGINE__: { stop(): void } }).__MAC_ENGINE__.stop();
    await flushMicrotasks();
    expect(env.input.textContent).not.toBe('cancelled native draft');

    send(handler, 'replacement prompt');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    expect(env.input.textContent).toBe('replacement prompt');
    expect(env.sendButton?.clickCount).toBe(1);
    expect(errorDone(env)).toBeUndefined();
  });

  it('starts each response with a fresh chunk debounce window', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      timing: { doneDelayMs: 20, chunkDebounceMs: 500, backupPollMs: 10000, statusIntervalMs: 10000 },
    });
    for (const turn of ['first', 'second']) {
      fill(handler, turn + ' question');
      await flushMicrotasks();
      env.responses.push(new FakeElement(env.document, 'div', turn + ' answer'));
      FakeMutationObserver.notify();
      await vi.advanceTimersByTimeAsync(40);
    }
    expect(env.emitted.filter(m => m.action === 'RESPONSE_CHUNK').map(m => m.payload))
      .toEqual(['first answer', 'second answer']);
  });

  it('abandons a silent response without a Stop click and accepts a later send', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler);
    send(handler, 'silent');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    const stopButton = new FakeElement(env.document, 'button');
    env.detectorElements.set(GROK_CHAT_STOP_BUTTON_SELECTOR, [stopButton]);
    handler({ v: 1, action: 'CANCEL_WORKFLOW', provider: 'grok' });
    expect(stopButton.clickCount).toBe(0);
    env.detectorElements.delete(GROK_CHAT_STOP_BUTTON_SELECTOR);
    send(handler, 'next');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    expect(env.input.textContent).toBe('next');
    expect(env.sendButton?.clickCount).toBe(2);
    expect(errorDone(env)).toBeUndefined();
  });

  it.each(['grok', 'claude', 'gemini', 'meta'] as const)('rejects a new %s send while a passively cancelled turn shows Stop', async (provider) => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, { provider, thinkingDetectors: ['.thinking'], stopButtonSelectors: ['.stop'] });
    send(handler, 'first', provider);
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    env.input.setVisibleText('');
    const stopButton = new FakeElement(env.document, 'button');
    env.detectorElements.set('.stop', [stopButton]);
    env.thinking = true;
    handler({ v: 1, action: 'CANCEL_WORKFLOW', provider });
    for (const prompt of ['next', 'retry']) {
      const beforeSend = env.emitted.length;
      send(handler, prompt, provider);
      expect(env.emitted).toHaveLength(beforeSend + 1);
      expect(env.emitted.at(-1)).toMatchObject({
        action: 'RESPONSE_DONE', provider, payload: `[Error: ${provider} send rejected: provider is still generating]`,
      });
      await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
      expect(env.input.textContent).toBe('');
      expect(env.sendButton?.clickCount).toBe(1);
    }
    stopButton.hidden = true;
    env.thinking = false;
    handler({ v: 1, action: 'CHECK_STATUS', provider });
    // Stale controls after an observed idle sample must not block sends.
    stopButton.hidden = false;
    env.thinking = true;
    send(handler, 'after idle', provider);
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    expect(env.input.textContent).toBe('after idle');
    expect(env.sendButton?.clickCount).toBe(2);
  });

  it('allows the next Gemini send when a completed progress bar persists after timeout', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      provider: 'gemini',
      thinkingDetectors: geminiAdapterSeed.thinkingDetectors,
      stopButtonSelectors: geminiAdapterSeed.stopButtonSelectors,
    });
    send(handler, 'first', 'gemini');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    env.input.setVisibleText('');
    const stopButton = new FakeElement(env.document, 'button');
    stopButton.setAttribute('aria-label', 'Stop response');
    const bar = new FakeElement(env.document, 'mat-progress-bar');
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-valuenow', '100');
    bar.setAttribute('aria-valuemax', '100');
    handler({ v: 1, action: 'CANCEL_WORKFLOW', provider: 'gemini' });
    stopButton.hidden = true;
    handler({ v: 1, action: 'CHECK_STATUS', provider: 'gemini' });
    expect(env.emitted.at(-1)).toMatchObject({ payload: { thinking: true } });

    send(handler, 'next', 'gemini');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    expect(errorDone(env)).toBeUndefined();
    expect(env.input.textContent).toBe('next');
    expect(env.sendButton?.clickCount).toBe(2);
  });

  it('forgets passive cancellation on a successful Stop click only', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler);
    send(handler, 'first');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    env.input.setVisibleText('');
    const stopButton = new FakeElement(env.document, 'button');
    env.detectorElements.set(GROK_CHAT_STOP_BUTTON_SELECTOR, [stopButton]);
    handler({ v: 1, action: 'CANCEL_WORKFLOW', provider: 'grok' });
    const engine = (window as unknown as { __MAC_ENGINE__: { stop(): void } }).__MAC_ENGINE__;
    stopButton.clickThrows = true;
    engine.stop();
    send(handler, 'still busy');
    expect(errorDone(env)?.payload).toBe('[Error: grok send rejected: provider is still generating]');
    await flushMicrotasks();
    stopButton.clickThrows = false;
    engine.stop();
    expect(stopButton.clickCount).toBe(2);
    send(handler, 'after stop');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    expect(env.input.textContent).toBe('after stop');
    expect(env.sendButton?.clickCount).toBe(2);
  });

  it('releases the page-side response lock when the host stops a timed-out provider', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler);

    send(handler, 'first draft');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    const engine = (window as unknown as { __MAC_ENGINE__?: { stop?: () => void } }).__MAC_ENGINE__;
    engine?.stop?.();
    await flushMicrotasks();

    send(handler, 'retry draft');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);

    expect(env.input.textContent).toBe('retry draft');
    expect(env.sendButton?.clickCount).toBe(2);
    expect(errorDone(env)).toBeUndefined();
  });

  it('clicks Grok\'s live chat-stop-button when the host stops the provider', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const stopButton = new FakeElement(env.document, 'button');
    env.detectorElements.set(GROK_CHAT_STOP_BUTTON_SELECTOR, [stopButton]);
    const handler = await installEngine(env);
    // The live selector is intentionally absent from the adapter payload. This proves the engine's
    // provider-specific supplement protects already installed v1.8.7 adapters too.
    dispatchAdapter(handler);

    send(handler, 'long-running request');
    await flushMicrotasks();
    const engine = (window as unknown as { __MAC_ENGINE__?: { stop?: () => void } }).__MAC_ENGINE__;
    engine?.stop?.();

    expect(stopButton.clickCount).toBe(1);
  });

  it('does not let a stale delayed finish terminate a later response wait', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      thinkingDetectors: ['.thinking'],
      timing: {
        doneDelayMs: 1_000,
        chunkDebounceMs: 0,
        statusIntervalMs: 1_000_000,
        backupPollMs: 10,
      },
    });

    env.thinking = true;
    send(handler, 'first draft');
    await flushMicrotasks();
    env.responses = [new FakeElement(env.document, 'div', 'first answer')];
    await vi.advanceTimersByTimeAsync(1_010);
    env.thinking = false;
    await vi.advanceTimersByTimeAsync(1_000);

    env.cloudflareChallenge = true;
    await vi.advanceTimersByTimeAsync(500);
    expect(errorDone(env)?.payload).toBe('[Error: grok security challenge is active]');

    env.cloudflareChallenge = false;
    await flushMicrotasks();
    send(handler, 'second draft');
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(500);

    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(1);
    expect(env.input.textContent).toBe('second draft');
  });

  it('renews the stability window when text arrives after thinking stops', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      thinkingDetectors: ['.thinking'],
      timing: {
        doneDelayMs: 100,
        chunkDebounceMs: 0,
        statusIntervalMs: 1_000_000,
        backupPollMs: 10,
      },
    });

    env.thinking = true;
    send(handler, 'draft');
    await flushMicrotasks();
    const response = new FakeElement(env.document, 'div', 'partial answer');
    env.responses = [response];
    await vi.advanceTimersByTimeAsync(110);

    env.thinking = false;
    await vi.advanceTimersByTimeAsync(1_000);
    response.textContent = 'complete answer';
    await vi.advanceTimersByTimeAsync(10);
    await vi.advanceTimersByTimeAsync(90);

    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(10);
    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'RESPONSE_DONE',
      provider: 'grok',
      payload: 'complete answer',
    });
  });

  it.each(['label', 'media'])('ignores Grok v8 thinking %s during a long pause before the answer', async (kind) => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    env.input.setAttribute('aria-label', 'Ask Grok anything');
    env.sendButton?.setAttribute('data-testid', 'chat-submit');
    const handler = await installEngine(env);
    dispatchAdapter(handler, bundledGrokAdapter());
    send(handler, 'slow answer');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    expect(env.sendButton?.clickCount).toBe(1);
    env.input.setVisibleText('');
    const wrapper = new ReplyElement(env.document, 'div');
    wrapper.setAttribute('data-testid', 'assistant-message');
    const thinking = new ReplyElement(env.document, 'div', 'Thinking...');
    thinking.setAttribute('class', 'thinking-container');
    if (kind === 'media') thinking.appendChild(new FakeImageElement(env.document, 'Spinner'));
    wrapper.appendChild(thinking);
    const body = new ReplyElement(env.document, 'div');
    body.setAttribute('class', 'response-content-markdown');
    wrapper.appendChild(body);
    env.document.body.appendChild(wrapper);
    const { backupPollMs, doneDelayMs } = grokAdapterSeed.timing;
    await vi.advanceTimersByTimeAsync(backupPollMs);
    thinking.setVisibleText('Thought for 12s');
    FakeMutationObserver.notify();
    await vi.advanceTimersByTimeAsync(doneDelayMs + backupPollMs);
    expect(env.emitted.filter(m => m.action.startsWith('RESPONSE_'))).toEqual([]);

    body.setVisibleText('First');
    const more = new ReplyElement(env.document, 'div', 'Second');
    more.setAttribute('class', 'response-content-markdown');
    wrapper.appendChild(more);
    FakeMutationObserver.notify();
    await vi.advanceTimersByTimeAsync(doneDelayMs - 1);
    expect(env.emitted.filter(m => m.action === 'RESPONSE_DONE')).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(env.emitted.filter(m => m.action.startsWith('RESPONSE_')).map(m => m.payload))
      .toEqual(['First\n\nSecond', 'First\n\nSecond']);
  });

  it('does not start the Grok completion delay on thinking alone', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      thinkingDetectors: ['.thinking'],
      timing: { doneDelayMs: 8000, chunkDebounceMs: 600, statusIntervalMs: 10000, backupPollMs: 3000 },
    });
    send(handler, 'slow answer');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    expect(env.sendButton?.clickCount).toBe(1);
    env.input.setVisibleText('');
    FakeMutationObserver.notify();
    env.thinking = true;
    FakeMutationObserver.notify();
    env.thinking = false;
    FakeMutationObserver.notify();
    await vi.advanceTimersByTimeAsync(10000);
    expect(env.emitted.filter(m => m.action.startsWith('RESPONSE_'))).toEqual([]);

    env.responses = [new ReplyElement(env.document, 'div', 'Eventually')];
    FakeMutationObserver.notify();
    await vi.advanceTimersByTimeAsync(7999);
    expect(env.emitted.filter(m => m.action === 'RESPONSE_DONE')).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(env.emitted.filter(m => m.action === 'RESPONSE_DONE').map(m => m.payload)).toEqual(['Eventually']);
  });

  it('keeps Grok Heavy in flight while the live chat-stop-button remains visible', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const stopButton = new FakeElement(env.document, 'button');
    env.detectorElements.set(GROK_CHAT_STOP_BUTTON_SELECTOR, [stopButton]);
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      timing: {
        doneDelayMs: 10,
        chunkDebounceMs: 0,
        statusIntervalMs: 1_000_000,
        backupPollMs: 10,
      },
    });

    send(handler, 'use Heavy reasoning');
    await flushMicrotasks();
    env.responses = [new FakeElement(env.document, 'div', 'intermediate Heavy answer')];
    await vi.advanceTimersByTimeAsync(20);
    await vi.advanceTimersByTimeAsync(8_000);

    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'RESPONSE_CHUNK',
      provider: 'grok',
      payload: 'intermediate Heavy answer',
    });
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(0);

    env.detectorElements.set(GROK_CHAT_STOP_BUTTON_SELECTOR, []);
    await vi.advanceTimersByTimeAsync(1_000);
    await vi.advanceTimersByTimeAsync(10);

    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'RESPONSE_DONE',
      provider: 'grok',
      payload: 'intermediate Heavy answer',
    });
  });

  it.each([false, true].flatMap((initiallyThinking) =>
    ['poll', 'mutation'].map((observation) => ({ initiallyThinking, observation })),
  ))('restarts Grok quiet time after unchanged-text generation resumes ($observation, initially thinking: $initiallyThinking)', async ({ initiallyThinking, observation }) => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const stopButton = new FakeElement(env.document, 'button');
    const setThinking = (thinking: boolean) => {
      env.detectorElements.set(GROK_CHAT_STOP_BUTTON_SELECTOR, thinking ? [stopButton] : []);
    };
    setThinking(initiallyThinking);
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      timing: {
        doneDelayMs: 8_000,
        chunkDebounceMs: 600,
        statusIntervalMs: 10_000,
        backupPollMs: 3_000,
      },
    });
    if (env.sendButton) env.sendButton.onClick = () => env.input.setVisibleText('');

    send(handler, 'multi-phase Heavy answer');
    await flushMicrotasks();
    env.responses = [new FakeElement(env.document, 'div', 'unchanged intermediate answer')];
    await vi.advanceTimersByTimeAsync(initiallyThinking ? 12_000 : 3_000);
    if (initiallyThinking) {
      setThinking(false);
      // Let the completion watcher arm its post-generation quiet timer.
      await vi.advanceTimersByTimeAsync(3_000);
    }

    setThinking(true);
    if (observation === 'mutation') FakeMutationObserver.notify();
    // A short DOM-observed phase must also reset the deadline between backup polls.
    await vi.advanceTimersByTimeAsync(observation === 'mutation' ? 400 : 3_000);
    setThinking(false);
    if (observation === 'mutation') FakeMutationObserver.notify();
    // The previous quiet deadline must not survive the resumed generation,
    // even though neither the response element nor its text changed.
    await vi.advanceTimersByTimeAsync(7_999);
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(4_001);
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toEqual([
      { v: 1, action: 'RESPONSE_DONE', provider: 'grok', payload: 'unchanged intermediate answer' },
    ]);
  });

  it.each(['poll', 'mutation'] as const)(
    'waits through two Grok generation resumes with unchanged text (%s)',
    async (observation) => {
      vi.useFakeTimers();
      const env = createEnv({ inputKind: 'textarea' });
      const stopButton = new FakeElement(env.document, 'button');
      const setThinking = (thinking: boolean) => {
        env.detectorElements.set(GROK_CHAT_STOP_BUTTON_SELECTOR, thinking ? [stopButton] : []);
      };
      const handler = await installEngine(env);
      dispatchAdapter(handler, {
        timing: {
          doneDelayMs: 8_000,
          chunkDebounceMs: 600,
          statusIntervalMs: 10_000,
          backupPollMs: 3_000,
        },
      });
      if (env.sendButton) env.sendButton.onClick = () => env.input.setVisibleText('');

      send(handler, 'two more Heavy phases');
      await flushMicrotasks();
      env.responses = [new FakeElement(env.document, 'div', 'unchanged intermediate answer')];
      await vi.advanceTimersByTimeAsync(3_000);

      for (let phase = 0; phase < 2; phase += 1) {
        setThinking(true);
        if (observation === 'mutation') FakeMutationObserver.notify();
        await vi.advanceTimersByTimeAsync(observation === 'mutation' ? 400 : 3_000);
        setThinking(false);
        if (observation === 'mutation') FakeMutationObserver.notify();
        // Cross the previous deadline while staying within this phase's quiet window.
        await vi.advanceTimersByTimeAsync(5_000);
        expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(0);
      }

      await vi.advanceTimersByTimeAsync(5_000);
      expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toEqual([
        { v: 1, action: 'RESPONSE_DONE', provider: 'grok', payload: 'unchanged intermediate answer' },
      ]);
    },
  );


  it('FILL_DRAFT inserts text without clicking send, dispatching Enter, or scheduling send retry', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler);

    fill(handler, 'draft only');
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS + SEND_RETRY_DELAY_MS + SEND_BUTTON_SELECTOR_TIMEOUT_MS + 1);

    expect(env.input.textContent).toBe('draft only');
    expect(env.sendButton?.clickCount).toBe(0);
    expect(keyEventCount(env.input)).toBe(0);
    expect(errorDone(env)).toBeUndefined();
  });

  it('FILL_DRAFT arms response capture for the later native send response', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      timing: {
        doneDelayMs: 10,
        chunkDebounceMs: 0,
        statusIntervalMs: 1_000_000,
        backupPollMs: 10,
      },
    });

    fill(handler, 'native draft');
    await flushMicrotasks();
    env.responses = [new FakeElement(env.document, 'div', 'native answer')];
    await vi.advanceTimersByTimeAsync(10);
    await vi.advanceTimersByTimeAsync(10);

    expect(env.emitted).toContainEqual({ v: 1, action: 'RESPONSE_CHUNK', provider: 'grok', payload: 'native answer' });
    expect(env.emitted).toContainEqual({ v: 1, action: 'RESPONSE_DONE', provider: 'grok', payload: 'native answer' });
  });

  it('keeps Grok history out of a native draft when a hot update narrows response selectors', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    env.input.setAttribute('aria-label', 'Ask Grok anything');
    const wrapper = new ReplyElement(env.document, 'div');
    wrapper.setAttribute('data-testid', 'assistant-message');
    for (const text of ['First', 'Second']) {
      const body = new ReplyElement(env.document, 'div', text);
      body.setAttribute('class', 'response-content-markdown');
      wrapper.appendChild(body);
    }
    env.document.body.appendChild(wrapper);
    const handler = await installEngine(env);
    dispatchAdapter(handler, bundledGrokAdapter());
    fill(handler, 'native draft');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    expect(env.input.textContent).toBe('native draft');
    dispatchAdapter(handler, {
      ...bundledGrokAdapter(),
      adapterVersion: 9,
      responseSelectors: ['.response-content-markdown'],
    });
    await vi.advanceTimersByTimeAsync(15_000);
    expect(env.sendButton?.clickCount).toBe(0);
    expect(keyEventCount(env.input)).toBe(0);
    expect(env.emitted.filter(m => m.action.startsWith('RESPONSE_'))).toEqual([]);
  });

  it('ignores a newly rendered user prompt until the provider answer starts', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      timing: {
        doneDelayMs: 10,
        chunkDebounceMs: 0,
        statusIntervalMs: 1_000_000,
        backupPollMs: 10,
      },
    });
    const prompt = '請比較 **A** 與 `B`。\n\n---\n\n完整內容';

    send(handler, prompt);
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    env.input.setVisibleText('');
    const promptBubble = new FakeElement(env.document, 'div', '請比較 A 與 B。\n\n完整內容');
    env.responses = [promptBubble];
    await vi.advanceTimersByTimeAsync(20);

    expect(env.emitted.some((message) => message.action === 'RESPONSE_CHUNK')).toBe(false);
    expect(env.emitted.some((message) => message.action === 'RESPONSE_DONE')).toBe(false);

    env.responses = [promptBubble, new FakeElement(env.document, 'div', 'A 較適合，原因是成本較低。')];
    await vi.advanceTimersByTimeAsync(10);
    await vi.advanceTimersByTimeAsync(10);

    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'RESPONSE_CHUNK',
      provider: 'grok',
      payload: 'A 較適合，原因是成本較低。',
    });
    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'RESPONSE_DONE',
      provider: 'grok',
      payload: 'A 較適合，原因是成本較低。',
    });
    expect(env.emitted.some((message) => message.payload === '請比較 A 與 B。\n\n完整內容')).toBe(false);
  });

  it('captures only the latest response when a provider renders two candidates', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      timing: {
        doneDelayMs: 10,
        chunkDebounceMs: 0,
        statusIntervalMs: 1_000_000,
        backupPollMs: 10,
      },
    });

    send(handler, '請直接回答');
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    env.input.setVisibleText('');
    env.responses = [
      new FakeElement(env.document, 'div', '候選回答 A'),
      new FakeElement(env.document, 'div', '候選回答 B'),
    ];
    await vi.advanceTimersByTimeAsync(10);
    await vi.advanceTimersByTimeAsync(10);

    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'RESPONSE_DONE',
      provider: 'grok',
      payload: '候選回答 B',
    });
    expect(env.emitted.some((message) => String(message.payload).includes('候選回答 A'))).toBe(false);
  });

  it.each(['chain', 'siblings', 'empty body'] as const)(
    'reads the deepest complete matched response for a %s layout',
    async (layout) => {
      vi.useFakeTimers();
      const env = createEnv({ inputKind: 'textarea' });
      const handler = await installEngine(env);
      dispatchAdapter(handler, {
        provider: 'claude',
        timing: { doneDelayMs: 50, chunkDebounceMs: 0, statusIntervalMs: 10000, backupPollMs: 50 },
      });
      send(handler, 'explain', 'claude');
      await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
      expect(env.sendButton?.clickCount).toBe(1);
      env.input.setVisibleText('');
      const outer = new ReplyElement(env.document, 'article');
      outer.appendChild(new ReplyElement(env.document, 'p', 'Tool status'));
      const body = new ReplyElement(env.document, 'div');
      outer.appendChild(body);
      body.appendChild(new ReplyElement(env.document, 'p', 'Introduction'));
      const first = new ReplyElement(env.document, 'div', layout === 'empty body' ? '' : 'First');
      body.appendChild(first);
      env.responses = [outer, body, first];
      if (layout === 'siblings') {
        const second = new ReplyElement(env.document, 'div');
        const inner = new ReplyElement(env.document, 'p', 'Second');
        second.appendChild(inner);
        body.appendChild(second);
        env.responses.push(second, inner);
      }
      body.appendChild(new ReplyElement(env.document, 'p', 'Conclusion'));
      await vi.advanceTimersByTimeAsync(150);
      const expected = layout === 'chain' ? 'First' : layout === 'siblings'
        ? 'Introduction\n\nFirst\n\nSecond\n\nConclusion' : 'Introduction\n\nConclusion';
      expect(env.emitted.filter(m => m.action.startsWith('RESPONSE_')).map(m => m.payload))
        .toEqual([expected, expected]);
    },
  );

  it('captures a new markdown body inside a pre-existing Gemini placeholder', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const wrapper = new ReplyElement(env.document, 'div');
    wrapper.setAttribute('class', 'model-response-text');
    env.document.body.appendChild(wrapper);
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      provider: 'gemini',
      responseSelectors: ['.model-response-text .markdown', '.model-response-text'],
      timing: { doneDelayMs: 50, chunkDebounceMs: 0, statusIntervalMs: 10000, backupPollMs: 50 },
    });
    send(handler, 'new question', 'gemini');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    expect(env.sendButton?.clickCount).toBe(1);
    env.input.setVisibleText('');
    const body = new ReplyElement(env.document, 'div', 'New answer');
    body.setAttribute('class', 'markdown');
    wrapper.appendChild(body);
    await vi.advanceTimersByTimeAsync(150);
    expect(env.emitted.filter(m => m.action.startsWith('RESPONSE_')).map(m => m.payload))
      .toEqual(['New answer', 'New answer']);
  });

  it('reads only the new body in a reused Grok wrapper without retrying a retained draft', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const wrapper = new ReplyElement(env.document, 'div');
    wrapper.setAttribute('data-testid', 'assistant-message');
    const appendBody = (text: string) => {
      const body = new ReplyElement(env.document, 'div', text);
      body.setAttribute('class', 'response-content-markdown');
      wrapper.appendChild(body);
    };
    appendBody('Previous answer');
    env.document.body.appendChild(wrapper);
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      adapterVersion: 8,
      responseSelectors: grokAdapterSeed.responseSelectors,
      timing: grokAdapterSeed.timing,
    });
    send(handler, 'new question');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    expect(env.sendButton?.clickCount).toBe(1);
    appendBody('New answer');
    await vi.advanceTimersByTimeAsync(12_000);
    expect(env.sendButton?.clickCount).toBe(1);
    expect(keyEventCount(env.input)).toBe(0);
    expect(env.emitted.filter(m => m.action.startsWith('RESPONSE_')).map(m => m.payload))
      .toEqual(['New answer', 'New answer']);
  });

  it.each([true, false])('counts remounted history once per reply (nested before send = %s)', async (nested) => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const answer = (withBody: boolean) => {
      const outer = new ReplyElement(env.document, 'div', 'Same answer');
      if (!withBody) return [outer];
      const inner = new ReplyElement(env.document, 'div', 'Same answer');
      outer.appendChild(inner);
      return [outer, inner];
    };
    env.responses = answer(nested);
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      provider: 'claude',
      timing: { doneDelayMs: 50, chunkDebounceMs: 0, statusIntervalMs: 10000, backupPollMs: 50 },
    });
    send(handler, 'another question', 'claude');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    expect(env.sendButton?.clickCount).toBe(1);
    env.input.setVisibleText('');
    env.responses = answer(!nested);
    await vi.advanceTimersByTimeAsync(150);
    expect(env.emitted.filter(m => m.action.startsWith('RESPONSE_'))).toEqual([]);
    env.responses.push(...answer(false));
    await vi.advanceTimersByTimeAsync(150);
    expect(env.emitted.filter(m => m.action === 'RESPONSE_DONE').map(m => m.payload)).toEqual(['Same answer']);
  });

  it.each(['outer', 'fork'] as const)('remembers the distinct %s text when Gemini history remounts', async (layout) => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const answer = (beforeSend: boolean) => {
      const outer = new ReplyElement(env.document, 'div');
      outer.appendChild(new ReplyElement(env.document, 'p', 'Introduction'));
      const body = new ReplyElement(env.document, 'div', 'Body');
      outer.appendChild(body);
      if (layout === 'outer') return beforeSend ? [outer, body] : [outer];
      const second = new ReplyElement(env.document, 'div', 'Body');
      outer.appendChild(second);
      return beforeSend ? [outer, body, second] : [outer, body];
    };
    env.responses = answer(true);
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      provider: 'gemini',
      timing: { doneDelayMs: 50, chunkDebounceMs: 0, statusIntervalMs: 10000, backupPollMs: 50 },
    });
    send(handler, 'another question', 'gemini');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    expect(env.sendButton?.clickCount).toBe(1);
    env.input.setVisibleText('');
    // Same visible prose, but the last body no longer matches the adapter.
    env.responses = answer(false);
    await vi.advanceTimersByTimeAsync(150);
    expect(env.emitted.filter(m => m.action.startsWith('RESPONSE_'))).toEqual([]);
    env.responses.push(...answer(false));
    await vi.advanceTimersByTimeAsync(150);
    const expected = layout === 'outer' ? 'Introduction\n\nBody' : 'Body';
    expect(env.emitted.filter(m => m.action.startsWith('RESPONSE_'))).toEqual([
      { v: 1, action: 'RESPONSE_CHUNK', provider: 'gemini', payload: expected },
      { v: 1, action: 'RESPONSE_DONE', provider: 'gemini', payload: expected },
    ]);
  });

  it('includes unchanged history when a fresh reply repeats a fragment of an earlier answer', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const outer = new ReplyElement(env.document, 'div');
    const first = new ReplyElement(env.document, 'div', 'First');
    const second = new ReplyElement(env.document, 'div', 'Second');
    outer.appendChild(first);
    outer.appendChild(second);
    env.responses = [outer, first, second];
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      timing: { doneDelayMs: 50, chunkDebounceMs: 0, statusIntervalMs: 10000, backupPollMs: 50 },
    });
    fill(handler, 'repeat the first part');
    await vi.advanceTimersByTimeAsync(100);
    expect(env.emitted.filter(m => m.action.startsWith('RESPONSE_'))).toEqual([]);
    env.input.setVisibleText('');
    env.responses.push(new ReplyElement(env.document, 'div', 'First'));
    await vi.advanceTimersByTimeAsync(150);
    expect(env.emitted.filter(m => m.action === 'RESPONSE_DONE').map(m => m.payload)).toEqual(['First']);
  });

  it('accepts an identical new answer only when it exceeds the remounted history count', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const answer = () => new FakeElement(env.document, 'div', 'same answer');
    env.responses = [answer(), answer()];
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      timing: { doneDelayMs: 10, chunkDebounceMs: 0, statusIntervalMs: 10000, backupPollMs: 10 },
    });
    const submissions: string[] = [];
    if (env.sendButton) env.sendButton.onClick = () => {
      submissions.push(env.input.textContent);
      env.input.setVisibleText('');
    };
    send(handler, 'new question');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    expect(env.emitted.filter(message => message.action.startsWith('RESPONSE_'))).toEqual([]);
    expect(submissions).toEqual(['new question']);
    env.responses = [answer(), answer()];
    await vi.advanceTimersByTimeAsync(40);
    expect(env.emitted.filter(message => message.action.startsWith('RESPONSE_'))).toEqual([]);
    env.responses.push(answer());
    await vi.advanceTimersByTimeAsync(30);
    expect(env.emitted.filter(message => message.action === 'RESPONSE_DONE')).toEqual([
      { v: 1, action: 'RESPONSE_DONE', provider: 'grok', payload: 'same answer' },
    ]);
    expect(env.sendButton?.clickCount).toBe(1);
  });

  it('does not emit a previous answer when its DOM element remounts for a new turn', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    env.responses = [new FakeElement(env.document, 'div', 'previous Grok answer')];
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      timing: {
        doneDelayMs: 10,
        chunkDebounceMs: 0,
        statusIntervalMs: 1_000_000,
        backupPollMs: 10,
      },
    });

    const submissions: string[] = [];
    if (env.sendButton) env.sendButton.onClick = () => {
      submissions.push(env.input.textContent);
      env.input.setVisibleText('');
    };
    send(handler, 'next question');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    expect(env.emitted.filter(message => message.action.startsWith('RESPONSE_'))).toEqual([]);
    expect(submissions).toEqual(['next question']);
    env.responses = [new FakeElement(env.document, 'div', 'previous Grok answer')];
    await vi.advanceTimersByTimeAsync(50);

    expect(env.emitted.some((message) => message.action === 'RESPONSE_CHUNK')).toBe(false);
    expect(env.emitted.some((message) => message.action === 'RESPONSE_DONE')).toBe(false);

    env.responses = [
      new FakeElement(env.document, 'div', 'previous Grok answer'),
      new FakeElement(env.document, 'div', 'current Grok answer'),
    ];
    await vi.advanceTimersByTimeAsync(20);

    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'RESPONSE_DONE',
      provider: 'grok',
      payload: 'current Grok answer',
    });
    expect(env.emitted.some((message) => message.payload === 'previous Grok answer')).toBe(false);
    expect(env.sendButton?.clickCount).toBe(1);
  });

  it('finishes an image-only response when the provider emits no markdown text', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      timing: {
        doneDelayMs: 10,
        chunkDebounceMs: 0,
        statusIntervalMs: 1_000_000,
        backupPollMs: 10,
      },
    });

    send(handler, 'draw a snowy runner');
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    const response = new FakeElement(env.document, 'article');
    const image = new FakeImageElement(env.document, 'snowy runner');
    response.appendChild(image);
    env.responses = [response];
    await vi.advanceTimersByTimeAsync(10);
    await vi.advanceTimersByTimeAsync(10);

    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'RESPONSE_DONE',
      provider: 'grok',
      payload: '[Image generated: snowy runner]',
    });
  });

  it('finds image media on the assistant root when an empty markdown match follows it', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const oldRoot = new FakeElement(env.document, 'article', 'old response');
    const oldMarkdown = new FakeElement(env.document, 'div', 'old response');
    env.responses = [oldRoot, oldMarkdown];
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      timing: {
        doneDelayMs: 10,
        chunkDebounceMs: 0,
        statusIntervalMs: 1_000_000,
        backupPollMs: 10,
      },
    });

    send(handler, 'draw a snowy runner');
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    const responseRoot = new FakeElement(env.document, 'article');
    responseRoot.appendChild(new FakeImageElement(env.document, 'snowy runner'));
    const emptyMarkdown = new FakeElement(env.document, 'div');
    env.responses = [oldRoot, oldMarkdown, responseRoot, emptyMarkdown];
    await vi.advanceTimersByTimeAsync(10);
    await vi.advanceTimersByTimeAsync(10);

    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'RESPONSE_DONE',
      provider: 'grok',
      payload: '[Image generated: snowy runner]',
    });
  });

  it('waits for image generation to stop before emitting the image-only DONE', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      thinkingDetectors: ['.thinking'],
      timing: {
        doneDelayMs: 10,
        chunkDebounceMs: 0,
        statusIntervalMs: 1_000_000,
        backupPollMs: 10,
      },
    });

    send(handler, 'draw a snowy runner');
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    env.thinking = true;
    const response = new FakeElement(env.document, 'article');
    response.appendChild(new FakeImageElement(env.document, 'snowy runner'));
    env.responses = [response];
    await vi.advanceTimersByTimeAsync(20);

    expect(env.emitted.some((message) => message.action === 'RESPONSE_DONE')).toBe(false);

    env.thinking = false;
    await vi.advanceTimersByTimeAsync(1_010);

    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'RESPONSE_DONE',
      provider: 'grok',
      payload: '[Image generated: snowy runner]',
    });
  });

  it.each(['fresh', 'update'])('filters invalid CSS without losing valid fallbacks during %s installation', async (mode) => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    if (mode === 'update') dispatchAdapter(handler, { adapterVersion: 8 });
    const bad = 'button:invalid-pseudo-name';
    expect(() => dispatchAdapter(handler, {
      adapterVersion: 9,
      inputSelectors: [bad, '#editor'],
      sendButtonSelectors: [bad, 'button.send'],
      responseSelectors: ['.response', bad],
      loginDetectors: [bad, '#editor'],
      loggedOutDetectors: [{ selector: bad }, { selector: '#editor', textIncludes: 'Sign in' }],
      thinkingDetectors: [bad, { selector: bad }, { selector: '.thinking', textIncludes: 'Busy' }],
      stopButtonSelectors: ['.stop', bad],
      timing: { doneDelayMs: 50, chunkDebounceMs: 0, statusIntervalMs: 10000, backupPollMs: 50 },
    })).not.toThrow();
    expect((window as unknown as { __MAC_ENGINE__: { adapterVersion: number } }).__MAC_ENGINE__.adapterVersion).toBe(9);
    handler({ v: 1, action: 'CHECK_STATUS' });
    expect(env.emitted.at(-1)?.payload).toMatchObject({ dom: 'ready', login: 'logged_in', thinking: false });
    env.detectorElements.set('.thinking', [new FakeElement(env.document, 'div', 'Busy')]);
    handler({ v: 1, action: 'CHECK_STATUS' });
    expect(env.emitted.at(-1)?.payload).toMatchObject({ thinking: true });
    env.detectorElements.delete('.thinking');
    send(handler, 'use remaining selectors');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    expect(env.sendButton?.clickCount).toBe(1);
    env.input.setVisibleText('');
    env.responses = [new ReplyElement(env.document, 'p', 'Still working')];
    await vi.advanceTimersByTimeAsync(150);
    expect(env.emitted.filter(m => m.action === 'RESPONSE_DONE').map(m => m.payload)).toEqual(['Still working']);
  });

  it('boots Claude with a cached unsupported Stop fallback and keeps the working one', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    const button = new FakeElement(env.document, 'button');
    env.detectorElements.set('.stop', [button]);
    dispatchAdapter(handler, {
      provider: 'claude', adapterVersion: 7, stopButtonSelectors: ['button:invalid-pseudo-name', '.stop'],
    });
    handler({ v: 1, action: 'CHECK_STATUS' });
    expect(env.emitted.at(-1)?.payload).toMatchObject({ dom: 'ready', login: 'logged_in' });
    (window as unknown as { __MAC_ENGINE__: { stop(): void } }).__MAC_ENGINE__.stop();
    expect(button.clickCount).toBe(1);
  });

  it('keeps the Enter fallback when no send selector parses', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, { adapterVersion: 9, sendButtonSelectors: ['button:invalid-pseudo-name'] });
    send(handler, 'send via enter');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS + SEND_BUTTON_SELECTOR_TIMEOUT_MS);
    expect(keyEventCount(env.input)).toBeGreaterThan(0);
    expect(env.sendButton?.clickCount).toBe(0);
  });

  it.each(['inputSelectors', 'responseSelectors', 'loginDetectors'])('retains the working adapter if all CSS fails in %s', async (field) => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      adapterVersion: 8,
      timing: { doneDelayMs: 50, chunkDebounceMs: 0, statusIntervalMs: 10000, backupPollMs: 50 },
    });
    expect(() => dispatchAdapter(handler, { adapterVersion: 9, [field]: ['button:invalid-pseudo-name'] })).not.toThrow();
    expect((window as unknown as { __MAC_ENGINE__: { adapterVersion: number } }).__MAC_ENGINE__.adapterVersion).toBe(8);
    send(handler, 'use last good selectors');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    expect(env.sendButton?.clickCount).toBe(1);
    env.input.setVisibleText('');
    env.responses = [new ReplyElement(env.document, 'p', 'Still working')];
    await vi.advanceTimersByTimeAsync(150);
    expect(env.emitted.filter(m => m.action === 'RESPONSE_DONE').map(m => m.payload)).toEqual(['Still working']);
  });

  it('recovers from a malformed initial adapter without holding a send operation', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    expect(() => handler({ v: 1, action: 'ADAPTER_UPDATE', payload: null })).not.toThrow();
    dispatchAdapter(handler, { adapterVersion: 9, responseSelectors: ['button:invalid-pseudo-name'] });
    expect((window as unknown as { __MAC_ENGINE__: { adapterVersion: number } }).__MAC_ENGINE__.adapterVersion).toBe(0);
    send(handler, 'cannot send yet');
    await flushMicrotasks();
    expect(errorDone(env)?.payload).toBe('[Error: adapter not installed]');
    dispatchAdapter(handler, { adapterVersion: 8 });
    send(handler, 'recovered');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    expect(env.input.textContent).toBe('recovered');
    expect(env.sendButton?.clickCount).toBe(1);
  });

  it('FILL_DRAFT with no adapter emits adapter-not-installed DONE', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);

    fill(handler, 'draft before adapter');
    await flushMicrotasks();

    expect(errorDone(env)?.payload).toBe('[Error: adapter not installed]');
    expect(env.input.textContent).toBe('');
    expect(env.sendButton?.clickCount).toBe(0);
  });

  it('FILL_DRAFT while a send is in flight is ignored without disturbing the active response wait', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      timing: {
        doneDelayMs: 10,
        chunkDebounceMs: 0,
        statusIntervalMs: 1_000_000,
        backupPollMs: 10,
      },
    });

    send(handler, 'sent draft');
    await flushMicrotasks();
    fill(handler, 'ignored draft');
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    env.responses = [new FakeElement(env.document, 'div', 'sent response')];
    await vi.advanceTimersByTimeAsync(10);
    await vi.advanceTimersByTimeAsync(10);

    expect(env.input.textContent).toBe('sent draft');
    expect(env.sendButton?.clickCount).toBe(1);
    expect(env.emitted).toContainEqual({ v: 1, action: 'RESPONSE_DONE', provider: 'grok', payload: 'sent response' });
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(1);
  });

  it('collects text that lands after the last cached chunk instead of sending a half answer', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      thinkingDetectors: ['.thinking'],
      timing: {
        doneDelayMs: 100,
        chunkDebounceMs: 0,
        statusIntervalMs: 1_000_000,
        backupPollMs: 1_000,
      },
    });

    env.thinking = true;
    send(handler, 'ask something');
    await flushMicrotasks();
    env.responses = [new FakeElement(env.document, 'div', 'opening line')];
    await vi.advanceTimersByTimeAsync(1_000);

    // The last render batch lands as the "still generating" signal clears. The cache still holds
    // only the opening line, the next backup poll is 1000ms away, and the done timer fires in
    // 100ms — so finishing from the cache would drop the tail.
    env.responses = [new FakeElement(env.document, 'div', 'opening line and everything after it')];
    env.thinking = false;
    await vi.advanceTimersByTimeAsync(100);

    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'RESPONSE_DONE',
      provider: 'grok',
      payload: 'opening line and everything after it',
    });
  });

  it('does not finish ChatGPT Astra when current-turn completion structure is missing', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      provider: 'chatgpt',
      timing: { doneDelayMs: 100, chunkDebounceMs: 0, statusIntervalMs: 1_000_000, backupPollMs: 10 },
    });

    send(handler, 'solve this carefully', 'chatgpt');
    await flushMicrotasks();
    env.userMessages = [new FakeElement(env.document, 'div', 'solve this carefully')];
    env.responses = [new FakeElement(env.document, 'div', 'an Astra intermediate answer')];
    await vi.advanceTimersByTimeAsync(5_000);

    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'RESPONSE_CHUNK',
      provider: 'chatgpt',
      payload: 'an Astra intermediate answer',
    });
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(0);
  });

  it('does not finish ChatGPT Astra from a transient current-turn copy marker', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      provider: 'chatgpt',
      timing: { doneDelayMs: 100, chunkDebounceMs: 0, statusIntervalMs: 1_000_000, backupPollMs: 10 },
    });

    send(handler, 'keep reasoning', 'chatgpt');
    await flushMicrotasks();
    env.userMessages = [new FakeElement(env.document, 'div', 'keep reasoning')];
    const turn = new FakeElement(env.document, 'article');
    const transientCopyButton = new FakeElement(env.document, 'button');
    transientCopyButton.setAttribute('data-testid', CHATGPT_COPY_BUTTON_TEST_ID);
    const response = new FakeElement(env.document, 'div', 'temporary Astra answer');
    turn.appendChild(response);
    turn.appendChild(transientCopyButton);
    env.detectorElements.set(CHATGPT_TURN_SELECTOR, [turn]);
    env.responses = [response];

    // Two 400 ms samples and less than 1200 ms are deliberately insufficient evidence.
    await vi.advanceTimersByTimeAsync(CHATGPT_TERMINAL_SAMPLE_INTERVAL_MS * 2);
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(0);

    transientCopyButton.remove();
    await vi.advanceTimersByTimeAsync(CHATGPT_TERMINAL_STABLE_MS + CHATGPT_TERMINAL_SAMPLE_INTERVAL_MS);

    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(0);
  });

  it('finishes ChatGPT Astra only after the same current turn, full text, and marker stay stable', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      provider: 'chatgpt',
      timing: { doneDelayMs: 100, chunkDebounceMs: 0, statusIntervalMs: 1_000_000, backupPollMs: 10 },
    });

    send(handler, 'finish only when stable', 'chatgpt');
    await flushMicrotasks();
    env.userMessages = [new FakeElement(env.document, 'div', 'finish only when stable')];
    const turn = new FakeElement(env.document, 'article');
    const copyButton = new FakeElement(env.document, 'button');
    copyButton.setAttribute('data-testid', CHATGPT_COPY_BUTTON_TEST_ID);
    const response = new FakeElement(env.document, 'div', 'the complete Astra answer');
    turn.appendChild(response);
    turn.appendChild(copyButton);
    env.detectorElements.set(CHATGPT_TURN_SELECTOR, [turn]);
    env.responses = [response];

    await vi.advanceTimersByTimeAsync(CHATGPT_TERMINAL_STABLE_MS - 1);
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(0);

    // Allow the >=1200 ms duration, at least three 400 ms samples, and the normal done delay.
    await vi.advanceTimersByTimeAsync(CHATGPT_TERMINAL_SAMPLE_INTERVAL_MS + 1);
    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'RESPONSE_DONE',
      provider: 'chatgpt',
      payload: 'the complete Astra answer',
    });
  });

  it('restarts ChatGPT Astra terminal confirmation when the full response text is rewritten', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      provider: 'chatgpt',
      timing: { doneDelayMs: 100, chunkDebounceMs: 0, statusIntervalMs: 1_000_000, backupPollMs: 10 },
    });

    send(handler, 'revise before finishing', 'chatgpt');
    await flushMicrotasks();
    env.userMessages = [new FakeElement(env.document, 'div', 'revise before finishing')];
    const turn = new FakeElement(env.document, 'article');
    const copyButton = new FakeElement(env.document, 'button');
    copyButton.setAttribute('data-testid', CHATGPT_COPY_BUTTON_TEST_ID);
    const response = new FakeElement(env.document, 'div', 'draft Astra answer');
    turn.appendChild(response);
    turn.appendChild(copyButton);
    env.detectorElements.set(CHATGPT_TURN_SELECTOR, [turn]);
    env.responses = [response];

    await vi.advanceTimersByTimeAsync(CHATGPT_TERMINAL_SAMPLE_INTERVAL_MS * 2);
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(0);

    response.textContent = 'rewritten complete Astra answer';
    await vi.advanceTimersByTimeAsync(CHATGPT_TERMINAL_STABLE_MS - 1);
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(CHATGPT_TERMINAL_SAMPLE_INTERVAL_MS + 1);
    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'RESPONSE_DONE',
      provider: 'chatgpt',
      payload: 'rewritten complete Astra answer',
    });
  });

  it('does not combine response text from one ChatGPT turn with a copy marker from another', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      provider: 'chatgpt',
      timing: { doneDelayMs: 100, chunkDebounceMs: 0, statusIntervalMs: 1_000_000, backupPollMs: 10 },
    });

    send(handler, 'keep turn evidence together', 'chatgpt');
    await flushMicrotasks();
    env.userMessages = [new FakeElement(env.document, 'div', 'keep turn evidence together')];

    const textTurn = new FakeElement(env.document, 'article');
    const response = new FakeElement(env.document, 'div', 'answer whose own turn is unfinished');
    textTurn.appendChild(response);
    const markerTurn = new FakeElement(env.document, 'article');
    const unrelatedCopyButton = new FakeElement(env.document, 'button');
    unrelatedCopyButton.setAttribute('data-testid', CHATGPT_COPY_BUTTON_TEST_ID);
    markerTurn.appendChild(unrelatedCopyButton);
    env.detectorElements.set(CHATGPT_TURN_SELECTOR, [textTurn, markerTurn]);
    env.responses = [response];

    await vi.advanceTimersByTimeAsync(
      1_000 + CHATGPT_TERMINAL_STABLE_MS + CHATGPT_TERMINAL_SAMPLE_INTERVAL_MS,
    );

    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'RESPONSE_CHUNK',
      provider: 'chatgpt',
      payload: 'answer whose own turn is unfinished',
    });
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(0);
  });

  it('restarts ChatGPT Astra terminal confirmation when the same text remounts in a new turn', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      provider: 'chatgpt',
      timing: { doneDelayMs: 100, chunkDebounceMs: 0, statusIntervalMs: 1_000_000, backupPollMs: 10 },
    });

    const prompt = 'replace the whole turn before finishing';
    const answer = 'same visible Astra answer';
    send(handler, prompt, 'chatgpt');
    await flushMicrotasks();
    env.userMessages = [new FakeElement(env.document, 'div', prompt)];

    const firstTurn = new FakeElement(env.document, 'article');
    const firstCopyButton = new FakeElement(env.document, 'button');
    firstCopyButton.setAttribute('data-testid', CHATGPT_COPY_BUTTON_TEST_ID);
    const firstResponse = new FakeElement(env.document, 'div', answer);
    firstTurn.appendChild(firstResponse);
    firstTurn.appendChild(firstCopyButton);
    env.detectorElements.set(CHATGPT_TURN_SELECTOR, [firstTurn]);
    env.responses = [firstResponse];

    await vi.advanceTimersByTimeAsync(CHATGPT_TERMINAL_SAMPLE_INTERVAL_MS * 2);
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(0);

    const replacementTurn = new FakeElement(env.document, 'article');
    const replacementCopyButton = new FakeElement(env.document, 'button');
    replacementCopyButton.setAttribute('data-testid', CHATGPT_COPY_BUTTON_TEST_ID);
    const replacementResponse = new FakeElement(env.document, 'div', answer);
    replacementTurn.appendChild(replacementResponse);
    replacementTurn.appendChild(replacementCopyButton);
    env.detectorElements.set(CHATGPT_TURN_SELECTOR, [replacementTurn]);
    env.responses = [replacementResponse];

    await vi.advanceTimersByTimeAsync(CHATGPT_TERMINAL_STABLE_MS - 1);
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(CHATGPT_TERMINAL_SAMPLE_INTERVAL_MS + 1);
    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'RESPONSE_DONE',
      provider: 'chatgpt',
      payload: answer,
    });
  });

  it('blocks ChatGPT completion for active external status but ignores history labels and completed progress', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      provider: 'chatgpt',
      timing: { doneDelayMs: 100, chunkDebounceMs: 0, statusIntervalMs: 1_000_000, backupPollMs: 10 },
    });

    const prompt = 'wait for the external reasoning sidecar';
    send(handler, prompt, 'chatgpt');
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    expect(env.sendButton?.clickCount).toBe(1);
    env.userMessages = [new FakeElement(env.document, 'div', prompt)];
    await vi.advanceTimersByTimeAsync(10);
    const turn = new FakeElement(env.document, 'article');
    const copyButton = new FakeElement(env.document, 'button');
    copyButton.setAttribute('data-testid', CHATGPT_COPY_BUTTON_TEST_ID);
    const completedProgress = new FakeElement(env.document, 'div');
    completedProgress.setAttribute('role', 'progressbar');
    completedProgress.setAttribute('value', '100');
    completedProgress.setAttribute('max', '100');
    const response = new FakeElement(env.document, 'div', 'complete answer behind sidecar');
    turn.appendChild(completedProgress);
    turn.appendChild(response);
    turn.appendChild(copyButton);
    env.detectorElements.set(CHATGPT_TURN_SELECTOR, [turn]);
    env.responses = [response];

    const externalStatus = new FakeElement(env.document, 'div', 'Pro thinking');
    externalStatus.setAttribute('role', 'status');
    env.detectorElements.set('[role="status"]', [externalStatus]);
    await vi.advanceTimersByTimeAsync(20);
    handler({ v: 1, action: 'CHECK_STATUS', provider: 'chatgpt' } as BridgeMessage);

    expect(env.emitted.at(-1)).toMatchObject({
      action: 'STATUS_REPORT',
      provider: 'chatgpt',
      payload: { login: 'logged_in', thinking: true },
    });

    await vi.advanceTimersByTimeAsync(
      1_000 + CHATGPT_TERMINAL_STABLE_MS + CHATGPT_TERMINAL_SAMPLE_INTERVAL_MS,
    );
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(0);

    externalStatus.textContent = 'Thought for 12s';
    handler({ v: 1, action: 'CHECK_STATUS', provider: 'chatgpt' } as BridgeMessage);
    expect(env.emitted.at(-1)).toMatchObject({
      action: 'STATUS_REPORT',
      provider: 'chatgpt',
      payload: { login: 'logged_in', thinking: false },
    });

    await vi.advanceTimersByTimeAsync(
      1_000 + CHATGPT_TERMINAL_STABLE_MS + CHATGPT_TERMINAL_SAMPLE_INTERVAL_MS + 100,
    );
    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'RESPONSE_DONE',
      provider: 'chatgpt',
      payload: 'complete answer behind sidecar',
    });
  });

  it('uses an anchored empty status aria-label to block, then fully re-confirms after its completed label', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      provider: 'chatgpt',
      timing: { doneDelayMs: 100, chunkDebounceMs: 0, statusIntervalMs: 1_000_000, backupPollMs: 10 },
    });

    const prompt = 'wait for the aria-labelled reasoning status';
    send(handler, prompt, 'chatgpt');
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    expect(env.sendButton?.clickCount).toBe(1);

    // Create the matching user turn before the external status so document order verifies that the
    // otherwise page-global status belongs to this response rather than stale page chrome.
    env.userMessages = [new FakeElement(env.document, 'div', prompt)];
    await vi.advanceTimersByTimeAsync(10);
    const turn = new FakeElement(env.document, 'article');
    const copyButton = new FakeElement(env.document, 'button');
    copyButton.setAttribute('data-testid', CHATGPT_COPY_BUTTON_TEST_ID);
    const response = new FakeElement(env.document, 'div', 'answer gated by an aria label');
    turn.appendChild(response);
    turn.appendChild(copyButton);
    env.detectorElements.set(CHATGPT_TURN_SELECTOR, [turn]);
    env.responses = [response];

    const externalStatus = new FakeElement(env.document, 'div');
    externalStatus.setAttribute('role', 'status');
    externalStatus.setAttribute('aria-label', 'Pro thinking');
    env.detectorElements.set('[role="status"]', [externalStatus]);
    await vi.advanceTimersByTimeAsync(20);
    handler({ v: 1, action: 'CHECK_STATUS', provider: 'chatgpt' } as BridgeMessage);

    expect(externalStatus.textContent).toBe('');
    expect(env.emitted.at(-1)).toMatchObject({
      action: 'STATUS_REPORT',
      provider: 'chatgpt',
      payload: { login: 'logged_in', thinking: true },
    });

    await vi.advanceTimersByTimeAsync(CHATGPT_TERMINAL_STABLE_MS + CHATGPT_TERMINAL_SAMPLE_INTERVAL_MS);
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(0);

    externalStatus.setAttribute('aria-label', 'Reasoning Thought for 12s');
    handler({ v: 1, action: 'CHECK_STATUS', provider: 'chatgpt' } as BridgeMessage);
    expect(env.emitted.at(-1)).toMatchObject({
      action: 'STATUS_REPORT',
      provider: 'chatgpt',
      payload: { login: 'logged_in', thinking: false },
    });

    await vi.advanceTimersByTimeAsync(CHATGPT_TERMINAL_STABLE_MS - 1);
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(0);

    // The first post-label sample can be one full interval away; it must then remain stable for
    // the complete 1200 ms gate before DONE is eligible.
    await vi.advanceTimersByTimeAsync(CHATGPT_TERMINAL_SAMPLE_INTERVAL_MS * 2 + 100);
    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'RESPONSE_DONE',
      provider: 'chatgpt',
      payload: 'answer gated by an aria label',
    });
  });

  it('treats a page-global "Reasoning Thought for 12s" status as completed for status, send, and terminal gating', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const completedStatus = new FakeElement(env.document, 'div', 'Reasoning Thought for 12s');
    completedStatus.setAttribute('role', 'status');
    env.detectorElements.set('[role="status"]', [completedStatus]);
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      provider: 'chatgpt',
      timing: { doneDelayMs: 100, chunkDebounceMs: 0, statusIntervalMs: 1_000_000, backupPollMs: 10 },
    });

    handler({ v: 1, action: 'CHECK_STATUS', provider: 'chatgpt' } as BridgeMessage);
    expect(env.emitted.at(-1)).toMatchObject({
      action: 'STATUS_REPORT',
      provider: 'chatgpt',
      payload: { login: 'logged_in', thinking: false },
    });

    const prompt = 'a completed reasoning label must not reject this send';
    send(handler, prompt, 'chatgpt');
    await flushMicrotasks();
    expect(env.input.textContent).toBe(prompt);
    expect(errorDone(env)).toBeUndefined();

    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    expect(env.sendButton?.clickCount).toBe(1);
    expect(keyEventCount(env.input)).toBe(0);

    env.userMessages = [new FakeElement(env.document, 'div', prompt)];
    const turn = new FakeElement(env.document, 'article');
    const copyButton = new FakeElement(env.document, 'button');
    copyButton.setAttribute('data-testid', CHATGPT_COPY_BUTTON_TEST_ID);
    const response = new FakeElement(env.document, 'div', 'answer after completed reasoning');
    turn.appendChild(response);
    turn.appendChild(copyButton);
    env.detectorElements.set(CHATGPT_TURN_SELECTOR, [turn]);
    env.responses = [response];

    await vi.advanceTimersByTimeAsync(CHATGPT_TERMINAL_STABLE_MS - 1);
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(CHATGPT_TERMINAL_SAMPLE_INTERVAL_MS + 1);
    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'RESPONSE_DONE',
      provider: 'chatgpt',
      payload: 'answer after completed reasoning',
    });
  });

  it('ignores an unrelated page-global class containing reasoning', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const unrelatedControl = new FakeElement(env.document, 'div', 'Reasoning');
    unrelatedControl.setAttribute('class', 'sidebar-reasoning-preference');
    env.detectorElements.set('[class*="reasoning"]', [unrelatedControl]);
    const handler = await installEngine(env);
    dispatchAdapter(handler, { provider: 'chatgpt' });

    handler({ v: 1, action: 'CHECK_STATUS', provider: 'chatgpt' } as BridgeMessage);
    expect(env.emitted.at(-1)).toMatchObject({
      action: 'STATUS_REPORT',
      provider: 'chatgpt',
      payload: { login: 'logged_in', thinking: false },
    });

    send(handler, 'the unrelated sidebar must not block sending', 'chatgpt');
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);

    expect(env.input.textContent).toBe('the unrelated sidebar must not block sending');
    expect(env.sendButton?.clickCount).toBe(1);
    expect(keyEventCount(env.input)).toBe(0);
    expect(errorDone(env)).toBeUndefined();
  });

  it('treats aria-valuenow 100 with omitted aria-valuemax as a completed ChatGPT progressbar', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      provider: 'chatgpt',
      timing: { doneDelayMs: 100, chunkDebounceMs: 0, statusIntervalMs: 1_000_000, backupPollMs: 10 },
    });

    const prompt = 'use the ARIA default progress maximum';
    send(handler, prompt, 'chatgpt');
    await flushMicrotasks();
    env.userMessages = [new FakeElement(env.document, 'div', prompt)];
    const turn = new FakeElement(env.document, 'article');
    const copyButton = new FakeElement(env.document, 'button');
    copyButton.setAttribute('data-testid', CHATGPT_COPY_BUTTON_TEST_ID);
    const completedProgress = new FakeElement(env.document, 'div');
    completedProgress.setAttribute('role', 'progressbar');
    completedProgress.setAttribute('aria-valuenow', '100');
    const response = new FakeElement(env.document, 'div', 'answer after default-max progress');
    turn.appendChild(completedProgress);
    turn.appendChild(response);
    turn.appendChild(copyButton);
    env.detectorElements.set(CHATGPT_TURN_SELECTOR, [turn]);
    env.responses = [response];

    handler({ v: 1, action: 'CHECK_STATUS', provider: 'chatgpt' } as BridgeMessage);
    expect(env.emitted.at(-1)).toMatchObject({
      action: 'STATUS_REPORT',
      provider: 'chatgpt',
      payload: { login: 'logged_in', thinking: false },
    });

    await vi.advanceTimersByTimeAsync(CHATGPT_TERMINAL_STABLE_MS + CHATGPT_TERMINAL_SAMPLE_INTERVAL_MS + 100);
    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'RESPONSE_DONE',
      provider: 'chatgpt',
      payload: 'answer after default-max progress',
    });
  });

  it('keeps ChatGPT in flight for an active verified sidecar progressbar, then fully re-confirms completion', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      provider: 'chatgpt',
      timing: { doneDelayMs: 100, chunkDebounceMs: 0, statusIntervalMs: 1_000_000, backupPollMs: 10 },
    });

    const prompt = 'wait for the external reasoning progress';
    send(handler, prompt, 'chatgpt');
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    expect(env.sendButton?.clickCount).toBe(1);

    // The matching user turn is allocated before the external sidecar so document order binds the
    // otherwise page-global reasoning UI to this response instead of stale history or page chrome.
    env.userMessages = [new FakeElement(env.document, 'div', prompt)];
    await vi.advanceTimersByTimeAsync(10);
    const turn = new FakeElement(env.document, 'article');
    const copyButton = new FakeElement(env.document, 'button');
    copyButton.setAttribute('data-testid', CHATGPT_COPY_BUTTON_TEST_ID);
    const response = new FakeElement(env.document, 'div', 'answer behind external progress');
    turn.appendChild(response);
    turn.appendChild(copyButton);
    env.detectorElements.set(CHATGPT_TURN_SELECTOR, [turn]);
    env.responses = [response];

    const sidecar = new FakeElement(env.document, 'aside');
    sidecar.setAttribute('data-testid', 'reasoning-sidecar');
    const progress = new FakeElement(env.document, 'div');
    progress.setAttribute('role', 'progressbar');
    sidecar.appendChild(progress);
    env.detectorElements.set(CHATGPT_REASONING_SIDECAR_SELECTOR, [sidecar]);

    await vi.advanceTimersByTimeAsync(20);
    handler({ v: 1, action: 'CHECK_STATUS', provider: 'chatgpt' } as BridgeMessage);
    expect(env.emitted.at(-1)).toMatchObject({
      action: 'STATUS_REPORT',
      provider: 'chatgpt',
      payload: { login: 'logged_in', thinking: true },
    });

    await vi.advanceTimersByTimeAsync(
      1_000 + CHATGPT_TERMINAL_STABLE_MS + CHATGPT_TERMINAL_SAMPLE_INTERVAL_MS,
    );
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(0);

    // ARIA progressbars default aria-valuemax to 100. Reaching 100 removes the activity veto but
    // must start a fresh terminal-stability window rather than inheriting samples from before it.
    progress.setAttribute('aria-valuenow', '100');
    handler({ v: 1, action: 'CHECK_STATUS', provider: 'chatgpt' } as BridgeMessage);
    expect(env.emitted.at(-1)).toMatchObject({
      action: 'STATUS_REPORT',
      provider: 'chatgpt',
      payload: { login: 'logged_in', thinking: false },
    });

    await vi.advanceTimersByTimeAsync(CHATGPT_TERMINAL_STABLE_MS - 1);
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(1_000 + CHATGPT_TERMINAL_SAMPLE_INTERVAL_MS * 2 + 100);
    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'RESPONSE_DONE',
      provider: 'chatgpt',
      payload: 'answer behind external progress',
    });
  });

  it('rejects ChatGPT activation when native stop activity appears during the pre-send delay', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, { provider: 'chatgpt' });

    send(handler, 'must not interrupt activity that starts before activation', 'chatgpt');
    await flushMicrotasks();
    expect(env.input.textContent).toBe('must not interrupt activity that starts before activation');

    env.detectorElements.set(CHATGPT_STOP_BUTTON_SELECTOR, [new FakeElement(env.document, 'button')]);
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);

    expect(env.sendButton?.clickCount).toBe(0);
    expect(keyEventCount(env.input)).toBe(0);
    expect(errorDone(env)?.payload).toBe('[Error: chatgpt send rejected: provider is still generating]');
  });

  it('rejects ChatGPT activation when native stop activity appears during async send-button lookup', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea', sendButton: null });
    const handler = await installEngine(env);
    dispatchAdapter(handler, { provider: 'chatgpt' });

    send(handler, 'must not interrupt activity that starts during lookup', 'chatgpt');
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);

    const lateButton = new FakeElement(env.document, 'button');
    env.sendButton = lateButton;
    env.detectorElements.set(CHATGPT_STOP_BUTTON_SELECTOR, [new FakeElement(env.document, 'button')]);
    await vi.advanceTimersByTimeAsync(SELECTOR_RETRY_INTERVAL_MS);
    await flushMicrotasks();

    expect(lateButton.clickCount).toBe(0);
    expect(keyEventCount(env.input)).toBe(0);
    expect(errorDone(env)?.payload).toBe('[Error: chatgpt send rejected: provider is still generating]');
  });

  it('restarts ChatGPT terminal confirmation when the response element remounts with identical text in the same turn', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      provider: 'chatgpt',
      timing: { doneDelayMs: 100, chunkDebounceMs: 0, statusIntervalMs: 1_000_000, backupPollMs: 10 },
    });

    const prompt = 'wait through an identical response remount';
    const answer = 'identical visible Astra answer';
    send(handler, prompt, 'chatgpt');
    await flushMicrotasks();
    env.userMessages = [new FakeElement(env.document, 'div', prompt)];
    const turn = new FakeElement(env.document, 'article');
    const copyButton = new FakeElement(env.document, 'button');
    copyButton.setAttribute('data-testid', CHATGPT_COPY_BUTTON_TEST_ID);
    const firstResponse = new FakeElement(env.document, 'div', answer);
    turn.appendChild(firstResponse);
    turn.appendChild(copyButton);
    env.detectorElements.set(CHATGPT_TURN_SELECTOR, [turn]);
    env.responses = [firstResponse];

    await vi.advanceTimersByTimeAsync(CHATGPT_TERMINAL_SAMPLE_INTERVAL_MS * 2);
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(0);

    firstResponse.remove();
    const replacementResponse = new FakeElement(env.document, 'div', answer);
    // The copy control has to follow this replacement. A control earlier in the turn does not
    // complete the node that comes after it.
    turn.insertBefore(replacementResponse, copyButton);
    env.responses = [replacementResponse];

    await vi.advanceTimersByTimeAsync(CHATGPT_TERMINAL_STABLE_MS - 1);
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(CHATGPT_TERMINAL_SAMPLE_INTERVAL_MS + 1);
    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'RESPONSE_DONE',
      provider: 'chatgpt',
      payload: answer,
    });
  });

  it('finishes a loaded image-only ChatGPT turn without a copy action only after the full stable gate', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      provider: 'chatgpt',
      timing: { doneDelayMs: 100, chunkDebounceMs: 0, statusIntervalMs: 1_000_000, backupPollMs: 10 },
    });

    const prompt = 'draw a finished aurora';
    send(handler, prompt, 'chatgpt');
    await flushMicrotasks();
    env.userMessages = [new FakeElement(env.document, 'div', prompt)];
    const turn = new FakeElement(env.document, 'article');
    const response = new FakeElement(env.document, 'div');
    response.appendChild(
      new FakeImageElement(env.document, 'finished aurora', { complete: true, naturalWidth: 1024 }),
    );
    turn.appendChild(response);
    env.detectorElements.set(CHATGPT_TURN_SELECTOR, [turn]);
    env.responses = [response];

    await vi.advanceTimersByTimeAsync(CHATGPT_TERMINAL_STABLE_MS - 1);
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(CHATGPT_TERMINAL_SAMPLE_INTERVAL_MS + 1);
    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'RESPONSE_DONE',
      provider: 'chatgpt',
      payload: '[Image generated: finished aurora]',
    });
  });

  it('does not finish an unloaded image-only ChatGPT turn without a copy action', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      provider: 'chatgpt',
      timing: { doneDelayMs: 100, chunkDebounceMs: 0, statusIntervalMs: 1_000_000, backupPollMs: 10 },
    });

    const prompt = 'wait for every image byte';
    send(handler, prompt, 'chatgpt');
    await flushMicrotasks();
    env.userMessages = [new FakeElement(env.document, 'div', prompt)];
    const turn = new FakeElement(env.document, 'article');
    const response = new FakeElement(env.document, 'div');
    response.appendChild(
      new FakeImageElement(env.document, 'still loading', { complete: false, naturalWidth: 0 }),
    );
    turn.appendChild(response);
    env.detectorElements.set(CHATGPT_TURN_SELECTOR, [turn]);
    env.responses = [response];

    await vi.advanceTimersByTimeAsync(
      CHATGPT_TERMINAL_STABLE_MS + CHATGPT_TERMINAL_SAMPLE_INTERVAL_MS * 2 + 100,
    );

    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'RESPONSE_CHUNK',
      provider: 'chatgpt',
      payload: '[Image generated: still loading]',
    });
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(0);
  });

  it('rejects a new ChatGPT send without mutating the composer while native generation is visible', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    env.detectorElements.set(CHATGPT_STOP_BUTTON_SELECTOR, [new FakeElement(env.document, 'button')]);
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      provider: 'chatgpt',
      thinkingDetectors: [CHATGPT_STOP_BUTTON_SELECTOR],
    });

    send(handler, 'do not interrupt the active Astra turn', 'chatgpt');
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS + 1);

    // Explicit retryable contract recommended for a workflow handoff that arrives too early.
    expect(errorDone(env)?.payload).toBe('[Error: chatgpt send rejected: provider is still generating]');
    expect(env.input.textContent).toBe('');
    expect(env.sendButton?.clickCount).toBe(0);
  });

  it('does not reject a new ChatGPT send for plain activity words in a completed historical turn', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const completedTurn = new FakeElement(env.document, 'article');
    const copyButton = new FakeElement(env.document, 'button');
    copyButton.setAttribute('data-testid', CHATGPT_COPY_BUTTON_TEST_ID);
    const answerHeading = new FakeElement(env.document, 'p', 'Planning');
    const quotedStatus = new FakeElement(env.document, 'p', 'Pro thinking');
    completedTurn.appendChild(copyButton);
    completedTurn.appendChild(answerHeading);
    completedTurn.appendChild(quotedStatus);
    env.detectorElements.set(CHATGPT_TURN_SELECTOR, [completedTurn]);
    env.responses = [answerHeading];
    const handler = await installEngine(env);
    dispatchAdapter(handler, { provider: 'chatgpt' });

    send(handler, 'start the next serial handoff', 'chatgpt');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);

    expect(errorDone(env)).toBeUndefined();
    expect(env.sendButton?.clickCount).toBe(1);
  });

  it('keeps a plain current-turn Pro thinking label active despite transient completion UI', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, { provider: 'chatgpt' });

    const prompt = 'keep the Astra turn alive';
    send(handler, prompt, 'chatgpt');
    await flushMicrotasks();
    env.userMessages = [new FakeElement(env.document, 'div', prompt)];
    const turn = new FakeElement(env.document, 'article');
    const copyButton = new FakeElement(env.document, 'button');
    copyButton.setAttribute('data-testid', CHATGPT_COPY_BUTTON_TEST_ID);
    const response = new FakeElement(env.document, 'p', 'Pro thinking');
    turn.appendChild(copyButton);
    turn.appendChild(response);
    env.detectorElements.set(CHATGPT_TURN_SELECTOR, [turn]);
    env.responses = [response];

    handler({ v: 1, action: 'CHECK_STATUS', provider: 'chatgpt' } as BridgeMessage);

    expect(env.emitted.at(-1)).toMatchObject({
      action: 'STATUS_REPORT',
      provider: 'chatgpt',
      payload: { login: 'logged_in', thinking: true },
    });
  });

  it('keeps waiting while a ChatGPT turn has not grown its copy button, then finishes once it does', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      provider: 'chatgpt',
      thinkingDetectors: ['.thinking'],
      timing: { doneDelayMs: 100, chunkDebounceMs: 0, statusIntervalMs: 1_000_000, backupPollMs: 1_000 },
    });
    if (env.sendButton) env.sendButton.onClick = () => env.input.setVisibleText('');

    send(handler, 'ask something', 'chatgpt');
    await flushMicrotasks();
    env.thinking = true;
    env.userMessages = [new FakeElement(env.document, 'div', 'ask something')];
    const turn = new FakeElement(env.document, 'article');
    env.detectorElements.set(CHATGPT_TURN_SELECTOR, [turn]);
    const response = new FakeElement(env.document, 'div', 'the full answer');
    turn.appendChild(response);
    env.responses = [response];
    await vi.advanceTimersByTimeAsync(1_000);

    // The stop button goes away while the turn is still rendering. Finishing here is what used to
    // cut multi-step answers short, because a pause reads exactly like a finished answer.
    env.thinking = false;
    await vi.advanceTimersByTimeAsync(100);
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(31_000);
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(0);

    const copyButton = new FakeElement(env.document, 'button');
    copyButton.setAttribute('data-testid', CHATGPT_COPY_BUTTON_TEST_ID);
    turn.appendChild(copyButton);
    await vi.advanceTimersByTimeAsync(
      1_000 + CHATGPT_TERMINAL_STABLE_MS + CHATGPT_TERMINAL_SAMPLE_INTERVAL_MS + 100,
    );

    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'RESPONSE_DONE',
      provider: 'chatgpt',
      payload: 'the full answer',
    });
  });

  it('does not time out immediately after a ChatGPT turn spends over ten minutes thinking', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      provider: 'chatgpt',
      thinkingDetectors: ['.thinking'],
      timing: { doneDelayMs: 100, chunkDebounceMs: 0, statusIntervalMs: 1_000_000, backupPollMs: 1_000 },
    });
    if (env.sendButton) env.sendButton.onClick = () => env.input.setVisibleText('');

    send(handler, 'take your time', 'chatgpt');
    await flushMicrotasks();
    env.thinking = true;
    env.userMessages = [new FakeElement(env.document, 'div', 'take your time')];
    const turn = new FakeElement(env.document, 'article');
    env.detectorElements.set(CHATGPT_TURN_SELECTOR, [turn]);
    const workingResponse = new FakeElement(env.document, 'div', 'working draft');
    turn.appendChild(workingResponse);
    env.responses = [workingResponse];
    await vi.advanceTimersByTimeAsync(601_000);

    env.thinking = false;
    await vi.advanceTimersByTimeAsync(1_000);
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(0);

    const finishedResponse = new FakeElement(env.document, 'div', 'finished answer');
    turn.appendChild(finishedResponse);
    env.responses = [finishedResponse];
    const copyButton = new FakeElement(env.document, 'button');
    copyButton.setAttribute('data-testid', CHATGPT_COPY_BUTTON_TEST_ID);
    turn.appendChild(copyButton);
    await vi.advanceTimersByTimeAsync(
      1_000 + CHATGPT_TERMINAL_STABLE_MS + CHATGPT_TERMINAL_SAMPLE_INTERVAL_MS + 100,
    );

    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'RESPONSE_DONE',
      provider: 'chatgpt',
      payload: 'finished answer',
    });
  });

  it('fails closed instead of returning partial text when ChatGPT completion cannot be confirmed', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      provider: 'chatgpt',
      thinkingDetectors: ['.thinking'],
      timing: { doneDelayMs: 100, chunkDebounceMs: 0, statusIntervalMs: 1_000_000, backupPollMs: 1_000 },
    });
    if (env.sendButton) env.sendButton.onClick = () => env.input.setVisibleText('');

    send(handler, 'ask something', 'chatgpt');
    await flushMicrotasks();
    env.thinking = true;
    env.userMessages = [new FakeElement(env.document, 'div', 'ask something')];
    // A turn that never grows a copy button stands in for the testid being renamed upstream.
    const turn = new FakeElement(env.document, 'article');
    const response = new FakeElement(env.document, 'div', 'the full answer');
    turn.appendChild(response);
    env.detectorElements.set(CHATGPT_TURN_SELECTOR, [turn]);
    env.responses = [response];
    await vi.advanceTimersByTimeAsync(1_000);
    env.thinking = false;
    await vi.advanceTimersByTimeAsync(100);
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(0);

    // Selector drift must not convert an unfinished answer into a successful partial response.
    await vi.advanceTimersByTimeAsync(599_000);
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(2_000);

    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'RESPONSE_DONE',
      provider: 'chatgpt',
      payload: '[Error: chatgpt response completion could not be confirmed]',
    });
  });

  it('emits advisory composer fill timing around injection without the prompt text', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const prompt = `UNIQUE_PROMPT_TOKEN ${'x'.repeat(5000)}`;
    const handler = await installEngine(env);
    dispatchAdapter(handler, { provider: 'meta', inputSelectors: ['#editor'], inputStrategy: 'default' });

    send(handler, prompt, 'meta');
    for (let step = 0; step < 8; step += 1) await flushMicrotasks();

    expect(env.titleEmits).toEqual([
      {
        action: 'STATUS_REPORT',
        payload: { fill: 'start', fillChars: prompt.length, bootId: 'boot1' },
        options: { immediate: true },
      },
      {
        action: 'STATUS_REPORT',
        payload: { fill: 'done', fillChars: prompt.length, fillMs: expect.any(Number), bootId: 'boot1' },
        options: { immediate: true },
      },
    ]);
    const finished = env.titleEmits[1]?.payload as { fillMs: number };
    expect(Number.isFinite(finished.fillMs)).toBe(true);
    expect(finished.fillMs).toBeGreaterThanOrEqual(0);
    expect(finished.fillMs).toBeLessThan(prompt.length);
    expect(JSON.stringify(env.titleEmits)).not.toContain('UNIQUE_PROMPT_TOKEN');
    expect(JSON.stringify(env.emitted)).not.toContain('UNIQUE_PROMPT_TOKEN');
  });

  it('records the fill start advisory before a default-strategy mutation that never returns', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'contenteditable' });
    const prompt = 'UNIQUE_PROMPT_TOKEN';
    const handler = await installEngine(env);
    dispatchAdapter(handler, { provider: 'meta', inputSelectors: ['#editor'], inputStrategy: 'default' });
    // The real bridge applies the frame on titleEmitChain's next microtask, not in the caller.
    const bridge = macBridge();
    const record = bridge.emitTitle.bind(bridge);
    bridge.emitTitle = (action, payload, options) => {
      void Promise.resolve().then(() => {
        record(action, payload, options);
      });
    };

    let titleEmitsAtMutation: FakeDomEnv['titleEmits'] | undefined;
    env.document.onExecCommand = (command) => {
      if (command !== 'insertText') return;
      titleEmitsAtMutation = env.titleEmits.slice();
      throw new Error('wedged in execCommand');
    };

    send(handler, prompt, 'meta');
    await flushMicrotasks();

    expect(titleEmitsAtMutation).toEqual([
      {
        action: 'STATUS_REPORT',
        payload: { fill: 'start', fillChars: prompt.length, bootId: 'boot1' },
        options: { immediate: true },
      },
    ]);
    expect(env.input.textContent).toBe('');
    expect(env.titleEmits.some((entry) => fillPhase(entry.payload) === 'done')).toBe(false);
    expect(JSON.stringify(env.titleEmits)).not.toContain('UNIQUE_PROMPT_TOKEN');
    expect(JSON.stringify(env.emitted)).not.toContain('UNIQUE_PROMPT_TOKEN');
  });

  it('records the fill start advisory before a prosemirror-paste mutation', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'contenteditable' });
    const prompt = 'UNIQUE_PROMPT_TOKEN';
    const handler = await installEngine(env);
    dispatchAdapter(handler, { provider: 'chatgpt', inputStrategy: 'prosemirror-paste' });
    recordTitleEmitsOnMicrotask();

    let titleEmitsAtMutation: FakeDomEnv['titleEmits'] | undefined;
    let textAtMutation: string | undefined;
    env.input.onDispatch = (event) => {
      if (event.type !== 'paste' || titleEmitsAtMutation !== undefined) return;
      textAtMutation = env.input.textContent;
      titleEmitsAtMutation = env.titleEmits.slice();
    };

    send(handler, prompt, 'chatgpt');
    await flushMicrotasks();

    expect(textAtMutation).toBe('');
    expect(titleEmitsAtMutation).toEqual([fillStartTitleEmit(prompt.length)]);
    expect(JSON.stringify(titleEmitsAtMutation)).not.toContain('UNIQUE_PROMPT_TOKEN');
  });

  it('records the fill start advisory before a prosemirror-paste textarea mutation', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const prompt = 'UNIQUE_PROMPT_TOKEN';
    const handler = await installEngine(env);
    dispatchAdapter(handler, { inputStrategy: 'prosemirror-paste' });
    recordTitleEmitsOnMicrotask();
    const writes = captureTitleEmitsOnTextareaWrite(env);

    try {
      send(handler, prompt);
      await flushMicrotasks();

      expect(writes.textAtWrite).toBe('');
      expect(writes.titleEmitsAtWrite).toEqual([fillStartTitleEmit(prompt.length)]);
      expect(JSON.stringify(writes.titleEmitsAtWrite)).not.toContain('UNIQUE_PROMPT_TOKEN');
    } finally {
      writes.restore();
    }
  });

  it('records the fill start advisory before a quill-angular mutation', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'contenteditable' });
    const prompt = `UNIQUE_PROMPT_TOKEN\n${'y'.repeat(40)}`;
    const handler = await installEngine(env);
    dispatchAdapter(handler, { provider: 'gemini', inputStrategy: 'quill-angular' });
    recordTitleEmitsOnMicrotask();

    let titleEmitsAtMutation: FakeDomEnv['titleEmits'] | undefined;
    let paragraphsAtMutation: number | undefined;
    const originalReplace = env.input.replaceChildren.bind(env.input);
    const originalAppend = env.input.appendChild.bind(env.input);
    const capture = () => {
      if (titleEmitsAtMutation !== undefined) return;
      paragraphsAtMutation = env.input.querySelectorAll('p').length;
      titleEmitsAtMutation = env.titleEmits.slice();
    };
    env.input.replaceChildren = () => {
      capture();
      originalReplace();
    };
    env.input.appendChild = (child) => {
      capture();
      return originalAppend(child);
    };

    send(handler, prompt, 'gemini');
    await flushMicrotasks();

    expect(paragraphsAtMutation).toBe(0);
    expect(titleEmitsAtMutation).toEqual([fillStartTitleEmit(prompt.length)]);
    expect(JSON.stringify(titleEmitsAtMutation)).not.toContain('UNIQUE_PROMPT_TOKEN');
    expect(JSON.stringify(env.titleEmits)).not.toContain('UNIQUE_PROMPT_TOKEN');
    expect(JSON.stringify(env.emitted)).not.toContain('UNIQUE_PROMPT_TOKEN');
  });

  it('aborts a default-strategy fill when a challenge appears during the title yield', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'contenteditable' });
    const prompt = 'UNIQUE_PROMPT_TOKEN must not land';
    const handler = await installEngine(env);
    dispatchAdapter(handler, { provider: 'meta', inputSelectors: ['#editor'], inputStrategy: 'default' });
    const bridge = macBridge();
    const record = bridge.emitTitle.bind(bridge);
    bridge.emitTitle = (action, payload, options) => {
      record(action, payload, options);
      if (fillPhase(payload) !== 'start') return;
      void Promise.resolve().then(() => {
        env.cloudflareChallenge = true;
      });
    };

    let execCommandRan = false;
    env.document.onExecCommand = () => {
      execCommandRan = true;
    };

    send(handler, prompt, 'meta');
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);

    expect(execCommandRan).toBe(false);
    expect(env.input.textContent).toBe('');
    expect(
      env.emitted.filter(
        (message) => message.action === 'RESPONSE_DONE' && message.payload === '[Error: meta security challenge is active]',
      ),
    ).toHaveLength(1);
    expect(env.titleEmits).toEqual([
      {
        action: 'STATUS_REPORT',
        payload: { fill: 'start', fillChars: prompt.length, bootId: 'boot1' },
        options: { immediate: true },
      },
    ]);
    expect(JSON.stringify(env.titleEmits)).not.toContain('UNIQUE_PROMPT_TOKEN');
    expect(JSON.stringify(env.emitted)).not.toContain('UNIQUE_PROMPT_TOKEN');
  });

  it('reports the anonymous Grok homepage signed out when Sign in is a link (en-US)', async () => {
    const env = createEnv({ inputKind: 'textarea' });
    mountAnonymousGrokHome(env, {
      ask: 'Ask Grok anything',
      signIn: 'Sign in',
      signUp: 'Sign up',
    });
    const handler = await installEngine(env);

    dispatchAdapter(handler, bundledGrokAdapter());

    expect(grokAdapterSeed.adapterVersion).toBe(8);
    expect(grokAdapterSeed.loggedOutDetectors.slice(0, 3)).toEqual([
      { selector: 'button', textIncludes: 'Sign in' },
      { selector: 'button', textIncludes: 'Sign up' },
      { selector: 'button', textIncludes: 'Log in' },
    ]);
    expect(grokAdapterSeed.loggedOutDetectors.slice(-3)).toEqual([
      '[data-testid="anon-paywall-sign-up-card"]',
      'a[href^="/sign-in"]',
      'a[href^="/sign-up"]',
    ]);
    expect(env.document.querySelector('a[href="/sign-in"]')).toBeNull();
    expect(env.document.querySelector('a[href^="/sign-in"]')).not.toBeNull();
    expect(env.document.querySelector('a[href^="/sign-up"]')).not.toBeNull();
    expectGrokLogin(env, 'logged_out');
  });

  it('reports the anonymous Grok homepage signed out for zh-TW sign-in links', async () => {
    const env = createEnv({ inputKind: 'textarea' });
    mountAnonymousGrokHome(env, { ask: '問 Grok 任何事', signIn: '登入', signUp: '註冊' });
    const handler = await installEngine(env);

    dispatchAdapter(handler, bundledGrokAdapter());

    expectGrokLogin(env, 'logged_out');
  });

  it('reports Grok signed out when the anonymous paywall replaces the composer', async () => {
    const env = createEnv({ inputKind: 'textarea' });
    env.input.hidden = true;
    if (env.sendButton) env.sendButton.hidden = true;
    const bubble = new FakeElement(env.document, 'div', '你好');
    bubble.setAttribute('data-testid', 'user-message');
    bubble.setAttribute('aria-label', '您');
    const paywall = new FakeElement(env.document, 'div');
    paywall.setAttribute('data-testid', 'anon-paywall-sign-up-card');
    env.document.body.appendChild(bubble);
    env.document.body.appendChild(paywall);
    const handler = await installEngine(env);

    dispatchAdapter(handler, bundledGrokAdapter());

    expect(env.document.querySelector('[data-testid="anon-paywall-sign-up-card"]')).toBe(paywall);
    expectGrokLogin(env, 'logged_out');
  });

  it('reports a signed-in Grok composer ready when no sign-in link or paywall is present', async () => {
    const env = createEnv({ inputKind: 'contenteditable' });
    mountSignedInGrok(env);
    const handler = await installEngine(env);

    dispatchAdapter(handler, bundledGrokAdapter());

    expectGrokLogin(env, 'logged_in');
  });

  it('keeps a signed-in Grok page ready when an assistant reply links to an absolute sign-in URL', async () => {
    const env = createEnv({ inputKind: 'contenteditable' });
    mountSignedInGrok(env);
    const reply = new FakeElement(env.document, 'div');
    reply.setAttribute('data-testid', 'assistant-message');
    const link = new FakeElement(env.document, 'a', 'Sign in');
    link.setAttribute('href', 'https://example.com/sign-in');
    reply.appendChild(link);
    env.document.body.appendChild(reply);
    const handler = await installEngine(env);

    dispatchAdapter(handler, bundledGrokAdapter());

    expect(env.document.querySelector('a[href^="/sign-in"]')).toBeNull();
    expect(env.document.querySelector('a[href*="sign-in"]')).toBe(link);
    expectGrokLogin(env, 'logged_in');
  });

  // Adapter v6 carries the transcript selector itself. It leaves out the bare reply-text body,
  // which the v1.9.8 engine would truncate, so this engine adds that selector on its own.
  it.each(['cds', 'legacy', 'transcript', 'reply'] as const)('captures only the Claude %s reply after streaming ends', async (layout) => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'contenteditable' });
    mountProseMirrorComposer(env);
    env.sendButton?.setAttribute('aria-label', 'Send message');
    appendClaudeReply(env, layout, 'Earlier reply');
    let reply: ReturnType<typeof appendClaudeReply> | undefined;
    if (env.sendButton) env.sendButton.onClick = () => {
      env.input.replaceChildren();
      env.input.setVisibleText('');
      const user = new FakeElement(env.document, 'div', 'Current prompt');
      user.setAttribute('class', 'cds-user-message-body');
      env.document.body.appendChild(user);
      reply = appendClaudeReply(env, layout, 'Partial answer');
      reply.turn.setAttribute('data-is-streaming', 'true');
    };
    const handler = await installEngine(env);
    dispatchAdapter(handler, { ...claudeAdapterSeed, provider: 'claude', inputStrategy: 'prosemirror-paste', sendStrategy: 'click' });

    send(handler, 'Current prompt', 'claude');
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(10_000);

    expect(env.sendButton?.clickCount).toBe(1);
    expect(reply).toBeDefined();
    expect(env.emitted.filter(message => message.action === 'RESPONSE_DONE')).toHaveLength(0);
    expect(env.emitted).toContainEqual({ v: 1, action: 'RESPONSE_CHUNK', provider: 'claude', payload: 'Partial answer' });
    reply!.text.setVisibleText('Complete answer');
    reply!.turn.setAttribute('data-is-streaming', 'false');
    FakeMutationObserver.notify();
    await vi.advanceTimersByTimeAsync(10_000);

    expect(env.emitted.filter(message => message.action === 'RESPONSE_DONE')).toEqual([
      { v: 1, action: 'RESPONSE_DONE', provider: 'claude', payload: 'Complete answer' },
    ]);
    const payloads = env.emitted.filter(message => ['RESPONSE_CHUNK', 'RESPONSE_DONE'].includes(message.action));
    expect(payloads.every(message => ['Partial answer', 'Complete answer'].includes(String(message.payload)))).toBe(true);
  });

  it.each([5, 6])('keeps unmarked siblings beside one Claude v%s reply-text fragment', async (version) => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'contenteditable' });
    mountProseMirrorComposer(env);
    env.sendButton?.setAttribute('aria-label', 'Send message');
    const handler = await installEngine(env);
    const adapter = { ...claudeAdapterSeed, provider: 'claude', inputStrategy: 'prosemirror-paste', sendStrategy: 'click' } as const;
    dispatchAdapter(handler, adapter);
    if (version === 5) {
      dispatchAdapter(handler, {
        ...adapter, adapterVersion: 5, hostRevision: 1,
        responseSelectors: adapter.responseSelectors.filter(selector => !selector.includes('data-transcript-engine-root')),
      } as Partial<TestAdapter>);
    }
    expect((window as unknown as { __MAC_ENGINE__: { adapterVersion: number } }).__MAC_ENGINE__.adapterVersion).toBe(version);
    send(handler, 'show an example', 'claude');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    expect(env.sendButton?.clickCount).toBe(1);
    env.input.replaceChildren();
    const turn = new ReplyElement(env.document, 'div');
    turn.setAttribute('data-testid', 'assistant-message');
    turn.appendChild(new ReplyElement(env.document, 'span', 'Outside the answer'));
    const root = new ReplyElement(env.document, 'div');
    root.setAttribute('data-transcript-engine-root', '');
    const fragment = new ReplyElement(env.document, 'p', 'Opening');
    fragment.setAttribute('data-perf-reply-text', '');
    root.appendChild(fragment);
    root.appendChild(new ReplyElement(env.document, 'pre', 'return 42;'));
    root.appendChild(new ReplyElement(env.document, 'p', 'Closing'));
    turn.appendChild(root);
    env.document.body.appendChild(turn);
    await vi.advanceTimersByTimeAsync(10_000);
    const expected = 'Opening\n\n```\nreturn 42;\n```\n\nClosing';
    expect(env.emitted.filter(m => m.action.startsWith('RESPONSE_'))).toEqual([
      { v: 1, action: 'RESPONSE_CHUNK', provider: 'claude', payload: expected },
      { v: 1, action: 'RESPONSE_DONE', provider: 'claude', payload: expected },
    ]);
  });

  it('keeps wrapper labels out of a single legacy Claude body inside a transcript', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'contenteditable' });
    mountProseMirrorComposer(env);
    env.sendButton?.setAttribute('aria-label', 'Send message');
    const handler = await installEngine(env);
    dispatchAdapter(handler, { ...claudeAdapterSeed, provider: 'claude', inputStrategy: 'prosemirror-paste', sendStrategy: 'click' });
    send(handler, 'another question', 'claude');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    env.input.replaceChildren();
    const { text } = appendClaudeReply(env, 'transcript', '');
    text.appendChild(new ReplyElement(env.document, 'span', 'Wrapper only'));
    const legacy = new ReplyElement(env.document, 'div', 'Legacy answer');
    legacy.setAttribute('class', 'font-claude-response');
    text.appendChild(legacy);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(env.emitted.filter(m => m.action.startsWith('RESPONSE_')).map(m => m.payload))
      .toEqual(['Legacy answer', 'Legacy answer']);
  });

  it('reads the last of separate Claude transcript roots around a tool block as in v1.9.8', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'contenteditable' });
    mountProseMirrorComposer(env);
    env.sendButton?.setAttribute('aria-label', 'Send message');
    const handler = await installEngine(env);
    dispatchAdapter(handler, { ...claudeAdapterSeed, provider: 'claude', inputStrategy: 'prosemirror-paste', sendStrategy: 'click' });
    send(handler, 'look this up', 'claude');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    expect(env.sendButton?.clickCount).toBe(1);
    env.input.replaceChildren();
    const turn = new ReplyElement(env.document, 'div');
    turn.setAttribute('data-testid', 'assistant-message');
    const first = new ReplyElement(env.document, 'div', 'Before search');
    first.setAttribute('data-transcript-engine-root', '');
    turn.appendChild(first);
    turn.appendChild(new ReplyElement(env.document, 'div', 'Searched the web'));
    const last = new ReplyElement(env.document, 'div', 'After search');
    last.setAttribute('data-transcript-engine-root', '');
    turn.appendChild(last);
    env.document.body.appendChild(turn);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(env.emitted.filter(m => m.action.startsWith('RESPONSE_'))).toEqual([
      { v: 1, action: 'RESPONSE_CHUNK', provider: 'claude', payload: 'After search' },
      { v: 1, action: 'RESPONSE_DONE', provider: 'claude', payload: 'After search' },
    ]);
  });

  it('does not treat Claude user prose or tool status as an assistant reply', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'contenteditable' });
    mountProseMirrorComposer(env);
    env.sendButton?.setAttribute('aria-label', 'Send message');
    if (env.sendButton) env.sendButton.onClick = () => {
      env.input.replaceChildren();
      env.input.setVisibleText('');
      const user = new FakeElement(env.document, 'div');
      user.setAttribute('data-cds', 'UserMessage');
      user.setAttribute('data-testid', 'user-message');
      const prose = new FakeElement(env.document, 'div', 'User content');
      prose.setAttribute('data-perf-reply-text', '');
      prose.setAttribute('data-transcript-engine-root', '');
      user.appendChild(prose);
      env.document.body.appendChild(user);
      const turn = new FakeElement(env.document, 'div');
      turn.setAttribute('data-cds', 'AssistantMessage');
      const status = new FakeElement(env.document, 'div', 'Searched the web');
      status.setAttribute('data-cds', 'TurnStatus');
      turn.appendChild(status);
      env.document.body.appendChild(turn);
    };
    const handler = await installEngine(env);
    dispatchAdapter(handler, { ...claudeAdapterSeed, provider: 'claude', inputStrategy: 'prosemirror-paste', sendStrategy: 'click' });

    send(handler, 'Current prompt', 'claude');
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(10_000);

    expect(env.sendButton?.clickCount).toBe(1);
    expect(env.emitted.filter(message => ['RESPONSE_CHUNK', 'RESPONSE_DONE'].includes(message.action))).toEqual([]);
  });

  it('lets a newer Grok adapter retire the old textarea and stop control', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const legacy = new FakeTextAreaElement(env.document, 'textarea');
    legacy.setAttribute('aria-label', 'Ask Grok anything');
    const oldStop = new FakeElement(env.document, 'button');
    oldStop.setAttribute('data-testid', 'chat-stop-button');
    const replacement = new FakeElement(env.document, 'button');
    replacement.setAttribute('class', 'new-stop');
    const handler = await installEngine(env);
    dispatchAdapter(handler, bundledGrokAdapter());
    dispatchAdapter(handler, {
      adapterVersion: grokAdapterSeed.adapterVersion + 1,
      stopButtonSelectors: ['.new-stop'], thinkingDetectors: ['.new-thinking'],
    });
    send(handler, 'new editor only');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    expect(env.input.textContent).toBe('new editor only');
    expect(legacy.textContent).toBe('');
    expect(env.sendButton?.clickCount).toBe(1);
    expect(env.emitted.at(-1)).toMatchObject({ payload: { thinking: false } });
    (window as unknown as { __MAC_ENGINE__: { stop(): void } }).__MAC_ENGINE__.stop();
    expect(oldStop.clickCount).toBe(0);
    expect(replacement.clickCount).toBe(1);
  });

  it('does not click a retired ChatGPT submit control after a hot update', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea', sendButton: null });
    const legacy = new FakeElement(env.document, 'button');
    legacy.setAttribute('data-testid', 'composer-submit-button');
    const handler = await installEngine(env);
    dispatchAdapter(handler, bundledChatGptAdapter());
    dispatchAdapter(handler, {
      provider: 'chatgpt', adapterVersion: chatgptAdapterSeed.adapterVersion + 1,
      sendButtonSelectors: ['button.replacement'],
    });
    send(handler, 'wait for replacement', 'chatgpt');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    expect(legacy.clickCount).toBe(0);
    const replacement = new FakeElement(env.document, 'button');
    replacement.setAttribute('class', 'replacement');
    await vi.advanceTimersByTimeAsync(SELECTOR_RETRY_INTERVAL_MS);
    expect(replacement.clickCount).toBe(1);
  });

  it('honors the replacement ChatGPT stop selector when checking activity', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const legacy = new FakeElement(env.document, 'button');
    legacy.setAttribute('data-testid', 'composer-stop-button');
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      provider: 'chatgpt', adapterVersion: 10, stopButtonSelectors: ['.replacement-stop'],
    });
    send(handler, 'unblocked', 'chatgpt');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    expect(env.sendButton?.clickCount).toBe(1);
  });

  it('uses only replacement selectors for hot adapter diagnostics', async () => {
    const env = createEnv({ inputKind: 'textarea' });
    await installEngine(env);
    const report = (window as unknown as {
      __MAC_REPORT__: { collect(adapter: unknown, version: string): import('../../injected/reportDigest').ReportDigest };
    }).__MAC_REPORT__;
    for (const [provider, adapterVersion] of [['grok', 9], ['chatgpt', 10], ['meta', 4], ['claude', 7]] as const) {
      const digest = report.collect({
        provider, adapterVersion, inputSelectors: ['.new-input'], loginDetectors: ['.new-login'],
        sendButtonSelectors: ['.new-send'], responseSelectors: ['.new-response'],
      }, 'test');
      expect(digest.fields.flatMap(field => [...field.matched, ...field.missed]).sort())
        .toEqual(['.new-input', '.new-login', '.new-response', '.new-send']);
    }
  });

  it('reports the same Grok textarea and ChatGPT send controls used by the engine', async () => {
    const env = createEnv({ inputKind: 'textarea' });
    env.input.setAttribute('aria-label', 'Ask Grok anything');
    env.document.body.appendChild(env.input);
    env.sendButton?.setAttribute('data-testid', 'composer-submit-button');
    if (env.sendButton) env.document.body.appendChild(env.sendButton);
    await installEngine(env);
    const report = (window as unknown as {
      __MAC_REPORT__: { collect(adapter: unknown, version: string): import('../../injected/reportDigest').ReportDigest };
    }).__MAC_REPORT__;
    const grok = report.collect(grokAdapterSeed, 'test');
    expect(grok.fields.find(f => f.field === 'inputSelectors')?.state).toBe('available');
    const chat = report.collect(chatgptAdapterSeed, 'test');
    expect(chat.fields.find(f => f.field === 'sendButtonSelectors')?.matched).toContain(CHATGPT_COMPOSER_SUBMIT_SELECTOR);
  });

  it.each(['inline', 'live region', 'button', 'role button'])('keeps ChatGPT reply content in a %s layout', async (kind) => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, bundledChatGptAdapter({
      inputSelectors: ['#editor'], sendButtonSelectors: ['button.send'], inputStrategy: 'default',
    }));
    send(handler, CHAT_WORK_PROMPT, 'chatgpt');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    env.input.setVisibleText('');
    env.userMessages = [new FakeElement(env.document, 'div', CHAT_WORK_PROMPT)];
    const turn = new ReplyElement(env.document, 'article');
    turn.setAttribute('data-testid', 'conversation-turn-5');
    if (kind === 'live region') turn.setAttribute('role', 'status');
    const wrapper = new ReplyElement(env.document, 'div');
    wrapper.setAttribute('data-testid', 'assistant-message');
    turn.appendChild(wrapper);
    const status = new ReplyElement(env.document, 'div', 'Thought for 10s');
    status.setAttribute('role', 'status');
    wrapper.appendChild(status);
    const image = kind === 'button' || kind === 'role button';
    if (image) {
      for (const [key, value] of [['role', 'status'], ['aria-hidden', 'true'], ['class', 'turn-action-controls']]) {
        const icon = new ReplyElement(env.document, 'button');
        icon.setAttribute(key, value);
        icon.appendChild(new FakeImageElement(env.document, 'Icon'));
        wrapper.appendChild(icon);
      }
      const zoom = new ReplyElement(env.document, kind === 'button' ? 'button' : 'div');
      if (kind === 'role button') zoom.setAttribute('role', 'button');
      zoom.appendChild(new FakeImageElement(env.document, 'Sunrise'));
      wrapper.appendChild(zoom);
    } else {
      const place = new ReplyElement(env.document, 'span', 'Kyoto ');
      place.setAttribute('role', 'button');
      const link = new ReplyElement(env.document, 'a', 'Source');
      link.setAttribute('role', 'button');
      link.setAttribute('href', 'https://example.org/');
      wrapper.appendChild(place);
      wrapper.appendChild(link);
      const copy = new ReplyElement(env.document, 'button', 'Copy');
      copy.setAttribute('data-testid', CHATGPT_COPY_BUTTON_TEST_ID);
      turn.appendChild(copy);
    }
    env.document.body.appendChild(turn);
    await vi.advanceTimersByTimeAsync(2000);
    expectChatWorkCaptured(env, image ? '[Image generated: Sunrise]' : 'Kyoto [Source](https://example.org/)');
  });

  it.each(['text', 'image'])('omits ChatGPT status and controls from a nested %s reply', async (kind) => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, bundledChatGptAdapter({
      inputSelectors: ['#editor'], sendButtonSelectors: ['button.send'], inputStrategy: 'default',
    }));
    send(handler, CHAT_WORK_PROMPT, 'chatgpt');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    expect(env.sendButton?.clickCount).toBe(1);
    env.input.setVisibleText('');
    env.userMessages = [new FakeElement(env.document, 'div', CHAT_WORK_PROMPT)];
    const turn = new ReplyElement(env.document, 'article');
    turn.setAttribute('data-testid', 'conversation-turn-5');
    const wrapper = new ReplyElement(env.document, 'div');
    wrapper.setAttribute('data-testid', 'assistant-message');
    turn.appendChild(wrapper);
    const status = new ReplyElement(env.document, 'div', 'Thought for 10s');
    status.setAttribute('data-markdown-text-tone', 'tertiary');
    wrapper.appendChild(status);
    const control = new ReplyElement(env.document, 'div');
    control.setAttribute('role', 'button');
    control.appendChild(new FakeImageElement(env.document, 'Copy icon'));
    control.appendChild(new ReplyElement(env.document, 'span', 'Copy'));
    wrapper.appendChild(control);
    if (kind === 'image') {
      wrapper.appendChild(new FakeImageElement(env.document, 'Sunrise'));
    } else {
      wrapper.appendChild(new ReplyElement(env.document, 'p', 'Answer about Copy'));
      const copy = new ReplyElement(env.document, 'button', 'Copy');
      copy.setAttribute('data-testid', CHATGPT_COPY_BUTTON_TEST_ID);
      turn.appendChild(copy);
    }
    env.document.body.appendChild(turn);
    await vi.advanceTimersByTimeAsync(2000);
    expectChatWorkCaptured(env, kind === 'image' ? '[Image generated: Sunrise]' : 'Answer about Copy');
  });

  it('recognizes the ChatGPT assistant test ID without capturing adjacent status text', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'contenteditable' });
    mountProseMirrorComposer(env);
    if (env.sendButton) env.sendButton.onClick = () => {
      env.input.replaceChildren();
      env.input.setVisibleText('');
      const { answer } = appendChatWorkExchange(env, {
        turnKey: 'current', prompt: CHAT_WORK_PROMPT, answer: CHAT_WORK_ANSWER,
        status: CHAT_WORK_STATUS, actionLabel: 'Copy',
      });
      answer?.setAttribute('data-markdown-text-style', 'plain');
      answer?.setAttribute('data-testid', 'assistant-message');
    };
    const handler = await installEngine(env);
    dispatchAdapter(handler, bundledChatGptAdapter());
    send(handler, CHAT_WORK_PROMPT, 'chatgpt');
    await vi.advanceTimersByTimeAsync(CHAT_WORK_SETTLE_MS);
    expect(env.sendButton?.clickCount).toBe(1);
    expectChatWorkCaptured(env, CHAT_WORK_ANSWER);
  });

  it.each([
    ['chatgpt', 9, '停止'],
    ['chatgpt', 9, 'Stoppen'],
    ['claude', 6, '回答を停止'],
    ['gemini', 2, '停止回覆'],
  ] as const)('finds the %s Stop action (%i, %s) only in the live composer', async (provider, adapterVersion, label) => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const addStop = (container: FakeElement) => {
      const button = new FakeElement(env.document, 'button');
      button.setAttribute('aria-label', label);
      if (provider === 'chatgpt') button.setAttribute('data-composer-primary-action', '');
      container.appendChild(button);
      return button;
    };
    const dialog = new FakeElement(env.document, 'dialog');
    const other = addStop(dialog);
    const form = new FakeElement(env.document, 'form');
    form.appendChild(env.input);
    const disabled = addStop(form);
    disabled.disabled = true;
    const live = addStop(form);
    const handler = await installEngine(env);
    dispatchAdapter(handler, { provider, adapterVersion });
    expect(env.emitted.at(-1)?.payload).toMatchObject({ thinking: true });
    (window as unknown as { __MAC_ENGINE__: { stop(): void } }).__MAC_ENGINE__.stop();
    expect([other.clickCount, disabled.clickCount, live.clickCount]).toEqual([0, 0, 1]);
  });

  it('never clicks ChatGPT recording, queue or steer actions as Stop or Send', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea', sendButton: null });
    const form = new FakeElement(env.document, 'form');
    form.appendChild(env.input);
    const recording = new FakeElement(env.document, 'div');
    recording.setAttribute('data-dictation-recording-controls', '');
    form.appendChild(recording);
    const audio = new FakeElement(env.document, 'button');
    audio.setAttribute('aria-label', 'Stop');
    audio.setAttribute('data-composer-primary-action', '');
    recording.appendChild(audio);
    const handler = await installEngine(env);
    dispatchAdapter(handler, bundledChatGptAdapter({ inputSelectors: ['#editor'] }));
    const engine = (window as unknown as { __MAC_ENGINE__: { stop(): void } }).__MAC_ENGINE__;
    engine.stop();
    expect(audio.clickCount).toBe(0);
    audio.hidden = true;
    const queue = new FakeElement(env.document, 'button');
    queue.setAttribute('type', 'submit');
    queue.setAttribute('data-composer-primary-action', '');
    form.appendChild(queue);
    for (const label of ['加入佇列', 'Steer']) {
      queue.setAttribute('aria-label', label);
      send(handler, 'do not queue', 'chatgpt');
      await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
      expect(env.input.textContent).toBe('');
      expect(errorDone(env)?.payload).toContain('still generating');
      engine.stop();
      expect(queue.clickCount).toBe(0);
    }
  });

  it('uses the localized ChatGPT primary submit button and ignores the voice control', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea', sendButton: null });
    const form = new FakeElement(env.document, 'form');
    form.appendChild(env.input);
    const voice = new FakeElement(env.document, 'button');
    voice.setAttribute('data-composer-primary-action', '');
    voice.setAttribute('type', 'button');
    voice.setAttribute('id', 'composer-submit-button');
    form.appendChild(voice);
    const submit = new FakeElement(env.document, 'button');
    submit.setAttribute('data-composer-primary-action', '');
    submit.setAttribute('type', 'submit');
    submit.setAttribute('aria-label', '傳送');
    form.appendChild(submit);
    const handler = await installEngine(env);
    dispatchAdapter(handler, bundledChatGptAdapter({ inputSelectors: ['#editor'] }));
    send(handler, 'hello', 'chatgpt');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    expect([voice.clickCount, submit.clickCount]).toEqual([0, 1]);
  });

  it('tracks animation on the newest ChatGPT reply only', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const reply = new FakeElement(env.document, 'div');
    reply.setAttribute('data-markdown-text-style', 'assistant-message');
    reply.setAttribute('data-markdown-animated', '');
    const handler = await installEngine(env);
    dispatchAdapter(handler, bundledChatGptAdapter());
    expect(env.emitted.at(-1)?.payload).toMatchObject({ thinking: true });
    const user = new FakeElement(env.document, 'div');
    user.setAttribute('data-user-message-bubble', '');
    handler({ v: 1, action: 'CHECK_STATUS', provider: 'chatgpt' });
    expect(env.emitted.at(-1)?.payload).toMatchObject({ thinking: false });
  });

  it('does not send to another Claude form or fall back to Enter on a disabled local Send', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea', sendButton: null });
    const form = new FakeElement(env.document, 'form');
    form.appendChild(env.input);
    const other = new FakeElement(env.document, 'form');
    const foreign = new FakeElement(env.document, 'button');
    foreign.setAttribute('aria-label', 'Send');
    other.appendChild(foreign);
    const local = new FakeElement(env.document, 'button');
    local.setAttribute('aria-label', '傳送訊息');
    local.disabled = true;
    form.appendChild(local);
    const handler = await installEngine(env);
    dispatchAdapter(handler, { provider: 'claude', adapterVersion: 6, sendButtonSelectors: ['button[aria-label="Send"]'] });
    send(handler, 'one', 'claude');
    await vi.advanceTimersByTimeAsync(6_000);
    expect([foreign.clickCount, local.clickCount, keyEventCount(env.input)]).toEqual([0, 0, 0]);
    expect(errorDone(env)?.payload).toContain('disabled');
  });

  it('skips both Send and Stop controls owned by a second editor in one Claude form', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea', sendButton: null });
    const form = new FakeElement(env.document, 'form');
    form.appendChild(env.input);
    const other = new FakeElement(env.document, 'div');
    other.appendChild(new FakeTextAreaElement(env.document, 'textarea'));
    form.appendChild(other);
    const foreignSend = new FakeElement(env.document, 'button');
    foreignSend.setAttribute('aria-label', 'Send');
    other.appendChild(foreignSend);
    const foreignStop = new FakeElement(env.document, 'button');
    foreignStop.setAttribute('aria-label', 'Stop');
    other.appendChild(foreignStop);
    const local = new FakeElement(env.document, 'button');
    local.setAttribute('aria-label', '送出');
    form.appendChild(local);
    const handler = await installEngine(env);
    dispatchAdapter(handler, {
      provider: 'claude', adapterVersion: 6, stopButtonSelectors: ['button[aria-label="Stop"]'],
      thinkingDetectors: ['button[aria-label="Stop"]'], sendButtonSelectors: ['button[aria-label="Send"]'],
    });
    expect(env.emitted.at(-1)?.payload).toMatchObject({ thinking: false });
    (window as unknown as { __MAC_ENGINE__: { stop(): void } }).__MAC_ENGINE__.stop();
    send(handler, 'one', 'claude');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    expect([foreignStop.clickCount, foreignSend.clickCount, local.clickCount]).toEqual([0, 0, 1]);
  });

  it('detects a Gemini answer through Stop during cooldown without clicking it', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const form = new FakeElement(env.document, 'form');
    form.appendChild(env.input);
    const button = new FakeElement(env.document, 'button');
    button.setAttribute('data-test-id', 'stop-button');
    button.setAttribute('data-stop-cooldown', '');
    button.setAttribute('aria-label', 'Stop');
    form.appendChild(button);
    const handler = await installEngine(env);
    dispatchAdapter(handler, { provider: 'gemini', adapterVersion: 2, stopButtonSelectors: geminiAdapterSeed.stopButtonSelectors });
    expect(env.emitted.at(-1)?.payload).toMatchObject({ thinking: true });
    (window as unknown as { __MAC_ENGINE__: { stop(): void } }).__MAC_ENGINE__.stop();
    expect(button.clickCount).toBe(0);
  });

  it('retires the primary ChatGPT action labels after an adapter upgrade', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const form = new FakeElement(env.document, 'form');
    form.appendChild(env.input);
    const button = new FakeElement(env.document, 'button');
    button.setAttribute('data-composer-primary-action', '');
    button.setAttribute('aria-label', '停止');
    form.appendChild(button);
    const handler = await installEngine(env);
    dispatchAdapter(handler, { provider: 'chatgpt', adapterVersion: 9 });
    expect(env.emitted.at(-1)?.payload).toMatchObject({ thinking: true });
    dispatchAdapter(handler, { provider: 'chatgpt', adapterVersion: 10 });
    expect(env.emitted.at(-1)?.payload).toMatchObject({ thinking: false });
    (window as unknown as { __MAC_ENGINE__: { stop(): void } }).__MAC_ENGINE__.stop();
    expect(button.clickCount).toBe(0);
  });

  it('compares Quill paragraphs without dropping indentation or joining lines', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'contenteditable' });
    Object.defineProperty(env.input, 'childNodes', { get: () => env.input.children });
    const handler = await installEngine(env);
    dispatchAdapter(handler, { provider: 'gemini', inputStrategy: 'quill-angular' });
    send(handler, 'one\n  two\n\nthree', 'gemini');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    expect(env.sendButton!.clickCount).toBe(1);
    expect(errorDone(env)).toBeUndefined();
  });

  it('allows rich-editor nonbreaking spaces without accepting a changed indent', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'contenteditable' });
    env.input.onDispatch = event => {
      if (event.type === 'paste') env.input.setVisibleText('one\n\u00a0 two');
    };
    const handler = await installEngine(env);
    dispatchAdapter(handler, { provider: 'claude', inputStrategy: 'prosemirror-paste' });
    send(handler, 'one\n  two', 'claude');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS - 1);
    expect(errorDone(env)).toBeUndefined();
    env.input.setVisibleText('one\n\u00a0two');
    await vi.advanceTimersByTimeAsync(1);
    expect(env.sendButton!.clickCount).toBe(0);
    expect(errorDone(env)?.payload).toContain('composer changed');
  });

  it('keeps drafts restored between selecting the input and starting injection', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler);
    send(handler, 'new prompt');
    env.input.setVisibleText('restored');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    expect(env.input.textContent).toBe('restored');
    expect(env.sendButton!.clickCount).toBe(0);
    expect(errorDone(env)?.payload).toContain('composer changed');
  });

  it('never uses the Gemini stop variant of send-button to submit a new turn', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const scope = new FakeElement(env.document, 'div');
    scope.setAttribute('class', 'input-area');
    scope.appendChild(env.input);
    env.sendButton!.setAttribute('class', 'send-button stop');
    scope.appendChild(env.sendButton!);
    const handler = await installEngine(env);
    dispatchAdapter(handler, { provider: 'gemini', adapterVersion: 2, sendButtonSelectors: ['button.send-button'] });
    send(handler, 'next', 'gemini');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    expect(env.sendButton!.clickCount).toBe(0);
    expect(env.input.textContent).toBe('');
    expect(errorDone(env)?.payload).toContain('still generating');
  });

  it.each(['default', 'prosemirror-paste', 'quill-angular'] as const)(
    'keeps a different draft restored on focus during %s injection', async (inputStrategy) => {
      vi.useFakeTimers();
      const env = createEnv({ inputKind: inputStrategy === 'quill-angular' ? 'contenteditable' : 'textarea' });
      vi.spyOn(env.input, 'focus').mockImplementation(() => env.input.setVisibleText('  draft'));
      const handler = await installEngine(env);
      dispatchAdapter(handler, { inputStrategy });
      send(handler, 'draft');
      await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
      expect(env.input.textContent).toBe('  draft');
      expect(env.sendButton!.clickCount).toBe(0);
      expect(errorDone(env)?.payload).toContain('composer changed');
    },
  );

  it.each(['claude', 'gemini', 'chatgpt', 'grok', 'meta'] as const)(
    'does not submit a %s draft edited during the activation delay', async (provider) => {
      vi.useFakeTimers();
      const env = createEnv({ inputKind: 'textarea' });
      const handler = await installEngine(env);
      dispatchAdapter(handler, { provider });
      send(handler, 'a b', provider);
      await flushMicrotasks();
      env.input.setVisibleText('ab');
      await vi.advanceTimersByTimeAsync(6_000);
      expect([env.sendButton!.clickCount, keyEventCount(env.input)]).toEqual([0, 0]);
      expect(errorDone(env)?.payload).toContain('composer changed');
    },
  );

  it('stops a ChatGPT turn through the current composer stop button', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const control = new FakeElement(env.document, 'button');
    control.setAttribute('data-testid', 'composer-stop-button');
    env.document.body.appendChild(control);
    const handler = await installEngine(env);
    dispatchAdapter(handler, bundledChatGptAdapter());
    (window as unknown as { __MAC_ENGINE__: { stop(): void } }).__MAC_ENGINE__.stop();
    expect(control.clickCount).toBe(1);
  });

  it('confirms a ChatGPT Chat/Work send from the user-message bubble without a second click', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'contenteditable' });
    mountProseMirrorComposer(env);
    appendChatWorkExchange(env, {
      turnKey: 'history',
      prompt: CHAT_WORK_HISTORY_PROMPT,
      heading: CHAT_WORK_HEADING,
      answer: CHAT_WORK_HISTORY_ANSWER,
      status: CHAT_WORK_STATUS,
      actionLabel: 'Copy',
    });
    if (env.sendButton) {
      env.sendButton.onClick = () => {
        env.input.replaceChildren();
        env.input.setVisibleText('');
        appendChatWorkExchange(env, { turnKey: 'current', prompt: CHAT_WORK_PROMPT });
      };
    }
    const handler = await installEngine(env);
    dispatchAdapter(handler, bundledChatGptAdapter());

    send(handler, CHAT_WORK_PROMPT, 'chatgpt');
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(
      PRE_SEND_DELAY_MS + CHATGPT_INITIAL_SEND_CONFIRMATION_DELAY_MS + CHATGPT_FALLBACK_SEND_CONFIRMATION_DELAY_MS,
    );

    expect(chatgptAdapterSeed.adapterVersion).toBe(9);
    expect(env.sendButton?.clickCount).toBe(1);
    expect(keyEventCount(env.input)).toBe(0);
    expect(env.input.textContent).toBe('');
    expect(errorDone(env)).toBeUndefined();
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(0);
    expect(env.emitted.some((message) => message.payload === CHAT_WORK_HISTORY_ANSWER)).toBe(false);
    const bubbles = env.document.querySelectorAll('[data-user-message-bubble]');
    expect(Array.from(bubbles).some((node) => node.textContent === CHAT_WORK_PROMPT)).toBe(true);
  });

  it('captures only the final ChatGPT Chat/Work answer', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'contenteditable' });
    mountProseMirrorComposer(env);
    appendChatWorkExchange(env, {
      turnKey: 'history',
      prompt: CHAT_WORK_HISTORY_PROMPT,
      heading: CHAT_WORK_HEADING,
      answer: CHAT_WORK_HISTORY_ANSWER,
      status: CHAT_WORK_STATUS,
      actionLabel: 'Copy',
    });
    if (env.sendButton) {
      env.sendButton.onClick = () => {
        env.input.replaceChildren();
        env.input.setVisibleText('');
        appendChatWorkExchange(env, {
          turnKey: 'current',
          prompt: CHAT_WORK_PROMPT,
          heading: CHAT_WORK_HEADING,
          answer: CHAT_WORK_ANSWER,
          status: CHAT_WORK_STATUS,
          actionLabel: '複製',
          nestLegacyTurn: true,
        });
      };
    }
    const handler = await installEngine(env);
    dispatchAdapter(handler, bundledChatGptAdapter());

    send(handler, CHAT_WORK_PROMPT, 'chatgpt');
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(CHAT_WORK_SETTLE_MS);

    expect(chatgptAdapterSeed.responseSelectors.at(-1)).toBe(
      '[data-markdown-text-style="assistant-message"]:not([data-markdown-text-tone="tertiary"])',
    );
    expect(env.sendButton?.clickCount).toBe(1);
    expectChatWorkCaptured(env, CHAT_WORK_ANSWER);
  });

  it('finishes a ChatGPT Chat/Work turn only after the action row follows the answer', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'contenteditable' });
    mountProseMirrorComposer(env);
    appendChatWorkExchange(env, {
      turnKey: 'history',
      prompt: CHAT_WORK_HISTORY_PROMPT,
      answer: CHAT_WORK_HISTORY_ANSWER,
      actionLabel: 'Copy',
    });
    let stop: FakeElement | undefined;
    let currentTurn: FakeElement | undefined;
    if (env.sendButton) {
      env.sendButton.onClick = () => {
        env.input.replaceChildren();
        env.input.setVisibleText('');
        stop = new FakeElement(env.document, 'button');
        stop.setAttribute('data-testid', 'stop-button');
        env.document.body.appendChild(stop);
        currentTurn = appendChatWorkExchange(env, {
          turnKey: 'current',
          prompt: CHAT_WORK_PROMPT,
          heading: CHAT_WORK_HEADING,
          answer: CHAT_WORK_ANSWER,
          status: CHAT_WORK_STATUS,
          nestLegacyTurn: true,
        }).turn;
      };
    }
    const handler = await installEngine(env);
    dispatchAdapter(handler, bundledChatGptAdapter());

    send(handler, CHAT_WORK_PROMPT, 'chatgpt');
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS + 50);

    expect(env.sendButton?.clickCount).toBe(1);
    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'RESPONSE_CHUNK',
      provider: 'chatgpt',
      payload: CHAT_WORK_ANSWER,
    });
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(0);
    handler({ v: 1, action: 'CHECK_STATUS', provider: 'chatgpt' } as BridgeMessage);
    expect(env.emitted.at(-1)).toMatchObject({
      action: 'STATUS_REPORT',
      provider: 'chatgpt',
      payload: { thinking: true },
    });

    if (!stop || !currentTurn) throw new Error('Chat/Work turn did not mount');
    stop.hidden = true;
    // The stop control is gone, but the turn stays incomplete until an action row
    // follows the answer, so this gap must not emit RESPONSE_DONE.
    await vi.advanceTimersByTimeAsync(2_000);
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(0);

    const row = new FakeElement(env.document, 'div');
    row.setAttribute('class', 'turn-action-controls');
    const copy = new FakeElement(env.document, 'button');
    copy.setAttribute('aria-label', '複製');
    row.appendChild(copy);
    currentTurn.appendChild(row);
    await vi.advanceTimersByTimeAsync(
      1_000 + CHATGPT_TERMINAL_STABLE_MS + CHATGPT_TERMINAL_SAMPLE_INTERVAL_MS + 100,
    );

    expectChatWorkCaptured(env, CHAT_WORK_ANSWER);
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(CHATGPT_INITIAL_SEND_CONFIRMATION_DELAY_MS);
    expect(env.sendButton?.clickCount).toBe(1);
    expect(keyEventCount(env.input)).toBe(0);
  });

  it('does not let an earlier ChatGPT Chat/Work action row complete the final answer', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'contenteditable' });
    mountProseMirrorComposer(env);
    appendChatWorkExchange(env, {
      turnKey: 'history',
      prompt: CHAT_WORK_HISTORY_PROMPT,
      answer: CHAT_WORK_HISTORY_ANSWER,
      actionLabel: 'Copy',
    });
    if (env.sendButton) {
      env.sendButton.onClick = () => {
        env.input.replaceChildren();
        env.input.setVisibleText('');
        appendChatWorkExchange(env, {
          turnKey: 'current',
          prompt: CHAT_WORK_PROMPT,
          progress: CHAT_WORK_PROGRESS,
          actionLabel: '複製',
          actionBeforeAnswer: true,
          heading: CHAT_WORK_HEADING,
          answer: CHAT_WORK_ANSWER,
          status: CHAT_WORK_STATUS,
        });
      };
    }
    const handler = await installEngine(env);
    dispatchAdapter(handler, bundledChatGptAdapter());

    send(handler, CHAT_WORK_PROMPT, 'chatgpt');
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(CHAT_WORK_SETTLE_MS);

    expect(env.sendButton?.clickCount).toBe(1);
    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'RESPONSE_CHUNK',
      provider: 'chatgpt',
      payload: CHAT_WORK_ANSWER,
    });
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(0);
    expect(env.emitted.some((message) => message.payload === CHAT_WORK_PROGRESS)).toBe(false);
    expect(chatWorkPayloads(env).some((payload) => chatWorkPayloadIsForeign(payload))).toBe(false);
  });

  it.each(['after', 'inside'])('waits for an action %s the last body in a matching ChatGPT wrapper', async (position) => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'textarea' });
    const handler = await installEngine(env);
    dispatchAdapter(handler, bundledChatGptAdapter({
      inputSelectors: ['#editor'], sendButtonSelectors: ['button.send'], inputStrategy: 'default',
    }));
    send(handler, CHAT_WORK_PROMPT, 'chatgpt');
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    env.input.setVisibleText('');
    const { turn } = appendChatWorkExchange(env, { turnKey: 'current', prompt: CHAT_WORK_PROMPT });
    const wrapper = new ReplyElement(env.document, 'div');
    wrapper.setAttribute('data-testid', 'assistant-message');
    turn.appendChild(wrapper);
    const appendBody = (text: string) => {
      const body = new ReplyElement(env.document, 'div');
      body.setAttribute('data-markdown-text-style', 'assistant-message');
      if (text) body.appendChild(new ReplyElement(env.document, 'p', text));
      wrapper.appendChild(body);
      return body;
    };
    const appendAction = (parent: ReplyElement) => {
      const row = new ReplyElement(env.document, 'div');
      row.setAttribute('class', 'turn-action-controls');
      row.appendChild(new ReplyElement(env.document, 'button', 'Copy'));
      parent.appendChild(row);
    };
    appendBody(CHAT_WORK_PROGRESS);
    appendAction(wrapper);
    const answer = appendBody('Partial answer');
    await vi.advanceTimersByTimeAsync(CHAT_WORK_SETTLE_MS);
    expect(env.sendButton?.clickCount).toBe(1);
    expect(chatWorkPayloads(env)).toEqual([expect.stringContaining('Partial answer')]);
    expect(env.emitted.filter(m => m.action === 'RESPONSE_DONE')).toHaveLength(0);

    answer.appendChild(new ReplyElement(env.document, 'p', 'Continuation'));
    appendAction(position === 'inside' ? answer : wrapper);
    appendBody(''); // An empty trailing placeholder must not disqualify the final control.
    await vi.advanceTimersByTimeAsync(CHAT_WORK_SETTLE_MS);
    expect(env.emitted.filter(m => m.action === 'RESPONSE_DONE').map(m => m.payload))
      .toEqual([expect.stringContaining('Partial answer\n\nContinuation')]);
    expect(chatWorkPayloads(env).some(text => text.includes('Copy'))).toBe(false);
  });

  it('does not let a historical ChatGPT Chat/Work action row complete the new exchange', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'contenteditable' });
    mountProseMirrorComposer(env);
    appendChatWorkExchange(env, {
      turnKey: 'history',
      prompt: CHAT_WORK_HISTORY_PROMPT,
      heading: CHAT_WORK_HEADING,
      answer: CHAT_WORK_HISTORY_ANSWER,
      status: CHAT_WORK_STATUS,
      actionLabel: 'Copy',
    });
    if (env.sendButton) {
      env.sendButton.onClick = () => {
        env.input.replaceChildren();
        env.input.setVisibleText('');
        appendChatWorkExchange(env, {
          turnKey: 'current',
          prompt: CHAT_WORK_PROMPT,
          heading: CHAT_WORK_HEADING,
          answer: CHAT_WORK_ANSWER,
          status: CHAT_WORK_STATUS,
          nestLegacyTurn: true,
        });
      };
    }
    const handler = await installEngine(env);
    dispatchAdapter(handler, bundledChatGptAdapter());

    send(handler, CHAT_WORK_PROMPT, 'chatgpt');
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(CHAT_WORK_SETTLE_MS);

    expect(env.sendButton?.clickCount).toBe(1);
    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'RESPONSE_CHUNK',
      provider: 'chatgpt',
      payload: CHAT_WORK_ANSWER,
    });
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(0);
    expect(chatWorkPayloads(env).some((payload) => chatWorkPayloadIsForeign(payload))).toBe(false);
  });

  it('keeps a ChatGPT Chat/Work Pro thinking label active when the exchange contains the user bubble', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'contenteditable' });
    mountProseMirrorComposer(env);
    const prompt = 'keep the Chat/Work turn alive';
    if (env.sendButton) {
      env.sendButton.onClick = () => {
        env.input.replaceChildren();
        env.input.setVisibleText('');
        const exchange = appendChatWorkExchange(env, { turnKey: 'current', prompt });
        const label = new FakeElement(env.document, 'p', 'Pro thinking');
        exchange.turn.appendChild(label);
        const row = new FakeElement(env.document, 'div');
        row.setAttribute('class', 'turn-action-controls');
        const copy = new FakeElement(env.document, 'button');
        copy.setAttribute('aria-label', '複製');
        row.appendChild(copy);
        exchange.turn.appendChild(row);
      };
    }
    const handler = await installEngine(env);
    dispatchAdapter(handler, bundledChatGptAdapter());

    send(handler, prompt, 'chatgpt');
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);
    handler({ v: 1, action: 'CHECK_STATUS', provider: 'chatgpt' } as BridgeMessage);

    expect(env.sendButton?.clickCount).toBe(1);
    expect(env.emitted.at(-1)).toMatchObject({
      action: 'STATUS_REPORT',
      provider: 'chatgpt',
      payload: { login: 'logged_in', thinking: true },
    });
  });

  it('does not finish a ChatGPT Chat/Work answer from the user-message row alone', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'contenteditable' });
    mountProseMirrorComposer(env);
    appendChatWorkExchange(env, {
      turnKey: 'history',
      prompt: CHAT_WORK_HISTORY_PROMPT,
      answer: CHAT_WORK_HISTORY_ANSWER,
      actionLabel: 'Copy',
    });
    let currentTurn: FakeElement | undefined;
    if (env.sendButton) {
      env.sendButton.onClick = () => {
        env.input.replaceChildren();
        env.input.setVisibleText('');
        currentTurn = appendChatWorkExchange(env, {
          turnKey: 'current',
          prompt: CHAT_WORK_PROMPT,
          answer: CHAT_WORK_ANSWER,
        }).turn;
      };
    }
    const handler = await installEngine(env);
    dispatchAdapter(handler, bundledChatGptAdapter());

    send(handler, CHAT_WORK_PROMPT, 'chatgpt');
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS + 50);

    expect(env.sendButton?.clickCount).toBe(1);
    expect(env.emitted).toContainEqual({
      v: 1,
      action: 'RESPONSE_CHUNK',
      provider: 'chatgpt',
      payload: CHAT_WORK_ANSWER,
    });
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(0);

    // The user-message row is already in the exchange. Several seconds past the terminal
    // gate, with no assistant row and no stop button, must stay in flight.
    await vi.advanceTimersByTimeAsync(5_000);
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(0);
    handler({ v: 1, action: 'CHECK_STATUS', provider: 'chatgpt' } as BridgeMessage);
    expect(env.emitted.at(-1)).toMatchObject({
      action: 'STATUS_REPORT',
      provider: 'chatgpt',
      payload: { thinking: true },
    });

    if (!currentTurn) throw new Error('Chat/Work turn did not mount');
    const row = new FakeElement(env.document, 'div');
    row.setAttribute('class', 'turn-action-controls');
    const copy = new FakeElement(env.document, 'button');
    copy.setAttribute('aria-label', 'Copy');
    row.appendChild(copy);
    currentTurn.appendChild(row);
    await vi.advanceTimersByTimeAsync(
      1_000 + CHATGPT_TERMINAL_STABLE_MS + CHATGPT_TERMINAL_SAMPLE_INTERVAL_MS + 100,
    );

    expectChatWorkCaptured(env, CHAT_WORK_ANSWER);
    expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toHaveLength(1);
  });

  it('rejects a new ChatGPT send while a Chat/Work exchange still shows Pro thinking', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'contenteditable' });
    mountProseMirrorComposer(env);
    const exchange = appendChatWorkExchange(env, {
      turnKey: 'earlier',
      prompt: CHAT_WORK_HISTORY_PROMPT,
      answer: CHAT_WORK_PROGRESS,
    });
    exchange.turn.appendChild(new FakeElement(env.document, 'p', 'Pro thinking'));
    const handler = await installEngine(env);
    dispatchAdapter(handler, bundledChatGptAdapter());

    send(handler, 'a follow-up that must wait', 'chatgpt');
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);

    expect(errorDone(env)?.payload).toBe('[Error: chatgpt send rejected: provider is still generating]');
    expect(env.input.textContent).toBe('');
    expect(env.sendButton?.clickCount).toBe(0);
  });

  it('lets a new ChatGPT send through a finished Chat/Work exchange', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'contenteditable' });
    mountProseMirrorComposer(env);
    const exchange = appendChatWorkExchange(env, {
      turnKey: 'earlier',
      prompt: CHAT_WORK_HISTORY_PROMPT,
      answer: CHAT_WORK_PROGRESS,
      actionLabel: 'Copy',
    });
    exchange.turn.appendChild(new FakeElement(env.document, 'p', 'Pro thinking'));
    const handler = await installEngine(env);
    dispatchAdapter(handler, bundledChatGptAdapter());

    send(handler, 'the finished exchange can take the next prompt', 'chatgpt');
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(PRE_SEND_DELAY_MS);

    expect(errorDone(env)).toBeUndefined();
    expect(env.sendButton?.clickCount).toBe(1);
  });

  it('finishes a ChatGPT Chat/Work turn when the prompt text is Pro thinking', async () => {
    vi.useFakeTimers();
    const env = createEnv({ inputKind: 'contenteditable' });
    mountProseMirrorComposer(env);
    const prompt = 'Pro thinking';
    if (env.sendButton) {
      env.sendButton.onClick = () => {
        env.input.replaceChildren();
        env.input.setVisibleText('');
        appendChatWorkExchange(env, {
          turnKey: 'current',
          prompt,
          answer: CHAT_WORK_ANSWER,
          actionLabel: 'Copy',
        });
      };
    }
    const handler = await installEngine(env);
    dispatchAdapter(handler, bundledChatGptAdapter());

    send(handler, prompt, 'chatgpt');
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(CHAT_WORK_SETTLE_MS);

    expect(env.sendButton?.clickCount).toBe(1);
    expectChatWorkCaptured(env, CHAT_WORK_ANSWER);
    handler({ v: 1, action: 'CHECK_STATUS', provider: 'chatgpt' } as BridgeMessage);
    expect(env.emitted.at(-1)).toMatchObject({
      action: 'STATUS_REPORT',
      provider: 'chatgpt',
      payload: { thinking: false },
    });
  });
});

const CHAT_WORK_PROMPT = 'How are the glaciers changing?';
const CHAT_WORK_HISTORY_PROMPT = 'What did the last report say?';
const CHAT_WORK_ANSWER = 'The glaciers are retreating.';
const CHAT_WORK_HISTORY_ANSWER = 'An older glacier note.';
const CHAT_WORK_HEADING = 'ChatGPT said:';
const CHAT_WORK_STATUS = 'Searched 51 websites';
const CHAT_WORK_PROGRESS = 'I will investigate.';
const CHAT_WORK_SETTLE_MS =
  PRE_SEND_DELAY_MS +
  CHATGPT_INITIAL_SEND_CONFIRMATION_DELAY_MS +
  CHATGPT_TERMINAL_STABLE_MS +
  CHATGPT_TERMINAL_SAMPLE_INTERVAL_MS +
  1_000;

// Structural fixture only: new CDS reply body, surrounding status, and action controls.
// Provenance: infinitr0us/chat-md-exporter, tests/fixtures/claude-2026-10-sample.html
// at 3ee09d9d39600adf8c592637e91cdbd9ae32769d (synthetic; not a live login test).
function appendClaudeReply(env: FakeDomEnv, layout: 'cds' | 'legacy' | 'transcript' | 'reply', answer: string) {
  const turn = new FakeElement(env.document, 'div');
  turn.setAttribute('data-is-streaming', 'false');
  if (layout === 'transcript' || layout === 'reply') turn.setAttribute('data-testid', 'assistant-message');
  if (layout === 'cds') turn.setAttribute('data-cds', 'AssistantMessage');
  const status = new FakeElement(env.document, 'div', 'Searched the web');
  status.setAttribute('data-cds', 'TurnStatus');
  turn.appendChild(status);
  const text = new FakeElement(env.document, 'div', answer);
  if (layout === 'transcript') text.setAttribute('data-transcript-engine-root', '');
  else if (layout === 'cds' || layout === 'reply') text.setAttribute('data-perf-reply-text', '');
  else text.setAttribute('class', 'font-claude-response');
  turn.appendChild(text);
  const actions = new FakeElement(env.document, 'div', 'Copy Retry');
  actions.setAttribute('data-cds', 'MessageActions');
  turn.appendChild(actions);
  env.document.body.appendChild(turn);
  return { turn, text };
}

function bundledChatGptAdapter(overrides: Partial<TestAdapter> = {}): Partial<TestAdapter> {
  return {
    provider: 'chatgpt',
    adapterVersion: chatgptAdapterSeed.adapterVersion,
    inputSelectors: [...chatgptAdapterSeed.inputSelectors],
    sendButtonSelectors: [...chatgptAdapterSeed.sendButtonSelectors],
    responseSelectors: [...chatgptAdapterSeed.responseSelectors],
    loginDetectors: [...chatgptAdapterSeed.loginDetectors],
    loggedOutDetectors: [...chatgptAdapterSeed.loggedOutDetectors],
    thinkingDetectors: [...chatgptAdapterSeed.thinkingDetectors],
    stopButtonSelectors: [...chatgptAdapterSeed.stopButtonSelectors],
    inputStrategy: 'prosemirror-paste',
    sendStrategy: 'click',
    timing: {
      doneDelayMs: 100,
      chunkDebounceMs: 0,
      statusIntervalMs: 1_000_000,
      backupPollMs: 10,
    },
    ...overrides,
  };
}

function bundledGrokAdapter(): Partial<TestAdapter> {
  return {
    provider: 'grok',
    adapterVersion: grokAdapterSeed.adapterVersion,
    inputSelectors: [...grokAdapterSeed.inputSelectors],
    sendButtonSelectors: [...grokAdapterSeed.sendButtonSelectors],
    responseSelectors: [...grokAdapterSeed.responseSelectors],
    loginDetectors: [...grokAdapterSeed.loginDetectors],
    loggedOutDetectors: [...grokAdapterSeed.loggedOutDetectors],
    thinkingDetectors: [...grokAdapterSeed.thinkingDetectors],
    stopButtonSelectors: [...grokAdapterSeed.stopButtonSelectors],
    inputStrategy: 'prosemirror-paste',
    sendStrategy: 'click',
    timing: grokAdapterSeed.timing,
  };
}

function expectGrokLogin(env: FakeDomEnv, login: 'logged_in' | 'logged_out'): void {
  expect(env.emitted.at(-1)).toEqual({
    v: 1,
    action: 'STATUS_REPORT',
    provider: 'grok',
    payload: { dom: 'ready', login, thinking: false, bootId: 'boot1' },
  });
}

function mountAnonymousGrokHome(
  env: FakeDomEnv,
  labels: { ask: string; signIn: string; signUp: string },
): void {
  const form = new FakeElement(env.document, 'form');
  form.setAttribute('data-composer', '');
  env.input.setAttribute('aria-label', labels.ask);
  env.input.setAttribute('class', 'prose');
  form.appendChild(env.input);
  const measuring = new FakeTextAreaElement(env.document, 'textarea');
  measuring.setAttribute('aria-hidden', 'true');
  measuring.setAttribute('aria-label', labels.ask);
  env.document.body.appendChild(measuring);
  if (env.sendButton) {
    env.sendButton.setAttribute('type', 'submit');
    env.sendButton.setAttribute('data-testid', 'chat-submit');
    env.sendButton.disabled = true;
    form.appendChild(env.sendButton);
  }
  env.document.body.appendChild(form);
  for (const [href, text] of [
    ['/sign-in?return_to=%2F', labels.signIn],
    ['/sign-up?return_to=%2F', labels.signUp],
  ] as const) {
    const link = new FakeElement(env.document, 'a', text);
    link.setAttribute('href', href);
    link.setAttribute('data-slot', 'button');
    env.document.body.appendChild(link);
  }
}

function mountSignedInGrok(env: FakeDomEnv): void {
  const chatInput = new FakeElement(env.document, 'div');
  chatInput.setAttribute('data-testid', 'chat-input');
  env.input.setAttribute('class', 'ProseMirror');
  env.input.setAttribute('contenteditable', 'true');
  chatInput.appendChild(env.input);
  env.document.body.appendChild(chatInput);
  if (env.sendButton) {
    env.sendButton.setAttribute('type', 'submit');
    env.sendButton.setAttribute('data-testid', 'chat-submit');
  }
}

function mountProseMirrorComposer(env: FakeDomEnv): void {
  env.input.setAttribute('class', 'ProseMirror');
  env.input.setAttribute('contenteditable', 'true');
  const form = new FakeElement(env.document, 'form');
  form.setAttribute('data-chatgpt-composer', '');
  form.appendChild(env.input);
  if (env.sendButton) {
    env.sendButton.setAttribute('data-testid', 'send-button');
    form.appendChild(env.sendButton);
  }
  env.document.body.appendChild(form);
}

function appendChatWorkExchange(
  env: FakeDomEnv,
  options: {
    turnKey: string;
    prompt: string;
    answer?: string;
    status?: string;
    heading?: string;
    actionLabel?: string;
    actionBeforeAnswer?: boolean;
    progress?: string;
    nestLegacyTurn?: boolean;
    userActions?: boolean;
  },
): { turn: FakeElement; bubble: FakeElement; answer: FakeElement | null } {
  const turn = new FakeElement(env.document, 'div');
  turn.setAttribute('data-turn-key', options.turnKey);
  const exchange = new FakeElement(env.document, 'div');
  exchange.setAttribute('data-content-search-turn-key', options.turnKey);
  const userOuter = new FakeElement(env.document, 'div');
  userOuter.setAttribute('data-chatgpt-search-unit-key', `${options.turnKey}:0:user`);
  const userInner = new FakeElement(env.document, 'div');
  userInner.setAttribute('data-content-search-unit-key', `${options.turnKey}:0:user`);
  const bubble = new FakeElement(env.document, 'div', options.prompt);
  bubble.setAttribute('data-user-message-bubble', 'true');
  userInner.appendChild(bubble);
  if (options.userActions !== false) userInner.appendChild(userMessageActionRow(env));
  userOuter.appendChild(userInner);
  exchange.appendChild(userOuter);

  const assistant = new FakeElement(env.document, 'div');
  assistant.setAttribute('data-content-search-unit-key', `${options.turnKey}:2:assistant`);
  assistant.setAttribute('data-chatgpt-search-unit-key', `${options.turnKey}:2:assistant`);
  assistant.setAttribute('data-chatgpt-search-message-ids', `${options.turnKey}:assistant`);
  if (options.nestLegacyTurn) assistant.setAttribute('data-testid', 'conversation-turn-55');
  if (options.heading) {
    const heading = new FakeElement(env.document, 'h4', options.heading);
    heading.setAttribute('data-conversation-role', 'assistant');
    assistant.appendChild(heading);
  }
  if (options.progress) {
    const progress = new FakeElement(env.document, 'div', options.progress);
    progress.setAttribute('data-markdown-text-style', 'assistant-message');
    assistant.appendChild(progress);
  }
  const actionRow = () => {
    const row = new FakeElement(env.document, 'div');
    row.setAttribute('class', 'turn-action-controls');
    const button = new FakeElement(env.document, 'button');
    if (options.actionLabel) button.setAttribute('aria-label', options.actionLabel);
    row.appendChild(button);
    return row;
  };
  if (options.actionLabel && options.actionBeforeAnswer) assistant.appendChild(actionRow());
  let answer: FakeElement | null = null;
  if (options.answer) {
    answer = new FakeElement(env.document, 'div', options.answer);
    answer.setAttribute('data-markdown-text-style', 'assistant-message');
    assistant.appendChild(answer);
  }
  if (options.status) {
    const status = new FakeElement(env.document, 'div', options.status);
    status.setAttribute('data-markdown-text-style', 'assistant-message');
    status.setAttribute('data-markdown-text-tone', 'tertiary');
    assistant.appendChild(status);
  }
  exchange.appendChild(assistant);
  if (options.actionLabel && !options.actionBeforeAnswer) exchange.appendChild(actionRow());
  turn.appendChild(exchange);
  env.document.body.appendChild(turn);
  return { turn, bubble, answer };
}

function userMessageActionRow(env: FakeDomEnv): FakeElement {
  const wrapper = new FakeElement(env.document, 'div');
  wrapper.setAttribute('class', 'opacity-0');
  const row = new FakeElement(env.document, 'div');
  row.setAttribute('class', 'turn-action-controls');
  for (const label of ['Copy message', 'Share prompt', 'Edit message']) {
    const button = new FakeElement(env.document, 'button');
    button.setAttribute('aria-label', label);
    row.appendChild(button);
  }
  wrapper.appendChild(row);
  return wrapper;
}

function chatWorkPayloads(env: FakeDomEnv): string[] {
  return env.emitted
    .filter((message) => message.action === 'RESPONSE_CHUNK' || message.action === 'RESPONSE_DONE')
    .map((message) => String(message.payload ?? ''));
}

function chatWorkPayloadIsForeign(payload: string): boolean {
  return [CHAT_WORK_HEADING, CHAT_WORK_STATUS, CHAT_WORK_HISTORY_ANSWER, CHAT_WORK_HISTORY_PROMPT, CHAT_WORK_PROMPT, CHAT_WORK_PROGRESS].some(
    (foreign) => payload.includes(foreign),
  );
}

function expectChatWorkCaptured(env: FakeDomEnv, answer: string): void {
  const payloads = chatWorkPayloads(env);
  expect(payloads.length).toBeGreaterThan(0);
  expect(payloads.every((payload) => payload === answer)).toBe(true);
  expect(env.emitted.filter((message) => message.action === 'RESPONSE_DONE')).toEqual([
    { v: 1, action: 'RESPONSE_DONE', provider: 'chatgpt', payload: answer },
  ]);
}

function createEnv(options: { inputKind: 'textarea' | 'input' | 'contenteditable'; sendButton?: FakeElement | null }): FakeDomEnv {
  const document = new FakeDocument();
  const input =
    options.inputKind === 'textarea'
      ? new FakeTextAreaElement(document, 'textarea')
      : options.inputKind === 'input'
        ? new FakeInputElement(document, 'input')
      : new FakeElement(document, 'div');
  const env: FakeDomEnv = {
    document,
    emitted: [],
    titleEmits: [],
    handlers: [],
    input,
    sendButton: options.sendButton === undefined ? new FakeElement(document, 'button') : options.sendButton,
    responses: [],
    userMessages: [],
    detectorElements: new Map(),
    thinking: false,
    cloudflareChallenge: false,
  };
  document.env = env;
  return env;
}

async function installEngine(env: FakeDomEnv): Promise<(message: BridgeMessage) => void> {
  vi.resetModules();
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  installEngineGlobals(env);
  await import('../../injected/engine');
  const handler = env.handlers[0];
  if (!handler) throw new Error('engine did not register a dispatch handler');
  return handler;
}

function dispatchAdapter(handler: (message: BridgeMessage) => void, overrides: Partial<TestAdapter> = {}) {
  const adapter: TestAdapter = {
    provider: 'grok',
    // v1.8.7 shipped v7 of Grok and ChatGPT, the first live-control fixtures.
    adapterVersion: !overrides.provider || overrides.provider === 'grok' || overrides.provider === 'chatgpt' ? 7 : 1,
    inputSelectors: ['#editor'],
    sendButtonSelectors: ['button.send'],
    responseSelectors: ['.response'],
    loginDetectors: ['#editor'],
    inputStrategy: 'default',
    sendStrategy: 'click',
    timing: {
      doneDelayMs: 1_000_000,
      chunkDebounceMs: 1_000_000,
      statusIntervalMs: 1_000_000,
      backupPollMs: 1_000_000,
    },
    ...overrides,
  };
  handler({ v: 1, action: 'ADAPTER_UPDATE', payload: adapter } as BridgeMessage);
}

function send(handler: (message: BridgeMessage) => void, text: string, provider: AIProvider = 'grok') {
  handler({ v: 1, action: 'SEND_MESSAGE', provider, payload: { text } });
}

function fill(handler: (message: BridgeMessage) => void, text: string) {
  handler({ v: 1, action: 'FILL_DRAFT', provider: 'grok', payload: { text } });
}

function errorDone(env: FakeDomEnv): BridgeMessage | undefined {
  return env.emitted.find((message) => message.action === 'RESPONSE_DONE' && String(message.payload).startsWith('[Error:'));
}

function keyEventCount(el: FakeElement): number {
  return el.events.filter((eventType) => eventType.startsWith('key')).length;
}

async function flushMicrotasks() {
  await Promise.resolve();
  await Promise.resolve();
}

function engineActivitySnapshot(env: FakeDomEnv): string {
  return JSON.stringify({
    emitted: env.emitted,
    titleEmits: env.titleEmits,
    text: env.input.textContent,
    clicks: env.sendButton?.clickCount ?? 0,
    keys: keyEventCount(env.input),
  });
}

// The pre-strategy title turn moves challenge and release work by one microtask.
// Wait until observable engine state stays quiet long enough for the trailing
// releaseSendOperation bookkeeping, which changes no message.
async function drainUntilSettled(env: FakeDomEnv) {
  let snapshot = engineActivitySnapshot(env);
  let stablePasses = 0;
  for (let step = 0; step < 40 && stablePasses < 3; step += 1) {
    await flushMicrotasks();
    const next = engineActivitySnapshot(env);
    if (next === snapshot) stablePasses += 1;
    else {
      stablePasses = 0;
      snapshot = next;
    }
  }
  if (stablePasses < 3) throw new Error('engine did not settle');
}

function fillStartTitleEmit(fillChars: number) {
  return {
    action: 'STATUS_REPORT',
    payload: { fill: 'start', fillChars, bootId: 'boot1' },
    options: { immediate: true },
  };
}

function recordTitleEmitsOnMicrotask() {
  const bridge = macBridge();
  const record = bridge.emitTitle.bind(bridge);
  bridge.emitTitle = (action, payload, options) => {
    void Promise.resolve().then(() => {
      record(action, payload, options);
    });
  };
}

function captureTitleEmitsOnTextareaWrite(env: FakeDomEnv): {
  textAtWrite: string | undefined;
  titleEmitsAtWrite: FakeDomEnv['titleEmits'] | undefined;
  restore: () => void;
} {
  const descriptor = Object.getOwnPropertyDescriptor(FakeTextAreaElement.prototype, 'value');
  if (!descriptor?.set || !descriptor.get) throw new Error('textarea value accessor missing');
  const originalSet = descriptor.set;
  const originalGet = descriptor.get;
  const observed = {
    textAtWrite: undefined as string | undefined,
    titleEmitsAtWrite: undefined as FakeDomEnv['titleEmits'] | undefined,
    restore() {
      Object.defineProperty(FakeTextAreaElement.prototype, 'value', descriptor);
    },
  };
  Object.defineProperty(FakeTextAreaElement.prototype, 'value', {
    configurable: true,
    enumerable: descriptor.enumerable,
    get: originalGet,
    set(this: FakeTextAreaElement, next: string) {
      if (observed.titleEmitsAtWrite === undefined) {
        observed.textAtWrite = originalGet.call(this);
        observed.titleEmitsAtWrite = env.titleEmits.slice();
      }
      originalSet.call(this, next);
    },
  });
  return observed;
}

function fillPhase(payload: unknown): string | undefined {
  if (!payload || typeof payload !== 'object' || !('fill' in payload)) return undefined;
  const fill = (payload as { fill?: unknown }).fill;
  return typeof fill === 'string' ? fill : undefined;
}

function macBridge(): {
  emitTitle: (action: string, payload?: unknown, options?: { immediate?: boolean }) => void;
} {
  return (window as unknown as {
    __MAC_BRIDGE__: {
      emitTitle: (action: string, payload?: unknown, options?: { immediate?: boolean }) => void;
    };
  }).__MAC_BRIDGE__;
}

function splitSelectorList(selector: string, separator: ',' | ' '): string[] {
  const parts: string[] = [];
  let current = '';
  let bracket = 0;
  let paren = 0;
  let quote = '';
  for (let index = 0; index < selector.length; index += 1) {
    const character = selector[index];
    if (quote) {
      current += character;
      if (character === quote) quote = '';
      continue;
    }
    if (character === '"' || character === '\'') {
      quote = character;
      current += character;
      continue;
    }
    if (character === '[') bracket += 1;
    else if (character === ']' && bracket > 0) bracket -= 1;
    else if (character === '(') paren += 1;
    else if (character === ')' && paren > 0) paren -= 1;
    if (bracket === 0 && paren === 0 && character === separator) {
      if (current.trim()) parts.push(current.trim());
      current = '';
      continue;
    }
    current += character;
  }
  if (bracket || paren || quote) throw new DOMException('Unclosed selector', 'SyntaxError');
  if (current.trim()) parts.push(current.trim());
  return parts;
}

// Backup polls repeat the same selector strings. Parse each one once, into comma parts
// and descendant compounds, so matching an element does not split or re-run these regexes.
const COMPOUND_TAG = /^([a-zA-Z][\w-]*)/;
const COMPOUND_CLASS = /^\.(-?[_a-zA-Z]+[_a-zA-Z0-9-]*)/;
const COMPOUND_ATTRIBUTE = /^\[([\w-]+)(?:([~|^$*]?=)(["'])([\s\S]*?)\3)?\]/;

interface ParsedAttribute {
  name: string;
  operator: string | null;
  expected: string;
}

interface ParsedCompound {
  valid: boolean;
  tag: string | null;
  classes: readonly string[];
  attributes: readonly ParsedAttribute[];
  nots: readonly ParsedCompound[];
}

interface ParsedSelector {
  commaParts: readonly string[];
  chains: readonly (readonly ParsedCompound[])[];
  inertPart: boolean;
}

const INVALID_COMPOUND: ParsedCompound = {
  valid: false,
  tag: null,
  classes: [],
  attributes: [],
  nots: [],
};

const parsedSelectorCache = new Map<string, ParsedSelector>();

function classTokensOf(value: string): string[] {
  return value.split(/\s+/).filter((token) => token.length > 0);
}

function parseCompound(source: string): ParsedCompound {
  let rest = source;
  let tag: string | null = null;
  const classes: string[] = [];
  const attributes: ParsedAttribute[] = [];
  const nots: ParsedCompound[] = [];
  const tagMatch = COMPOUND_TAG.exec(rest);
  if (tagMatch) {
    tag = tagMatch[1].toLowerCase();
    rest = rest.slice(tagMatch[1].length);
  }
  while (rest.length > 0) {
    if (rest.startsWith('.')) {
      const className = COMPOUND_CLASS.exec(rest);
      if (!className) return INVALID_COMPOUND;
      classes.push(className[1]);
      rest = rest.slice(className[0].length);
      continue;
    }
    if (rest.startsWith('[')) {
      const attribute = COMPOUND_ATTRIBUTE.exec(rest);
      if (!attribute) return INVALID_COMPOUND;
      const operator = attribute[2] ?? null;
      attributes.push({
        name: attribute[1],
        operator,
        expected: operator ? (attribute[4] ?? '') : '',
      });
      rest = rest.slice(attribute[0].length);
      continue;
    }
    if (rest.startsWith(':not(')) {
      const end = rest.indexOf(')');
      if (end < 0) return INVALID_COMPOUND;
      nots.push(parseCompound(rest.slice(5, end)));
      rest = rest.slice(end + 1);
      continue;
    }
    return INVALID_COMPOUND;
  }
  return { valid: true, tag, classes, attributes, nots };
}

function parseSelector(selector: string): ParsedSelector {
  if (selector.includes(':invalid-pseudo-name')) throw new DOMException('Unknown pseudo-class', 'SyntaxError');
  const cached = parsedSelectorCache.get(selector);
  if (cached) return cached;
  const commaParts = splitSelectorList(selector, ',');
  const parsed: ParsedSelector = {
    commaParts,
    chains: commaParts.map((part) => splitSelectorList(part, ' ').map(parseCompound)),
    inertPart: commaParts.some((part) => part === '[inert]'),
  };
  parsedSelectorCache.set(selector, parsed);
  return parsed;
}

class FakeElement {
  textContent: string;
  hidden = false;
  disabled = false;
  inert = false;
  isConnected = true;
  dispatchReturn = true;
  clickThrows = false;
  clickCount = 0;
  focusTarget?: FakeElement;
  onClick?: () => void;
  onDispatch?: (event: Event) => void;
  readonly events: string[] = [];
  readonly dispatchThrowTypes = new Set<string>();
  readonly children: FakeElement[] = [];
  private parent: FakeElement | null = null;
  get parentElement() { return this.parent; }
  get nodeName() { return this.tagName.toUpperCase(); }
  private readonly attrs = new Map<string, string>();
  private readonly documentOrder: number;
  private readonly tagLower: string;
  private classTokens: readonly string[] = [];

  constructor(
    private readonly fakeDocument: FakeDocument,
    readonly tagName: string,
    text = '',
  ) {
    this.textContent = text;
    this.tagLower = tagName.toLowerCase();
    this.documentOrder = fakeDocument.allocateDocumentOrder();
    fakeDocument.track(this);
  }

  compareDocumentPosition(other: FakeElement): number {
    if (other.fakeDocument !== this.fakeDocument || this.isConnected === false || other.isConnected === false) {
      return 0x01;
    }
    // Parent and child share a tree, so order follows the tree. Unparented fixtures still use
    // allocation order, which is how the older tests place an anchor before its reply.
    if (this.sharesTree(other)) return this.treePosition(other);
    if (this.documentOrder < other.documentOrder) return 0x04;
    if (this.documentOrder > other.documentOrder) return 0x02;
    return 0;
  }

  private sharesTree(other: FakeElement): boolean {
    return this.rootElement() === other.rootElement() && (this.parent !== null || other.parent !== null);
  }

  private rootElement(): FakeElement {
    let current = this.parent;
    if (!current) return this;
    while (current.parent) current = current.parent;
    return current;
  }

  private treePosition(other: FakeElement): number {
    if (this === other) return 0;
    if (this.contains(other)) return 0x04 | 0x10;
    if (other.contains(this)) return 0x02 | 0x08;
    const thisChain = this.ancestorChain();
    const otherChain = other.ancestorChain();
    let index = 0;
    while (thisChain[index] && thisChain[index] === otherChain[index]) index += 1;
    const thisNode = thisChain[index];
    const otherNode = otherChain[index];
    const parent = thisNode?.parent;
    if (!thisNode || !otherNode || !parent) {
      if (this.documentOrder < other.documentOrder) return 0x04;
      if (this.documentOrder > other.documentOrder) return 0x02;
      return 0;
    }
    const thisIndex = parent.children.indexOf(thisNode);
    const otherIndex = parent.children.indexOf(otherNode);
    if (thisIndex < otherIndex) return 0x04;
    if (thisIndex > otherIndex) return 0x02;
    return 0;
  }

  private ancestorChain(): FakeElement[] {
    const chain: FakeElement[] = [this];
    let current = this.parent;
    while (current) {
      chain.push(current);
      current = current.parent;
    }
    return chain.reverse();
  }

  contains(candidate: FakeElement | null): boolean {
    let current = candidate;
    while (current) {
      if (current === this) return true;
      current = current.parent;
    }
    return false;
  }

  closest(selector: string): FakeElement | null {
    // The same matcher as querySelector: comma lists, compounds, and descendants.
    // [inert] still matches the inert property, which the attribute matcher does not see.
    return this.closestParsed(parseSelector(selector));
  }

  private closestParsed(parsed: ParsedSelector): FakeElement | null {
    if (this.matchesParsed(parsed) || (parsed.inertPart && this.matchesInert())) return this;
    return this.parent?.closestParsed(parsed) ?? null;
  }

  focus() {
    this.fakeDocument.activeElement = (this.focusTarget ?? this) as unknown as Element;
  }

  click() {
    this.clickCount += 1;
    if (this.clickThrows) throw new Error('click failed');
    this.onClick?.();
  }

  dispatchEvent(event: Event): boolean {
    this.events.push(event.type);
    if (this.dispatchThrowTypes.has(event.type)) throw new Error('dispatch failed');
    this.onDispatch?.(event);
    return this.dispatchReturn;
  }

  appendChild(child: FakeElement | FakeFragment): FakeElement | FakeFragment {
    if (child instanceof FakeFragment) {
      for (const fragmentChild of child.children) {
        this.appendChild(fragmentChild);
      }
      return child;
    }
    child.parent = this;
    this.children.push(child);
    this.recomputeText();
    return child;
  }

  insertBefore(child: FakeElement, reference: FakeElement | null): FakeElement {
    if (child.parent) child.remove();
    child.parent = this;
    const index = reference ? this.children.indexOf(reference) : -1;
    if (index >= 0) this.children.splice(index, 0, child);
    else this.children.push(child);
    this.recomputeText();
    return child;
  }

  replaceChildren() {
    for (const child of this.children) {
      child.parent = null;
    }
    this.children.splice(0);
    this.textContent = '';
  }

  querySelectorAll(selector: string): FakeElement[] {
    if (selector === 'p') return this.children.filter((child) => child.tagName === 'p');
    const parsed = parseSelector(selector);
    const matches: FakeElement[] = [];
    const walk = (node: FakeElement) => {
      for (const child of node.children) {
        if (child.matchesParsed(parsed)) matches.push(child);
        walk(child);
      }
    };
    walk(this);
    return matches;
  }

  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  matchesSelector(selector: string): boolean {
    return this.matchesParsed(parseSelector(selector));
  }

  matchesParsed(parsed: ParsedSelector): boolean {
    for (const chain of parsed.chains) {
      if (this.matchesChain(chain)) return true;
    }
    return false;
  }

  private matchesChain(compounds: readonly ParsedCompound[]): boolean {
    const last = compounds.length - 1;
    if (last < 0 || !this.matchesCompound(compounds[last])) return false;
    let ancestor = this.parent;
    for (let index = last - 1; index >= 0; index -= 1) {
      const compound = compounds[index];
      while (ancestor && !ancestor.matchesCompound(compound)) ancestor = ancestor.parent;
      if (!ancestor) return false;
      ancestor = ancestor.parent;
    }
    return true;
  }

  private matchesCompound(compound: ParsedCompound): boolean {
    if (!compound.valid) return false;
    if (compound.tag !== null && this.tagLower !== compound.tag) return false;
    for (const name of compound.classes) {
      if (!this.classTokens.includes(name)) return false;
    }
    for (const attribute of compound.attributes) {
      if (!this.attributeMatches(attribute)) return false;
    }
    for (const inner of compound.nots) {
      if (this.matchesCompound(inner)) return false;
    }
    return true;
  }

  private attributeMatches(attribute: ParsedAttribute): boolean {
    if (attribute.operator === null) return this.hasAttribute(attribute.name);
    const actual = this.getAttribute(attribute.name);
    if (actual === null) return false;
    switch (attribute.operator) {
      case '=':
        return actual === attribute.expected;
      case '^=':
        return actual.startsWith(attribute.expected);
      case '$=':
        return actual.endsWith(attribute.expected);
      case '*=':
        return actual.includes(attribute.expected);
      default:
        return false;
    }
  }

  remove() {
    if (!this.parent) return;
    const index = this.parent.children.indexOf(this);
    if (index >= 0) this.parent.children.splice(index, 1);
    this.parent.recomputeText();
    this.parent = null;
  }

  setAttribute(name: string, value: string) {
    this.attrs.set(name, value);
    if (name === 'class') this.classTokens = classTokensOf(value);
  }

  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }

  hasAttribute(name: string): boolean {
    return this.attrs.has(name);
  }

  setVisibleText(text: string) {
    this.textContent = text;
  }

  private matchesInert(): boolean {
    return this.inert || this.hasAttribute('inert');
  }

  private recomputeText() {
    this.textContent = this.children.map((child) => child.textContent).join('');
  }
}

class FakeTextAreaElement extends FakeElement {
  readOnly = false;
  private currentValue = '';

  get value(): string {
    return this.currentValue;
  }

  set value(next: string) {
    this.currentValue = next;
    this.textContent = next;
  }

  override setVisibleText(text: string) {
    this.value = text;
  }
}

class FakeInputElement extends FakeElement {
  readOnly = false;
  private currentValue = '';

  get value(): string {
    return this.currentValue;
  }

  set value(next: string) {
    this.currentValue = next;
    this.textContent = next;
  }

  override setVisibleText(text: string) {
    this.value = text;
  }
}

class FakeImageElement extends FakeElement {
  readonly complete: boolean;
  readonly naturalWidth: number;

  constructor(
    fakeDocument: FakeDocument,
    readonly alt: string,
    state: { complete?: boolean; naturalWidth?: number } = {},
  ) {
    super(fakeDocument, 'img');
    this.complete = state.complete ?? true;
    this.naturalWidth = state.naturalWidth ?? 100;
  }
}

// Expose the DOM traversal used by the serializer, including text nodes.
class ReplyElement extends FakeElement {
  readonly nodeType = 1;

  get childNodes() {
    return this.children.length ? this.children : [{ nodeType: 3, textContent: this.textContent }];
  }

  matches(selector: string) {
    return this.matchesSelector(selector);
  }
}

class FakeFragment {
  readonly children: FakeElement[] = [];

  appendChild(child: FakeElement): FakeElement {
    this.children.push(child);
    return child;
  }
}

class FakeDocument {
  env?: FakeDomEnv;
  activeElement: Element | null = null;
  private nextDocumentOrder = 0;
  private readonly allElements: FakeElement[] = [];
  readonly body = new FakeElement(this, 'body');

  track(element: FakeElement) {
    this.allElements.push(element);
  }
  execCommandResult = false;
  execCommandMutates = false;
  onExecCommand?: (command: string, value?: string) => void;

  allocateDocumentOrder(): number {
    this.nextDocumentOrder += 1;
    return this.nextDocumentOrder;
  }

  querySelector(selector: string): Element | null {
    if (selector.includes('#challenge-running') && this.requireEnv().cloudflareChallenge) {
      return this.body as unknown as Element;
    }
    if (selector === '#editor') return this.requireEnv().input as unknown as Element;
    if (selector === 'button.send') return this.requireEnv().sendButton as unknown as Element | null;
    if (selector === '.thinking' && this.requireEnv().thinking) return this.body as unknown as Element;
    const detector = this.requireEnv().detectorElements.get(selector)?.[0];
    if (detector) return detector as unknown as Element;
    for (const part of parseSelector(selector).commaParts) {
      const registered = this.requireEnv().detectorElements.get(part)?.[0];
      if (registered) return registered as unknown as Element;
    }
    return (
      (this.querySelectorAll(selector)[0] as Element | undefined) ?? null
    );
  }

  querySelectorAll(selector: string): Element[] {
    const parsed = parseSelector(selector);
    const selectors = parsed.commaParts;
    if (selectors.includes('.response')) return this.requireEnv().responses as unknown as Element[];
    const env = this.requireEnv();
    if (selectors.includes(CHATGPT_USER_MESSAGE_TESTID_SELECTOR)) {
      const currentUserMessages = selectors.flatMap((part) => env.detectorElements.get(part) ?? []);
      if (currentUserMessages.length > 0) return [...new Set(currentUserMessages)] as unknown as Element[];
    }
    if (selectors.includes('[data-message-author-role="user"]') && env.userMessages.length > 0) {
      return env.userMessages as unknown as Element[];
    }
    if (selectors.includes('#editor')) return [env.input as unknown as Element];
    if (selectors.includes('button.send') && env.sendButton) {
      return [env.sendButton as unknown as Element];
    }
    // An explicit registration owns that exact selector, including an empty list.
    // CSS fallback would resurrect a composer the test just unregistered.
    if (env.detectorElements.has(selector)) {
      return [...(env.detectorElements.get(selector) ?? [])] as unknown as Element[];
    }
    const registered = selectors.flatMap((part) => env.detectorElements.get(part) ?? []);
    if (registered.length > 0) return [...new Set(registered)] as unknown as Element[];
    const matched: FakeElement[] = [];
    for (const element of this.allElements) {
      if (element.isConnected !== false && element.matchesParsed(parsed)) matched.push(element);
    }
    return matched as unknown as Element[];
  }

  createRange() {
    return {
      selectNodeContents(_el: Element) {
        // no-op for fake selection
      },
    };
  }

  createTreeWalker(_root: FakeElement, _whatToShow: number) {
    return {
      nextNode() {
        return null;
      },
    };
  }

  createElement(tagName: string): FakeElement {
    return new FakeElement(this, tagName);
  }

  createDocumentFragment(): FakeFragment {
    return new FakeFragment();
  }

  execCommand(command: string, _showUi?: boolean, value?: string): boolean {
    this.onExecCommand?.(command, value);
    if (this.execCommandMutates && command === 'insertText' && this.activeElement instanceof FakeElement) {
      this.activeElement.setVisibleText(value ?? '');
    }
    return this.execCommandResult;
  }

  addEventListener(_type: string, _listener: EventListener, _options?: AddEventListenerOptions) {
    // no-op
  }

  removeEventListener(_type: string, _listener: EventListener) {
    // no-op
  }

  private requireEnv(): FakeDomEnv {
    if (!this.env) throw new Error('fake document env not attached');
    return this.env;
  }
}

function installEngineGlobals(env: FakeDomEnv) {
  const fakeWindow: {
    self?: unknown;
    top?: unknown;
    __MAC_BRIDGE__: {
      bootId: string;
      emit: (message: unknown) => void;
      emitTitle: (action: string, payload?: unknown, options?: { immediate?: boolean }) => void;
      onDispatch: (handler: (message: BridgeMessage) => void) => void;
    };
    setInterval: typeof setInterval;
    clearInterval: typeof clearInterval;
    setTimeout: typeof setTimeout;
    clearTimeout: typeof clearTimeout;
    getSelection: () => { removeAllRanges: () => void; addRange: (_range: unknown) => void };
    HTMLTextAreaElement: typeof FakeTextAreaElement;
    HTMLInputElement: typeof FakeInputElement;
  } = {
    __MAC_BRIDGE__: {
      bootId: 'boot1',
      emit: (message: unknown) => env.emitted.push(message as BridgeMessage),
      emitTitle: (action: string, payload?: unknown, options?: { immediate?: boolean }) => {
        env.titleEmits.push({ action, payload, options });
      },
      onDispatch: (handler: (message: BridgeMessage) => void) => env.handlers.push(handler),
    },
    setInterval: globalThis.setInterval.bind(globalThis),
    clearInterval: globalThis.clearInterval.bind(globalThis),
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    getSelection: () => ({
      removeAllRanges() {
        // no-op
      },
      addRange(_range: unknown) {
        // no-op
      },
    }),
    HTMLTextAreaElement: FakeTextAreaElement,
    HTMLInputElement: FakeInputElement,
  };
  fakeWindow.self = fakeWindow;
  fakeWindow.top = fakeWindow;

  vi.stubGlobal('window', fakeWindow);
  vi.stubGlobal('document', env.document);
  vi.stubGlobal('location', { href: 'https://grok.com', hostname: 'grok.com', pathname: '/' });
  vi.stubGlobal('HTMLTextAreaElement', FakeTextAreaElement);
  vi.stubGlobal('HTMLInputElement', FakeInputElement);
  vi.stubGlobal('HTMLImageElement', FakeImageElement);
  vi.stubGlobal('Event', FakeEvent);
  vi.stubGlobal('KeyboardEvent', FakeKeyboardEvent);
  vi.stubGlobal('InputEvent', FakeInputEvent);
  vi.stubGlobal('ClipboardEvent', FakeClipboardEvent);
  vi.stubGlobal('DataTransfer', FakeDataTransfer);
  vi.stubGlobal('MutationObserver', FakeMutationObserver);
}

class FakeEvent {
  readonly type: string;
  readonly bubbles?: boolean;
  readonly cancelable?: boolean;

  constructor(type: string, init?: EventInit) {
    this.type = type;
    this.bubbles = init?.bubbles;
    this.cancelable = init?.cancelable;
  }
}

class FakeKeyboardEvent extends FakeEvent {
  readonly key?: string;
  readonly code?: string;
  readonly keyCode?: number;
  readonly which?: number;

  constructor(type: string, init?: KeyboardEventInit) {
    super(type, init);
    this.key = init?.key;
    this.code = init?.code;
    this.keyCode = init?.keyCode;
    this.which = init?.which;
  }
}

class FakeInputEvent extends FakeEvent {
  readonly data?: string | null;
  readonly inputType?: string;

  constructor(type: string, init?: InputEventInit) {
    super(type, init);
    this.data = init?.data;
    this.inputType = init?.inputType;
  }
}

class FakeClipboardEvent extends FakeEvent {
  readonly clipboardData?: FakeDataTransfer;

  constructor(type: string, init?: EventInit & { clipboardData?: FakeDataTransfer }) {
    super(type, init);
    this.clipboardData = init?.clipboardData;
  }
}

class FakeDataTransfer {
  private readonly data = new Map<string, string>();

  setData(type: string, value: string) {
    this.data.set(type, value);
  }

  getData(type: string): string {
    return this.data.get(type) ?? '';
  }
}

class FakeMutationObserver {
  static instances: FakeMutationObserver[] = [];

  constructor(private readonly callback: MutationCallback) {
    FakeMutationObserver.instances.push(this);
  }

  static notify() {
    for (const observer of FakeMutationObserver.instances) {
      observer.callback([], observer as unknown as MutationObserver);
    }
  }

  observe(_target: Node, _options?: MutationObserverInit) {
    // no-op
  }

  disconnect() {
    // no-op
  }
}
