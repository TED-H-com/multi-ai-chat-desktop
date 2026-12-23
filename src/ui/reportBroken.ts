import {
  CANDIDATE_ATTRS, CANDIDATE_TAGS, DIGEST_CAP_BYTES, fieldObservation, reportLocation,
  type FieldHealth, type ReportDigest,
} from '../../injected/reportDigest';
import { AI_PROVIDERS } from '../../shared/constants';
import type { AIProvider } from '../../shared/types';

export type { ReportDigest } from '../../injected/reportDigest';

export interface AdapterNotice {
  provider: string;
  kind: string;
  message?: string;
  version?: number | null;
}

// Only raw comes from the webview. The host supplies the adapter snapshot
// and package version separately, even for cached and hot-updated adapters.
export interface ReportReply {
  raw: string;
  appVersion: string;
  adapterVersion: number;
  selectorCounts: [number, number, number, number];
}

const FIELDS = ['inputSelectors', 'sendButtonSelectors', 'responseSelectors', 'loginDetectors'];

function malformed(): never {
  throw new Error('Malformed diagnostic report');
}

function selectorList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string' && item.trim() !== '');
}

function validatedField(
  item: FieldHealth, index: number, minimum: number, compact: boolean, report: ReportDigest,
): FieldHealth {
  const field = FIELDS[index];
  if (item?.field !== field || !selectorList(item.matched) || !selectorList(item.missed)) malformed();
  const detailedTotal = item.matched.length + item.missed.length;
  if ((item.counts !== undefined) !== compact || (compact && detailedTotal !== 0)) malformed();
  const { matched, total } = item.counts ?? { matched: item.matched.length, total: detailedTotal };
  // The engine can add selectors to those configured on the host. Even
  // the largest allowed adapter (64 KiB) cannot supply 64 K selectors.
  if (
    !Number.isSafeInteger(minimum) || minimum < 1 ||
    !Number.isSafeInteger(total) || total < minimum || total > 64 * 1024 ||
    !Number.isSafeInteger(matched) || matched < 0 || matched > total
  ) malformed();
  const observation = fieldObservation(field, total, matched, report.composerHasText, report.pageContext);
  if (observation.state !== item.state || observation.reason !== item.reason) malformed();

  // A selector can itself be arbitrary page text. Use the existing compact
  // representation across the trust boundary, including for short replies.
  return { field, matched: [], missed: [], counts: { matched, total }, ...observation };
}

export function parseReportDigest(reply: ReportReply, provider: string): ReportDigest {
  const { raw, appVersion, adapterVersion, selectorCounts } = reply;
  if (typeof raw !== 'string') malformed();
  // UTF-8 uses at least one byte per UTF-16 code unit. Bound the input
  // before allocating an encoded copy, then check multibyte text exactly.
  if (raw.length > DIGEST_CAP_BYTES || new TextEncoder().encode(raw).length > DIGEST_CAP_BYTES) {
    throw new Error('Oversized diagnostic report');
  }
  const report: ReportDigest = JSON.parse(raw);
  if (
    !Object.prototype.hasOwnProperty.call(AI_PROVIDERS, provider) || report?.provider !== provider ||
    typeof report.displayName !== 'string' || typeof report.appVersion !== 'string' ||
    !Number.isSafeInteger(report.adapterVersion) || report.adapterVersion < 1 ||
    typeof report.path !== 'string' || typeof report.composerHasText !== 'boolean' ||
    !Array.isArray(report.fields) || report.fields.length !== FIELDS.length ||
    !Array.isArray(report.candidates) || report.candidates.length > 5 ||
    !report.candidates.every(item =>
      CANDIDATE_TAGS.includes(item?.tag) && Object.keys(item).length === 3 &&
      Number.isSafeInteger(item.textLength) && item.textLength >= 0 &&
      item.attrs && typeof item.attrs === 'object' && !Array.isArray(item.attrs) &&
      Object.entries(item.attrs).every(([key, value]) => CANDIDATE_ATTRS.includes(key) && value === '…')
    )
  ) malformed();
  const location = reportLocation(provider, report.path);
  if (location.path !== report.path || location.pageContext !== report.pageContext) malformed();
  const compact = report.fields[0]?.counts !== undefined;
  const fields = report.fields.map((item, i) => validatedField(item, i, selectorCounts[i], compact, report));
  const firstMissingField = fields.find(field => field.state === 'missing')?.field;
  if (firstMissingField !== report.firstMissingField || (!firstMissingField && report.candidates.length)) malformed();
  return {
    provider, displayName: AI_PROVIDERS[provider as AIProvider].name, appVersion, adapterVersion,
    ...location, composerHasText: report.composerHasText, fields, firstMissingField, candidates: report.candidates,
  };
}

export function hasActionableMiss(digest: ReportDigest): boolean {
  if (!digest.firstMissingField || digest.fields.length !== FIELDS.length) return false;
  const first = digest.fields.find(item => item.state === 'missing');
  if (!first || first.field !== digest.firstMissingField) return false;
  const matched = first.counts?.matched ?? first.matched.length;
  const total = first.counts?.total ?? matched + first.missed.length;
  return total > 0 && fieldObservation(first.field, total, matched, digest.composerHasText, digest.pageContext).state === 'missing';
}

// Keep dynamic values on one line and prevent code-span breaks, mentions,
// links and HTML in the prefilled GitHub Markdown.
function markdownText(value: string): string {
  return value.replace(/[^a-zA-Z0-9 .+…/-]/gu, '…');
}

function codeText(value: string): string {
  return value.replace(/[`@\p{Cc}\p{Cf}\p{Zl}\p{Zp}]|\]\(/gu, '…');
}

export function formatReportBody(digest: ReportDigest): string {
  const lines: string[] = [];
  lines.push(`**Provider:** ${markdownText(digest.displayName)} (${markdownText(digest.provider)})`);
  lines.push(`**Adapter version:** ${digest.adapterVersion}`);
  lines.push(`**App version:** ${markdownText(digest.appVersion)}`);
  lines.push(`**Path:** ${markdownText(digest.path)}`);
  lines.push(`**Page context:** ${markdownText(digest.pageContext)}`);
  lines.push(`**Composer contains text:** ${digest.composerHasText ? 'yes' : 'no'}`);
  lines.push('');
  lines.push('> This is a point-in-time structural snapshot, not a send or response-capture test. Conditional controls may not exist until a draft or reply exists.');
  lines.push('');
  lines.push('### Selector health');
  for (const field of digest.fields) {
    const total = field.counts?.total ?? field.matched.length + field.missed.length;
    if (field.state === 'available') {
      lines.push(`- **${markdownText(field.field)}** - available; ${field.counts?.matched ?? field.matched.length}/${total} ordered fallbacks matched`);
      continue;
    }
    if (field.state === 'not-rendered') {
      lines.push(`- **${markdownText(field.field)}** - not rendered in this snapshot (${observationReason(field.reason)})`);
      continue;
    }
    lines.push(`- **${markdownText(field.field)}** - unavailable; 0/${total} ordered fallbacks matched`);
    for (const selector of field.missed) lines.push(`  - unmatched fallback: \`${codeText(selector)}\``);
  }
  if (digest.firstMissingField && digest.candidates.length > 0) {
    lines.push('');
    lines.push(`### Candidate elements (for \`${markdownText(digest.firstMissingField)}\`)`);
    for (const candidate of digest.candidates) {
      const attrs = Object.entries(candidate.attrs)
        .map(([key, value]) => `${markdownText(key)}="${codeText(value)}"`)
        .join(' ');
      lines.push(`- \`<${markdownText(candidate.tag)}${attrs ? ` ${attrs}` : ''}>\` (text length ${candidate.textLength})`);
    }
  }
  lines.push('');
  lines.push('### Interpretation');
  if (digest.firstMissingField) {
    lines.push(`Actionable structural miss detected in \`${markdownText(digest.firstMissingField)}\`. Reproduce the failure and attach the exported debug log when filing.`);
  } else {
    lines.push('No actionable structural selector failure was detected. If a real workflow failed, reproduce it and attach the exported debug log instead of treating conditional DOM as broken.');
  }
  lines.push('');
  lines.push('_Selector-structural diagnostics only - no page text, input values, cookies, or storage (SPEC §10.2)._');
  const body = lines.join('\n');
  // Rust caps the whole GitHub issue URL at 7500 bytes. Reserve 200 for
  // the fixed path, labels, title and provider. The encoded body is ASCII
  // and always at least as long as the UTF-8 input, so this also meets §10.2.
  const limit = 7300;
  if (encodedLength(body) <= limit) return body;
  const marker = '\n\n_Truncated to fit the GitHub issue link._';
  return clampToEncodedLength(body, limit - encodedLength(marker)) + marker;
}

function observationReason(reason: 'composer-empty' | 'new-session' | undefined): string {
  if (reason === 'composer-empty') return 'expected while the composer is empty';
  if (reason === 'new-session') return 'expected before the first assistant reply';
  return 'conditional page state';
}

function encodedLength(value: string): number {
  return new URLSearchParams({ body: value }).toString().length - 'body='.length;
}

function clampToEncodedLength(value: string, max: number): string {
  let lo = 0;
  let hi = value.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (encodedLength(value.slice(0, mid)) <= max) lo = mid;
    else hi = mid - 1;
  }
  // avoid ending on a lone high surrogate (would otherwise encode as a U+FFFD replacement char)
  if (lo > 0) {
    const last = value.charCodeAt(lo - 1);
    if (last >= 0xd800 && last <= 0xdbff) lo -= 1;
  }
  return value.slice(0, lo);
}
