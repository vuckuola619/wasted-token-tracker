import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';

const npmCli = process.env.npm_execpath;
assert.ok(npmCli, 'Run using npm run test:package');
const npm = (args, cwd) => execFileSync(process.execPath, [npmCli, ...args], { cwd, encoding: 'utf8', stdio:['ignore','pipe','inherit'] });
const root = process.cwd();
const dest = mkdtempSync(join(tmpdir(),'wtt-pack-'));
try {
  const [pack] = JSON.parse(npm(['pack','--json','--pack-destination',dest], root));
  const names = new Set(pack.files.map(f => f.path));
  for (const name of ['index.js','analytics.js','providers/ingestion.js','public/index.html','cli.js','mcp.js','LICENSE'])
    assert.ok(names.has(name), 'Missing package file: ' + name);
  for (const name of names)
    assert.ok(!/(?:^|\/)(?:\.env(?:\.|$)|\.npmrc$|auth-secret$|hmac-key$|webhooks\.json$|node_modules\/)/.test(name), 'Unexpected private file: ' + name);
  npm(['install','--ignore-scripts','--offline','--no-audit','--no-fund',resolve(dest,pack.filename)],dest);
  execFileSync(process.execPath,['--input-type=module','-e',
    "import {analyzeUsage} from 'wasted-token-tracker/analytics'; import {getSummary} from 'wasted-token-tracker'; if (typeof getSummary !== 'function' || analyzeUsage([]).acceptedCalls !== 0) process.exit(1);"],
    {cwd:dest,stdio:'inherit'});
  console.log('Packaged SDK import verified.');
} finally { rmSync(dest,{recursive:true,force:true}); }
