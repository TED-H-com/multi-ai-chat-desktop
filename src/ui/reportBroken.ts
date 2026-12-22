import type { ReportDigest } from '../../injected/reportDigest';

export type { ReportDigest } from '../../injected/reportDigest';

export interface AdapterNotice {
  provider: string;
  kind: string;
  message?: string;
  version?: number | null;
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
