import { describe } from 'vitest';
import { testPresetRoundTrips } from './presetRoundTrips.js';

describe('region worlds saved and loaded', () => testPresetRoundTrips('region'));
