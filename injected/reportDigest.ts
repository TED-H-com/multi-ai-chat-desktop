export interface ReportElement {
  tagName: string;
  parentElement?: ReportElement | null;
  getAttribute(name: string): string | null;
  textContent: string | null;
  value?: string;
}

export interface ReportEnv {
  href: string;
  appVersion: string;
  querySelectorAll(selector: string): ReportElement[];
}

export interface FieldHealth {
  field: string;
  matched: string[];
  missed: string[];
  counts?: { matched: number; total: number };
  state: 'available' | 'missing' | 'not-rendered';
  reason?: 'composer-empty' | 'new-session';
}

export interface CandidateSummary {
  tag: string;
  attrs: Record<string, string>;
  textLength: number;
}

export interface ReportDigest {
  provider: string;
  displayName: string;
  adapterVersion: number;
  appVersion: string;
  path: string;
  pageContext: 'new-session' | 'conversation' | 'unknown';
  composerHasText: boolean;
  fields: FieldHealth[];
  firstMissingField?: string;
  candidates: CandidateSummary[];
}

interface AdapterLike {
  provider: string;
  displayName?: string;
  adapterVersion: number;
  inputSelectors?: string[];
  sendButtonSelectors?: string[];
  responseSelectors?: string[];
  loginDetectors?: string[];
}

export const CANDIDATE_TAGS = ['input', 'textarea', 'button', 'div', 'span', 'article', 'section', 'model-response', 'message-content'];
export const CANDIDATE_ATTRS = ['id', 'class', 'data-testid'];
const REGION_ATTRS = [...CANDIDATE_ATTRS, 'aria-label', 'aria-labelledby', 'name', 'type', 'autocomplete', 'title', 'href'];
const CONTAINER_CLASS = /^@(?:container(?:\/[\w-]+)?|[\w-]+(?:\/[\w-]+)?:[^@]+)$/;
const CANDIDATE_PROBES: Record<string, string[]> = {
  inputSelectors: ['textarea', '[contenteditable="true"]', '[role="textbox"]'],
  sendButtonSelectors: ['button', '[role="button"]'],
  responseSelectors: [
    'model-response',
    'message-content',
    'article',
    '[data-message-author-role]',
    '[data-testid*="message"]',
    '[class*="response"]',
    '[class*="message"]',
  ],
  loginDetectors: ['textarea', '[contenteditable="true"]', '[role="textbox"]', 'button'],
};
export const DIGEST_CAP_BYTES = 10 * 1024;

export function buildReportDigest(adapter: AdapterLike, env: ReportEnv): ReportDigest {
  const { path, pageContext } = reportLocation(adapter.provider, readPath(env.href));
  const composer = queryFirst(adapter.inputSelectors ?? [], env);
  const composerHasText = Boolean(elementText(composer).trim());
  const fieldDefs: Array<[string, string[]]> = [
    ['inputSelectors', adapter.inputSelectors ?? []],
    ['sendButtonSelectors', adapter.sendButtonSelectors ?? []],
    ['responseSelectors', adapter.responseSelectors ?? []],
    ['loginDetectors', adapter.loginDetectors ?? []],
  ];
  const fields: FieldHealth[] = [];
  let firstMissingField: string | undefined;
  for (const [field, selectors] of fieldDefs) {
    const matched: string[] = [];
    const missed: string[] = [];
    for (const selector of selectors) {
      if (queryAll(env, selector).length > 0) matched.push(selector);
      else missed.push(selector);
    }
    const observation = fieldObservation(field, selectors.length, matched.length, composerHasText, pageContext);
    fields.push({ field, matched, missed, ...observation });
    if (!firstMissingField && selectors.length > 0 && observation.state === 'missing') firstMissingField = field;
  }
  const candidates = firstMissingField ? collectCandidates(env, firstMissingField) : [];
  let digest: ReportDigest = {
    provider: adapter.provider,
    displayName: adapter.displayName ?? adapter.provider,
    adapterVersion: adapter.adapterVersion,
    appVersion: env.appVersion,
    path,
    pageContext,
    composerHasText,
    fields,
    firstMissingField,
    candidates,
  };
  if (byteLength(JSON.stringify(digest)) > DIGEST_CAP_BYTES) {
    digest = { ...digest, candidates: [] };
  }
  if (byteLength(JSON.stringify(digest)) > DIGEST_CAP_BYTES) {
    digest.fields = fields.map(({ matched, missed, ...field }) => ({
      ...field, matched: [], missed: [],
      counts: { matched: matched.length, total: matched.length + missed.length },
    }));
    if (byteLength(JSON.stringify(digest)) > DIGEST_CAP_BYTES) throw new Error('Report metadata exceeds the size limit');
  }
  return digest;
}

export function fieldObservation(
  field: string,
  selectorCount: number,
  matchedCount: number,
  composerHasText: boolean,
  pageContext: ReportDigest['pageContext'],
): Pick<FieldHealth, 'state' | 'reason'> {
  if (selectorCount === 0) return { state: 'available' };
  if (matchedCount > 0) return { state: 'available' };
  if (field === 'sendButtonSelectors' && !composerHasText) {
    return { state: 'not-rendered', reason: 'composer-empty' };
  }
  if (field === 'responseSelectors' && pageContext === 'new-session') {
    return { state: 'not-rendered', reason: 'new-session' };
  }
  return { state: 'missing' };
}

function collectCandidates(env: ReportEnv, field: string): CandidateSummary[] {
  const out: CandidateSummary[] = [];
  const seen = new Set<ReportElement>();
  const probes = CANDIDATE_PROBES[field] ?? CANDIDATE_PROBES.inputSelectors;
  const newest = field === 'responseSelectors';
  for (const probe of probes) {
    const elements = queryAll(env, probe);
    for (let i = 0; i < elements.length; i += 1) {
      const el = elements[newest ? elements.length - i - 1 : i];
      if (seen.has(el)) continue;
      seen.add(el);
      if (!isCandidate(el, field)) continue;
      out.push(summarize(el));
      if (out.length === 5) return newest ? out.reverse() : out;
    }
  }
  return newest ? out.reverse() : out;
}

function isCandidate(el: ReportElement, field: string): boolean {
  if (!CANDIDATE_TAGS.includes(el.tagName.toLowerCase())) return false;
  let relevant = false;
  for (let node: ReportElement | null | undefined = el; node; node = node.parentElement) {
    const tag = node.tagName.toLowerCase();
    const role = node.getAttribute('role');
    if (tag === 'nav' || tag === 'aside' || role === 'navigation' || role === 'menu') return false;
    for (const attr of REGION_ATTRS) {
      const value = node.getAttribute(attr);
      if (!value) continue;
      if (/profile|account|user|avatar|e-?mail|password|login|sign[- ]?in/i.test(value)) return false;
      // Tailwind container utilities and variants use @ as a class prefix.
      // Keep excluding handles, addresses and @ in all other attributes.
      if (value.includes('@')) {
        if (attr !== 'class') return false;
        if (value.split(/\s+/).some(token => token.includes('@') && !CONTAINER_CLASS.test(token))) return false;
      }
      if (/composer|chat-input|input-area/i.test(value)) relevant = true;
    }
    if (tag === 'form' || tag === 'fieldset') relevant = true;
    if ((tag === 'main' || role === 'main') && (field === 'inputSelectors' || field === 'responseSelectors')) {
      relevant = true;
    }
  }
  return relevant;
}

function summarize(el: ReportElement): CandidateSummary {
  // Even an innocuous ID or class can contain a name or message. Record presence only.
  const attrs: Record<string, string> = {};
  for (const name of CANDIDATE_ATTRS) {
    if (el.getAttribute(name) != null) attrs[name] = '…';
  }
  return { tag: el.tagName.toLowerCase(), attrs, textLength: (el.textContent ?? '').length };
}

function readPath(href: string): string {
  try {
    return new URL(href).pathname.slice(0, 200);
  } catch {
    return '';
  }
}

// Only fixed routes may leave the page. Slugs, account names and opaque IDs
// can all occur in path segments, including on otherwise familiar routes.
export function reportLocation(provider: string, path: string): Pick<ReportDigest, 'path' | 'pageContext'> {
  const normalized = path.length > 1 ? path.replace(/\/+$/, '') : path;
  const newSessionPaths: Record<string, string[]> = {
    chatgpt: ['/', '/new'],
    claude: ['/new'],
    gemini: ['/app'],
    grok: ['/'],
    meta: ['/'],
  };
  if (newSessionPaths[provider]?.includes(normalized)) return { path: normalized, pageContext: 'new-session' };
  const conversationPrefixes: Record<string, string[]> = {
    chatgpt: ['/c/', '/g/'],
    claude: ['/chat/'],
    gemini: ['/app/'],
    grok: ['/c/'],
  };
  const prefix = conversationPrefixes[provider]?.find((prefix) => normalized.startsWith(prefix));
  if (prefix) return { path: prefix + '…', pageContext: 'conversation' };
  return { path: '', pageContext: 'unknown' };
}

function queryFirst(selectors: string[], env: ReportEnv): ReportElement | undefined {
  for (const selector of selectors) {
    const first = queryAll(env, selector)[0];
    if (first) return first;
  }
  return undefined;
}

function queryAll(env: ReportEnv, selector: string): ReportElement[] {
  try {
    return env.querySelectorAll(selector);
  } catch {
    return [];
  }
}

function elementText(element: ReportElement | undefined): string {
  if (!element) return '';
  return typeof element.value === 'string' ? element.value : (element.textContent ?? '');
}

function byteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}
