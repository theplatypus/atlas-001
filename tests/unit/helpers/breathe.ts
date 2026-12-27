import { afterEach, beforeAll, beforeEach } from 'vitest';

/**
 * Lets each test file finish talking to Vitest before and after a test. A long
 * test never waits for anything, so an answer that arrives meanwhile is only
 * read once it ends. After a minute Vitest reports its own message as timed
 * out, and fails a run whose tests all passed.
 */
const answered = () => new Promise<void>((resolve) => setTimeout(resolve, 10));
beforeAll(answered);
beforeEach(answered);
afterEach(answered);
