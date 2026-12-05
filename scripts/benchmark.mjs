import { performance } from 'node:perf_hooks';
import { arch, platform, cpus } from 'node:os';
import assert from 'node:assert/strict';
import { analyzeUsage } from '../analytics.js';

const sizes = [10_000, 100_000, 200_000];
const samples = 7;
function* fixture(count) {
  for (let i = 0; i < count; i++) {
    yield {
      provider: i % 2 === 0 ? 'claude' : 'codex',
      model: i % 2 === 0 ? 'claude-sonnet-4-6' : 'fixture-codex',
      inputTokens: 1000 + i % 3000,
      outputTokens: 500,
      cacheCreationInputTokens: 100,
      cacheReadInputTokens: 3000,
    };
  }
}
const lookupPricing = model => model === 'claude-sonnet-4-6';
const run = size => {
  const start = performance.now();
  const result = analyzeUsage(fixture(size), {lookupPricing});
  const durationMs = performance.now() - start;
  assert.equal(result.acceptedCalls, size);
  assert.equal(result.rejectedCalls, 0);
  assert.equal(result.pricing.exactMatchCoverage, 0.5);
  return durationMs;
};
for (let i = 0; i < 3; i++) run(10_000);
const results = sizes.map(records => {
  const durations = Array.from({length:samples}, () => run(records)).sort((a,b)=>a-b);
  const medianMs = durations[Math.floor(samples/2)];
  return {records, samples, medianMs, minMs:durations[0], maxMs:durations.at(-1),
    medianRecordsPerSecond: Math.round(records / Math.max(medianMs, Number.EPSILON) * 1000)};
});
console.log(JSON.stringify({
  benchmark: 'Synthetic in-memory analytics iterator (not end-to-end parsing)',
  runtime: process.version, platform:platform(), arch:arch(), logicalCpus:cpus().length,
  results,
}, null, 2));
