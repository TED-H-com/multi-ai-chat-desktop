import type { AIProvider } from '../../shared/types';
import { abandonProviderResponse } from '../bridge/pull';
import { clearInFlight, stopProvider } from './cancel';
import { bumpTurnEpoch, getActiveTurn } from './state';
import { rejectWaiter } from './waitForResponse';

export async function tearDownWaiters(providers: AIProvider[], options: { stopClick?: boolean } = {}): Promise<void> {
  await Promise.all(
    providers.map(async (provider) => {
      const response = abandonProviderResponse(provider);
      if (options.stopClick && await stopProvider(provider)) response.cancelled = true;
      const turn = getActiveTurn(provider);
      if (turn !== undefined) rejectWaiter(provider, turn, new Error('Workflow cancelled by user'));
      clearInFlight(provider);
    }),
  );
  bumpTurnEpoch();
}
