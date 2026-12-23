import type { AIProvider } from '../../shared/types';
import { drainAbandonedResponses, setProviderAwaiting } from '../bridge/pull';
import { host } from '../host';
import { eventFromProviderSend } from '../diagnostics/eventLog';
import { recordEventLog } from '../diagnostics/eventLogStore';
import { checkAborted, clearInFlight, markInFlight } from './cancel';
import { activateTurn, getActiveTurn, reserveTurn } from './state';
import { waitForResponse } from './waitForResponse';

export function reserveProviderTurn(provider: AIProvider): number {
  return reserveTurn(provider);
}

export async function sendAndWait(provider: AIProvider, text: string, reservedTurn?: number): Promise<{ response: string; turn: number }> {
  const drain = drainAbandonedResponses(provider);
  if (drain) {
    await drain;
    checkAborted();
  }
  const turn = reservedTurn ?? reserveTurn(provider);
  try {
    const response = await waitForResponse(provider, turn, () => {
      activateTurn(provider, turn);
      setProviderAwaiting(provider, true);
      markInFlight(provider);
      recordEventLog(eventFromProviderSend(provider, text));
      return host.provider.send(provider, text);
    });
    return { response, turn };
  } finally {
    if (getActiveTurn(provider) === undefined) clearInFlight(provider);
  }
}
