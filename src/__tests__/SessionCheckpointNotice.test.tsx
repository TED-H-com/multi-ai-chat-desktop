import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { host } from '../host';
import { modeName } from '../i18n/modes';
import type { Locale } from '../i18n/resolve';
import { formatI18n, t } from '../i18n/t';
import { sha256Hex } from '../workflow/sessionCheckpoint';
import { createConversationSession } from '../ui/conversationSessions';
import { SessionCheckpointNotice } from '../ui/SessionCheckpointNotice';
import {
  clearStartupSessionCheckpointNotice,
  loadStartupSessionCheckpointNotice,
  type StartupSessionCheckpointNotice,
} from '../ui/sessionCheckpointStartup';

vi.mock('../host', () => ({
  host: {
    sessionCheckpoint: {
      load: vi.fn(),
      clear: vi.fn(),
    },
    snapshot: {
      load: vi.fn(),
      list: vi.fn(),
    },
  },
}));

interface ElementProps {
  children?: ReactNode;
  onClick?: () => void;
}

function propsOf(element: ReactElement): ElementProps {
  return element.props as ElementProps;
}

function textOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (isValidElement(node)) return textOf(propsOf(node).children);
  return '';
}

function findAllElements(node: ReactNode, predicate: (element: ReactElement) => boolean): ReactElement[] {
  if (Array.isArray(node)) return node.flatMap((child) => findAllElements(child, predicate));
  if (!isValidElement(node)) return [];

  const matches = predicate(node) ? [node] : [];
  return [...matches, ...findAllElements(propsOf(node).children, predicate)];
}

function firstElement(node: ReactNode, predicate: (element: ReactElement) => boolean): ReactElement {
  const match = findAllElements(node, predicate)[0];
  if (!match) throw new Error('Expected element was not found');
  return match;
}

function notice(): StartupSessionCheckpointNotice {
  return {
    checkpoint: {
      graphId: 'debate',
      graphVersion: 1,
      mode: 'debate',
      questionHash: 'hash-only',
      stepIndex: 2,
      startedAt: '2026-07-06T00:00:00.000Z',
      updatedAt: '2026-07-06T00:01:00.000Z',
    },
    replaySnapshot: {
      id: 'snapshot-debate',
      graphId: 'debate',
      createdAt: '2026-07-06T00:02:00.000Z',
    },
  };
}

describe('SessionCheckpointNotice', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(host.sessionCheckpoint.load).mockResolvedValue(null);
    vi.mocked(host.sessionCheckpoint.clear).mockResolvedValue(undefined);
    vi.mocked(host.snapshot.list).mockResolvedValue([]);
  });

  async function recoveryFixture() {
    const checkpoint = { ...notice().checkpoint, questionHash: await sha256Hex('B') };
    const info = { ...notice().replaySnapshot!, createdAt: checkpoint.startedAt };
    const snapshot = {
      snapshotId: info.id, graphId: info.graphId, graphVersion: checkpoint.graphVersion,
      createdAt: info.createdAt, completedAt: checkpoint.updatedAt, roleMap: {}, steps: [],
      redactionTier: 'full-local', userQuestion: { kind: 'inline', text: 'B' },
    };
    vi.mocked(host.sessionCheckpoint.load).mockResolvedValue(JSON.stringify(checkpoint));
    vi.mocked(host.snapshot.list).mockResolvedValue([info]);
    return { checkpoint, info, snapshot };
  }

  it('offers only the matching interrupted run, including hash-only questions', async () => {
    const { checkpoint, info, snapshot } = await recoveryFixture();
    for (const userQuestion of [snapshot.userQuestion, { kind: 'hash', sha256: checkpoint.questionHash }]) {
      vi.mocked(host.snapshot.load).mockResolvedValue(JSON.stringify({ ...snapshot, userQuestion }));
      await expect(loadStartupSessionCheckpointNotice()).resolves.toMatchObject({ checkpoint, replaySnapshot: info });
    }
  });

  it('offers metadata-only recovery only for one linked question matching the checkpoint digest', async () => {
    const { checkpoint, info, snapshot } = await recoveryFixture();
    const omitted = { ...snapshot, redactionTier: 'metadata-only', userQuestion: { kind: 'omitted', tier: 'metadata-only' } };
    vi.mocked(host.snapshot.load).mockResolvedValue(JSON.stringify(omitted));
    const question = { id: 'user-' + info.id, role: 'user' as const, content: 'B' };
    const session = createConversationSession({ id: 'original', messages: [question] });
    const getItem = vi.fn().mockReturnValue(JSON.stringify([session]));
    vi.stubGlobal('window', { localStorage: { getItem } });
    try {
      await expect(loadStartupSessionCheckpointNotice()).resolves.toEqual({ checkpoint, replaySnapshot: info });
      for (const history of [
        [], [session, { ...session, id: 'duplicate' }],
        [{ ...session, messages: [{ ...question, content: 'A' }] }],
        [{ ...session, messages: [{ ...question, id: 'unrelated' }] }],
      ]) {
        getItem.mockReturnValue(JSON.stringify(history));
        expect((await loadStartupSessionCheckpointNotice())?.replaySnapshot).toBeUndefined();
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each([
    { userQuestion: { kind: 'inline', text: 'A' } },
    { userQuestion: { kind: 'omitted' } },
    { userQuestion: { kind: 'hash', sha256: 'a'.repeat(64) } },
    { graphVersion: 2 },
    { createdAt: '2026-07-05T00:00:00.000Z' },
    { createdAt: '2026-07-07T00:00:00.000Z' },
    { completedAt: 'invalid' },
    { steps: [{ nodeId: 'a', inputRef: {}, outputRef: {}, status: 'done' }] },
    { snapshotId: 'other' },
  ])('withholds replay for unverifiable same-graph data %j', async (overrides) => {
    const { checkpoint, snapshot } = await recoveryFixture();
    vi.mocked(host.snapshot.load).mockResolvedValue(JSON.stringify({ ...snapshot, ...overrides }));
    const result = await loadStartupSessionCheckpointNotice();
    expect(result?.checkpoint).toEqual(checkpoint);
    expect(result?.replaySnapshot).toBeUndefined();
    const html = renderToStaticMarkup(SessionCheckpointNotice({ notice: result!, onDismiss: vi.fn() }));
    expect(html).toContain(t('sessionCheckpoint.noMatch', 'en'));
  });

  it('withholds replay when the hash patch never completed or multiple snapshots match', async () => {
    const { checkpoint, snapshot, info } = await recoveryFixture();
    vi.mocked(host.snapshot.load).mockImplementation(async (id) => JSON.stringify({ ...snapshot, snapshotId: id }));
    vi.mocked(host.sessionCheckpoint.load).mockResolvedValueOnce(JSON.stringify({ ...checkpoint, questionHash: '' }));
    expect((await loadStartupSessionCheckpointNotice())?.replaySnapshot).toBeUndefined();
    vi.mocked(host.snapshot.list).mockResolvedValue([info, { ...info, id: 'second' }]);
    expect((await loadStartupSessionCheckpointNotice())?.replaySnapshot).toBeUndefined();
  });

  it.each(['en', 'zh-TW'] as const)('renders the %s startup notice and wires Dismiss and Replay actions', (locale: Locale) => {
    const onDismiss = vi.fn();
    const onReplay = vi.fn();
    const tree = SessionCheckpointNotice({ notice: notice(), onDismiss, onReplay, locale });
    const html = renderToStaticMarkup(tree);

    expect(html).toContain(formatI18n(t('sessionCheckpoint.interrupted', locale), { mode: modeName('debate', locale) }));
    expect(html).toContain(`${t('sessionCheckpoint.step', locale)} 2`);

    propsOf(firstElement(tree, (element) => element.type === 'button' && textOf(element).includes(t('sessionCheckpoint.dismiss', locale)))).onClick?.();
    expect(onDismiss).toHaveBeenCalledTimes(1);

    propsOf(firstElement(tree, (element) => element.type === 'button' && textOf(element).includes(t('sessionCheckpoint.replay', locale)))).onClick?.();
    expect(onReplay).toHaveBeenCalledTimes(1);
  });

  it('clears the checkpoint when the startup notice is dismissed', async () => {
    await clearStartupSessionCheckpointNotice();

    expect(host.sessionCheckpoint.clear).toHaveBeenCalledTimes(1);
  });
});
