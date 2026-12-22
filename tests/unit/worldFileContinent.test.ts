import { describe } from 'vitest';
import { testPresetRoundTrips } from './presetRoundTrips.js';

describe('continent worlds saved and loaded', () => testPresetRoundTrips('continent'));
