import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const root = new URL('../', import.meta.url)
const lock = JSON.parse(readFileSync(new URL('package-lock.json', root), 'utf8'))
const entries = Object.entries(lock.packages)
const versions = name => entries.filter(([path]) => path.endsWith('/node_modules/' + name) || path === 'node_modules/' + name).map(([, pkg]) => pkg.version)
const atLeast = (version, minimum) => {
  assert.match(version, /^\d+\.\d+\.\d+$/, 'security floor requires a stable release')
  const a = version.split('.').map(Number), b = minimum.split('.').map(Number)
  return a[0] > b[0] || (a[0] === b[0] && (a[1] > b[1] || (a[1] === b[1] && a[2] >= b[2])))
}

test('November security runtime floor is pinned for builds and CI', () => {
  assert.equal(readFileSync(new URL('.nvmrc', root), 'utf8').trim(), '24.22.3')
  assert.equal(JSON.parse(readFileSync(new URL('package.json', root), 'utf8')).engines.node, '>=24.22.3 <25')
  assert.equal(lock.packages[''].engines.node, '>=24.22.3 <25')
  assert.equal(process.versions.node.split('.')[0], '24')
  assert.ok(atLeast(process.versions.node, '24.22.3'), 'Use patched Node from .nvmrc')
})

test('Vite and Vitest mocker include October security fixes in every installed copy', () => {
  assert.ok(versions('vite').length > 0)
  for (const version of versions('vite')) assert.ok(atLeast(version, '6.4.5'), version)
  for (const name of ['vitest', '@vitest/mocker']) {
    for (const version of versions(name)) assert.ok(atLeast(version, '4.1.12'), name + ' ' + version)
  }
})

test('Tailwind v4 removes the unpatched braces dependency chain', () => {
  for (const name of ['braces', 'micromatch', 'fast-glob']) assert.deepEqual(versions(name), [], name)
  assert.ok(versions('tailwindcss').length > 0)
  for (const version of versions('tailwindcss')) assert.ok(atLeast(version, '4.3.3'))
  assert.ok(versions('@tailwindcss/postcss').length > 0)
})

test('all nested brace-expansion resolutions include the DoS fixes', () => {
  assert.ok(versions('brace-expansion').length > 0)
  for (const version of versions('brace-expansion')) {
    const major = Number(version.split('.')[0])
    const minimum = major === 1 ? '1.1.21' : major === 2 ? '2.1.7' : major === 3 ? '3.0.1' : '5.0.12'
    assert.ok(atLeast(version, minimum), version)
  }
})

test('URI and IP parsers cannot regress to the vulnerable override versions', () => {
  for (const version of versions('fast-uri')) assert.ok(atLeast(version, '3.1.9'), version)
  for (const version of versions('ip-address')) assert.ok(atLeast(version, '10.7.2'), version)
})

test('Happy DOM includes the complete ESM alias injection fix', () => {
  assert.ok(versions('happy-dom').length > 0)
  for (const version of versions('happy-dom')) assert.ok(atLeast(version, '21.0.4'), version)
})

test('December command spawning, WebSocket and selector parser patches are retained', () => {
  for (const [name, minimum] of [['cross-spawn', '7.1.1'], ['ws', '8.23.4'], ['postcss-selector-parser', '7.1.8']]) {
    assert.ok(versions(name).length > 0)
    for (const version of versions(name)) assert.ok(atLeast(version, minimum), `${name}@${version}`)
  }
})

test('glob cancellation and minimatch preprocessing retain patched dependencies', () => {
  assert.ok(versions('glob').length > 0)
  for (const version of versions('glob')) assert.ok(atLeast(version, '15.0.14'), version)
  assert.ok(versions('minimatch').length > 0)
  for (const version of versions('minimatch')) {
    // ESLint's separate major 3 API is unaffected by these advisories.
    if (Number(version.split('.')[0]) >= 7) assert.ok(atLeast(version, '11.0.31'), version)
  }
})

test('the scoped minimatch upgrade preserves EditorConfig matching', async () => {
  const { createRequire } = await import('node:module')
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const require = createRequire(new URL('package.json', root))
  const scoped = createRequire(require.resolve('editorconfig'))
  assert.equal(scoped('minimatch/package.json').version, '11.0.31')
  const { minimatch } = scoped('minimatch')
  assert.equal(minimatch('Farm.vue', '*.{vue,ts}'), true)
  // Untrusted prototype options must not change later callers' defaults.
  const pattern = 'farm-editorconfig.txt'
  const filename = pattern.toUpperCase()
  minimatch(filename, pattern, JSON.parse('{"__proto__":{"nocase":true}}'))
  assert.equal(minimatch(filename, pattern), false, 'editorconfig: poisoned matcher cache')
  const fixture = mkdtempSync(join(tmpdir(), 'trovara-editorconfig-'))
  try {
    mkdirSync(join(fixture, 'components'))
    writeFileSync(join(fixture, '.editorconfig'), 'root = true\n\n[*.{vue,ts}]\nindent_style = space\nindent_size = 2\n')
    const result = require('editorconfig').parseSync(join(fixture, 'components/Farm.vue'))
    assert.equal(result.indent_style, 'space')
    assert.equal(result.indent_size, 2)
  } finally { rmSync(fixture, { recursive: true, force: true }) }
})

test('YAML parsing includes resource limits', () => {
  for (const v of versions('js-yaml')) assert.ok(atLeast(v, '4.3.3'), v)
})
