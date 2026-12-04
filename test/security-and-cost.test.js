import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const home = mkdtempSync(join(tmpdir(), 'wtt-test-'));
const oldHome = process.env.HOME;
const oldProfile = process.env.USERPROFILE;
process.env.HOME = home;
process.env.USERPROFILE = home;
const { initAuth, validateAuth, isAuthRequired, isTrustedRequest, csvSafe } = await import('../security.js');
const { calculateCost } = await import('../models.js');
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
test('remote binding and required mode cannot be disabled', () => {
  const keys = ['WASTED_TOKEN_HOST', 'WASTED_TOKEN_AUTH', 'WASTED_TOKEN_NO_AUTH'];
  const original = keys.map(k => process.env[k]);
  try {
    process.env.WASTED_TOKEN_HOST = '0.0.0.0';
    process.env.WASTED_TOKEN_NO_AUTH = '1';
    assert.equal(isAuthRequired(), true);
    process.env.WASTED_TOKEN_HOST = '127.0.0.1';
    process.env.WASTED_TOKEN_AUTH = 'required';
    assert.equal(isAuthRequired(), true);
    delete process.env.WASTED_TOKEN_AUTH;
    assert.equal(isAuthRequired(), false);
  } finally {
    keys.forEach((k,i) => { if (original[i] === undefined) delete process.env[k]; else process.env[k] = original[i]; });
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
test('CSV escaping preserves cells and neutralizes formulas', () => {
  assert.equal(csvSafe('normal'), 'normal');
  assert.equal(csvSafe('one,two'), '"one,two"');
  assert.equal(csvSafe('=1,2'), '"\'=1,2"');
  assert.equal(csvSafe('  @value'), "'  @value");
  assert.equal(csvSafe('a\rb'), '"a\rb"');
  assert.equal(csvSafe('a"b'), '"a""b"');
});
test('known fallback cost includes Claude cache writes and reads', () => {
  const actual = calculateCost('claude-sonnet-4-6', 1000000, 1000000, 1000000, 1000000);
  assert.ok(Math.abs(actual - 22.05) < 1e-9);
});
