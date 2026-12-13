# Changelog

## Unreleased

- X Articles: `socialmcp post --file notes.md --article "Title" [--cover cover.png]` publishes the Markdown text as a long-form post on X. `posts edit --article` changes the title and cover along with new text, `posts get` shows an Article's title, and `networks` has an `articles` column (added last, so piped rows keep their order).
- Needs `@socialmcp/sdk` with Articles (the release after 0.1.0).

## 0.1.1

- Now `@socialmcp/cli` on npm (install with `npm i -g @socialmcp/cli`), using `@socialmcp/sdk`. The command is still `socialmcp`.
- Published from GitHub with provenance.

## 0.1.0

First release.

- `post`: post now, `--at` a time (ISO 8601, `+2h`, `tomorrow 9am`) or `--next` posting slot; threads from
  `--part`, `--file` or stdin with `--thread`; images and videos (`--image`, `--video`, `--alt`); a version per
  network with `--override`; `--idempotency-key`, `--dry-run`, `--wait`, `--quiet`.
- `posts list | get | edit | cancel | retry | delete`.
- `accounts list | connect`, `networks`, `slots list | set | next | open`, `open`.
- `login` (key checked, saved 0600), `logout`, `whoami`. `SOCIALMCP_API_KEY` always works.
- `--json` everywhere, stable exit codes, color only on a terminal (`NO_COLOR` respected).
- npm package with provenance, standalone binaries for macOS, Linux and Windows, and a Homebrew formula.
