/**
 * Reusable, side-effect-free usage diagnostics. Does not read session files,
 * access prompts, use network services, or claim that expensive work is waste.
 * Pass normalized usage records and a pricing-match function if available.
 */
const validCount = n => Number.isSafeInteger(n) && n >= 0 && n <= 100_000_000;
const TOKEN_FIELDS = ['inputTokens', 'outputTokens', 'cacheCreationInputTokens', 'cacheReadInputTokens'];
export function analyzeUsage(calls, { lookupPricing = null, minClaudeInputTokens = 100_000, lowCacheReadShare = 0.2, largeClaudeInputTokens = 100_000 } = {}) {
  if (!Number.isSafeInteger(minClaudeInputTokens) || minClaudeInputTokens < 1 ||
      !Number.isFinite(lowCacheReadShare) || lowCacheReadShare < 0 || lowCacheReadShare > 1 ||
      !Number.isSafeInteger(largeClaudeInputTokens) || largeClaudeInputTokens < 1 ||
      (lookupPricing !== null && typeof lookupPricing !== 'function')) {
    throw new TypeError('Invalid analytics options');
  }
  let accepted = 0, rejected = 0, pricedCalls = 0, unpricedCalls = 0, unassessedCalls = 0;
  let claudeCalls = 0, claudeInput = 0, claudeReads = 0, largeCalls = 0;
  for (const call of calls) {
    if (!call || typeof call.model !== 'string' || !call.model.trim() || call.model.length > 200 ||
        /[\x00-\x1f\x7f]/.test(call.model) || typeof call.provider !== 'string' ||
        !TOKEN_FIELDS.every(field => validCount(call[field] ?? 0))) {
      rejected++;
      continue;
    }
    accepted++;
    if (lookupPricing) {
      if (lookupPricing(call.model)) pricedCalls++;
      else unpricedCalls++;
    } else unassessedCalls++;
    if (call.provider !== 'claude') continue;
    claudeCalls++;
    const reads = call.cacheReadInputTokens ?? 0;
    const input = (call.inputTokens ?? 0) + (call.cacheCreationInputTokens ?? 0) + reads;
    claudeInput += input;
    claudeReads += reads;
    if (input >= largeClaudeInputTokens) largeCalls++;
  }
  const share = claudeInput ? claudeReads / claudeInput : null;
  const signals = [];
  if (unpricedCalls) signals.push({ id: 'unmatched-pricing', observedCalls: unpricedCalls,
    recommendation: 'Review unmatched models before relying on aggregate API-price estimates.' });
  if (claudeCalls >= 5 && claudeInput >= minClaudeInputTokens && share !== null && share < lowCacheReadShare)
    signals.push({ id: 'low-claude-cache-read-share', observedShare: share,
      recommendation: 'Check whether recurring context can reuse a stable cached prefix. A low share can also be normal for fresh tasks.' });
  if (largeCalls) signals.push({ id: 'large-claude-input', observedCalls: largeCalls,
    thresholdTokens: largeClaudeInputTokens,
    recommendation: 'Review large-input requests for unnecessary context. Large requests may be necessary; this is not measured waste.' });
  return {
    acceptedCalls: accepted, rejectedCalls: rejected,
    pricing: { matchedCalls: pricedCalls, unmatchedCalls: unpricedCalls, unassessedCalls,
      exactMatchCoverage: accepted && lookupPricing ? pricedCalls / accepted : null },
    claude: { calls: claudeCalls, inputTokens: claudeInput, cacheReadTokens: claudeReads,
      cacheReadShare: share, largeInputCalls: largeCalls },
    signals,
  };
}
