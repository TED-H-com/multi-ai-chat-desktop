import { host, type StoredSnapshotInfo } from '../host';
import { matchesCheckpoint, parseStoredSnapshot } from '../workflow/snapshot/replay';
import { parseSessionCheckpoint, type SessionCheckpoint } from '../workflow/sessionCheckpoint';

export interface StartupSessionCheckpointNotice {
  checkpoint: SessionCheckpoint;
  replaySnapshot?: StoredSnapshotInfo;
}

export async function loadStartupSessionCheckpointNotice(): Promise<StartupSessionCheckpointNotice | undefined> {
  const raw = await host.sessionCheckpoint.load();
  if (!raw) return undefined;

  const checkpoint = parseSessionCheckpoint(raw);
  if (!checkpoint) return undefined;

  return {
    checkpoint,
    replaySnapshot: await matchingSnapshot(checkpoint),
  };
}

export async function clearStartupSessionCheckpointNotice(): Promise<void> {
  try {
    await host.sessionCheckpoint.clear();
  } catch {
    // Startup checkpoint dismissal is best-effort.
  }
}

async function matchingSnapshot(checkpoint: SessionCheckpoint): Promise<StoredSnapshotInfo | undefined> {
  try {
    const snapshots = await host.snapshot.list();
    let match: StoredSnapshotInfo | undefined;
    for (const info of snapshots) {
      if (info.graphId !== checkpoint.graphId) continue;
      if (info.createdAt && Date.parse(info.createdAt) < Date.parse(checkpoint.startedAt)) continue;
      const json = await host.snapshot.load(info.id);
      if (!json) continue;
      const snapshot = parseStoredSnapshot(json);
      if (snapshot.snapshotId !== info.id || !(await matchesCheckpoint(snapshot, checkpoint))) continue;
      if (match) return undefined;
      match = info;
    }
    return match;
  } catch {
    return undefined;
  }
}
