#!/usr/bin/env node
// Build standalone `socialmcp` binaries with Bun (no Node needed to run them), pack them for a GitHub
// release, and fill in the Homebrew formula with their checksums.
//
//   node scripts/compile.mjs          this machine only, into bin/
//   node scripts/compile.mjs --all    every platform (Bun cross-compiles), archives, SHA256SUMS, socialmcp.rb
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'

const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const TARGETS = [
  { name: 'darwin-arm64', bun: 'bun-darwin-arm64' },
  { name: 'darwin-x64', bun: 'bun-darwin-x64' },
  { name: 'linux-x64', bun: 'bun-linux-x64' },
  { name: 'linux-arm64', bun: 'bun-linux-arm64' },
  { name: 'windows-x64', bun: 'bun-windows-x64', exe: '.exe' },
]
const all = process.argv.includes('--all')
const here = `${process.platform === 'win32' ? 'windows' : process.platform}-${process.arch}`
const targets = all ? TARGETS : TARGETS.filter((t) => t.name === here)
if (!targets.length) throw new Error(`No binary target for ${here}`)

rmSync('bin', { recursive: true, force: true })
const sums = []
for (const t of targets) {
  const dir = `bin/${t.name}`
  mkdirSync(dir, { recursive: true })
  const out = `${dir}/socialmcp${t.exe ?? ''}`
  execFileSync('bun', ['build', 'src/cli.ts', '--compile', '--minify', `--target=${t.bun}`, '--outfile', out], { stdio: 'inherit' })
  if (!all) continue
  const archive = `socialmcp-v${version}-${t.name}.${t.exe ? 'zip' : 'tar.gz'}`
  if (t.exe) execFileSync('zip', ['-j', `bin/${archive}`, out], { stdio: 'inherit' })
  else execFileSync('tar', ['-czf', `bin/${archive}`, '-C', dir, 'socialmcp'], { stdio: 'inherit' })
  sums.push({ target: t.name, archive, sha: createHash('sha256').update(readFileSync(`bin/${archive}`)).digest('hex') })
}

if (all) {
  writeFileSync('bin/SHA256SUMS', sums.map((s) => `${s.sha}  ${s.archive}\n`).join(''))
  let formula = readFileSync('Formula/socialmcp.rb', 'utf8').replace(/version "[^"]+"/, `version "${version}"`)
  for (const s of sums) formula = formula.replace(`REPLACE_WITH_SHA256_${s.target.toUpperCase().replace('-', '_')}`, s.sha)
  writeFileSync('bin/socialmcp.rb', formula)
  console.log(`Built ${sums.length} archives, bin/SHA256SUMS and bin/socialmcp.rb for v${version}`)
} else {
  console.log(`Built bin/${targets[0].name}/socialmcp`)
}
