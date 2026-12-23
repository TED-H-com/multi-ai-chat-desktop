import { describe, expect, it, vi } from 'vitest';
import { buildReportDigest, DIGEST_CAP_BYTES, type ReportElement, type ReportEnv } from '../../injected/reportDigest';
import { AI_PROVIDERS } from '../../shared/constants';
import { formatReportBody, parseReportDigest, type ReportReply } from '../ui/reportBroken';

interface AdapterInput {
  provider: string;
  displayName?: string;
  adapterVersion: number;
  inputSelectors?: string[];
  sendButtonSelectors?: string[];
  responseSelectors?: string[];
  loginDetectors?: string[];
}

function fakeElement(
  tagName: string, attrs: Record<string, string>, textContent: string, parentElement?: ReportElement,
): ReportElement {
  return {
    tagName, parentElement,
    getAttribute: (name: string) => attrs[name] ?? null,
    textContent,
  };
}

function fakeEnv(matches: Record<string, ReportElement[]>, href = 'https://chatgpt.com/c/abc?secret=1#frag'): ReportEnv {
  return {
    href,
    appVersion: '0.1.0',
    querySelectorAll: (selector: string) => matches[selector] ?? [],
  };
}

function byteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

function parseReply(raw: string, provider: string) {
  return parseReportDigest({ raw, appVersion: '0.1.0', adapterVersion: 3, selectorCounts: [1, 1, 1, 1] }, provider);
}

const baseAdapter: AdapterInput = {
  provider: 'chatgpt',
  displayName: 'ChatGPT',
  adapterVersion: 3,
  inputSelectors: ['#prompt'],
  sendButtonSelectors: ['button.send'],
  responseSelectors: ['.assistant'],
  loginDetectors: ['#prompt'],
};

const composerForm = fakeElement('FORM', { id: 'composer' }, '');

describe('M5 report diagnostics', () => {
  it('only samples controls in the composer, skipping private elements and ancestors', () => {
    const privateRegions = [
      fakeElement('DIV', { id: 'profile-menu' }, '', composerForm),
      fakeElement('DIV', { class: 'Avatar' }, '', composerForm),
      fakeElement('DIV', { 'data-testid': 'user-menu' }, '', composerForm),
      fakeElement('DIV', { 'aria-label': 'Account settings' }, '', composerForm),
      fakeElement('NAV', {}, '', composerForm),
      fakeElement('ASIDE', {}, '', composerForm),
      fakeElement('DIV', { role: 'navigation' }, '', composerForm),
    ];
    const digest = buildReportDigest(baseAdapter, fakeEnv({
      '#prompt': [fakeElement('TEXTAREA', {}, 'draft', composerForm)],
      button: [
        ...privateRegions.map(parent => fakeElement('BUTTON', {}, 'private', parent)),
        fakeElement('BUTTON', { 'aria-label': 'Alice Smith alice@example.com' }, '', composerForm),
        fakeElement('BUTTON', { id: 'account' }, '', composerForm),
        fakeElement('BUTTON', { class: 'email-control' }, '', composerForm),
        fakeElement('BUTTON', {}, 'outside'),
        fakeElement('BUTTON', { 'aria-label': 'Alice Smith', id: 'alice' }, 'Send', composerForm),
      ],
    }));
    expect(digest.firstMissingField).toBe('sendButtonSelectors');
    expect(digest.candidates).toEqual([{ tag: 'button', attrs: { id: '…' }, textLength: 4 }]);
    expect(JSON.stringify(digest)).not.toMatch(/alice|private|draft/i);
  });

  it('keeps structural candidates under Tailwind container classes through the report preview', () => {
    const main = fakeElement('MAIN', { class: 'flex @container @container/main' }, '');
    const form = fakeElement('FORM', { class: '@md:flex @lg/main:grid' }, '', main);
    const digest = buildReportDigest(baseAdapter, fakeEnv({
      '#prompt': [fakeElement('TEXTAREA', {}, 'private draft', form)],
      button: [
        fakeElement('BUTTON', { class: '@md:block alice@example.org' }, 'private', form),
        fakeElement('BUTTON', { class: '@container @alice' }, 'private', form),
        fakeElement('BUTTON', { 'aria-label': '@container' }, 'private', form),
        fakeElement('BUTTON', {}, 'private', fakeElement('DIV', { class: '@container profile' }, '', form)),
        fakeElement('BUTTON', { class: '@md:inline-flex', id: 'send-control' }, 'Send', form),
      ],
    }));
    const parsed = parseReply(JSON.stringify(digest), 'chatgpt');
    expect(parsed.firstMissingField).toBe('sendButtonSelectors');
    expect(parsed.candidates).toEqual([{ tag: 'button', attrs: { class: '…', id: '…' }, textLength: 4 }]);
    const body = formatReportBody(parsed);
    expect(body).toContain('0/1 ordered fallbacks matched');
    expect(body).not.toContain('unmatched fallback:');
    expect(JSON.stringify(parsed) + body).not.toMatch(/@|alice|example\.org|send-control|private|button\.send/i);
  });

  it('skips password, email and username inputs and arbitrary custom tags', () => {
    const controls = [
      fakeElement('INPUT', { type: 'password' }, '', composerForm),
      fakeElement('INPUT', { type: 'email' }, '', composerForm),
      fakeElement('INPUT', { autocomplete: 'username' }, '', composerForm),
      fakeElement('ALICE-SMITH', {}, '', composerForm),
      fakeElement('DIV', {}, 'editor', composerForm),
    ];
    const digest = buildReportDigest(baseAdapter, fakeEnv({ '[role="textbox"]': controls }));
    expect(digest.candidates).toEqual([{ tag: 'div', attrs: {}, textLength: 6 }]);
  });

  it('collects candidates when all input selectors miss', () => {
    const digest = buildReportDigest(
      { ...baseAdapter, inputSelectors: ['#missing', '.also-missing'], sendButtonSelectors: [], responseSelectors: [], loginDetectors: [] },
      fakeEnv({
        textarea: [fakeElement('TEXTAREA', { id: 'candidate' }, 'private page text', composerForm)],
      }),
    );

    expect(digest.firstMissingField).toBe('inputSelectors');
    expect(digest.candidates.length).toBeGreaterThan(0);
  });

  it('partitions matched and missed selectors per field', () => {
    const digest = buildReportDigest(
      {
        ...baseAdapter,
        inputSelectors: ['#hit', '#miss'],
        sendButtonSelectors: ['button.hit', 'button.miss'],
        responseSelectors: ['.response'],
        loginDetectors: ['.login', '.login-miss'],
      },
      fakeEnv({
        '#hit': [fakeElement('TEXTAREA', {}, '')],
        'button.hit': [fakeElement('BUTTON', {}, '')],
        '.response': [fakeElement('DIV', {}, '')],
        '.login': [fakeElement('DIV', {}, '')],
      }),
    );

    expect(digest.fields.find((field) => field.field === 'inputSelectors')).toEqual({
      field: 'inputSelectors',
      matched: ['#hit'],
      missed: ['#miss'],
      state: 'available',
    });
    expect(digest.fields.find((field) => field.field === 'sendButtonSelectors')).toEqual({
      field: 'sendButtonSelectors',
      matched: ['button.hit'],
      missed: ['button.miss'],
      state: 'available',
    });
    expect(digest.fields.find((field) => field.field === 'loginDetectors')).toEqual({
      field: 'loginDetectors',
      matched: ['.login'],
      missed: ['.login-miss'],
      state: 'available',
    });
  });

  it.each([
    ['grok', { hidden: '' }],
    ['meta', { inert: '' }],
    ['chatgpt', {}],
  ] as const)('does not report a structural miss for temporarily unavailable %s controls', (provider, attrs) => {
    const digest = buildReportDigest({ ...baseAdapter, provider }, fakeEnv({
      '#prompt': [fakeElement('TEXTAREA', attrs, 'draft')],
      'button.send': [fakeElement('BUTTON', { disabled: '' }, '')],
      '.assistant': [fakeElement('ARTICLE', {}, 'reply')],
    }));
    expect(digest.composerHasText).toBe(true);
    expect(digest.fields.every(field => field.state === 'available')).toBe(true);
    expect(digest.firstMissingField).toBeUndefined();
    expect(formatReportBody(digest)).toContain('point-in-time structural snapshot');
  });

  it('does not treat conditional controls on an empty new-session page as broken', () => {
    const digest = buildReportDigest(
      baseAdapter,
      fakeEnv({
        '#prompt': [fakeElement('DIV', { contenteditable: 'true' }, '')],
      }, 'https://chatgpt.com/'),
    );

    expect(digest.pageContext).toBe('new-session');
    expect(digest.composerHasText).toBe(false);
    expect(digest.fields.find((field) => field.field === 'sendButtonSelectors')).toMatchObject({
      state: 'not-rendered',
      reason: 'composer-empty',
    });
    expect(digest.fields.find((field) => field.field === 'responseSelectors')).toMatchObject({
      state: 'not-rendered',
      reason: 'new-session',
    });
    expect(digest.firstMissingField).toBeUndefined();
    expect(digest.candidates).toEqual([]);
    expect(formatReportBody(digest)).toContain('No actionable structural selector failure was detected.');
  });

  it('treats a missing send control as actionable after a draft exists', () => {
    const composer = { ...fakeElement('TEXTAREA', {}, ''), value: 'draft waiting to send' };
    const digest = buildReportDigest(
      baseAdapter,
      fakeEnv({
        '#prompt': [composer],
      }, 'https://chatgpt.com/'),
    );

    expect(digest.composerHasText).toBe(true);
    expect(digest.fields.find((field) => field.field === 'sendButtonSelectors')).toMatchObject({ state: 'missing' });
    expect(digest.firstMissingField).toBe('sendButtonSelectors');
  });

  it('does not enumerate unused fallbacks when one selector is available', () => {
    const digest = buildReportDigest(
      {
        ...baseAdapter,
        inputSelectors: ['#prompt', '#legacy-prompt'],
        sendButtonSelectors: [],
        responseSelectors: [],
        loginDetectors: [],
      },
      fakeEnv({ '#prompt': [fakeElement('TEXTAREA', {}, '')] }),
    );
    const body = formatReportBody(digest);

    expect(body).toContain('1/2 ordered fallbacks matched');
    expect(body).not.toContain('unmatched fallback: `#legacy-prompt`');
  });

  it.each([
    ['chatgpt', '/c/abc', '/c/…', 'conversation'],
    ['chatgpt', '/g/custom-name/c/abc', '/g/…', 'conversation'],
    ['grok', '/c/alice%40example.org', '/c/…', 'conversation'],
    ['claude', '/chat/alice/private-prompt', '/chat/…', 'conversation'],
    ['gemini', '/app/abc', '/app/…', 'conversation'],
    ['gemini', '/app/', '/app', 'new-session'],
    ['claude', '/new', '/new', 'new-session'],
    ['meta', '/profile/alice', '', 'unknown'],
    ['chatgpt', '/accounts/alice%40example.org', '', 'unknown'],
  ] as const)('keeps only the route pattern for %s %s', (provider, route, path, pageContext) => {
    const digest = buildReportDigest({ ...baseAdapter, provider }, fakeEnv({},
      'https://example.org' + route + '?token=secret#frag'));
    expect(digest).toMatchObject({ path, pageContext });
    const serialized = JSON.stringify(digest);
    expect(serialized + formatReportBody(digest)).not.toMatch(/example.org|abc|alice|private-prompt|custom-name|secret|frag/);
    expect(parseReply(serialized, provider)).toEqual({
      ...digest, displayName: AI_PROVIDERS[provider].name,
      fields: digest.fields.map(field => ({ ...field, missed: [], counts: { matched: 0, total: 1 } })),
    });
  });

  it('rejects arbitrary or inconsistent paths supplied by the page', () => {
    const valid = buildReportDigest(baseAdapter, fakeEnv({}));
    for (const path of ['/c/abc', '/chat/…', '/profile/alice', '/', '/c/…?token=secret']) {
      expect(() => parseReply(JSON.stringify({ ...valid, path }), 'chatgpt')).toThrow();
    }
  });

  it('summarizes attribute presence without serializing labels, values or content', () => {
    const pageText = 'LEAK_ME_PAGE_TEXT';
    const digest = buildReportDigest(
      { ...baseAdapter, inputSelectors: ['#missing'], sendButtonSelectors: [], responseSelectors: [], loginDetectors: [] },
      fakeEnv({
        textarea: [
          fakeElement(
            'TEXTAREA',
            {
              id: 'x'.repeat(60),
              class: 'composer private-class',
              'data-testid': 'prompt-box',
              'aria-label': 'Prompt composer',
              title: 'forbidden-title',
            },
            pageText, composerForm,
          ),
        ],
      }),
    );

    expect(digest.candidates[0].attrs).toEqual({
      id: '…', class: '…', 'data-testid': '…',
    });
    expect(typeof digest.candidates[0].textLength).toBe('number');
    const serialized = JSON.stringify(digest);
    expect(serialized).not.toContain(pageText);
    expect(serialized).not.toMatch(/forbidden-title|private-class|prompt-box|Prompt composer/);
    expect(serialized).not.toContain('textContent');
  });

  it('drops candidates when needed to stay under the 10 KB cap', () => {
    const candidates = Array.from({ length: 100 }, (_, index) =>
      fakeElement(
        'TEXTAREA',
        {
          id: `${index}-${'x'.repeat(500)}`,
          class: 'x'.repeat(500),
          'data-testid': 'x'.repeat(500),
          'aria-label': 'x'.repeat(500),
        },
        'private text', composerForm,
      ),
    );
    let digest = buildReportDigest(baseAdapter, fakeEnv({ textarea: candidates }));
    expect(digest.candidates).toHaveLength(5);
    for (let count = 1; digest.candidates.length > 0 && count <= 200; count += 1) {
      digest = buildReportDigest(
        {
          ...baseAdapter,
          inputSelectors: Array.from({ length: count }, (_, index) => `.missing-${index}-${'x'.repeat(80)}`),
          sendButtonSelectors: [],
          responseSelectors: [],
          loginDetectors: [],
        },
        fakeEnv({ textarea: candidates }),
      );
    }

    expect(digest.candidates).toEqual([]);
    expect(byteLength(JSON.stringify(digest))).toBeLessThanOrEqual(10 * 1024);
  });

  it('caps the assembled report body to the 10 KB privacy limit', () => {
    const fields = ['inputSelectors', 'sendButtonSelectors', 'responseSelectors', 'loginDetectors'].map((field, fieldIndex) => ({
      field,
      matched: [],
      missed: Array.from({ length: 100 }, (_, index) => `.missing-${fieldIndex}-${index}-${'x'.repeat(120)}`),
      state: 'missing' as const,
    }));
    const digest = {
      provider: 'chatgpt',
      displayName: 'ChatGPT',
      adapterVersion: 3,
      appVersion: '0.1.0',
      path: `/${'long-path/'.repeat(500)}`,
      pageContext: 'unknown' as const,
      composerHasText: false,
      fields,
      firstMissingField: 'inputSelectors',
      candidates: Array.from({ length: 5 }, (_, index) => ({
        tag: 'button',
        attrs: {
          id: `candidate-${index}-${'x'.repeat(200)}`,
          class: 'x'.repeat(200),
          'data-testid': 'x'.repeat(200),
          'aria-label': 'x'.repeat(200),
        },
        textLength: 1000 + index,
      })),
    };

    expect(byteLength(formatReportBody(digest))).toBeLessThanOrEqual(DIGEST_CAP_BYTES);
  });

  it('preserves counts when selectors alone exceed the digest cap', () => {
    const misses = Array.from({ length: 100 }, (_, i) => '#missing-' + i + '字'.repeat(80));
    const digest = buildReportDigest({ ...baseAdapter, inputSelectors: misses }, fakeEnv({}));
    expect(byteLength(JSON.stringify(digest))).toBeLessThanOrEqual(DIGEST_CAP_BYTES);
    expect(formatReportBody(digest)).toContain('0/100 ordered fallbacks matched');
  });

  it('keeps the exact preview within the native URL limit after form encoding', () => {
    const digest = buildReportDigest({
      ...baseAdapter, inputSelectors: ['#' + '🔍'.repeat(1100)],
    }, fakeEnv({}));
    const body = formatReportBody(digest);
    const query = new URLSearchParams({ labels: 'adapter-broken', title: '[adapter-broken] chatgpt', body });
    expect(('https://github.com/TED-H-com/multi-ai-chat-desktop/issues/new?' + query).length).toBeLessThanOrEqual(7500);
    expect(body).toContain('inputSelectors');
    expect(decodeURIComponent(encodeURIComponent(body))).toBe(body);
  });

  it('rejects incomplete, repeated or contradictory failure observations', () => {
    const valid = buildReportDigest(baseAdapter, fakeEnv({}));
    const [input, send, response, login] = valid.fields;
    for (const fields of [
      [], [input], [input, send, response, response], [login, send, response, input],
      [{ ...input, missed: [] }, send, response, login],
      [{ ...input, missed: [''] }, send, response, login],
      [{ ...input, matched: ['#prompt'] }, send, response, login],
      [{ ...input, state: 'available' }, send, response, login],
      [input, { ...send, state: 'missing', reason: undefined }, response, login],
      [input, { ...send, reason: 'new-session' }, response, login],
      [input, send, { ...response, reason: 'private text' }, login],
    ]) {
      const raw = JSON.stringify({ ...valid, fields });
      expect(() => parseReply(raw, 'chatgpt')).toThrow();
    }
    for (const firstMissingField of [undefined, 'loginDetectors', 'sendButtonSelectors', 'responseSelectors']) {
      const raw = JSON.stringify({ ...valid, firstMissingField });
      expect(() => parseReply(raw, 'chatgpt')).toThrow();
    }
  });

  it('does not let the collector promote a conditional miss to an issue', () => {
    const valid = buildReportDigest(baseAdapter, fakeEnv({
      '#prompt': [fakeElement('TEXTAREA', {}, '')],
    }, 'https://chatgpt.com/'));
    for (const firstMissingField of ['sendButtonSelectors', 'responseSelectors']) {
      const fields = valid.fields.map(f => f.field === firstMissingField ? { ...f, state: 'missing', reason: undefined } : f);
      expect(() => parseReply(JSON.stringify({ ...valid, fields, firstMissingField }), 'chatgpt')).toThrow();
    }
    const candidates = [{ tag: 'button', attrs: {}, textLength: 2 }];
    expect(() => parseReply(JSON.stringify({ ...valid, candidates }), 'chatgpt')).toThrow();
  });

  it('requires every configured fallback and allows extra engine observations', () => {
    const valid = buildReportDigest(baseAdapter, fakeEnv({}));
    const reply: ReportReply = {
      raw: JSON.stringify(valid), appVersion: '1.9.9', adapterVersion: 42, selectorCounts: [1, 2, 1, 1],
    };
    expect(() => parseReportDigest(reply, 'chatgpt')).toThrow();
    valid.fields[1].missed.push('.also-missing', '.engine-fallback');
    const parsed = parseReportDigest({ ...reply, raw: JSON.stringify(valid) }, 'chatgpt');
    expect(parsed).toMatchObject({ appVersion: '1.9.9', adapterVersion: 42 });
    expect(parsed.fields[1].counts).toEqual({ matched: 0, total: 3 });
  });

  it('accepts real conditional and compact all-fallback results', () => {
    const valid = buildReportDigest(baseAdapter, fakeEnv({
      '#prompt': [fakeElement('TEXTAREA', {}, '')],
    }, 'https://chatgpt.com/'));
    expect(parseReply(JSON.stringify(valid), 'chatgpt').firstMissingField).toBeUndefined();
    const large = buildReportDigest({ ...baseAdapter, inputSelectors: ['#' + 'x'.repeat(DIGEST_CAP_BYTES)] }, fakeEnv({}));
    expect(parseReply(JSON.stringify(large), 'chatgpt')).toEqual(large);
  });

  it('keeps the first actionable field after a partial match and a conditional miss', () => {
    const digest = buildReportDigest({ ...baseAdapter, inputSelectors: ['#old', '#prompt'] },
      fakeEnv({ '#prompt': [fakeElement('TEXTAREA', {}, '')] }));
    const parsed = parseReply(JSON.stringify(digest), 'chatgpt');
    expect(parsed.fields[0].counts).toEqual({ matched: 1, total: 2 });
    expect(parsed.fields[1].reason).toBe('composer-empty');
    expect(parsed.firstMissingField).toBe('responseSelectors');
  });

  it('requires positive totals and internally consistent compact counts', () => {
    const valid = buildReportDigest(baseAdapter, fakeEnv({}));
    const fields = valid.fields.map(f => ({ ...f, missed: [], counts: { matched: 0, total: 1 } }));
    expect(parseReply(JSON.stringify({ ...valid, fields }), 'chatgpt').firstMissingField).toBe('inputSelectors');
    for (const patch of [
      { counts: { matched: -1, total: 1 } }, { counts: { matched: 0, total: 0 } },
      { counts: { matched: 2, total: 1 } }, { counts: { matched: 1, total: 1 } },
      { counts: { matched: 0, total: Number.MAX_SAFE_INTEGER } },
      { missed: ['#prompt'] }, { matched: ['#prompt'] },
    ]) {
      const raw = JSON.stringify({ ...valid, fields: [{ ...fields[0], ...patch }, ...fields.slice(1)] });
      expect(() => parseReply(raw, 'chatgpt')).toThrow();
    }
  });

  it('keeps provider text out of the validated digest and GitHub Markdown', () => {
    const valid = buildReportDigest(baseAdapter, fakeEnv({}));
    const privateText = 'Alice Smith @alice `\n[visit](https://evil.example)';
    const raw = JSON.stringify({
      ...valid, displayName: privateText, appVersion: privateText, adapterVersion: 999, extra: privateText,
      fields: valid.fields.map(f => ({ ...f, missed: [privateText], extra: privateText })),
    });
    const parsed = parseReply(raw, 'chatgpt');
    expect(parsed).toMatchObject({ displayName: 'ChatGPT', appVersion: '0.1.0', adapterVersion: 3 });
    expect(JSON.stringify(parsed) + formatReportBody(parsed)).not.toMatch(/alice|evil|visit/i);
    expect(formatReportBody(parsed)).toContain('0/1 ordered fallbacks matched');
  });

  it('neutralizes Markdown links, mentions and code breaks at formatting time', () => {
    const digest = buildReportDigest(baseAdapter, fakeEnv({}));
    const unsafe = '`\n@mention [link](https://evil.example)';
    digest.displayName = unsafe;
    digest.appVersion = unsafe;
    digest.path = unsafe;
    digest.fields[0].missed = [unsafe];
    digest.candidates = [{ tag: 'button', attrs: { id: unsafe }, textLength: 0 }];
    const body = formatReportBody(digest);
    expect(body).not.toContain('@mention');
    expect(body).not.toContain('[link](');
    expect(body).not.toContain(unsafe);
  });

  it('rejects a multi-megabyte callback before encoding or parsing it', () => {
    const raw = 'x'.repeat(3 * 1024 * 1024);
    const encode = vi.spyOn(TextEncoder.prototype, 'encode');
    const parse = vi.spyOn(JSON, 'parse');
    try {
      expect(() => parseReply(raw, 'chatgpt')).toThrow('Oversized diagnostic report');
      expect(encode.mock.calls.length).toBe(0);
      expect(parse.mock.calls.length).toBe(0);
    } finally {
      encode.mockRestore();
      parse.mockRestore();
    }
  });

  it('applies the exact UTF-8 byte limit even for shorter multibyte strings', () => {
    const valid = buildReportDigest(baseAdapter, fakeEnv({}));
    const text = JSON.stringify({ ...valid, displayName: '漢🔍'.repeat(1000) });
    const atLimit = text + ' '.repeat(DIGEST_CAP_BYTES - byteLength(text));
    expect(atLimit.length + 1).toBeLessThan(DIGEST_CAP_BYTES);
    expect(parseReply(atLimit, 'chatgpt').firstMissingField).toBe('inputSelectors');
    expect(() => parseReply(atLimit + ' ', 'chatgpt')).toThrow('Oversized diagnostic report');
  });

  it('rejects non-string callbacks without coercing them', () => {
    const raw = { toString: () => JSON.stringify(buildReportDigest(baseAdapter, fakeEnv({}))) };
    expect(() => parseReply(raw as unknown as string, 'chatgpt')).toThrow('Malformed diagnostic report');
  });

  it('rejects malformed provider replies before mounting the preview', () => {
    const valid = buildReportDigest(baseAdapter, fakeEnv({}));
    expect(parseReply(JSON.stringify(valid), 'chatgpt')).toEqual({
      ...valid, fields: valid.fields.map(field => ({
        ...field, missed: [], counts: { matched: 0, total: 1 },
      })),
    });
    for (const patch of [
      { provider: 'claude' }, { path: '/?token=secret' }, { displayName: {} },
      { firstMissingField: {} }, { fields: [{}] }, { candidates: [{ attrs: { title: 'private' } }] },
      { appVersion: 'x'.repeat(DIGEST_CAP_BYTES) },
    ]) {
      expect(() => parseReply(JSON.stringify({ ...valid, ...patch }), 'chatgpt')).toThrow();
    }
  });

  it('rejects raw candidate values from a replaced collector', () => {
    const valid = buildReportDigest(baseAdapter, fakeEnv({}));
    const candidate = { tag: 'button', attrs: {}, textLength: 0 };
    for (const patch of [
      { tag: 'alice-smith' }, { attrs: { id: 'alice' } }, { attrs: { 'aria-label': 'Alice' } },
      { textLength: -1 }, { privateText: 'Alice' },
    ]) {
      const raw = JSON.stringify({ ...valid, candidates: [{ ...candidate, ...patch }] });
      expect(() => parseReply(raw, 'chatgpt')).toThrow();
    }
  });

  it('samples the latest five response candidates and excludes account regions', () => {
    const main = fakeElement('MAIN', {}, '');
    const articles = Array.from({ length: 90 }, (_, i) => fakeElement('ARTICLE', { id: String(i) }, 'x'.repeat(i), main));
    const profile = fakeElement('DIV', { id: 'profile-menu' }, '', main);
    const account = fakeElement('ARTICLE', { 'aria-label': 'private account' }, '', profile);
    const digest = buildReportDigest({ ...baseAdapter, inputSelectors: [], sendButtonSelectors: [] },
      fakeEnv({ article: [...articles, account] }));
    expect(digest.candidates.map(item => item.textLength)).toEqual([85, 86, 87, 88, 89]);
    expect(JSON.stringify(digest)).not.toContain('private account');
  });

  it('does not flag a missing answer on a new Meta session', () => {
    const digest = buildReportDigest({ ...baseAdapter, provider: 'meta' },
      fakeEnv({ '#prompt': [fakeElement('INPUT', {}, '')] }, 'https://www.meta.ai/'));
    expect(digest.firstMissingField).toBeUndefined();
    expect(digest.pageContext).toBe('new-session');
  });

  it('bounds the URL path in the report digest', () => {
    const href = `https://chatgpt.com/${'very-long-path/'.repeat(100)}?token=secret#frag`;
    const digest = buildReportDigest(baseAdapter, fakeEnv({ '#prompt': [fakeElement('TEXTAREA', {}, '')] }, href));

    expect(digest.path.length).toBeLessThanOrEqual(200);
  });

  it('formats a preview body with no raw page text', () => {
    const pageText = 'LEAK_ME_FORMAT_BODY';
    const digest = buildReportDigest(
      { ...baseAdapter, inputSelectors: ['#missing'], sendButtonSelectors: [], responseSelectors: [], loginDetectors: [] },
      fakeEnv({
        textarea: [fakeElement('TEXTAREA', { id: 'candidate' }, pageText, composerForm)],
      }),
    );
    const body = formatReportBody(digest);

    expect(body).toContain('**Provider:** ChatGPT (chatgpt)');
    expect(body).toContain('**Adapter version:** 3');
    expect(body).toContain('**Path:** /c/…');
    expect(body).not.toContain('abc');
    expect(body).toContain('unmatched fallback: `#missing`');
    expect(body).toContain('Selector-structural diagnostics only');
    expect(body).not.toContain(pageText);
  });
});
