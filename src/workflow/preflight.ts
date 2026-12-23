import type { AIProvider } from '../../shared/types';

export interface PreflightResult {
  ok: boolean;
  unavailable: AIProvider[];
  aliased: AIProvider[];
}
