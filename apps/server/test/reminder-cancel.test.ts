// Cancelling a reminder by how people say it (December 5, 2026): "cancel the stretch reminder" used to reach the AI,
// which has no reminder tool and said there was nothing to cancel.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

process.env.TAURUS_HOME = mkdtempSync(join(tmpdir(), 'taurus-reminders-'));
process.env.TAURUS_FAST = '1';

test('"cancel the stretch reminder", "cancel the reminder to stretch" and a lone "cancel my reminder" all cancel it', async () => {
  const { instant } = await import('../src/instant.ts');
  const { upcoming, resetTimers } = await import('../src/timers.ts');
  for (const say of ['cancel the stretch reminder', 'cancel the reminder to stretch', 'cancel my reminder']) {
    resetTimers();
    await instant('remind me in 10 minutes to stretch', 'ask');
    assert.equal(upcoming().length, 1, say);
    const answer = await instant(say, 'ask');
    assert.match(answer?.text ?? '', /^Cancelled/i, say);
    assert.equal(upcoming().length, 0, say);
  }
  resetTimers();
});
