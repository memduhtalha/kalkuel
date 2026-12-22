import { expect, test } from 'vitest';

test('units lässt sich als Erstes laden', async () => {
  expect((await import('../../src/core/units')).GROUPS.length).toBeGreaterThan(5);
});
