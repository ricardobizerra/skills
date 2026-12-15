#!/usr/bin/env node
// skills/engineering/verify/scripts/verify-smoke.mjs
// Generalized readiness probe and end-to-end smoke verification for HTTP & GraphQL stacks.
// Zero external dependencies (uses native fetch in Node 20+ and node:child_process).

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const SLUG_RE = /^[a-zA-Z0-9._-]+$/;
const GQL_HEALTH_QUERY = JSON.stringify({ query: 'query HealthCheck { __typename }' });

export function parseCliArgs(argv = process.argv.slice(2)) {
  const parsed = {
    urls: [],
    graphqlUrls: [],
    csrfHeader: null,
    timeoutMs: null,
    pollIntervalMs: null,
    configPath: null,
    selfTest: false,
    silent: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--self-test') {
      parsed.selfTest = true;
    } else if (arg === '--silent') {
      parsed.silent = true;
    } else if (arg === '--url' && argv[i + 1]) {
      parsed.urls.push(argv[++i]);
    } else if (arg === '--graphql-url' && argv[i + 1]) {
      parsed.graphqlUrls.push(argv[++i]);
    } else if (arg === '--csrf-header' && argv[i + 1]) {
      parsed.csrfHeader = argv[++i];
    } else if (arg === '--timeout' && argv[i + 1]) {
      parsed.timeoutMs = parseInt(argv[++i], 10) || null;
    } else if (arg === '--interval' && argv[i + 1]) {
      parsed.pollIntervalMs = parseInt(argv[++i], 10) || null;
    } else if (arg === '--config' && argv[i + 1]) {
      parsed.configPath = argv[++i];
    }
  }

  return parsed;
}

export function parseHeaderPair(headerStr) {
  if (!headerStr || typeof headerStr !== 'string') return { 'content-type': 'application/json' };
  const idx = headerStr.indexOf(':');
  if (idx === -1) return { 'content-type': 'application/json' };
  const key = headerStr.slice(0, idx).trim().toLowerCase();
  const val = headerStr.slice(idx + 1).trim();
  if (!key || !val) return { 'content-type': 'application/json' };
  return { [key]: val, 'content-type': 'application/json' };
}

export function resolveComposeProject(rootDir = process.cwd()) {
  if (process.env.COMPOSE_PROJECT_NAME && SLUG_RE.test(process.env.COMPOSE_PROJECT_NAME)) {
    return process.env.COMPOSE_PROJECT_NAME;
  }
  const wtPath = resolve(rootDir, '.worktree.json');
  if (existsSync(wtPath)) {
    try {
      const wt = JSON.parse(readFileSync(wtPath, 'utf8'));
      const candidate = wt.composeProject || wt.name;
      if (candidate && SLUG_RE.test(candidate)) {
        return candidate;
      }
    } catch {
      // Ignore malformed .worktree.json
    }
  }
  return null;
}

export function resolveEndpoints(rootDir = process.cwd(), cliArgs = {}) {
  const smokeConfigPath = cliArgs.configPath
    ? resolve(rootDir, cliArgs.configPath)
    : resolve(rootDir, '.smoke.json');

  const composeProject = resolveComposeProject(rootDir);

  if (existsSync(smokeConfigPath)) {
    let cfg;
    try {
      cfg = JSON.parse(readFileSync(smokeConfigPath, 'utf8'));
    } catch (err) {
      throw new Error(`Invalid JSON in smoke config (${smokeConfigPath}): ${err.message}`);
    }
    return {
      appName: cfg.appName || composeProject || 'app-stack',
      composeProject,
      customProbes: Array.isArray(cfg.probes) ? cfg.probes : null,
      timeoutMs: cfg.timeoutMs || null,
      pollIntervalMs: cfg.pollIntervalMs || null,
    };
  }

  return {
    appName: composeProject || 'app-stack',
    composeProject,
    customProbes: null,
    timeoutMs: null,
    pollIntervalMs: null,
  };
}

export function buildProbes({ customProbes = null, cliArgs = {} }) {
  const csrfHeaders = parseHeaderPair(cliArgs.csrfHeader);

  if (
    (Array.isArray(cliArgs.urls) && cliArgs.urls.length > 0) ||
    (Array.isArray(cliArgs.graphqlUrls) && cliArgs.graphqlUrls.length > 0)
  ) {
    const probes = [];
    for (const url of cliArgs.urls || []) {
      probes.push({
        name: `HTTP GET ${url}`,
        url,
        method: 'GET',
        headers: {},
        validate: (res) => res.status >= 200 && res.status < 400,
      });
    }
    for (const gqlUrl of cliArgs.graphqlUrls || []) {
      probes.push({
        name: `GraphQL Introspection ${gqlUrl}`,
        url: gqlUrl,
        method: 'POST',
        headers: csrfHeaders,
        body: GQL_HEALTH_QUERY,
        validate: async (res) => {
          if (res.status !== 200) return false;
          const data = await res.json();
          return data?.data?.__typename !== undefined;
        },
      });
    }
    return probes;
  }

  if (Array.isArray(customProbes) && customProbes.length > 0) {
    return customProbes.map((p, idx) => {
      const isGql = p.type === 'graphql';
      const allowedStatuses = Array.isArray(p.expectStatus) ? p.expectStatus : [200, 302, 307];
      return {
        name: p.name || `Probe #${idx + 1} (${p.url})`,
        url: p.url,
        method: p.method || (isGql ? 'POST' : 'GET'),
        headers: isGql ? parseHeaderPair(p.csrfHeader || cliArgs.csrfHeader) : p.headers || {},
        body: isGql ? GQL_HEALTH_QUERY : p.body,
        validate: isGql
          ? async (res) => {
              if (res.status !== 200) return false;
              const data = await res.json();
              return data?.data?.__typename !== undefined;
            }
          : (res) => allowedStatuses.includes(res.status),
      };
    });
  }

  throw new Error(
    'No smoke targets configured. Pass --url / --graphql-url CLI flags or define probes in .smoke.json (see docs/agents/verification.md).',
  );
}

export async function runSmokeCheck(options = {}, adapters = {}) {
  const cliArgs = options.cliArgs || {};
  const rootDir = options.rootDir || process.cwd();
  const resolved = resolveEndpoints(rootDir, cliArgs);

  const timeoutMs = options.timeoutMs || cliArgs.timeoutMs || resolved.timeoutMs || 120_000;
  const pollIntervalMs = options.pollIntervalMs || cliArgs.pollIntervalMs || resolved.pollIntervalMs || 1800;
  const silent = Boolean(options.silent || cliArgs.silent);

  const fetchFn = adapters.fetch || globalThis.fetch;
  const logFn = adapters.log || (silent ? () => {} : console.log);
  const errFn = adapters.error || console.error;
  const dumpLogsFn =
    adapters.dumpLogs ||
    (() => {
      try {
        logFn('\n--- Docker Container Logs on Failure ---');
        const composeArgs = resolved.composeProject
          ? ['compose', '-p', resolved.composeProject, 'logs', '--tail=100']
          : ['compose', 'logs', '--tail=100'];
        const logs = execFileSync('docker', composeArgs, {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        errFn(logs);
      } catch (err) {
        errFn(`Failed to retrieve container logs: ${err.message}`);
      }
    });

  const probes = buildProbes({
    customProbes: resolved.customProbes,
    cliArgs,
  });

  logFn(`[verify-smoke] Targeting stack: ${resolved.appName} (${probes.length} probe(s))`);

  const startTime = Date.now();
  let round = 0;

  while (Date.now() - startTime < timeoutMs) {
    round++;
    let allPassed = true;
    const failures = [];

    for (const probe of probes) {
      try {
        const res = await fetchFn(probe.url, {
          method: probe.method,
          headers: probe.headers,
          body: probe.body,
        });
        const isValid = await probe.validate(res);
        if (!isValid) {
          allPassed = false;
          failures.push(`${probe.name} returned status ${res.status}`);
        }
      } catch (err) {
        allPassed = false;
        failures.push(`${probe.name} connection error: ${err.message}`);
      }
    }

    if (allPassed) {
      const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
      logFn(`✅ [verify-smoke] All ${probes.length} readiness probe(s) succeeded in ${elapsed}s (round ${round})!`);
      return { success: true, elapsedSeconds: parseFloat(elapsed), rounds: round, probeCount: probes.length };
    }

    if (round % 5 === 1) {
      logFn(`[verify-smoke] Waiting for services... (${failures[0]})`);
    }

    await new Promise((r) => setTimeout(r, pollIntervalMs));
  }

  errFn(`❌ [verify-smoke] Timed out after ${(timeoutMs / 1000).toFixed(0)}s waiting for services.`);
  dumpLogsFn();
  throw new Error(`Smoke verification failed: services did not become ready within ${timeoutMs / 1000}s`);
}

export async function runSelfTest() {
  console.log('Running verify-smoke self-test...');

  // Test 1: Fail fast when neither CLI flags nor .smoke.json are configured
  const emptyEndpoints = resolveEndpoints('/tmp');
  let threwUnconfigured = false;
  try {
    buildProbes({ customProbes: emptyEndpoints.customProbes, cliArgs: {} });
  } catch (err) {
    threwUnconfigured = err.message.includes('No smoke targets configured');
  }
  if (!threwUnconfigured) {
    throw new Error('Self-test failed: expected buildProbes() to fail fast when unconfigured');
  }

  // Test 2: CLI flag parsing & custom probe generation
  const cli = parseCliArgs([
    '--url',
    'http://localhost:8000/health',
    '--graphql-url',
    'http://localhost:8000/graphql',
    '--csrf-header',
    'x-csrf-token:test123',
    '--timeout',
    '5000',
  ]);
  const customProbes = buildProbes({
    customProbes: emptyEndpoints.customProbes,
    cliArgs: cli,
  });
  if (customProbes.length !== 2 || customProbes[1].headers['x-csrf-token'] !== 'test123') {
    throw new Error(`Self-test failed: custom CLI probes mismatch (${JSON.stringify(customProbes)})`);
  }

  // Test 3: Successful probe execution with mock adapter
  const mockFetchSuccess = async (url, options) => {
    if (url.includes('/graphql')) {
      if (!options.headers['x-csrf-token']) {
        return { status: 403, json: async () => ({ error: 'CSRF blocked' }) };
      }
      return { status: 200, json: async () => ({ data: { __typename: 'Query' } }) };
    }
    return { status: 200, json: async () => ({}) };
  };

  const successResult = await runSmokeCheck(
    { timeoutMs: 5000, pollIntervalMs: 10, silent: true, rootDir: '/tmp', cliArgs: cli },
    { fetch: mockFetchSuccess, log: () => {}, error: () => {} },
  );

  if (!successResult.success || successResult.rounds !== 1 || successResult.probeCount !== 2) {
    throw new Error(`Self-test failed: expected success on round 1, got ${JSON.stringify(successResult)}`);
  }

  // Test 4: Timeout handling and failure dump callback
  let dumpLogsCalled = false;
  const mockFetchFailure = async () => {
    throw new Error('Connection refused');
  };

  try {
    await runSmokeCheck(
      { timeoutMs: 80, pollIntervalMs: 15, silent: true, rootDir: '/tmp', cliArgs: cli },
      {
        fetch: mockFetchFailure,
        log: () => {},
        error: () => {},
        dumpLogs: () => {
          dumpLogsCalled = true;
        },
      },
    );
    throw new Error('Self-test failed: expected runSmokeCheck to throw on timeout');
  } catch {
    if (!dumpLogsCalled) {
      throw new Error('Self-test failed: dumpLogs was not called on timeout');
    }
  }

  console.log('✅ verify-smoke self-test passed (fail-fast unconfigured check, CLI custom probes, CSRF headers, and timeout diagnostics verified).');
}

const cliArgs = parseCliArgs();
if (cliArgs.selfTest) {
  runSelfTest().catch((err) => {
    console.error(err);
    process.exit(1);
  });
} else if (process.argv[1] && process.argv[1].endsWith('verify-smoke.mjs')) {
  runSmokeCheck({ cliArgs }).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
