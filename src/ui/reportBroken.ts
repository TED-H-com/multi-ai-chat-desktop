import { CANDIDATE_ATTRS, CANDIDATE_TAGS, DIGEST_CAP_BYTES, reportLocation, type ReportDigest } from '../../injected/reportDigest';

export type { ReportDigest } from '../../injected/reportDigest';

export interface AdapterNotice {
  provider: string;
  kind: string;
  message?: string;
  version?: number | null;
}

// The provider page can replace the collector. Validate before rendering any
// values in React, even when the callback returned syntactically valid JSON.
export function parseReportDigest(raw: string, provider: string): ReportDigest {
  if (new TextEncoder().encode(raw).length > DIGEST_CAP_BYTES) throw new Error('Oversized diagnostic report');
  const report: ReportDigest = JSON.parse(raw);
  const fields = ['inputSelectors', 'sendButtonSelectors', 'responseSelectors', 'loginDetectors'];
  const strings = (value: unknown) => Array.isArray(value) && value.every(item => typeof item === 'string');
  if (
    report?.provider !== provider ||
    typeof report.displayName !== 'string' || typeof report.appVersion !== 'string' ||
    !Number.isSafeInteger(report.adapterVersion) ||
    typeof report.path !== 'string' ||
    typeof report.composerHasText !== 'boolean' ||
    (report.firstMissingField !== undefined && !fields.includes(report.firstMissingField)) ||
    !Array.isArray(report.fields) || !report.fields.every(field =>
      fields.includes(field?.field) && ['available', 'missing', 'not-rendered'].includes(field.state)
      && strings(field.matched) && strings(field.missed)
      && (field.counts === undefined || (Number.isSafeInteger(field.counts?.matched) && Number.isSafeInteger(field.counts?.total)))
    ) ||
    !Array.isArray(report.candidates) || report.candidates.length > 5 ||
    !report.candidates.every(item =>
      CANDIDATE_TAGS.includes(item?.tag) && Object.keys(item).length === 3 &&
      Number.isSafeInteger(item.textLength) && item.textLength >= 0 &&
      item.attrs && typeof item.attrs === 'object' && !Array.isArray(item.attrs) &&
      Object.entries(item.attrs).every(([key, value]) =>
        CANDIDATE_ATTRS.includes(key) && value === '…'
      )
    )
  ) throw new Error('Malformed diagnostic report');
  const location = reportLocation(provider, report.path);
  if (location.path !== report.path || location.pageContext !== report.pageContext) throw new Error('Malformed diagnostic report');
  return report;
}

export function formatReportBody(digest: ReportDigest): string {
  const lines: string[] = [];
  lines.push(`**Provider:** ${digest.displayName} (${digest.provider})`);
  lines.push(`**Adapter version:** ${digest.adapterVersion}`);
  lines.push(`**App version:** ${digest.appVersion}`);
  lines.push(`**Path:** ${digest.path}`);
  lines.push(`**Page context:** ${digest.pageContext}`);
  lines.push(`**Composer contains text:** ${digest.composerHasText ? 'yes' : 'no'}`);
  lines.push('');
  lines.push('> This is a point-in-time structural snapshot, not a send or response-capture test. Conditional controls may not exist until a draft or reply exists.');
  lines.push('');
  lines.push('### Selector health');
  for (const field of digest.fields) {
    const total = field.counts?.total ?? field.matched.length + field.missed.length;
    if (field.state === 'available') {
      lines.push(`- **${field.field}** - available; ${field.counts?.matched ?? field.matched.length}/${total} ordered fallbacks matched`);
      continue;
    }
    if (field.state === 'not-rendered') {
      lines.push(`- **${field.field}** - not rendered in this snapshot (${observationReason(field.reason)})`);
      continue;
    }
    lines.push(`- **${field.field}** - unavailable; 0/${total} ordered fallbacks matched`);
    for (const selector of field.missed) lines.push(`  - unmatched fallback: \`${selector}\``);
  }
  if (digest.firstMissingField && digest.candidates.length > 0) {
    lines.push('');
    lines.push(`### Candidate elements (for \`${digest.firstMissingField}\`)`);
    for (const candidate of digest.candidates) {
      const attrs = Object.entries(candidate.attrs)
        .map(([key, value]) => `${key}="${value}"`)
        .join(' ');
      lines.push(`- \`<${candidate.tag}${attrs ? ` ${attrs}` : ''}>\` (text length ${candidate.textLength})`);
    }
  }
  lines.push('');
  lines.push('### Interpretation');
  if (digest.firstMissingField) {
    lines.push(`Actionable structural miss detected in \`${digest.firstMissingField}\`. Reproduce the failure and attach the exported debug log when filing.`);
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
