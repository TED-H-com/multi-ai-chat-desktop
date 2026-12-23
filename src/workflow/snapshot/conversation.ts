import type { ConversationSession, ConversationSessionMessage } from '../../ui/conversationSessions';
import { createUniqueSuffix } from '../../ui/uniqueId';
import { sha256Hex } from '../sessionCheckpoint';
import type { ExecutionSnapshot, ExecutionSnapshotStep } from './types';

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
): Promise<boolean> {
  const links = linkedQuestions(snapshot.snapshotId, sessions.map((session) =>
    session.id === activeSessionId ? { ...session, messages: [...messages] } : session));
  if (links.length) {
    return links.length === 1 && links[0].sessionId === activeSessionId && links[0].content === question;
  }
  // A deleted link cannot turn a new snapshot into a legacy run. Older
  // metadata-only records carry no independent question evidence either.
  if (snapshot.snapshotId.startsWith(LINKED_PREFIX) || snapshot.userQuestion?.kind === 'omitted') return false;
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
      if (active && (session.presetId ?? session.mode) === snapshot.graphId) legacyIndex = index;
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
  const completed = snapshot.steps.filter((step) => step.status === 'done');
  if (!completed.length || completed.length !== replies.length) return false;
  for (const { provider, outputRef } of completed) {
    if (outputRef.kind !== 'inline' && outputRef.kind !== 'hash') return false;
    const index = replies.findIndex((reply) => reply.provider === provider);
    if (index < 0) return false;
    const [reply] = replies.splice(index, 1);
    if (outputRef.kind === 'inline' && reply.content !== outputRef.text) return false;
    if (outputRef.kind === 'hash' && await sha256Hex(reply.content) !== outputRef.sha256) return false;
  }
  return true;
}
