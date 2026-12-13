# SocialMCP CLI

[![npm](https://img.shields.io/npm/v/@socialmcp/cli.svg)](https://www.npmjs.com/package/@socialmcp/cli)
[![CI](https://github.com/socialmcp/socialmcp-cli/actions/workflows/ci.yml/badge.svg)](https://github.com/socialmcp/socialmcp-cli/actions/workflows/ci.yml)

Post and schedule to X (Twitter), LinkedIn and more from your terminal, your CI or your coding agent. Write the post once; [SocialMCP](https://getsocialmcp.com) checks it fits every network, threads it where it can, and puts it on your calendar, where you can see and edit it before it goes out.

- One command to post now, at a time, or in your next posting slot
- `--json` on every command and stable exit codes, for scripts, CI and AI agents
- Safe to re-run: with `--idempotency-key`, a retried job never posts twice
- Images and large videos straight from disk

## Install

```bash
npm install -g @socialmcp/cli      # Node 18+
brew install socialmcp/tap/socialmcp
```

Or download a standalone binary (no Node needed) for macOS, Linux or Windows from the [releases](https://github.com/socialmcp/socialmcp-cli/releases). In a one-off script, `npx socialmcp-cli …` works too.

## Get an API key

Sign up at [getsocialmcp.com](https://getsocialmcp.com) (start free, no card needed), connect your accounts, then create a key under [Settings → Developers](https://getsocialmcp.com/app/settings?section=developers).

```bash
socialmcp login        # paste the key; it's checked, then saved readable by you alone
```

In CI, skip `login` and set `SOCIALMCP_API_KEY` instead.

## Post now

```bash
socialmcp post "Shipped dark mode today 🌙" --network x,linkedin
```

```
✓ Posting now to X @you, LinkedIn Your Name
  pst_8f2k… · socialmcp posts get pst_8f2k…
```

Add `--wait` to wait for every network and get the links back.

## Examples

### A thread

On X, Bluesky and Threads each part is its own post in a chain. On LinkedIn the parts are joined into one post (you can change that in Settings).

```bash
socialmcp post "We rebuilt our editor from scratch. Here is what we learned 🧵" \
  --part "1. Start with the undo stack, not the toolbar." \
  --part "2. Measure typing latency on the slowest laptop you can find."

# Or from a file, split at lines of --- (or at blank lines when there are none)
socialmcp post --file thread.md --thread
```

### Schedule it

```bash
socialmcp post "Our Black Friday sale starts now" --at 2027-11-26T09:00:00Z
socialmcp post "Standup notes are up" --at "tomorrow 9am"     # also +2h, "fri 17:30"
```

ISO 8601 always works. Plain times are read in your machine's timezone (set `TZ` to change it).

### Put it in your next posting slot

Set the times you like to post once, and new posts fill the next free slot, like a queue.

```bash
socialmcp slots set "09:00 mon-fri" "17:30 sat,sun"
socialmcp post "Tip of the day: …" --next
socialmcp slots next          # when the next one would go out
```

### Images and videos

```bash
socialmcp post "The new dashboard" --image shot.png --alt "Dark dashboard with a weekly chart"
socialmcp post "A 30-second demo" --video demo.mp4 --alt "Switching to dark mode"
```

Images are JPG, PNG, WebP or GIF up to 5 MB; videos MP4 or MOV up to 1 GB, sent in parts straight from disk. An `https://` link works in place of a path.

### An X Article

A long-form post with a title, written in Markdown: headings, bold, lists, quotes, code blocks and tables. Articles go to X only, on accounts with X Premium.

```bash
socialmcp post --file build-times.md --article "How we cut our build time in half" --cover cover.png -n x
```

`--cover` is optional: a file or an https link. `socialmcp networks` shows which networks have Articles.

### A version per network

```bash
socialmcp post "v2 is out: faster sync, dark mode" \
  --override "linkedin=@release-notes.md"
```

### From stdin

```bash
git log -1 --pretty=%B | socialmcp post - --next
```

### Your posts

```bash
socialmcp posts list --status failed            # a table; piped, tab-separated rows
socialmcp posts list --all --json | jq '.posts[].id'
socialmcp posts list --updated-since -1h --status published,partial,failed --all   # what published or failed in the last hour
socialmcp posts get pst_8f2k…
socialmcp posts edit pst_8f2k… --text "Fixed a typo" --at "+1h"
socialmcp posts retry pst_8f2k…
socialmcp posts delete pst_8f2k… --from-networks   # asks first; --yes when not in a terminal
socialmcp open pst_8f2k…                           # in the dashboard, already signed in
```

## Post on every release (GitHub Actions)

Add your key as a repository secret named `SOCIALMCP_API_KEY`, then:

```yaml
# .github/workflows/announce.yml
name: Announce release
on:
  release:
    types: [published]

jobs:
  post:
    runs-on: ubuntu-latest
    steps:
      - name: Post the release
        env:
          SOCIALMCP_API_KEY: ${{ secrets.SOCIALMCP_API_KEY }}
          NAME: ${{ github.event.release.name }}
          URL: ${{ github.event.release.html_url }}
          TAG: ${{ github.event.release.tag_name }}
        run: |
          npx -y @socialmcp/cli@0 post "$NAME is out 🎉 $URL" \
            --network x,linkedin \
            --idempotency-key "release-$TAG" \
            --wait
```

The idempotency key makes a re-run of the job return the first post instead of posting again. Pass the release fields through `env` (as above), not straight into the script.

## For scripts and AI agents

- `--json` on any command prints the API's JSON to stdout. Errors go to stderr as `{"error":{"code","message","status","details","exitCode"}}`.
- `--quiet` on `post` prints just the post id: `id=$(socialmcp post "…" -q)`.
- `--dry-run` on `post` prints the request and sends nothing (no key needed).
- Nothing destructive happens without `--yes` when there's no terminal.

### Exit codes

| Code | Meaning |
|---|---|
| 0 | Done |
| 1 | Something unexpected |
| 2 | Bad command, flag or value; nothing was sent |
| 3 | Not logged in, or the key was refused (401, 403) |
| 4 | Not found (404) |
| 5 | The API refused the request: too long, bad media, wrong state… (400, 409, 410, 413, 415, 422). The message says why; `code` in `--json` is stable |
| 6 | A posting limit: the daily limit, or another post on that account too close in time (429). Not retried |
| 7 | Couldn't reach SocialMCP, timed out, or a server error, after retries |
| 8 | With `--wait`: the post failed or only partly went out |

Connection errors, timeouts and 5xx are retried twice with backoff. Posting is safe to retry: each `post` sends one idempotency key on every attempt (pass your own with `--idempotency-key` to make re-runs safe too).

## Commands

| | |
|---|---|
| `post <text \| ->` | Post now, `--at` a time, or `--next` slot. `--network`, `--account`, `--part`, `--thread`, `--file`, `--image`, `--video`, `--alt`, `--override`, `--article`, `--cover`, `--idempotency-key`, `--dry-run`, `--wait`, `--quiet` |
| `posts list` | `--status`, `--limit`, `--from`, `--to`, `--updated-since`, `--cursor`, `--all` |
| `posts get \| edit \| cancel \| retry \| delete <id>` | One post |
| `accounts list`, `accounts connect <network>` | Your connected accounts |
| `networks` | Networks you can post to, with their limits |
| `slots list \| set \| next \| open` | Your posting slots |
| `login`, `logout`, `whoami` | Your API key |
| `open [post-id \| settings]` | The dashboard, already signed in |

`socialmcp <command> --help` shows every flag.

## Configuration

| | |
|---|---|
| `--api-key`, `SOCIALMCP_API_KEY` | The key. A flag beats the environment, which beats the saved login |
| `--base-url`, `SOCIALMCP_BASE_URL` | The API, default `https://getsocialmcp.com/api/v1` |
| `SOCIALMCP_CONFIG_DIR` | Where `login` saves the key. Default `~/.config/socialmcp` (`$XDG_CONFIG_HOME`), `%APPDATA%\socialmcp` on Windows |
| `NO_COLOR`, `--no-color` | No color. Color is only used on a terminal anyway |
| `BROWSER` | What `open` and `accounts connect` use to open links |

Built on the [SocialMCP Node.js SDK](https://github.com/socialmcp/socialmcp-node). Full API reference: [getsocialmcp.com/docs/api](https://getsocialmcp.com/docs/api).

## Common questions

**Do I need my own X or LinkedIn developer app?**
No. You connect your accounts in [SocialMCP](https://getsocialmcp.com) once, with each network's normal sign-in, and the CLI posts to all of them with one SocialMCP API key. No developer accounts, app reviews or tokens to refresh.

**Which networks can I post to?**
X (Twitter), LinkedIn and Bluesky today, with more on the way. The API's networks list gives each one's character limit, thread support and images per post.

**What if a post is too long for one network?**
SocialMCP checks every part against each network's limits before it accepts the post, and the error says which network and part, and by how much. A post written in parts goes out as a thread where the network has threads, and as one post where it doesn't.

**Can I see or change a post before it goes out?**
Yes. Scheduled posts appear on your SocialMCP calendar, where you can edit, reschedule or cancel them, and the CLI can do the same from your terminal or CI.

**Is it free?**
You can start free, no card needed. Paid plans are on the [pricing page](https://getsocialmcp.com/pricing).

**Can an AI agent post for me instead?**
Yes. Claude, ChatGPT, Cursor and other agents connect to the same account through the [SocialMCP MCP server](https://getsocialmcp.com/docs/mcp), so posts from your agent and from your terminal or CI land on one calendar.

## Also available

[Node.js](https://github.com/socialmcp/socialmcp-node) · [Python](https://github.com/socialmcp/socialmcp-python) · [Go](https://github.com/socialmcp/socialmcp-go) · [PHP](https://github.com/socialmcp/socialmcp-php) · [Ruby](https://github.com/socialmcp/socialmcp-ruby) · [Java](https://github.com/socialmcp/socialmcp-java) · [.NET](https://github.com/socialmcp/socialmcp-dotnet) · [Rust](https://github.com/socialmcp/socialmcp-rust) · [n8n](https://github.com/socialmcp/n8n-nodes-socialmcp) · [Make](https://github.com/socialmcp/socialmcp-make) · [MCP server for AI agents](https://getsocialmcp.com/docs/mcp)

## License

MIT
