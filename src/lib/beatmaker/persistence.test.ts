import test from 'node:test';
import assert from 'node:assert/strict';
import { saveBeatProject, loadBeatProject } from './persistence.ts';
import { createBeatProject } from './project.ts';
test('invalid projects fail before accessing storage', async () => {
  await assert.rejects(saveBeatProject({ ...createBeatProject(), bpm: Infinity }), /Cannot open/);
});
test('invalid asset payload fails before accessing storage', async () => {
  await assert.rejects(saveBeatProject(createBeatProject(), [{ id: 'broken' } as never]), /valid metadata and a Blob/);
});
test('unavailable storage reports a usable error', async () => {
  if (!globalThis.indexedDB) await assert.rejects(loadBeatProject('missing'), /storage is unavailable/);
});
