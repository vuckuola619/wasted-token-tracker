# Analytics SDK quickstart

The analytics module is a pure, synchronous ES module. It accepts iterable normalized records supplied by the caller and does not discover files or contact an external service.

From a source checkout:

```js
import { analyzeUsage } from './analytics.js';

const records = [{
  provider: 'claude',
  model: 'claude-sonnet-4-6',
  inputTokens: 10000,
  outputTokens: 500,
  cacheCreationInputTokens: 0,
  cacheReadInputTokens: 90000
}];
console.log(analyzeUsage(records).claude.cacheReadShare); // 0.9
```

After publication of a version containing the SDK, use the package subpath `wasted-token-tracker/analytics`.

## Semantics and privacy

For Claude, uncached input, cache writes and cache reads are separate categories. The cache read share is reads divided by their sum. Empty observations yield null rather than a fabricated percentage. Other provider accounting may differ.

Supply `lookupPricing` only when a trusted pricing lookup is available. A pricing match is not proof of current price or invoiced cost. Large-context and low-cache-share signals prompt investigation; they are not proof of waste. Keep session payloads private and share only synthetic fixtures or reviewed aggregate data.
