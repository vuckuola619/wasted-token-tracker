import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeEfficiency } from '../parser.js';

test('Claude cache share uses only Claude input and excludes other providers', () => {
  const result = summarizeEfficiency([
    { provider: 'claude', totalInputTokens: 100, totalOutputTokens: 20, totalCacheWriteTokens: 100, totalCacheReadTokens: 800, totalApiCalls: 2, totalCostUSD: 0.02 },
    { provider: 'codex', totalInputTokens: 200, totalOutputTokens: 80, totalCacheReadTokens: 5000, totalApiCalls: 3, totalCostUSD: 0.03 },
  ]);
  assert.equal(result.claudeCache.readShare, 0.8);
  assert.equal(result.inputOutputTokenRatio, 3);
  assert.equal(result.averageEstimatedCostPerCallUSD, 0.01);
});
test('empty usage does not display fabricated percentages or zero cost per call', () => {
  const result = summarizeEfficiency([]);
  assert.equal(result.claudeCache.readShare, null);
  assert.equal(result.averageEstimatedCostPerCallUSD, null);
  assert.equal(result.inputOutputTokenRatio, null);
});
