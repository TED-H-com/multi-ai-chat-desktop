import { describe, expect, it } from 'vitest';
import { buildReportDigest, DIGEST_CAP_BYTES, type ReportElement, type ReportEnv } from '../../injected/reportDigest';
import { formatReportBody, parseReportDigest } from '../ui/reportBroken';

interface AdapterInput {
  provider: string;
  displayName?: string;
  adapterVersion: number;
  inputSelectors?: string[];
  sendButtonSelectors?: string[];
  responseSelectors?: string[];
  loginDetectors?: string[];
}

function fakeElement(tagName: string, attrs: Record<string, string>, textContent: string): ReportElement {
  return {
    tagName,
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

const baseAdapter: AdapterInput = {
  provider: 'chatgpt',
  displayName: 'ChatGPT',
  adapterVersion: 3,
  inputSelectors: ['#prompt'],
  sendButtonSelectors: ['button.send'],
  responseSelectors: ['.assistant'],
  loginDetectors: ['#prompt'],
};

describe('M5 report diagnostics', () => {
  it('collects candidates when all input selectors miss', () => {
    const digest = buildReportDigest(
      { ...baseAdapter, inputSelectors: ['#missing', '.also-missing'], sendButtonSelectors: [], responseSelectors: [], loginDetectors: [] },
      fakeEnv({
        textarea: [fakeElement('TEXTAREA', { id: 'candidate' }, 'private page text')],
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

  it('stores only the URL path', () => {
    const digest = buildReportDigest(baseAdapter, fakeEnv({ '#prompt': [fakeElement('TEXTAREA', {}, '')] }, 'https://chatgpt.com/c/abc?token=secret#frag'));

    expect(digest.path).toBe('/c/abc');
  });

  it('truncates allowlisted attrs and never serializes text content', () => {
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
            pageText,
          ),
        ],
      }),
    );

    expect(digest.candidates[0].attrs.id).toHaveLength(40);
    expect(digest.candidates[0].attrs).toEqual({
      id: 'x'.repeat(40),
      class: 'composer private-class',
      'data-testid': 'prompt-box',
      'aria-label': 'Prompt composer',
    });
    expect(typeof digest.candidates[0].textLength).toBe('number');
    const serialized = JSON.stringify(digest);
    expect(serialized).not.toContain(pageText);
    expect(serialized).not.toContain('forbidden-title');
    expect(serialized).not.toContain('textContent');
  });

  it('drops candidates when needed to stay under the 10 KB cap', () => {
    const candidates = Array.from({ length: 100 }, (_, index) =>
      fakeElement(
        'BUTTON',
        {
          id: `${index}-${'x'.repeat(500)}`,
          class: 'x'.repeat(500),
          'data-testid': 'x'.repeat(500),
          'aria-label': 'x'.repeat(500),
        },
        'private text',
      ),
    );
    let digest = buildReportDigest(baseAdapter, fakeEnv({ button: candidates }));
    for (let count = 1; digest.candidates.length > 0 && count <= 200; count += 1) {
      digest = buildReportDigest(
        {
          ...baseAdapter,
          inputSelectors: Array.from({ length: count }, (_, index) => `.missing-${index}-${'x'.repeat(80)}`),
          sendButtonSelectors: [],
          responseSelectors: [],
          loginDetectors: [],
        },
        fakeEnv({ button: candidates }),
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

  it('rejects malformed provider replies before mounting the preview', () => {
    const valid = buildReportDigest(baseAdapter, fakeEnv({}));
    expect(parseReportDigest(JSON.stringify(valid), 'chatgpt')).toEqual(valid);
    for (const patch of [
      { provider: 'claude' }, { path: '/?token=secret' }, { displayName: {} },
      { firstMissingField: {} }, { fields: [{}] }, { candidates: [{ attrs: { title: 'private' } }] },
      { appVersion: 'x'.repeat(DIGEST_CAP_BYTES) },
    ]) {
      expect(() => parseReportDigest(JSON.stringify({ ...valid, ...patch }), 'chatgpt')).toThrow();
    }
  });

  it('samples the latest five response candidates and excludes account regions', () => {
    const articles = Array.from({ length: 90 }, (_, i) => fakeElement('ARTICLE', { id: String(i) }, 'reply'));
    const account = {
      ...fakeElement('ARTICLE', { 'aria-label': 'private account' }, ''),
      closest: (selector: string) => selector.includes('profile') ? {} : null,
    };
    const digest = buildReportDigest({ ...baseAdapter, inputSelectors: [], sendButtonSelectors: [] },
      fakeEnv({ article: [...articles, account] }));
    expect(digest.candidates.map(item => item.attrs.id)).toEqual(['85', '86', '87', '88', '89']);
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
        textarea: [fakeElement('TEXTAREA', { id: 'candidate' }, pageText)],
      }),
    );
    const body = formatReportBody(digest);

    expect(body).toContain('**Provider:** ChatGPT (chatgpt)');
    expect(body).toContain('**Adapter version:** 3');
    expect(body).toContain('**Path:** /c/abc');
    expect(body).toContain('unmatched fallback: `#missing`');
    expect(body).toContain('Selector-structural diagnostics only');
    expect(body).not.toContain(pageText);
  });
});
