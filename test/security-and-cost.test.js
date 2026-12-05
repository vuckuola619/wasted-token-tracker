import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const home = mkdtempSync(join(tmpdir(), 'wtt-test-'));
const oldHome = process.env.HOME;
const oldProfile = process.env.USERPROFILE;
process.env.HOME = home;
process.env.USERPROFILE = home;
const { initAuth, validateAuth, isAuthRequired, isAPIRequestAuthorized, isTrustedRequest, csvSafe, serializeCsv, applySecurityHeaders, isValidProviderCall, auditLog, checkRateLimit, shouldAuditRateLimit, escapeTerminalText } = await import('../security.js');
const { calculateCost } = await import('../models.js');
const { getWebhookConfig, loadWebhookConfig, saveWebhookConfig } = await import('../webhooks.js');
test.after(() => {
  if (oldHome === undefined) delete process.env.HOME; else process.env.HOME = oldHome;
  if (oldProfile === undefined) delete process.env.USERPROFILE; else process.env.USERPROFILE = oldProfile;
  rmSync(home, { recursive: true, force: true });
});
test('authentication fails closed and accepts only bearer credentials', () => {
  assert.equal(validateAuth({headers: {}}), false);
  const token = initAuth();
  assert.match(token, /^[a-f0-9]{64}$/);
  assert.equal(validateAuth({headers: {authorization: 'Bearer ' + token}}), true);
  assert.equal(validateAuth({headers: {authorization: 'Bearer ' + '0'.repeat(64)}}), false);
  assert.equal(validateAuth({url: '/api/events?token=' + token, headers: {}}), false);
});
test('API authentication cannot be disabled on any binding', () => {
  const keys = ['WASTED_TOKEN_HOST', 'WASTED_TOKEN_AUTH', 'WASTED_TOKEN_NO_AUTH'];
  const original = keys.map(k => process.env[k]);
  try {
    delete process.env.WASTED_TOKEN_HOST;
    delete process.env.WASTED_TOKEN_AUTH;
    delete process.env.WASTED_TOKEN_NO_AUTH;
    assert.equal(isAuthRequired(), true);
    process.env.WASTED_TOKEN_HOST = '127.0.0.1';
    process.env.WASTED_TOKEN_AUTH = 'disabled';
    process.env.WASTED_TOKEN_NO_AUTH = '1';
    assert.equal(isAuthRequired(), true);
    process.env.WASTED_TOKEN_HOST = '0.0.0.0';
    assert.equal(isAuthRequired(), true);
    process.env.WASTED_TOKEN_AUTH = 'required';
    assert.equal(isAuthRequired(), true);
  } finally {
    keys.forEach((k,i) => { if (original[i] === undefined) delete process.env[k]; else process.env[k] = original[i]; });
  }
});
test('API authentication policy protects local and remote health diagnostics', () => {
  const keys = ['WASTED_TOKEN_HOST', 'WASTED_TOKEN_AUTH'];
  const original = keys.map(k => process.env[k]);
  try {
    const token = initAuth();
    delete process.env.WASTED_TOKEN_AUTH;
    process.env.WASTED_TOKEN_HOST = '0.0.0.0';
    assert.equal(isAPIRequestAuthorized({url: '/api/health', headers: {}}), false);
    assert.equal(isAPIRequestAuthorized({
      url: '/api/health',
      headers: {authorization: 'Bearer ' + token},
    }), true);
    process.env.WASTED_TOKEN_HOST = '127.0.0.1';
    assert.equal(isAPIRequestAuthorized({url: '/api/health', headers: {}}), false);
    process.env.WASTED_TOKEN_AUTH = 'required';
    assert.equal(isAPIRequestAuthorized({url: '/api/health', headers: {}}), false);
  } finally {
    keys.forEach((k, i) => {
      if (original[i] === undefined) delete process.env[k];
      else process.env[k] = original[i];
    });
  }
});
test('local requests reject cross-site origins and DNS rebinding', () => {
  const req = (host, extra = {}, url = '/api/summary') => ({url, headers: {host, ...extra}});
  assert.equal(isTrustedRequest(req('127.0.0.1:3777')), true);
  assert.equal(isTrustedRequest(req('localhost:3777', {origin:'http://localhost:3777'})), true);
  assert.equal(isTrustedRequest(req('[::1]:3777')), true);
  assert.equal(isTrustedRequest(req('attacker.example:3777')), false);
  assert.equal(isTrustedRequest(req('localhost:3777', {origin:'https://attacker.example'})), false);
  assert.equal(isTrustedRequest(req('localhost:3777', {origin:'null'})), false);
  assert.equal(isTrustedRequest(req('localhost:3777', {'sec-fetch-site':'cross-site'})), false);
  assert.equal(isTrustedRequest(req('localhost:3777', {}, '//attacker.example/api/summary')), false);
  assert.equal(isTrustedRequest(req('dashboard.example', {origin:'https://dashboard.example'}), '0.0.0.0'), true);
});
test('dashboard active code is self-hosted', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const scriptSources = [...html.matchAll(/<script\b[^>]*\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/gi)]
    .map(match => match[1] || match[2] || match[3]);
  assert.deepEqual(scriptSources, ['app.js']);

  const headers = new Map();
  applySecurityHeaders({ setHeader: (name, value) => headers.set(name, value) });
  const csp = headers.get('Content-Security-Policy');
  assert.match(csp, /(?:^|; )script-src 'self'(?:;|$)/);
  assert.doesNotMatch(csp, /script-src[^;]*https?:/);
});
test('request admission limits every client and coalesces rejection audits', () => {
  const req = {socket: {remoteAddress: '192.0.2.10'}};
  for (let i = 0; i < 120; i++) assert.equal(checkRateLimit(req).allowed, true);
  const rejected = checkRateLimit(req);
  assert.equal(rejected.allowed, false);
  assert.equal(rejected.remaining, 0);
  assert.ok(rejected.resetMs > 0);
  assert.equal(shouldAuditRateLimit(req), true);
  assert.equal(shouldAuditRateLimit(req), false);
});
test('audit persistence stops at the daily file cap', () => {
  const auditDir = join(home, '.wasted-token-tracker', 'audit');
  const auditPath = join(auditDir, `audit-${new Date().toISOString().split('T')[0]}.jsonl`);
  mkdirSync(auditDir, {recursive: true});
  auditLog('audit_cap_control');
  assert.ok(statSync(auditPath).size > 0);
  truncateSync(auditPath, 10 * 1024 * 1024);
  auditLog('audit_cap_rejection');
  assert.equal(statSync(auditPath).size, 10 * 1024 * 1024);
});
test('CSV escaping preserves cells and neutralizes formulas', () => {
  assert.equal(csvSafe('normal'), 'normal');
  assert.equal(csvSafe('one,two'), '"one,two"');
  assert.equal(csvSafe('=1,2'), '"\'=1,2"');
  assert.equal(csvSafe('  @value'), "'  @value");
  assert.equal(csvSafe(' =value'), "' =value");
  assert.equal(csvSafe('\t+value'), '"\'\t+value"');
  assert.equal(csvSafe('  -value'), "'  -value");
  assert.equal(csvSafe(' \t@value'), '"\' \t@value"');
  assert.equal(csvSafe('a\tb'), '"a\tb"');
  assert.equal(csvSafe('a\rb'), '"a\rb"');
  assert.equal(csvSafe('a\nb'), '"a\nb"');
  assert.equal(csvSafe('a"b'), '"a""b"');
});
test('CSV serialization protects every header and cell', () => {
  assert.equal(serializeCsv([]), '\n');
  assert.equal(serializeCsv([{ project: 'normal', costUSD: 1 }]), 'project,costUSD\nnormal,1');
  const csv = serializeCsv([{
    '=project': ' =formula',
    provider: 'one,two',
    quote: 'a"b',
    tab: 'a\tb',
    carriageReturn: 'a\rb',
    lineFeed: 'a\nb',
  }]);
  assert.ok(csv.startsWith("'=project,provider,quote,tab,carriageReturn,lineFeed\n"));
  assert.ok(csv.includes("' =formula"));
  assert.ok(csv.includes('"one,two"'));
  assert.ok(csv.includes('"a""b"'));
  assert.ok(csv.includes('"a\tb"'));
  assert.ok(csv.includes('"a\rb"'));
  assert.ok(csv.includes('"a\nb"'));
});
test('terminal escaping neutralizes controls and preserves readable names', () => {
  const controls = 'model\r\n\x1b]8;;https://example.test\x07link\x1b]8;;\x07\x1b]52;c;YQ==\x07\u202e';
  const expected = 'model\\x0d\\x0a\\x1b]8;;https://example.test\\x07link\\x1b]8;;\\x07\\x1b]52;c;YQ==\\x07\\u{202e}';
  assert.equal(escapeTerminalText(controls), expected);
  assert.equal(escapeTerminalText('モデル-éclair-🧠'), 'モデル-éclair-🧠');
  assert.equal(escapeTerminalText('a'.repeat(121)), `${'a'.repeat(120)}…`);
});
test('known fallback cost includes Claude cache writes and reads', () => {
  const actual = calculateCost('claude-sonnet-4-6', 1000000, 1000000, 1000000, 1000000);
  assert.ok(Math.abs(actual - 22.05) < 1e-9);
});
test('cost lookup rejects malformed provider values without throwing', () => {
  assert.equal(calculateCost({name: 'claude-sonnet-4-6'}, 1000, 1000), 0);
  assert.equal(calculateCost('claude-sonnet-4-6', {tokens: 1000}, 1000), 0);
});
test('provider call validation accepts normalized calls and rejects unsafe shapes', () => {
  const call = {
    provider: 'claude',
    model: 'claude-sonnet-4-6',
    inputTokens: 1000,
    outputTokens: 200,
    cacheCreationInputTokens: 0,
    cacheReadInputTokens: 0,
    cachedInputTokens: 0,
    reasoningTokens: 0,
    webSearchRequests: 0,
    costUSD: 0.006,
    tools: ['Read'],
    timestamp: '2026-12-05T00:00:00.000Z',
    speed: 'standard',
    deduplicationKey: 'message-1',
    userMessage: 'Explain this file',
    sessionId: 'session-1',
  };

  assert.equal(isValidProviderCall(call, 'claude'), true);
  assert.equal(isValidProviderCall({...call, model: {name: call.model}}, 'claude'), false);
  assert.equal(isValidProviderCall({...call, tools: {name: 'Read'}}, 'claude'), false);
  assert.equal(isValidProviderCall({...call, timestamp: 1_765_000_000_000}, 'claude'), false);
  assert.equal(isValidProviderCall({...call, inputTokens: Number.NaN}, 'claude'), false);
});
test('webhook credentials are saved with owner-only permissions', {
  skip: process.platform === 'win32',
}, async () => {
  const configDir = join(home, '.wasted-token-tracker');
  const configPath = join(configDir, 'webhooks.json');
  const config = { webhooks: [{ id: 'alerts', type: 'slack', url: 'https://example.test/secret' }] };
  const previousUmask = process.umask(0o022);
  try {
    await saveWebhookConfig(config);
  } finally {
    process.umask(previousUmask);
  }

  assert.equal(statSync(configDir).mode & 0o777, 0o700);
  assert.equal(statSync(configPath).mode & 0o777, 0o600);
  assert.deepEqual(JSON.parse(readFileSync(configPath, 'utf-8')), config);
  assert.deepEqual(getWebhookConfig(), config);
});
test('loading webhook credentials repairs permissive legacy modes', {
  skip: process.platform === 'win32',
}, async () => {
  const configDir = join(home, '.wasted-token-tracker');
  const configPath = join(configDir, 'webhooks.json');
  const config = { webhooks: [{ id: 'bot', type: 'telegram', botToken: 'secret-token' }] };
  mkdirSync(configDir, { recursive: true });
  writeFileSync(configPath, JSON.stringify(config));
  chmodSync(configDir, 0o755);
  chmodSync(configPath, 0o644);

  assert.deepEqual(await loadWebhookConfig(), config);
  assert.equal(statSync(configDir).mode & 0o777, 0o700);
  assert.equal(statSync(configPath).mode & 0o777, 0o600);
});
