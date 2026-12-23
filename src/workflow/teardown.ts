import type { AIProvider } from '../../shared/types';
import { abandonProviderResponse } from '../bridge/pull';
import { clearInFlight, stopProvider } from './cancel';
import { bumpTurnEpoch, getActiveTurn } from './state';
import { rejectWaiter } from './waitForResponse';

export async function tearDownWaiters(providers: AIProvider[], options: { stopClick?: boolean } = {}): Promise<void> {
  // Detach synchronously. A new run can reuse the same turn number before
  // Stop returns, so its callback may only update the old capture's record.
  const stops = providers.map(async (provider) => {
    const response = abandonProviderResponse(provider);
    const turn = getActiveTurn(provider);
    if (turn !== undefined) rejectWaiter(provider, turn, new Error('Workflow cancelled by user'));
    clearInFlight(provider);
    if (options.stopClick && await stopProvider(provider)) response.cancelled = true;
  });
  bumpTurnEpoch();
  await Promise.all(stops);
}
