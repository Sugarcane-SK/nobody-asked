// Part 2 of 3 of the random sessions, in a file of its own so that they run at the same time (tests/stress-sessions.ts).

import { describe, it } from 'vitest';
import { everyInvariantHolds, SESSIONS } from './stress-sessions';

describe('stress: the engine under random conditions, part 2', () => {
  it(`holds every invariant across ${SESSIONS} random sessions`, { timeout: 600_000 }, () => everyInvariantHolds(501));
});
