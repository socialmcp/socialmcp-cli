# Releasing

## Order: the SDK first

The CLI depends on the Node SDK (`socialmcp` on npm, `"socialmcp": "^0.1.0"`). Until that is published,
`npm install` here fails, and so would CI and `npm i -g @socialmcp/cli`.

1. Publish `@socialmcp/sdk` 0.1.0 from `socialmcp-node` (push its `v0.1.0` tag).
2. Here, run `npm install` once to create `package-lock.json`, commit it.
3. Push the `v0.1.0` tag here (it must match `version` in package.json).

Before step 1, work against the local SDK: `npm install` won't resolve, so run `npm run link-sdk`
(`npm install --no-save ../socialmcp-node`): it installs everything and links `@socialmcp/sdk` to the folder
next to this one, without touching package.json.

## One-time setup

- **GitHub repo** `socialmcp/socialmcp-cli`.
- **npm**: the first publish of a new package can't use trusted publishing (the package must exist to
  link it). Either publish 0.1.0 by hand (`npm login`, `npm run build`, `npm publish --access public`) or add an
  `NPM_TOKEN` repository secret for the first run. Then on npmjs.com → @socialmcp/cli → Settings → Trusted
  publishers, add GitHub Actions with repo `socialmcp/socialmcp-cli` and workflow `release.yml`, and remove the
  token. Later releases publish with provenance and no token.
- **Homebrew** (optional): create the repo `socialmcp/homebrew-tap` with a `Formula/` folder. Each release
  attaches a filled-in `socialmcp.rb` (version and checksums) to the GitHub release; copy it to
  `Formula/socialmcp.rb` in the tap. To have the release do it, add a `HOMEBREW_TAP_TOKEN` secret: a
  fine-grained token with contents read/write on `socialmcp/homebrew-tap`.

## What a `v*` tag does (`.github/workflows/release.yml`)

1. Checks the tag matches package.json, runs the tests.
2. Publishes to npm with provenance.
3. Builds standalone binaries with Bun (`bun build --compile`) for macOS (arm64, x64), Linux (x64, arm64)
   and Windows (x64), runs the test suite against the Linux one, and creates the GitHub release with the
   archives, `SHA256SUMS` and `socialmcp.rb`.
4. With `HOMEBREW_TAP_TOKEN` set, commits `socialmcp.rb` to the tap.

The macOS binaries are not signed or notarized. Homebrew installs them fine; a binary downloaded with a
browser may need `xattr -d com.apple.quarantine socialmcp`.

## Tests

- `npm test`: builds, then runs the real CLI as a subprocess against a fake API server.
- `npm run test:live`: the same against a real API, with `SOCIALMCP_TEST_API_KEY` and `SOCIALMCP_TEST_BASE_URL`
  from `../.env.test.cli`. Posts are scheduled 30+ days out and deleted.
- `npm run compile && SOCIALMCP_CLI_BIN=bin/<platform>/socialmcp npx vitest run test/cli.test.ts`: the
  tests against a standalone binary.
