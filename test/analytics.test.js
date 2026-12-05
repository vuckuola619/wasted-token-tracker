import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeUsage } from '../analytics.js';
import { getExactModelPricing } from '../models.js';

const claude = {provider:'claude', model:'claude-sonnet-4-6', inputTokens: 100000, outputTokens: 1000, cacheCreationInputTokens: 0, cacheReadInputTokens: 0};
test('diagnostics accept an iterable and exclude non-Claude cache semantics', () => {
  const result = analyzeUsage([claude, {...claude, cacheReadInputTokens: 100000},
    {...claude, provider:'codex', model:'gpt-5.4', cacheReadInputTokens: 999999}], {lookupPricing: getExactModelPricing});
  assert.equal(result.claude.inputTokens, 300000);
  assert.equal(result.claude.cacheReadShare, 1/3);
  assert.equal(result.pricing.exactMatchCoverage, 1);
  assert.equal(result.claude.calls, 2);
  assert.equal(result.claude.largeInputCalls, 2);
});
test('unknown pricing remains unmatched rather than silently free', () => {
  const result = analyzeUsage([claude, {...claude, model:'claude-sonnet-4-6-unverified-new-tier'}], {lookupPricing:getExactModelPricing});
  assert.equal(result.pricing.unmatchedCalls, 1);
  assert.equal(result.pricing.exactMatchCoverage, 0.5);
  assert.ok(result.signals.some(s => s.id === 'unmatched-pricing'));
});
test('low cache share is a review signal only with sufficient activity', () => {
  assert.ok(!analyzeUsage([claude]).signals.some(s => s.id === 'low-claude-cache-read-share'));
  assert.ok(analyzeUsage(Array(5).fill(claude)).signals.some(s => s.id === 'low-claude-cache-read-share'));
});
test('invalid records and empty input remain explicit', () => {
  const result = analyzeUsage([null, {...claude, inputTokens:-1}, {...claude, inputTokens:NaN}]);
  assert.equal(result.rejectedCalls, 3);
  assert.equal(result.claude.cacheReadShare, null);
  assert.equal(result.pricing.exactMatchCoverage, null);
  assert.deepEqual(result.signals, []);
  assert.throws(() => analyzeUsage([], {lowCacheReadShare:2}), TypeError);
});
