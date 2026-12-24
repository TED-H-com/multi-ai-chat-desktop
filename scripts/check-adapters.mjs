import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv from 'ajv';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const adapterDir = path.join(root, 'adapters');
const schema = JSON.parse(await readFile(path.join(adapterDir, 'schema.json'), 'utf8'));
const ajv = new Ajv({ allErrors: true, strict: false, validateFormats: false });
const validate = ajv.compile(schema);

const expected = {
  chatgpt: {
    schemaVersion: 1,
    adapterVersion: 9,
    urls: {
      app: 'https://chatgpt.com',
      login: 'https://chatgpt.com/auth/login',
      match: ['chatgpt.com/*', 'chat.openai.com/*'],
      ssoMatch: ['auth.openai.com/*', 'auth0.openai.com/*', 'gsi.google.com/*', 'https://www.google.com/accounts', 'accounts.google.com.tw/*'],
    },
    inputStrategy: 'prosemirror-paste',
    doneDelayMs: 3000,
    chunkDebounceMs: 800,
    inputSelectors: ['.ProseMirror[contenteditable="true"]', '#prompt-textarea', '[id="prompt-textarea"]', 'div[contenteditable="true"][data-placeholder]'],
    sendButtonSelectors: ['[data-testid="send-button"]', 'button[aria-label="Send prompt"]', 'button[aria-label="Send"]'],
    responseSelectors: ['[data-message-author-role="assistant"] .markdown', '[data-message-author-role="assistant"]', '[data-markdown-text-style="assistant-message"]:not([data-markdown-text-tone="tertiary"])'],
    loginDetectors: ['.ProseMirror[contenteditable="true"]', '#prompt-textarea', '[data-testid="send-button"]'],
    loggedOutDetectors: ['[data-testid="login-button"]', '[data-testid="signup-button"]', '[data-testid="login-form"]'],
    thinkingDetectors: ['[data-testid="stop-button"]', 'button[aria-label="Stop generating"]', 'button[aria-label="Stop streaming"]', 'button[aria-label="Stop"]'],
    stopButtonSelectors: ['[data-testid="stop-button"]', 'button[aria-label="Stop generating"]', 'button[aria-label="Stop streaming"]', 'button[aria-label="Stop"]'],
  },
  claude: {
    schemaVersion: 1,
    adapterVersion: 6,
    urls: {
      app: 'https://claude.ai',
      login: 'https://claude.ai/login',
      match: ['claude.ai/*'],
      ssoMatch: ['auth.anthropic.com/*', 'accounts.google.com/*', 'gsi.google.com/*', 'https://www.google.com/accounts', 'accounts.google.com.tw/*'],
    },
    inputStrategy: 'prosemirror-paste',
    doneDelayMs: 5000,
    chunkDebounceMs: 500,
    inputSelectors: ['.ProseMirror[contenteditable="true"]', '[contenteditable="true"].ProseMirror', 'div.ProseMirror', 'fieldset div[contenteditable="true"]'],
    sendButtonSelectors: ['button[aria-label="Send Message"]', 'button[aria-label="Send message"]', 'button[aria-label="Send"]', 'fieldset button[type="button"]:last-of-type'],
    responseSelectors: ['[data-testid="assistant-message"] [data-transcript-engine-root]', '[data-cds="AssistantMessage"] [data-perf-reply-text]', '.font-claude-response', '[data-is-streaming] .font-claude-response', '.font-claude-message'],
    loginDetectors: ['.ProseMirror[contenteditable="true"]', '[contenteditable="true"].ProseMirror'],
    loggedOutDetectors: ['input[type="email"]', 'input[autocomplete="email"]'],
    thinkingDetectors: ['[data-is-streaming="true"]', 'button[aria-label="Stop Response"]', 'button[aria-label="Stop response"]', 'button[aria-label="Stop"]'],
    stopButtonSelectors: ['button[aria-label="Stop Response"]', 'button[aria-label="Stop response"]', 'button[aria-label="Stop"]'],
  },
  gemini: {
    schemaVersion: 1,
    adapterVersion: 2,
    urls: {
      app: 'https://gemini.google.com/app',
      login: 'https://gemini.google.com/app',
      match: ['gemini.google.com/*'],
      ssoMatch: ['https://www.google.com/sorry'],
    },
    inputStrategy: 'quill-angular',
    doneDelayMs: 4000,
    chunkDebounceMs: 600,
    inputSelectors: ['.ql-editor[contenteditable="true"]', 'rich-textarea .ql-editor', 'div[contenteditable="true"][aria-label="Enter a prompt here"]', 'div[contenteditable="true"][aria-label]', '.input-area [contenteditable="true"]', 'rich-textarea [contenteditable="true"]'],
    sendButtonSelectors: ['button.send-button', 'button[aria-label="Send message"]', 'button[aria-label="Send"]', 'button[aria-label="傳送訊息"]', 'button[aria-label="送出"]', 'button[data-mat-icon-name="send"]', '.send-button-container button', 'button mat-icon[data-mat-icon-name="send"]', '.action-wrapper button[aria-label]', '.input-area-container button.send', 'button.send-message-button'],
    responseSelectors: ['.model-response-text .markdown', '.model-response-text', 'model-response .markdown', 'model-response message-content', '.response-content .markdown', '.message-content[data-message-id]'],
    loginDetectors: ['.ql-editor[contenteditable="true"]', 'rich-textarea [contenteditable="true"]', 'div[contenteditable="true"][aria-label="Enter a prompt here"]'],
    loggedOutDetectors: [],
    thinkingDetectors: ['.loading-indicator', '.thinking-indicator', 'mat-progress-bar', 'button[aria-label="Stop response"]', 'button[aria-label="Stop"]', 'button[aria-label="停止回應"]', '.response-streaming', '[data-test-id="response-loading"]'],
    stopButtonSelectors: ['button[aria-label="Stop response"]', 'button[aria-label="Stop"]', 'button[aria-label="停止回應"]'],
  },
  grok: {
    schemaVersion: 2,
    adapterVersion: 8,
    urls: {
      app: 'https://grok.com',
      login: 'https://grok.com',
      match: ['grok.com/*'],
      ssoMatch: ['x.com/*', 'twitter.com/*', 'accounts.x.ai/*', 'auth.grokusercontent.com/*', 'auth.grok.com/*', 'challenges.cloudflare.com/*', 'accounts.google.com.tw/*', 'auth.grokipedia.com/*', 'gsi.google.com/*', 'https://www.google.com/accounts'],
    },
    inputStrategy: 'prosemirror-paste',
    doneDelayMs: 8000,
    chunkDebounceMs: 600,
    inputSelectors: ['[data-testid="chat-input"] .ProseMirror[contenteditable="true"]', '[data-testid="chat-input"] [contenteditable="true"]', '.ProseMirror[contenteditable="true"]', '[contenteditable="true"].ProseMirror', 'div.ProseMirror[contenteditable="true"]'],
    sendButtonSelectors: ['button[data-testid="chat-submit"]', 'button[aria-label="Submit"]', 'form button[type="submit"]', 'button[type="submit"]'],
    responseSelectors: ['[data-testid="assistant-message"] .response-content-markdown', '[data-testid="assistant-message"]', '.response-content-markdown', '.message-bubble.assistant'],
    loginDetectors: ['[data-testid="chat-input"] .ProseMirror[contenteditable="true"]', '.ProseMirror[contenteditable="true"]', '[data-testid="chat-submit"]'],
    loggedOutDetectors: [{ selector: 'button', textIncludes: 'Sign in' }, { selector: 'button', textIncludes: 'Sign up' }, { selector: 'button', textIncludes: 'Log in' }, { selector: 'button', textIncludes: '登入' }, { selector: 'button', textIncludes: '註冊' }, { selector: 'button', textIncludes: '登录' }, { selector: 'button', textIncludes: '注册' }, { selector: 'button', textIncludes: 'ログイン' }, { selector: 'button', textIncludes: '登録' }, { selector: 'button', textIncludes: 'Anmelden' }, { selector: 'button', textIncludes: 'Registrieren' }, '[data-testid="anon-paywall-sign-up-card"]', 'a[href^="/sign-in"]', 'a[href^="/sign-up"]'],
    thinkingDetectors: ['button[data-testid="chat-stop"]', 'button[aria-label="Stop"]', 'button[aria-label="Stop generating"]', 'button[aria-label="Stop response"]', '[data-streaming="true"]', { selector: '.thinking-container', textIncludes: 'Thinking', textExcludes: 'Thought for' }],
    stopButtonSelectors: ['button[data-testid="chat-stop"]', 'button[aria-label="Stop"]', 'button[aria-label="Stop generating"]', 'button[aria-label="Stop response"]'],
  },
  meta: {
    schemaVersion: 1,
    adapterVersion: 3,
    urls: {
      app: 'https://www.meta.ai',
      login: 'https://www.meta.ai',
      match: ['www.meta.ai/*', 'meta.ai/*'],
      ssoMatch: [
        'auth.meta.com/*',
        'auth.meta.ai/*',
        'www.facebook.com/*',
        'm.facebook.com/*',
        'facebook.com/*',
        'www.instagram.com/*',
        'instagram.com/*',
      ],
    },
    inputStrategy: 'default',
    doneDelayMs: 5000,
    chunkDebounceMs: 600,
    inputSelectors: [
      'input[aria-label="Ask Meta AI"]',
      'textarea[aria-label="Ask Meta AI"]',
      'textarea[data-ecto-composer-prehydration-input]',
      '[contenteditable="true"][aria-label="Ask Meta AI"]',
      '[contenteditable="true"][role="textbox"]',
    ],
    sendButtonSelectors: ['[data-testid="composer-send-button"]', 'button[aria-label="Send"]'],
    responseSelectors: ['[data-message-item]:not([data-user-message])', '[data-testid="assistant-message"]'],
    loginDetectors: [
      'input[aria-label="Ask Meta AI"]',
      'textarea[aria-label="Ask Meta AI"]',
      'textarea[data-ecto-composer-prehydration-input]',
      '[contenteditable="true"][aria-label="Ask Meta AI"]',
      '[contenteditable="true"][role="textbox"]',
      'button[aria-label="Send"]',
    ],
    loggedOutDetectors: [
      '[inert] input[aria-label="Ask Meta AI"]',
      '[inert] textarea[data-ecto-composer-prehydration-input]',
      '[data-testid="login-button"]',
    ],
    thinkingDetectors: ['[data-testid="composer-stop-button"]', 'button[aria-label="Stop"]'],
    stopButtonSelectors: ['[data-testid="composer-stop-button"]', 'button[aria-label="Stop"]'],
  },
};

const assertEqual = (actual, expectedValue, label) => {
  const actualJson = JSON.stringify(actual);
  const expectedJson = JSON.stringify(expectedValue);
  if (actualJson !== expectedJson) {
    throw new Error(`${label} mismatch\nactual:   ${actualJson}\nexpected: ${expectedJson}`);
  }
};

// Every adapters/<provider>.json file must have an entry in expected, and every entry a file.
const providers = Object.keys(expected);
const adapterFiles = (await readdir(adapterDir)).filter((name) => name.endsWith('.json') && name !== 'schema.json');
const adapterNames = adapterFiles.map((name) => name.slice(0, -'.json'.length)).sort();
if (JSON.stringify(adapterNames) !== JSON.stringify([...providers].sort())) {
  throw new Error(`adapters/ has ${adapterNames.join(', ')}, but the script expects ${[...providers].sort().join(', ')}`);
}
const adapters = {};
for (const provider of providers) {
  try {
    adapters[provider] = JSON.parse(await readFile(path.join(adapterDir, `${provider}.json`), 'utf8'));
  } catch (error) {
    throw new Error(`adapters/${provider}.json: ${error.message}`, { cause: error });
  }
}

for (const provider of providers) {
  const adapter = adapters[provider];
  if (!validate(adapter)) {
    throw new Error(`${provider}.json schema errors: ${JSON.stringify(validate.errors, null, 2)}`);
  }

  const spec = expected[provider];
  assertEqual(adapter.provider, provider, `${provider}.provider`);
  assertEqual(adapter.schemaVersion, spec.schemaVersion, `${provider}.schemaVersion`);
  assertEqual(adapter.adapterVersion, spec.adapterVersion, `${provider}.adapterVersion`);
  assertEqual(adapter.urls, spec.urls, `${provider}.urls`);
  assertEqual(adapter.inputStrategy, spec.inputStrategy, `${provider}.inputStrategy`);
  assertEqual(adapter.sendStrategy, 'click', `${provider}.sendStrategy`);
  assertEqual(adapter.timing.doneDelayMs, spec.doneDelayMs, `${provider}.doneDelayMs`);
  assertEqual(adapter.timing.chunkDebounceMs, spec.chunkDebounceMs, `${provider}.chunkDebounceMs`);
  assertEqual(adapter.inputSelectors, spec.inputSelectors, `${provider}.inputSelectors`);
  assertEqual(adapter.sendButtonSelectors, spec.sendButtonSelectors, `${provider}.sendButtonSelectors`);
  assertEqual(adapter.responseSelectors, spec.responseSelectors, `${provider}.responseSelectors`);
  assertEqual(adapter.loginDetectors, spec.loginDetectors, `${provider}.loginDetectors`);
  assertEqual(adapter.loggedOutDetectors ?? [], spec.loggedOutDetectors, `${provider}.loggedOutDetectors`);
  assertEqual(adapter.thinkingDetectors ?? [], spec.thinkingDetectors, `${provider}.thinkingDetectors`);
  assertEqual(adapter.stopButtonSelectors ?? [], spec.stopButtonSelectors, `${provider}.stopButtonSelectors`);
}

const grokAdapter = adapters.grok;
const legacyGrok = { ...grokAdapter, schemaVersion: 1, loggedOutDetectors: ['button[data-testid="login"]'] };
if (!validate(legacyGrok)) {
  throw new Error(`schema v1 string detector compatibility failed: ${JSON.stringify(validate.errors, null, 2)}`);
}
if (validate({ ...grokAdapter, schemaVersion: 1, loggedOutDetectors: [{ selector: 'button', textIncludes: 'Sign in' }] })) {
  throw new Error('schema v1 unexpectedly accepted an object detector in loggedOutDetectors');
}
if (validate({ ...grokAdapter, loggedOutDetectors: [{ selector: 'button', textIncludes: '' }] })) {
  throw new Error('schema unexpectedly accepted an empty detector text filter');
}

// Meta app surface stays on meta.ai. Facebook/Instagram are SSO-only so a live Log in
// redirect stays in the isolated Meta profile instead of the system browser.
const metaAdapter = adapters.meta;
assertEqual(metaAdapter.urls.match, ['www.meta.ai/*', 'meta.ai/*'], 'meta.initialSeed.appScopes');
assertEqual(
  metaAdapter.urls.ssoMatch,
  [
    'auth.meta.com/*',
    'auth.meta.ai/*',
    'www.facebook.com/*',
    'm.facebook.com/*',
    'facebook.com/*',
    'www.instagram.com/*',
    'instagram.com/*',
  ],
  'meta.initialSeed.ssoScopes',
);
assertEqual(
  metaAdapter.responseSelectors,
  ['[data-message-item]:not([data-user-message])', '[data-testid="assistant-message"]'],
  'meta.initialSeed.responseSelectors',
);
assertEqual(
  metaAdapter.thinkingDetectors,
  ['[data-testid="composer-stop-button"]', 'button[aria-label="Stop"]'],
  'meta.initialSeed.thinkingDetectors',
);
assertEqual(
  metaAdapter.stopButtonSelectors,
  ['[data-testid="composer-stop-button"]', 'button[aria-label="Stop"]'],
  'meta.initialSeed.stopButtonSelectors',
);
assertEqual(
  metaAdapter.timing,
  { doneDelayMs: 5000, chunkDebounceMs: 600, statusIntervalMs: 10000, backupPollMs: 3000 },
  'meta.initialSeed.timing',
);

// isThinking() in injected/engine.ts decides that a page is busy mainly from thinkingDetectors
// (Grok adds a built-in Stop button), and hasDetector() skips an element whose text content does
// not pass a detector's text filter: a textIncludes filter skips a Stop button whose text lacks
// those words, such as an icon-only button without text, and a textExcludes filter skips a button
// whose text contains the excluded words. The SPEC tables describe every stop list as part of the
// thinking detectors, so each stop button must be listed once and must also be a thinking detector
// without a text filter.
const unconditionalSelectors = (detectors) =>
  detectors
    .filter((detector) => typeof detector === 'string' || Object.keys(detector).every((key) => key === 'selector'))
    .map((detector) => (typeof detector === 'string' ? detector : detector.selector));
for (const provider of providers) {
  const adapter = adapters[provider];
  const stop = adapter.stopButtonSelectors ?? [];
  const thinking = unconditionalSelectors(adapter.thinkingDetectors ?? []);
  if (new Set(stop).size !== stop.length) throw new Error(`${provider}.stopButtonSelectors: a selector is listed more than once`);
  for (const selector of stop) {
    if (!thinking.includes(selector)) {
      throw new Error(`${provider}.stopButtonSelectors: ${selector} is not also a thinking detector without a text filter`);
    }
  }
}

// docs/SPEC.md §5.1 and §5.2 are the normative seed tables, and the bundled adapters must match them.
// The checker reads the Markdown source. Each table must be the only pipe table under its heading,
// with no raw HTML between the heading and the table, and must have a row for every field listed in
// specSections. A cell normally gives exact values: code spans separated by "·" or ",", the word
// "empty" for an empty list, or a whole number. Notes in parentheses and bold or italic markers are
// ignored. Only the cells in specDescribedCells may also describe values in words (for example "stop
// buttons subset"); the comment above checkDescribedCell says what is checked for those.
const specLines = (await readFile(path.join(root, 'docs', 'SPEC.md'), 'utf8')).split(/\r\n?|\n/);
// 'text', or 'fence' and 'comment' for the lines of fenced code blocks and HTML comments.
const specKinds = [];
{
  let fence = '';
  let comment = false;
  for (const line of specLines) {
    if (comment) {
      specKinds.push('comment');
      comment = !line.includes('-->');
    } else if (fence) {
      specKinds.push('fence');
      const marker = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line)?.[1] ?? '';
      if (marker.startsWith(fence[0]) && marker.length >= fence.length) fence = '';
    } else if (/^ {0,3}(`{3,}|~{3,})/.test(line)) {
      specKinds.push('fence');
      fence = /^ {0,3}(`{3,}|~{3,})/.exec(line)[1];
    } else if (/^ {0,3}<!--/.test(line)) {
      specKinds.push('comment');
      comment = !line.slice(line.indexOf('<!--') + 2).includes('-->');
    } else {
      specKinds.push('text');
    }
  }
}
const specHeadingAt = (index) =>
  specKinds[index] === 'text' && /^ {0,3}#{1,6}(?:[ \t]|$)/.test(specLines[index])
    ? specLines[index].replace(/^ {0,3}#{1,6}/, '').replace(/[ \t]#+[ \t]*$/, '').trim()
    : undefined;
const splitSpecRow = (line) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/(?<!\\)\|$/, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replace(/\\\|/g, '|'));
// A table starts with a header row (a line with a pipe, indented less than four spaces) followed by a
// delimiter row such as |---|---|. It ends at a blank line or at a line that starts another block.
const isSpecTableStart = (index) =>
  specKinds[index] === 'text' &&
  specKinds[index + 1] === 'text' &&
  /^ {0,3}[^ \t]/.test(specLines[index]) &&
  specLines[index].includes('|') &&
  /^ {0,3}[|:-]/.test(specLines[index + 1]) &&
  specLines[index + 1].includes('|') &&
  splitSpecRow(specLines[index + 1]).every((cell) => /^:?-+:?$/.test(cell));
const startsSpecBlock = (line) => /^ {0,3}(?:#{1,6}(?:[ \t]|$)|>|[-+*][ \t]|\d{1,9}[.)][ \t]|(?:[-*_][ \t]*){3,}$|<)/.test(line);

const readSpecTable = (title) => {
  const starts = specLines.flatMap((_, index) => {
    const heading = specHeadingAt(index);
    return heading === title || heading?.startsWith(`${title} `) ? [index] : [];
  });
  if (starts.length !== 1) throw new Error(`docs/SPEC.md: expected one heading "${title}", found ${starts.length}`);
  let index = starts[0] + 1;
  while (index < specLines.length && specHeadingAt(index) === undefined && !isSpecTableStart(index)) {
    if (specKinds[index] !== 'fence' && /^ {0,3}</.test(specLines[index])) {
      throw new Error(`docs/SPEC.md "${title}": line ${index + 1} starts raw HTML above the table. The checker reads the Markdown source and cannot tell what HTML hides, so keep the text between the heading and the table free of HTML`);
    }
    index += 1;
  }
  if (index >= specLines.length || specHeadingAt(index) !== undefined) throw new Error(`docs/SPEC.md: no table under "${title}"`);
  const header = splitSpecRow(specLines[index]);
  if (splitSpecRow(specLines[index + 1]).length !== header.length) {
    throw new Error(`docs/SPEC.md "${title}": the delimiter row does not have the ${header.length} cells of the header row`);
  }
  const rows = [];
  for (index += 2; index < specLines.length && specLines[index].trim() !== ''; index += 1) {
    if (/^(?: {4}| {0,3}\t)/.test(specLines[index])) {
      throw new Error(`docs/SPEC.md "${title}": line ${index + 1} is indented like a code block, so Markdown may end the table above it. Remove the indentation`);
    }
    if (specKinds[index] !== 'text' || startsSpecBlock(specLines[index])) {
      if (specHeadingAt(index) === undefined && specLines[index].includes('|')) {
        throw new Error(`docs/SPEC.md "${title}": cannot tell whether line ${index + 1} belongs to the table. Put a blank line after the table`);
      }
      break;
    }
    const row = splitSpecRow(specLines[index]);
    if (row.length !== header.length) {
      throw new Error(`docs/SPEC.md "${title}": row "${row[0]}" on line ${index + 1} has ${row.length} cells, expected ${header.length}`);
    }
    rows.push(row);
  }
  for (; index < specLines.length && specHeadingAt(index) === undefined; index += 1) {
    if (isSpecTableStart(index)) throw new Error(`docs/SPEC.md "${title}": a second table starts on line ${index + 1}. Keep one table under the heading`);
  }
  return { header, rows };
};

const specSections = [
  {
    title: '5.1 Normative seed adapters',
    providers: ['chatgpt', 'claude', 'gemini', 'grok'],
    fields: ['schemaVersion', 'adapterVersion', 'urls.app', 'urls.match', 'urls.ssoMatch', 'inputSelectors', 'sendButtonSelectors', 'responseSelectors', 'loginDetectors', 'loggedOutDetectors', 'thinkingDetectors', 'stopButtonSelectors', 'inputStrategy', 'doneDelayMs', 'chunkDebounceMs'],
    aliases: {},
  },
  {
    title: '5.2 Optional Meta AI standby adapter',
    providers: ['meta'],
    fields: ['schemaVersion', 'adapterVersion', 'urls.app', 'urls.login', 'urls.match', 'urls.ssoMatch', 'inputSelectors', 'sendButtonSelectors', 'responseSelectors', 'loginDetectors', 'loggedOutDetectors', 'thinkingDetectors', 'stopButtonSelectors', 'inputStrategy', 'doneDelayMs'],
    aliases: { thinking: 'thinkingDetectors', stop: 'stopButtonSelectors' },
  },
];
{
  const covered = specSections.flatMap((section) => section.providers).sort();
  if (JSON.stringify(covered) !== JSON.stringify([...providers].sort())) {
    throw new Error(`specSections covers ${covered.join(', ')}, but the script expects ${[...providers].sort().join(', ')}`);
  }
}
const specFields = {
  schemaVersion: (adapter) => adapter.schemaVersion,
  adapterVersion: (adapter) => adapter.adapterVersion,
  'urls.app': (adapter) => adapter.urls.app,
  'urls.login': (adapter) => adapter.urls.login,
  'urls.match': (adapter) => adapter.urls.match,
  'urls.ssoMatch': (adapter) => adapter.urls.ssoMatch ?? [],
  inputSelectors: (adapter) => adapter.inputSelectors,
  sendButtonSelectors: (adapter) => adapter.sendButtonSelectors,
  responseSelectors: (adapter) => adapter.responseSelectors,
  loginDetectors: (adapter) => adapter.loginDetectors,
  loggedOutDetectors: (adapter) => adapter.loggedOutDetectors ?? [],
  thinkingDetectors: (adapter) => adapter.thinkingDetectors ?? [],
  stopButtonSelectors: (adapter) => adapter.stopButtonSelectors ?? [],
  inputStrategy: (adapter) => adapter.inputStrategy,
  doneDelayMs: (adapter) => adapter.timing.doneDelayMs,
  chunkDebounceMs: (adapter) => adapter.timing.chunkDebounceMs,
};
// The only cells that may describe values in words, as SPEC.md writes them today.
const specDescribedCells = new Set([
  'chatgpt.stopButtonSelectors', // "the 4 stop-button selectors above"
  'claude.stopButtonSelectors', // "the 3 `button[aria-label*=Stop]` selectors"
  'gemini.thinkingDetectors', // "... · stop buttons (en + zh-TW ...) · ..."
  'gemini.stopButtonSelectors', // "stop buttons subset (en + zh-TW)"
  'grok.loggedOutDetectors', // "localized `button` text detectors for sign-in/sign-up ... · ..."
  'grok.thinkingDetectors', // "stop buttons (grok.ts:38-43) · ..."
  'grok.stopButtonSelectors', // "stop buttons subset"
  'grok.doneDelayMs', // "**8000**. Do not reduce: ..."
  'meta.loginDetectors', // "the enabled composer selectors above · ..."
  'meta.loggedOutDetectors', // "inert input/textarea variants · ..."
  'meta.thinkingDetectors', // "composer stop test id · ..." (row "thinking / stop")
  'meta.stopButtonSelectors',
]);

const assertSpec = (adapterValue, specValue, where) => {
  if (JSON.stringify(adapterValue) !== JSON.stringify(specValue)) {
    throw new Error(`${where} mismatch\nadapter: ${JSON.stringify(adapterValue)}\nSPEC.md: ${JSON.stringify(specValue)}`);
  }
};

// Markdown code spans: a run of backticks opens a span that the next run of the same length closes.
// Returns the index of that closing run, or -1.
const closingBackticks = (value, from, length) => {
  for (let index = value.indexOf('`', from); index >= 0; index = value.indexOf('`', index)) {
    let end = index;
    while (value[end] === '`') end += 1;
    if (end - index === length) return index;
    index = end;
  }
  return -1;
};
const backtickRun = (value, index) => /^`+/.exec(value.slice(index))[0].length;

// Splits "`1` / `3`" into the values for a row such as "schemaVersion / adapterVersion". A slash
// outside code spans and notes separates values when it has spaces around it or sits between two
// code spans. A slash without spaces, as in "input/textarea", is part of the text. A slash with a
// space on one side only is ambiguous and fails.
const splitSpecCell = (cell, where) => {
  const parts = [];
  let start = 0;
  let depth = 0;
  let codeEnd = -1;
  for (let index = 0; index < cell.length; index += 1) {
    const char = cell[index];
    if (char === '\\') {
      index += 1;
    } else if (char === '`') {
      const length = backtickRun(cell, index);
      const close = closingBackticks(cell, index + length, length);
      if (close < 0) {
        index += length - 1;
        continue;
      }
      index = close + length - 1;
      codeEnd = close + length;
    } else if (char === '(') {
      depth += 1;
    } else if (char === ')' && depth > 0) {
      depth -= 1;
    } else if (char === '/' && depth === 0) {
      const spaceBefore = /\s/.test(cell[index - 1] ?? '');
      const spaceAfter = /\s/.test(cell[index + 1] ?? '');
      if ((spaceBefore && spaceAfter) || (codeEnd === index && cell[index + 1] === '`')) {
        parts.push(cell.slice(start, index).trim());
        start = index + 1;
      } else if (spaceBefore !== spaceAfter) {
        throw new Error(`${where}: "${cell}" has a slash with a space on one side only. Put spaces on both sides of a slash that separates values`);
      }
    }
  }
  parts.push(cell.slice(start).trim());
  return parts;
};

// Whether raw HTML or an autolink starts at value[index], as CommonMark reads them: a tag such as <br>,
// <b class="x">, <br title="a < b"> or </b>, a comment or CDATA section (even an unclosed one), a
// declaration, a processing instruction, or <https://example.com> or <name@example.com>. Text such as
// "<v10", "a < b" or "<v10 && >v8" is not a tag, because "&&" cannot be an attribute name. Where
// CommonMark and markdown-it differ, both readings count as HTML: whitespace between attributes is
// any whitespace, as in markdown-it, and an unquoted attribute value may hold any character except
// spaces, tabs, line endings, quotes, "=", "<", ">" and "`", as in CommonMark.
const htmlAttribute = String.raw`\s+[A-Za-z_:][A-Za-z0-9_.:-]*(?:\s*=\s*(?:[^"'=<>${'`'} \t\n\r]+|'[^']*'|"[^"]*"))?`;
const rawHtmlStart = new RegExp(
  String.raw`^<(?:!--|!\[CDATA\[|![A-Za-z][^>]*>|\?[\s\S]*?\?>|[A-Za-z][A-Za-z0-9-]*(?:${htmlAttribute})*\s*\/?>|\/[A-Za-z][A-Za-z0-9-]*\s*>|[A-Za-z][A-Za-z0-9+.-]{1,31}:[^ \t\n\r\f<>]*>|[^ \t\n\r\f<>@]+@[^ \t\n\r\f<>]+>)`,
);
const rawHtmlAt = (value, index) => rawHtmlStart.test(value.slice(index));

// Reads a cell value the way Markdown does and drops notes in parentheses, with any code spans inside
// them. Returns the code spans and the text around them: pieces[0], spans[0], pieces[1], ...
// - A dropped note leaves a space where it separated two words or numbers, so "30 (was 2500)00" reads
//   as "30 00", not 3000. Before punctuation, a closing bold or italic marker or the end of the cell,
//   the space before the note goes too, so "**8000** (was 5000). Do not" reads as "**8000**. Do not".
// - Bold or italic markers around the note alone go with it, as in "**8000** *(was 5000)*.".
// - Markers at the start of the cell or after a space that open right before a note, and do not close
//   right after it, open emphasis that goes on after the note. The text after the note joins them, so
//   "**(was 5000) 8000**" reads as "**8000**".
// As in CommonMark, U+0000 reads as U+FFFD. Raw HTML and autolinks fail, because the checker cannot
// tell what they show. So does anything written like a character reference, such as &times;, even
// &Mac;, which HTML does not define: telling them apart would need HTML's list of names.
const characterReference = /^&(?:#[0-9]{1,7}|#[Xx][0-9A-Fa-f]{1,6}|[A-Za-z][A-Za-z0-9]{1,31});/;
const readSpecValue = (source, where) => {
  const value = source.replaceAll('\0', '\uFFFD');
  const spans = [];
  const pieces = [''];
  let depth = 0;
  let noteMarkers = '';
  let noteOpens = false;
  const endNote = (index) => {
    let next = index + 1;
    let piece = pieces[pieces.length - 1];
    if (noteMarkers !== '' && value.startsWith([...noteMarkers].reverse().join(''), next)) {
      piece = piece.slice(0, -noteMarkers.length);
      next += noteMarkers.length;
    } else if (noteOpens) {
      while (/\s/.test(value[next] ?? '')) next += 1;
      return next - 1;
    }
    piece = piece.replace(/\s+$/, '');
    if (next < value.length && !/[\s.,;:!?)\]*_]/.test(value[next])) piece += ' ';
    pieces[pieces.length - 1] = piece;
    return next - 1;
  };
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index];
    if (char === '`') {
      const length = backtickRun(value, index);
      const close = closingBackticks(value, index + length, length);
      if (close < 0) throw new Error(`${where}: a backtick in "${value}" has no closing backtick`);
      let code = value.slice(index + length, close);
      if (/^ [\s\S]*[^ ][\s\S]* $/.test(code)) code = code.slice(1, -1);
      if (depth === 0) {
        spans.push(code);
        pieces.push('');
      }
      index = close + length - 1;
    } else if (char === '\\' && index + 1 < value.length) {
      if (depth === 0) pieces[pieces.length - 1] += value.slice(index, index + 2);
      index += 1;
    } else if (char === '<' && rawHtmlAt(value, index)) {
      throw new Error(`${where}: "${value}" contains raw HTML or an autolink. The checker reads the Markdown source and cannot tell what it shows, so write values in code spans`);
    } else if (char === '&' && characterReference.test(value.slice(index))) {
      const reference = characterReference.exec(value.slice(index))[0];
      throw new Error(`${where}: "${value}" contains ${reference}, which may be a character reference. The checker reads the Markdown source and cannot tell what it shows, so write the character itself, or escape the ampersand with a backslash`);
    } else if (char === '(') {
      // Bold or italic markers right before the note, after a space or at the start of the text, may
      // wrap the note alone; endNote drops them if the matching markers follow the note. Markers at the
      // start of the cell or after a space can only open emphasis; right after a code span they may
      // close it instead.
      if (depth === 0) {
        const markers = /(?:^|\s)([*_]{1,3})$/.exec(pieces[pieces.length - 1]);
        noteMarkers = markers?.[1] ?? '';
        noteOpens = markers !== null && (markers[0] !== markers[1] || pieces.length === 1);
      }
      depth += 1;
    } else if (char === ')' && depth > 0) {
      depth -= 1;
      if (depth === 0) index = endNote(index);
    } else if (depth === 0) {
      pieces[pieces.length - 1] += char;
    }
  }
  if (depth > 0) throw new Error(`${where}: unclosed parenthesis in "${value}"`);
  if (spans.length === 0 && pieces[0].replace(/[*_\s]/g, '') === '') throw new Error(`${where}: the cell gives no value. Write empty for an empty list`);
  return { value, spans, pieces };
};

// Exact values: the word "empty", or code spans separated by "·" or ",". Bold or italic markers and
// a final period are allowed. Returns undefined for anything else.
const readExactList = ({ spans, pieces }) => {
  const formatting = (text) => text.replace(/[*_\s]/g, '');
  const last = formatting(pieces.at(-1)).replace(/\.$/, '');
  if (spans.length === 0) return last.toLowerCase() === 'empty' ? [] : undefined;
  if (formatting(pieces[0]) !== '' || last !== '') return undefined;
  return pieces.slice(1, -1).every((piece) => ['·', ','].includes(formatting(piece))) ? spans : undefined;
};
// Whether the text outside code spans and notes has a word, as a cell that describes values needs. The
// keyword "empty" does not count, with or without bold or italic markers, so "empty,", "empty ·" or
// "_empty_;" is a broken list rather than a description.
const hasWords = ({ pieces }) =>
  pieces.some((piece) => /\p{L}/u.test(piece.replace(/[*_]/g, ' ').replace(/(?<![\p{L}\p{N}])empty(?![\p{L}\p{N}])/giu, '')));

// In text whose code spans come as \uE000code\uE000, maskCode keeps only whether each code span holds a
// number character (\uE0001\uE000) or not (\uE000x\uE000), so a period inside a code span cannot end a sentence.
// A number is any number character, such as 2, ２ or ②, in the text or in a code span, so `x 2`
// and `grok.ts:92` count as numbers.
const maskCode = (text) => text.replace(/\uE000([^\uE000]*)\uE000/gu, (span, code) => (/\p{N}/u.test(code) ? '\uE0001\uE000' : '\uE000x\uE000'));
// A sentence ends at a period, semicolon or colon that has no whitespace before it and whitespace
// after it, with any closing quotes or brackets between the mark and the whitespace. So "ms. Round 5"
// and "“ms.” Round 5" end a sentence after "ms", but "ms . 2", "ms : 2" (a division sign) and "ms.`5`"
// do not. Bold or italic markers must close before the mark: in "ms.* 2" the asterisk may be a literal
// character, so "*ms.* Round 5" does not end a sentence either. A mark inside a code span never ends
// one (see maskCode). An abbreviation such as "e.g." also ends it.
const sentenceEnd = /(?<=\S)[.;:]["'\p{Pe}\p{Pf}]*\s/u;
// Whether text has a number before its sentence ends.
const sentenceHasNumber = (text) => {
  const masked = maskCode(text);
  const end = masked.search(sentenceEnd);
  return /\p{N}/u.test(end < 0 ? masked : masked.slice(0, end));
};

// A whole number such as 3000, `9`, **8000**, ***9***, **`9`**, 9., **9.**, **9**. or **_9_.**: bold
// and italic markers may wrap it if they close in reverse order, and a period, comma, semicolon or
// colon may sit inside or after the closing markers. An exact cell may end with a period and nothing
// else. In a cell listed in specDescribedCells, text may follow the number:
// - after a period, semicolon or colon, which ends the sentence, anything, even other numbers;
// - otherwise words, directly, after a comma or after a spaced dash. The first word may follow
//   opening quotes, brackets, bold or italic markers, or start a code span. The rest of that sentence
//   (see sentenceEnd) must not contain another number, so "8000 / 2", "8000, 9000", "8000 x **2**",
//   "8000 `x 2`" and "8000 to 9000" fail. The checker does not read number words such as "two".
const readSpecNumber = ({ value, spans, pieces }, described, where) => {
  // The text below marks code spans with U+E000 (see maskCode), so the cell must not contain it outside notes.
  if ([...pieces, ...spans].some((part) => part.includes('\uE000'))) {
    throw new Error(`${where}: "${value}" contains U+E000, a private-use character that the checker uses internally`);
  }
  const text = pieces.map((piece, index) => (index === 0 ? piece : `\uE000${spans[index - 1]}\uE000${piece}`)).join('').trim();
  const match =
    /^(?<open>[*_]{0,3})(?<code>\uE000?)(?<number>\d+)\k<code>(?<close>[*_]{0,3})(?<punct>[.,;:]?)(?<closeAfter>[*_]{0,3})(?<rest>(?:\s[\s\S]*)?)$/.exec(
      text,
    );
  const { open, number, close, punct, closeAfter, rest } = match?.groups ?? {};
  if (!match || close + closeAfter !== [...open].reverse().join('')) throw new Error(`${where}: expected a whole number, got "${value}"`);
  if (!described) {
    if (rest !== '' || !['', '.'].includes(punct)) throw new Error(`${where}: unexpected text after the number in "${value}"`);
    return Number(number);
  }
  if (['.', ';', ':'].includes(punct)) return Number(number);
  const words = /^\s*(?:[-–—]\s+)?[\p{Ps}\p{Pi}"'*_]*\uE000?\p{L}/u;
  if ((punct === ',' || rest !== '') && !words.test(rest)) {
    throw new Error(`${where}: "${value}" follows the number with something other than words, such as arithmetic, a range or a list. Give the value as one number and explain it in words`);
  }
  if (sentenceHasNumber(rest)) {
    const masked = maskCode(rest);
    const markers = /(?<=\S)[.;:]["'\p{Pe}\p{Pf}]*[*_]+["'\p{Pe}\p{Pf}]*\s/u.test(masked.slice(0, masked.search(/\p{N}/u)))
      ? '. Bold or italic markers must close before the period, semicolon or colon that ends a sentence, as in "*ms*."'
      : '';
    throw new Error(`${where}: "${value}" has another number in the sentence that gives the value. Give the value as one number, and put other numbers in a note or a new sentence${markers}`);
  }
  return Number(number);
};

// "{selector: ".thinking-container", textIncludes: "Thinking"}" in a cell names a detector object.
// The properties may come in any order, and their names may be quoted.
const readDetectorSpan = (span, where) => {
  if (!span.trimStart().startsWith('{')) return span;
  const body = /^\s*\{([\s\S]*)\}\s*$/.exec(span)?.[1]?.trim();
  if (body === undefined) throw new Error(`${where}: cannot read the detector ${span}`);
  const detector = {};
  const property = /(?:"([A-Za-z]+)"|([A-Za-z]+))\s*:\s*("(?:[^"\\]|\\.)*")\s*(?:,\s*|$)/y;
  while (property.lastIndex < body.length) {
    const match = property.exec(body);
    if (!match) throw new Error(`${where}: cannot read the detector ${span}`);
    const name = match[1] ?? match[2];
    if (!['selector', 'textIncludes', 'textExcludes'].includes(name) || Object.hasOwn(detector, name)) {
      throw new Error(`${where}: the detector ${span} has an unknown or repeated property "${name}"`);
    }
    try {
      detector[name] = JSON.parse(match[3]);
    } catch {
      throw new Error(`${where}: cannot read the ${name} text ${match[3]} in the detector ${span}`);
    }
  }
  if (typeof detector.selector !== 'string') throw new Error(`${where}: the detector ${span} has no selector`);
  return detector;
};
const detectorKey = (detector) =>
  JSON.stringify(typeof detector === 'string' ? detector : Object.entries(detector).sort(([a], [b]) => a.localeCompare(b)));
const showDetector = (detector) => (typeof detector === 'string' ? detector : JSON.stringify(detector));
// A selector named in words ("localized `button` text detectors") may stand for detectors that add a
// text filter to it. A named detector object must match exactly.
const namesDetector = (entry, named) =>
  typeof named === 'string'
    ? (typeof entry === 'string' ? entry : entry.selector) === named
    : typeof entry === 'object' && detectorKey(entry) === detectorKey(named);

// The attributes whose values HTML compares without regard to ASCII case in selectors (HTML Standard,
// "Case-sensitivity of selectors"), such as type in button[type=BUTTON]. This holds only on HTML
// elements: on SVG or MathML elements, such as svg[color=red], the values keep their case.
const caseInsensitiveAttributes = new Set([
  'accept', 'accept-charset', 'align', 'alink', 'axis', 'bgcolor', 'charset', 'checked', 'clear', 'codetype', 'color', 'compact',
  'declare', 'defer', 'dir', 'direction', 'disabled', 'enctype', 'face', 'frame', 'hreflang', 'http-equiv', 'lang', 'language',
  'link', 'media', 'method', 'multiple', 'nohref', 'noresize', 'noshade', 'nowrap', 'readonly', 'rel', 'rev', 'rules', 'scope',
  'scrolling', 'selected', 'shape', 'target', 'text', 'type', 'valign', 'valuetype', 'vlink',
]);
// Reads a compound selector: an optional tag name, then class names, IDs and attribute tests, such as
// button.small[aria-label="Stop"]. Returns undefined for anything else. Whitespace is CSS whitespace
// (space, tab, LF, CR, FF), so a no-break space is part of a name or value, as in CSS. An attribute
// value without quotes must be a CSS name: ASCII letters, digits, "_", "-" and any character outside
// ASCII, not starting with a digit or with "-" and a digit. A quoted value must not contain a
// backslash. So a CSS comment or escape, as in [aria-label*=Halt/*Stop*/], makes the selector
// unreadable instead of being read as part of the value. Each attribute test keeps its value as
// written and, as folded, the value that HTML compares on an HTML element: lowercased for the
// attributes in caseInsensitiveAttributes.
const readCompoundSelector = (selector) => {
  const match = /^[ \t\n\r\f]*([a-z][\w-]*|\*)?((?:\.[\w-]+|#[\w-]+|\[[^\][]*\])*)[ \t\n\r\f]*$/i.exec(selector);
  if (!match || (!match[1] && !match[2])) return undefined;
  const element = { tag: match[1] === '*' ? undefined : match[1]?.toLowerCase(), named: false, tests: [] };
  let read = '';
  for (const part of match[2].matchAll(
    /\.[\w-]+|#[\w-]+|\[[ \t\n\r\f]*([\w-]+)[ \t\n\r\f]*(?:([~|^$*]?=)[ \t\n\r\f]*(?:"([^"\\]*)"|'([^'\\]*)'|((?:--|-?(?:[A-Za-z_]|\P{ASCII}))(?:[\w-]|\P{ASCII})*))[ \t\n\r\f]*)?\]/gu,
  )) {
    read += part[0];
    if (part[1] === undefined) {
      element.named = true;
      continue;
    }
    const name = part[1].toLowerCase();
    const value = part[3] ?? part[4] ?? part[5];
    const folded = value !== undefined && caseInsensitiveAttributes.has(name) ? value.replace(/[A-Z]/g, (letter) => letter.toLowerCase()) : value;
    element.tests.push({ name, operator: part[2], value, folded });
  }
  return read === match[2] ? element : undefined;
};
// A pattern such as button[aria-label*=Stop]: a tag name, attribute tests, or both.
const readSelectorPattern = (span) => {
  const pattern = readCompoundSelector(span);
  return pattern && !pattern.named ? pattern : undefined;
};
// Whether an attribute value passes an attribute test, by CSS rules: an empty value never passes *=,
// ^= or $=, and ~= compares whitespace-separated words.
const passesTest = (value, test) =>
  test.operator === '=' ? value === test.value
  : test.operator === '~=' ? test.value !== '' && !/[ \t\n\r\f]/.test(test.value) && value.split(/[ \t\n\r\f]+/).includes(test.value)
  : test.operator === '|=' ? value === test.value || value.startsWith(`${test.value}-`)
  : test.value === '' ? false
  : test.operator === '^=' ? value.startsWith(test.value)
  : test.operator === '$=' ? value.endsWith(test.value)
  : value.includes(test.value);
// Whether every value that passes a selector's own test, such as [aria-label^="Stop gen"], also
// passes a pattern's test, such as [aria-label*=Stop]. Returns true, or false when the checker cannot
// tell.
const ownTestImplies = (own, test) => {
  if (own.value === '' || test.value === '') return false;
  if (own.operator === test.operator && own.value === test.value) return true;
  const contains = ['*=', '^=', '$=', '|='].includes(own.operator) || (own.operator === '~=' && !/[ \t\n\r\f]/.test(own.value));
  if (test.operator === '*=') return contains && own.value.includes(test.value);
  if (test.operator === '^=') return ['^=', '|='].includes(own.operator) && own.value.startsWith(test.value);
  if (test.operator === '$=') return own.operator === '$=' && own.value.endsWith(test.value);
  if (test.operator === '|=') return own.operator === '|=' && own.value.startsWith(`${test.value}-`);
  return false;
};
// Whether a thinking detector is one of the selectors that a pattern describes: true when it is
// written as a compound selector with the pattern's tag and attribute tests that guarantee every test
// of the pattern, false when it fails one of them, and undefined when the checker cannot tell.
// An exact value that fails another test of the selector on the same attribute, as in
// [aria-label^="Send"][aria-label="Stop"], means that the selector matches nothing. Then the answer is
// never true, whichever attribute the contradiction is on and whatever the pattern tests.
// A selector does not say whether it matches HTML elements, SVG elements or both, and HTML ignores the
// case of some values on HTML elements only (see caseInsensitiveAttributes). So the checker reads the
// values as written and as HTML compares them, and cannot tell when the two readings disagree.
const compoundFits = (element, pattern) => {
  let unknown = element.tests.some(
    (exact) => exact.operator === '=' && element.tests.some((test) => test.name === exact.name && test.operator !== undefined && !passesTest(exact.value, test)),
  );
  for (const test of pattern.tests) {
    const own = element.tests.filter((candidate) => candidate.name === test.name);
    if (own.length === 0) {
      if (element.named && (test.name === 'class' || test.name === 'id')) unknown = true;
      else return false;
      continue;
    }
    if (test.operator === undefined) continue;
    const exact = own.filter((candidate) => candidate.operator === '=');
    if (exact.length > 0) {
      if (!exact.every((candidate) => passesTest(candidate.value, test))) return false;
      continue;
    }
    if (!own.some((candidate) => candidate.operator !== undefined && ownTestImplies(candidate, test))) unknown = true;
  }
  if (pattern.tag && pattern.tag !== element.tag) return false;
  return unknown ? undefined : true;
};
const foldValues = (compound) => ({ ...compound, tests: compound.tests.map((test) => ({ ...test, value: test.folded })) });
const selectorFitsPattern = (selector, pattern) => {
  const element = readCompoundSelector(selector);
  if (!element) return undefined;
  const asWritten = compoundFits(element, pattern);
  return asWritten === compoundFits(foldValues(element), foldValues(pattern)) ? asWritten : undefined;
};

// A cell listed in specDescribedCells names some values in code spans and describes others in
// words. The checker confirms that the adapter has the named values in the order given and at least
// one value more. It does not check what the words claim, except in a stop-button cell:
// - A number in the words is the number of stop selectors and replaces the "one value more" rule.
//   It must be written with the digits 0-9: other number characters, such as ②, and a second number,
//   as in "4 + 4", fail. An English number word (see numberWords) fails too, even next to a number in
//   digits, so that a count in words, as in "both", "4 dozen" or "4 + two", is never left unchecked.
//   Notes and code spans are not read, so "(for both locales)" passes. A digit does not join a number
//   word, so "4dozen" fails as "dozen".
// - A code span that is not one of the stop selectors must be a pattern such as
//   button[aria-label*=Stop] that picks exactly the stop selectors out of the thinking detectors
//   without a text filter. A stop-button cell with a number and a single code span, such as "the 3
//   `button[aria-label*=Stop]` selectors", always reads the span as such a pattern, even when the
//   span is also one of the stop selectors.
const numberWords =
  /(?<!\p{L})(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|dozen|both|single|pair|couple)(?!\p{L})/iu;
const checkDescribedCell = ({ value, spans, pieces }, field, actual, adapter, where) => {
  let position = 0;
  let named = 0;
  let counted = false;
  const listed = new Set();
  const nameOnce = (detector) => {
    if (listed.has(detectorKey(detector))) throw new Error(`${where}: the cell names ${showDetector(detector)} more than once`);
    listed.add(detectorKey(detector));
  };
  if (field === 'stopButtonSelectors') {
    const words = pieces.join(' ');
    if (/(?![0-9])\p{N}/u.test(words)) {
      throw new Error(`${where}: "${value}" has a number character other than the digits 0-9. Write the number of stop selectors with the digits 0-9`);
    }
    // Every run of digits counts, so "4 + 4" or "4.4" states two numbers rather than one 4.
    const counts = words.match(/\d+/g) ?? [];
    const numberWord = numberWords.exec(words.replace(/[*_]/g, ' '));
    if (numberWord) {
      throw new Error(`${where}: "${value}" uses the number word "${numberWord[0]}". Give the number of stop selectors with the digits 0-9, as in "the 3 stop buttons", and put any other number words in a note`);
    }
    if (counts.length > 1) {
      throw new Error(`${where}: the words state more than one number (${counts.join(', ')}). A number in a stop-button cell is read as the number of stop selectors`);
    }
    if (counts.length === 1 && Number(counts[0]) !== actual.length) {
      throw new Error(`${where}: the table says ${counts[0]} selectors, the adapter lists ${actual.length}`);
    }
    counted = counts.length === 1;
    const onePattern = counted && spans.length === 1;
    for (const span of spans) {
      const found = onePattern ? -1 : actual.indexOf(span);
      if (found >= 0) {
        nameOnce(span);
        if (found < position) throw new Error(`${where}: the adapter lists ${span} out of the order in the table`);
        position = found + 1;
        named += 1;
        continue;
      }
      const pattern = readSelectorPattern(span);
      const why = onePattern ? '. A stop-button cell with a number and one code span reads the span as a pattern for all the stop selectors' : '';
      if (!pattern) {
        throw new Error(
          onePattern
            ? `${where}: the checker cannot read ${span} as a pattern such as button[aria-label*=Stop]${why}`
            : `${where}: ${span} is not a stop selector of the adapter, and the checker cannot read it as a pattern such as button[aria-label*=Stop]`,
        );
      }
      const picked = [];
      for (const selector of unconditionalSelectors(adapter.thinkingDetectors ?? [])) {
        const fits = selectorFitsPattern(selector, pattern);
        if (fits === undefined) throw new Error(`${where}: cannot tell whether the thinking detector ${selector} is one of the ${span} selectors`);
        if (fits && !picked.includes(selector)) picked.push(selector);
      }
      if (picked.length === 0 || picked.length !== actual.length || !actual.every((selector) => picked.includes(selector))) {
        throw new Error(`${where}: the thinking detectors without a text filter that match ${span} (${JSON.stringify(picked)}) are not the stop selectors ${JSON.stringify(actual)}${why}`);
      }
    }
  } else {
    for (const detector of spans.map((span) => readDetectorSpan(span, where))) {
      nameOnce(detector);
      const found = actual.findIndex((entry, index) => index >= position && namesDetector(entry, detector));
      if (found < 0) {
        const anywhere = actual.some((entry) => namesDetector(entry, detector));
        throw new Error(`${where}: the adapter ${anywhere ? 'lists' : 'lacks'} ${showDetector(detector)}${anywhere ? ' out of the order in the table' : ''}`);
      }
      position = found + 1;
      named += 1;
    }
  }
  if (!counted && actual.length <= named) {
    throw new Error(`${where}: the cell describes values in words besides the ${named} it names, but the adapter lists only ${actual.length}. Give the exact list instead`);
  }
};

let specExactCells = 0;
let specDescribedCount = 0;
for (const { title, providers: sectionProviders, fields: requiredFields, aliases } of specSections) {
  const section = `SPEC §${title.split(' ')[0]}`;
  const { header, rows } = readSpecTable(title);
  assertSpec(['Field', ...sectionProviders], header, `${section} header`);
  const seen = new Set();
  for (const [label, ...cells] of rows) {
    const fields = label.split('/').map((field) => (Object.hasOwn(aliases, field.trim()) ? aliases[field.trim()] : field.trim()));
    for (const field of fields) {
      if (!requiredFields.includes(field)) throw new Error(`${section}: unexpected field "${field}" in row "${label}"`);
      if (seen.has(field)) throw new Error(`${section}: field "${field}" appears in more than one row`);
      seen.add(field);
    }
    for (const [index, provider] of sectionProviders.entries()) {
      const adapter = adapters[provider];
      const parts = fields.length > 1 ? splitSpecCell(cells[index], `${section} ${provider} "${label}"`) : [cells[index]];
      if (parts.length !== 1 && parts.length !== fields.length) {
        throw new Error(`${section} ${provider} "${label}": expected 1 or ${fields.length} values separated by " / ", got ${parts.length}`);
      }
      for (const [fieldIndex, field] of fields.entries()) {
        const where = `${section} ${provider} ${field}`;
        // One value without " / " applies to every field of its row.
        const cell = readSpecValue(parts.length === 1 ? parts[0] : parts[fieldIndex], where);
        const described = specDescribedCells.has(`${provider}.${field}`);
        const actual = specFields[field](adapter);
        if (actual === undefined) throw new Error(`${where}: the adapter has no value`);
        if (typeof actual === 'number') {
          assertSpec(actual, readSpecNumber(cell, described, where), where);
          specExactCells += 1;
          continue;
        }
        const list = readExactList(cell);
        if (typeof actual === 'string') {
          if (list?.length !== 1) throw new Error(`${where}: expected one exact value in a code span, got "${cell.value}"`);
          assertSpec(actual, list[0], where);
          specExactCells += 1;
          continue;
        }
        if (list) {
          const listed = list.map((span) => readDetectorSpan(span, where));
          if (JSON.stringify(listed.map(detectorKey)) !== JSON.stringify(actual.map(detectorKey))) assertSpec(actual, listed, where);
          specExactCells += 1;
          continue;
        }
        if (!described || !hasWords(cell)) {
          throw new Error(
            `${where}: "${cell.value}" is not a list of exact values (code spans separated by "·" or ",", or empty). ` +
              (described ? 'A cell that describes values in words needs words outside code spans and notes' : 'Only the cells in specDescribedCells may describe values in words'),
          );
        }
        checkDescribedCell(cell, field, actual, adapter, where);
        specDescribedCount += 1;
      }
    }
  }
  const missing = requiredFields.filter((field) => !seen.has(field));
  if (missing.length > 0) throw new Error(`${section}: no row for ${missing.join(', ')}`);
}

console.log(`SPEC §5.1 and §5.2 seed tables match the bundled adapters (${specExactCells} exact cells, ${specDescribedCount} cells that describe some values in words).`);
console.log('Adapter schema and bundled seed checks passed.');
