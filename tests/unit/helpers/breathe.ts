import { afterEach } from 'vitest';

/**
 * Lets each test file answer Vitest between tests. A file of long tests that
 * never wait for anything keeps its thread busy for minutes, and Vitest then
 * reports its own messages as timed out and fails a run whose tests all passed.
 */
afterEach(() => new Promise<void>((resolve) => setImmediate(resolve)));
