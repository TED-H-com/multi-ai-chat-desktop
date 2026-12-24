import type { AIProvider } from '../../shared/types';

export const SKIP_RESPONSE = '(no response — skipped)';

let nextTurn = 0;
let dispatched = false;
const dispatchListeners = new Set<() => void>();

export function hasDispatched(): boolean {
  return dispatched;
}

export function onFirstDispatch(listener: () => void): () => void {
  dispatchListeners.add(listener);
  return () => dispatchListeners.delete(listener);
}
const activeTurns = new Map<AIProvider, number>();

export function resetWorkflowStateForTests(): void {
  nextTurn = 0;
  dispatched = false;
  activeTurns.clear();
}

export function resetWorkflowState(): void {
  resetWorkflowStateForTests();
}

export function reserveTurn(provider: AIProvider): number {
  nextTurn += 1;
  // Reserving a role (possibly before a checkpoint) is not a dispatch.
  activeTurns.set(provider, nextTurn);
  return nextTurn;
}

export function activateTurn(provider: AIProvider, turn: number): void {
  nextTurn = Math.max(nextTurn, turn);
  activeTurns.set(provider, turn);
}

// A reserved or active turn can still be refused by the host.
export function confirmDispatch(): void {
  if (!dispatched) {
    dispatched = true;
    for (const listener of dispatchListeners) listener();
  }
}

export function getActiveTurn(provider: AIProvider): number | undefined {
  return activeTurns.get(provider);
}

export function clearActiveTurn(provider: AIProvider, turn: number): void {
  if (activeTurns.get(provider) === turn) activeTurns.delete(provider);
}

export function bumpTurnEpoch(): void {
  nextTurn += 1;
  activeTurns.clear();
}
