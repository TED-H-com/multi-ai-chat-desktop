import { responseLanguageDirective, responseLanguagePolicyFromPrompt } from '../responseLanguage';
import type {
  ExecutionSnapshot,
  ExecutionSnapshotHumanEdit,
  ExecutionSnapshotStep,
  RedactedValueRef,
  SnapshotRedactionTier,
} from './types';

type RefVisibility = 'prompt-or-edit' | 'provider-output';

const ENCODER = new TextEncoder();

export async function redactSnapshot(
  snapshot: ExecutionSnapshot,
  tier: SnapshotRedactionTier,
  context?: string,
): Promise<ExecutionSnapshot> {
  const userQuestion = await redactRef(snapshot.userQuestion, tier, 'prompt-or-edit');
  const privateText = tier === 'prompt-text' ? providerSections(snapshot, context) : [];
  const steps = await Promise.all(snapshot.steps.map((step) => redactStep(step, tier, privateText)));
  const humanEdits = await Promise.all(snapshot.humanEdits.map((edit) => redactHumanEdit(edit, tier, privateText)));

  return {
    ...snapshot,
    adapterVersions: { ...snapshot.adapterVersions },
    roleMap: { ...snapshot.roleMap },
    redactionTier: tier,
    userQuestion,
    steps,
    humanEdits,
  };
}

function providerSections(snapshot: ExecutionSnapshot, context?: string): string[] {
  // Built-in prompts interpolate answers verbatim, including history and
  // checkpoint drafts. Restored context also contains earlier replies.
  const sections = new Set<string>();
  if (context?.trim()) sections.add(context.trim());
  for (const step of snapshot.steps) {
    if (step.outputRef.text) sections.add(step.outputRef.text);
  }
  const originals = [...sections];
  for (const { beforeRef, afterRef } of snapshot.humanEdits) {
    const before = beforeRef.text;
    const after = afterRef.text;
    if (!before || !after) continue;
    // An insertion or deletion inside a quote splits the match. Also remove
    // the unchanged portions on either side of the edit from both saved copies.
    let start = 0;
    while (start < before.length && before[start] === after[start]) start++;
    let end = before.length;
    while (end > start && before[end - 1] === after[after.length - (before.length - end) - 1]) end--;
    for (const text of originals) {
      const offset = before.indexOf(text);
      if (offset < 0 || offset > end || offset + text.length <= start) continue;
      if (start > offset) sections.add(before.slice(offset, start));
      if (end < offset + text.length) sections.add(before.slice(end, offset + text.length));
    }
  }
  // A later answer may quote an earlier one. Remove the longest copy first.
  return [...sections].sort((a, b) => b.length - a.length);
}

function withoutReplies(ref: RedactedValueRef, privateText: string[]): RedactedValueRef {
  if (!ref.text || privateText.length === 0) return ref;
  // A short answer like "en" must not corrupt the language policy tag.
  const policy = responseLanguagePolicyFromPrompt(ref.text.split('\n', 1)[0]);
  const directive = policy ? responseLanguageDirective(policy) : '';
  const prefix = ref.text.startsWith(directive) ? directive : '';
  let body = ref.text.slice(prefix.length);
  for (const text of privateText) {
    if (body.includes(text)) body = body.split(text).join('…');
  }
  const text = prefix + body;
  return text === ref.text ? ref : { ...ref, text, byteLength: ENCODER.encode(text).byteLength };
}

async function redactStep(
  step: ExecutionSnapshotStep,
  tier: SnapshotRedactionTier,
  privateText: string[],
): Promise<ExecutionSnapshotStep> {
  const [inputRef, outputRef] = await Promise.all([
    redactRef(withoutReplies(step.inputRef, privateText), tier, 'prompt-or-edit'),
    redactRef(step.outputRef, tier, 'provider-output'),
  ]);
  return {
    ...step,
    inputRef,
    outputRef,
  };
}

async function redactHumanEdit(
  edit: ExecutionSnapshotHumanEdit,
  tier: SnapshotRedactionTier,
  privateText: string[],
): Promise<ExecutionSnapshotHumanEdit> {
  const [beforeRef, afterRef] = await Promise.all([
    redactRef(withoutReplies(edit.beforeRef, privateText), tier, 'prompt-or-edit'),
    redactRef(withoutReplies(edit.afterRef, privateText), tier, 'prompt-or-edit'),
  ]);
  return {
    ...edit,
    beforeRef,
    afterRef,
  };
}

async function redactRef(
  ref: RedactedValueRef,
  tier: SnapshotRedactionTier,
  visibility: RefVisibility,
): Promise<RedactedValueRef> {
  if (tier === 'metadata-only') return omittedRef(ref, tier);
  if (tier === 'hashes') return hashRef(ref, tier);
  if (tier === 'prompt-text') {
    return visibility === 'provider-output' ? hashRef(ref, tier) : inlineRef(ref, tier);
  }
  return inlineRef(ref, tier);
}

function inlineRef(ref: RedactedValueRef, tier: SnapshotRedactionTier): RedactedValueRef {
  if (typeof ref.text !== 'string') return omittedRef(ref, tier);
  return {
    tier,
    kind: 'inline',
    text: ref.text,
    byteLength: ref.byteLength,
  };
}

async function hashRef(ref: RedactedValueRef, tier: SnapshotRedactionTier): Promise<RedactedValueRef> {
  if (typeof ref.text !== 'string') return omittedRef(ref, tier);
  return {
    tier,
    kind: 'hash',
    sha256: await sha256Hex(ref.text),
    byteLength: ref.byteLength,
  };
}

function omittedRef(ref: RedactedValueRef, tier: SnapshotRedactionTier): RedactedValueRef {
  if (tier === 'metadata-only') {
    return {
      tier,
      kind: 'omitted',
    };
  }
  return {
    tier,
    kind: 'omitted',
    byteLength: ref.byteLength,
  };
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', ENCODER.encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
