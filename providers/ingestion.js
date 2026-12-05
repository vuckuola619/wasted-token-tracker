import { lstat, open, opendir, realpath } from 'fs/promises';
import { constants as fsConstants } from 'fs';
import { join } from 'path';

export const INGESTION_LIMITS = Object.freeze({
  maxFileBytes: 16 * 1024 * 1024,
  maxJsonlLineBytes: 1024 * 1024,
  maxFilesPerProvider: 1_000,
  maxBytesPerProvider: 256 * 1024 * 1024,
  maxBytesPerScan: 512 * 1024 * 1024,
  maxCallsPerProvider: 100_000,
  maxCallsPerScan: 200_000,
  maxDiscoveryEntries: 20_000,
  maxDiscoveryDirectories: 2_000,
  maxDiscoveryDepth: 8,
});

export class IngestionLimitError extends Error {
  constructor(provider, limit) {
    super(`Session ingestion limit exceeded for ${provider}: ${limit}`);
    this.name = 'IngestionLimitError';
  }
}

export function createIngestionContext(limits = INGESTION_LIMITS) {
  const context = {
    limits,
    totalBytes: 0,
    totalCalls: 0,
    budgets: new Map(),
    forProvider(provider) {
      if (!this.budgets.has(provider)) {
        this.budgets.set(provider, createProviderBudget(provider, this));
      }
      return this.budgets.get(provider);
    },
  };
  return context;
}

export function createProviderBudget(provider, context = createIngestionContext()) {
  return {
    provider,
    context,
    files: new Map(),
    bytes: 0,
    calls: 0,
    discoveryEntries: 0,
    discoveryDirectories: 0,
    rejection: null,

    reject(limit) {
      if (!this.rejection) this.rejection = new IngestionLimitError(this.provider, limit);
      throw this.rejection;
    },

    assertSafe() {
      if (this.rejection) throw this.rejection;
    },

    reserveFile(filePath, size) {
      this.assertSafe();
      const previousSize = this.files.get(filePath);
      const fileDelta = previousSize === undefined ? 1 : 0;
      const byteDelta = previousSize === undefined ? size : Math.max(0, size - previousSize);
      const { limits } = this.context;

      if (size > limits.maxFileBytes) this.reject('file bytes');
      if (this.files.size + fileDelta > limits.maxFilesPerProvider) this.reject('provider files');
      if (this.bytes + byteDelta > limits.maxBytesPerProvider) this.reject('provider bytes');
      if (this.context.totalBytes + byteDelta > limits.maxBytesPerScan) this.reject('scan bytes');

      if (previousSize === undefined) this.files.set(filePath, size);
      if (byteDelta > 0) {
        this.files.set(filePath, size);
        this.bytes += byteDelta;
        this.context.totalBytes += byteDelta;
      }
    },

    reserveCall() {
      this.assertSafe();
      const { limits } = this.context;
      if (this.calls + 1 > limits.maxCallsPerProvider) this.reject('provider calls');
      if (this.context.totalCalls + 1 > limits.maxCallsPerScan) this.reject('scan calls');
      this.calls++;
      this.context.totalCalls++;
    },

    noteEntry() {
      this.assertSafe();
      if (++this.discoveryEntries > this.context.limits.maxDiscoveryEntries) {
        this.reject('discovery entries');
      }
    },

    noteDirectory() {
      this.assertSafe();
      if (++this.discoveryDirectories > this.context.limits.maxDiscoveryDirectories) {
        this.reject('discovery directories');
      }
    },
  };
}

function ensureBudget(budget) {
  return budget ?? createProviderBudget('standalone');
}

async function canonicalRegularFile(filePath, budget) {
  const linkStats = await lstat(filePath);
  if (linkStats.isSymbolicLink()) budget.reject('symbolic-link source');

  const canonicalPath = await realpath(filePath);
  const fileStats = await lstat(canonicalPath);
  if (!fileStats.isFile()) budget.reject('non-regular source');
  budget.reserveFile(canonicalPath, fileStats.size);
  return { path: canonicalPath, size: fileStats.size };
}

export async function admitSessionSource(source, suppliedBudget) {
  const budget = ensureBudget(suppliedBudget);
  const linkStats = await lstat(source.path);
  if (linkStats.isSymbolicLink()) budget.reject('symbolic-link source');

  const canonicalPath = await realpath(source.path);
  const sourceStats = await lstat(canonicalPath);
  if (sourceStats.isDirectory()) return { ...source, path: canonicalPath };
  if (!sourceStats.isFile()) budget.reject('non-regular source');

  budget.reserveFile(canonicalPath, sourceStats.size);
  return { ...source, path: canonicalPath };
}

export async function readSessionText(filePath, suppliedBudget) {
  const budget = ensureBudget(suppliedBudget);
  const admitted = await canonicalRegularFile(filePath, budget);
  const noFollow = process.platform === 'win32' ? 0 : (fsConstants.O_NOFOLLOW ?? 0);
  const openFlags = fsConstants.O_RDONLY | noFollow;
  const handle = await open(admitted.path, openFlags);

  try {
    const fileStats = await handle.stat();
    if (!fileStats.isFile()) budget.reject('non-regular source');
    budget.reserveFile(admitted.path, fileStats.size);

    const content = Buffer.alloc(fileStats.size);
    let offset = 0;
    while (offset < content.length) {
      const { bytesRead } = await handle.read(content, offset, content.length - offset, offset);
      if (bytesRead === 0) break;
      offset += bytesRead;
    }

    const overflow = Buffer.alloc(1);
    const { bytesRead: overflowBytes } = await handle.read(overflow, 0, 1, offset);
    if (overflowBytes > 0 || offset !== content.length) budget.reject('file changed while reading');

    if (admitted.path.endsWith('.jsonl')) {
      let lineBytes = 0;
      for (const byte of content) {
        if (byte === 0x0a) {
          lineBytes = 0;
        } else if (++lineBytes > budget.context.limits.maxJsonlLineBytes) {
          budget.reject('JSONL line bytes');
        }
      }
    }

    return content.toString('utf8');
  } finally {
    await handle.close();
  }
}

export async function boundedReaddir(dirPath, suppliedBudget, options = {}) {
  const budget = ensureBudget(suppliedBudget);
  const recursive = options.recursive === true;
  const maxDepth = Math.min(
    options.maxDepth ?? budget.context.limits.maxDiscoveryDepth,
    budget.context.limits.maxDiscoveryDepth,
  );
  const root = await realpath(dirPath);
  const rootStats = await lstat(root);
  if (!rootStats.isDirectory()) return [];

  const entries = [];
  async function walk(currentPath, relativePath, depth) {
    budget.noteDirectory();
    const directory = await opendir(currentPath);
    for await (const entry of directory) {
      budget.noteEntry();
      if (entry.isSymbolicLink()) budget.reject('symbolic-link discovery entry');

      const relativeName = relativePath ? join(relativePath, entry.name) : entry.name;
      entries.push(relativeName);

      if (recursive && entry.isDirectory()) {
        if (depth >= maxDepth) budget.reject('discovery depth');
        await walk(join(currentPath, entry.name), relativeName, depth + 1);
      }
    }
  }

  await walk(root, '', 0);
  return entries;
}
