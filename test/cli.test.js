import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../bin/locale-drift.js', import.meta.url));

function fixture(t, source) {
  const cwd = mkdtempSync(join(tmpdir(), 'locale-drift-test-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr || result.error?.message);
  };
  const write = (path, contents) => {
    const file = join(cwd, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, typeof contents === 'string' ? contents : JSON.stringify(contents));
  };
  const run = (...args) => spawnSync(process.execPath, [cli, '--base', 'main', ...args], { cwd, encoding: 'utf8' });

  git('init', '-q', '--initial-branch=main');
  git('config', 'user.name', 'Locale Drift Test');
  git('config', 'user.email', 'locale-drift-test@example.invalid');
  git('config', 'commit.gpgsign', 'false');
  if (source !== undefined) write('locales/en.json', source);
  git('add', '.');
  git('commit', '-qm', 'Baseline', '--allow-empty');
  git('switch', '-qc', 'feature');

  return { git, run, write };
}

test('reports missing new strings by locale and keeps literal dots distinct from nesting', (t) => {
  const { run, write } = fixture(t, { checkout: { title: 'Checkout' }, legacy: 'Backlog' });
  write('locales/en.json', {
    checkout: { title: 'Review your order', payNow: 'Pay now' },
    'checkout.payNow': 'Literal key',
    legacy: 'Backlog',
    unrelated: [ 'An array entry' ],
  });
  write('locales/ko.json', { 'checkout.payNow': '', checkout: { title: '결제' } });
  write('locales/es.json', '\uFEFF{"checkout":{"payNow":"Pagar"}}');

  const result = run();
  assert.equal(result.status, 1, result.stderr);
  assert.deepEqual(result.stdout.trim().split(/\r?\n/), [
    'locales/es.json  Missing key: ["checkout.payNow"] (added in locales/en.json)',
    'locales/ko.json  Missing key: checkout.payNow (added in locales/en.json)',
  ]);
});

test('uses the merge base and accepts existing translations for keys added on the feature branch', (t) => {
  const { git, run, write } = fixture(t, { home: 'Home' });
  git('switch', '-q', 'main');
  write('locales/en.json', { home: 'Home', greeting: 'Hello from main' });
  git('commit', '-qam', 'Advance main');
  git('switch', '-q', 'feature');
  write('locales/en.json', { home: 'Home', greeting: 'Hello from feature' });
  write('locales/ko.json', {});

  const missing = run();
  assert.equal(missing.status, 1, missing.stderr);
  assert.match(missing.stdout, /Missing key: greeting/);

  write('locales/ko.json', { greeting: '안녕' });
  const translated = run();
  assert.equal(translated.status, 0, translated.stderr);
  assert.match(translated.stdout, /No new translation keys are missing/);
});

test('checks every string in a new source file at a custom path', (t) => {
  const { run, write } = fixture(t);
  write('apps/web/messages/source.json', { welcome: 'Welcome', version: 1 });
  write('apps/web/messages/ko.json', { welcome: null });
  const result = run('--source', 'apps/web/messages/source.json');
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.stdout.trim(), 'apps/web/messages/ko.json  Missing key: welcome (added in apps/web/messages/source.json)');
});

test('returns an input error when the base is missing or a target has invalid JSON', (t) => {
  const { run, write } = fixture(t, { home: 'Home' });
  write('locales/en.json', { home: 'Home', added: 'New' });
  write('locales/ko.json', '{');

  const invalidTarget = run();
  assert.equal(invalidTarget.status, 2);
  assert.match(invalidTarget.stderr, /Invalid JSON in locales\/ko\.json/);

  const invalidBase = run('--base', 'does-not-exist');
  assert.equal(invalidBase.status, 2);
  assert.match(invalidBase.stderr, /Cannot resolve base "does-not-exist"/);
});
