import type { AIProvider } from '../../shared/types';
import { drainAbandonedResponses, setProviderAwaiting } from '../bridge/pull';
import { host } from '../host';
import { eventFromProviderSend } from '../diagnostics/eventLog';
import { recordEventLog } from '../diagnostics/eventLogStore';
import { checkAborted, clearInFlight, markInFlight } from './cancel';
import { reserveTurn } from './state';
import { rejectWaiter, waitForResponse } from './waitForResponse';

export async function fillAndAwaitNativeSend(
  provider: AIProvider,
  text: string,
  reservedTurn?: number,
): Promise<{ response: string; turn: number }> {
  const drain = drainAbandonedResponses(provider);
  if (drain) {
    await drain;
    checkAborted();
  }
  const turn = reservedTurn ?? reserveTurn(provider);
  setProviderAwaiting(provider, true);
  const responsePromise = waitForResponse(provider, turn);
  markInFlight(provider);
  try {
    recordEventLog(eventFromProviderSend(provider, text));
    await host.provider.fill(provider, text);
  } catch (error) {
    rejectWaiter(provider, turn, error instanceof Error ? error : new Error(String(error)));
    clearInFlight(provider);
    await responsePromise.catch(() => undefined);
    throw error;
  }
  try {
    const response = await responsePromise;
    return { response, turn };
  } finally {
    clearInFlight(provider);
  }
}
