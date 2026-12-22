import { describe } from 'vitest';
import { testPresetRoundTrips } from './presetRoundTrips.js';

describe('planet worlds saved and loaded', () => testPresetRoundTrips('planet'));
