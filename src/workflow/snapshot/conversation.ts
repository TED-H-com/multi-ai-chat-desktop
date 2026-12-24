import type { ConversationSession, ConversationSessionMessage } from '../../ui/conversationSessions';
import { createUniqueSuffix } from '../../ui/uniqueId';
import { isRetryableSendRejection, providerResponseError } from '../providerResponse';
import { sha256Hex } from '../sessionCheckpoint';
import type { ExecutionSnapshot, ExecutionSnapshotStep, RedactedValueRef } from './types';

const LINKED_PREFIX = 'snapshot-linked-';

export function createLinkedSnapshotId(): string {
  return LINKED_PREFIX + createUniqueSuffix();
}

// The snapshot already has a fresh UUID. Reuse it in the existing message id
// field so identical questions in different conversations remain distinct.
export function snapshotQuestionMessage(snapshot: Pick<ExecutionSnapshot, 'snapshotId'> & { userQuestion: { text?: string } }) {
  return {
    id: `user-${snapshot.snapshotId}`,
    role: 'user' as const,
    content: snapshot.userQuestion.text ?? '',
    final: true,
  };
}

type RecordedTurn = Pick<ExecutionSnapshot, 'snapshotId' | 'createdAt' | 'graphId'> & {
  userQuestion?: ExecutionSnapshot['userQuestion'];
  steps: Pick<ExecutionSnapshotStep, 'provider' | 'outputRef' | 'status'>[];
};

export function linkedQuestions(snapshotId: string, sessions: readonly ConversationSession[]) {
  const linkedId = `user-${snapshotId}`;
  return sessions.flatMap((session) => session.messages
    .filter((message) => message.role === 'user' && message.id === linkedId)
    .map((message) => ({ sessionId: session.id, content: message.content })));
}

export async function matchesReplayConversation(
  snapshot: RecordedTurn,
  question: string,
  activeSessionId: string,
  messages: readonly ConversationSessionMessage[],
  sessions: readonly ConversationSession[],
  participants: readonly string[] = [],
): Promise<boolean> {
  const links = linkedQuestions(snapshot.snapshotId, sessions.map((session) =>
    session.id === activeSessionId ? { ...session, messages: [...messages] } : session));
  if (links.length) {
    return links.length === 1 && links[0].sessionId === activeSessionId && links[0].content === question;
  }
  // A deleted link cannot turn a new snapshot into a legacy run.
  if (snapshot.snapshotId.startsWith(LINKED_PREFIX)) return false;
  const createdAt = Date.parse(snapshot.createdAt);
  let legacyIndex = -1;
  let candidates = 0;
  for (const session of sessions) {
    const active = session.id === activeSessionId;
    const history = active ? messages : session.messages;
    for (const [index, message] of history.entries()) {
      if (message.role !== 'user') continue;
      if (message.content !== question || message.id.startsWith('user-snapshot-')) continue;
      if (!(session.createdAt <= createdAt && createdAt <= session.updatedAt)) continue;
      candidates++;
      // The saved mode and preset describe the latest turn only.
      if (active) legacyIndex = index;
    }
  }

  // Older snapshots have no shared id. Require one matching question within
  // the run's time range and corroborate it with the recorded replies.
  if (candidates !== 1 || legacyIndex < 0) return false;
  const replies = [];
  for (const message of messages.slice(legacyIndex + 1)) {
    if (message.role === 'user') break;
    if (message.final !== false) replies.push(message);
  }
  // A legacy question and a generic system error alone do not identify a
  // conversation. Require at least one corroborating provider response.
  const omitted = snapshot.userQuestion?.kind === 'omitted';
  if (!snapshot.steps.some((step) => step.status === 'done') && (!snapshot.userQuestion || omitted)) return false;
  if (omitted) {
    // Nothing recorded can confirm the retyped question, so the turn must show
    // a reply from every recorded provider and from everyone a replay reaches.
    const seen = new Set(replies.map((reply) => reply.provider));
    const recipients = [...snapshot.steps.map((step) => step.provider), ...participants];
    if (recipients.some((provider) => provider !== undefined && !seen.has(provider))) return false;
  }
  if (snapshot.userQuestion && !(await matchesRef(snapshot.userQuestion, question))) return false;
  let failed = false;
  let matchedProvider = false;
  for (const { provider, outputRef, status } of snapshot.steps) {
    if (status !== 'done' && status !== 'error' && status !== 'cancelled') continue;
    const index = replies.findIndex((reply) => reply.provider === provider);
    if (status !== 'done') {
      failed = true;
      // A rejected send has no DONE. An adapter error can have a final
      // bubble, in which case it must match this provider and output.
      if (index < 0 || !/^(?:\[Error:|Error:)/.test(replies[index].content)) continue;
    }
    if (index < 0) return false;
    let [reply] = replies.splice(index, 1);
    if (status === 'done') {
      // v1.9.8 kept both bubbles for an automatic retry but recorded only the final answer.
      const error = provider && providerResponseError(provider, reply.content);
      if (error && isRetryableSendRejection(error)) {
        const retry = replies.findIndex((next) => next.provider === provider);
        if (retry >= 0) [reply] = replies.splice(retry, 1);
      }
      // v1.9.8 stored such a reply as an error step, so it cannot stand in for an omitted answer.
      if (/^\[Error:\s*[\s\S]*?\]$/.test(reply.content) || reply.content.startsWith('Error:')) return false;
    }
    if (!(await matchesRef(outputRef, reply.content))) return false;
    if (provider && (status === 'done' || outputRef.kind !== 'omitted')) matchedProvider = true;
  }
  if (!matchedProvider) return false;
  // Serial failures also emit a single terminal system error.
  return replies.length === 0 || (failed && replies.length === 1
    && replies[0].provider === 'system' && replies[0].content.startsWith('Error:'));
}

async function matchesRef(ref: RedactedValueRef, text: string): Promise<boolean> {
  // Legacy metadata-only snapshots can corroborate providers but carry no text to compare.
  if (ref.kind === 'omitted') return true;
  if (ref.kind === 'inline') return ref.text === text;
  return ref.kind === 'hash' && await sha256Hex(text) === ref.sha256;
}
