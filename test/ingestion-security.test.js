import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  boundedReaddir,
  createIngestionContext,
  INGESTION_LIMITS,
  IngestionLimitError,
  readSessionText,
} from '../providers/ingestion.js';

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'wtt-ingestion-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('oversized session files are rejected before allocation', async (t) => {
  const dir = fixture(t);
  const session = join(dir, 'oversized.jsonl');
  writeFileSync(session, '123456789');
  const context = createIngestionContext({ ...INGESTION_LIMITS, maxFileBytes: 8 });

  await assert.rejects(
    readSessionText(session, context.forProvider('test')),
    IngestionLimitError,
  );
});

test('ordinary JSONL content remains readable', async (t) => {
  const dir = fixture(t);
  const session = join(dir, 'session.jsonl');
  const content = '{"type":"user"}\n{"type":"assistant"}\n';
  writeFileSync(session, content);
  const context = createIngestionContext(INGESTION_LIMITS);

  assert.equal(await readSessionText(session, context.forProvider('test')), content);
});

test('oversized JSONL records reject the provider', async (t) => {
  const dir = fixture(t);
  const session = join(dir, 'long-line.jsonl');
  writeFileSync(session, '12345\n');
  const context = createIngestionContext({ ...INGESTION_LIMITS, maxJsonlLineBytes: 4 });

  await assert.rejects(
    readSessionText(session, context.forProvider('test')),
    IngestionLimitError,
  );
});

test('directory enumeration stops at its budget', async (t) => {
  const dir = fixture(t);
  writeFileSync(join(dir, 'one.json'), '{}');
  writeFileSync(join(dir, 'two.json'), '{}');
  const context = createIngestionContext({ ...INGESTION_LIMITS, maxDiscoveryEntries: 1 });

  await assert.rejects(
    boundedReaddir(dir, context.forProvider('test')),
    IngestionLimitError,
  );
});

test('retained calls share aggregate limits', () => {
  const context = createIngestionContext({
    ...INGESTION_LIMITS,
    maxCallsPerProvider: 2,
    maxCallsPerScan: 2,
  });
  const budget = context.forProvider('test');
  budget.reserveCall();
  budget.reserveCall();

  assert.throws(() => budget.reserveCall(), IngestionLimitError);
});
