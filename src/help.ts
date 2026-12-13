import { VERSION } from './version.js'

const GLOBAL = `Global flags:
  --json              Machine-readable output (errors go to stderr as JSON)
  --api-key <key>     Use this key (default: SOCIALMCP_API_KEY, then the saved login)
  --base-url <url>    API base URL (default: SOCIALMCP_BASE_URL, then https://getsocialmcp.com/api/v1)
  --no-color          No color (also NO_COLOR=1)
  -h, --help          Help for any command`

export const HELP: Record<string, string> = {
  '': `SocialMCP ${VERSION}: post and schedule to X, LinkedIn and more from your terminal.

Usage: socialmcp <command> [flags]

Posting:
  post <text>         Post now, at a time, or in your next posting slot
  posts list          Your posts, newest first
  posts get <id>      A post and how it did on each network
  posts edit <id>     Change the text or time of a post that hasn't gone out
  posts cancel <id>   Cancel what hasn't gone out yet
  posts retry <id>    Post failed or missed networks again now
  posts delete <id>   Delete a post (--from-networks: from the networks too)

Accounts and posting slots:
  accounts list       Your connected accounts
  accounts connect    Connect an account (opens the browser)
  networks            Networks you can post to, with their limits
  slots list          Your posting slots
  slots set           Set your posting slots, e.g. "09:00 mon-fri" "17:30 sat,sun"
  slots next          When a new post would go out with --next
  slots open          Open posting slots in the next days

Login:
  login               Save an API key (checked first)
  logout              Remove the saved key
  whoami              Who the key belongs to
  open [post-id]      Open the dashboard in your browser, already signed in

${GLOBAL}

Examples:
  socialmcp post "Shipped dark mode today" --network x,linkedin
  socialmcp post --file CHANGELOG.md --at "tomorrow 9am"
  socialmcp post "Tip of the day: …" --next
  socialmcp posts list --status failed --json

Docs: https://getsocialmcp.com/docs/api`,

  post: `Post now, schedule it, or put it in your next posting slot.

Usage: socialmcp post <text | -> [flags]

The text is checked against every network's limits before anything is accepted.

Text:
  <text>                  The post. "-" reads it from stdin
  -f, --file <path>       Read the post from a file ("-" for stdin)
  -p, --part <text>       A thread part; repeat for each part (after <text>, if given)
      --thread            Split the text into a thread at lines of "---" (or, with none, at blank lines)
      --override <n=text> A network's own version, e.g. "linkedin=Longer text" or linkedin=@notes.md

Where:
  -n, --network <id>      x, linkedin, bluesky… Repeat or comma-separate. Default: your default networks
  -a, --account <id>      Specific account ids instead (see socialmcp accounts list)

When (default: now):
      --at <time>         ISO 8601 (2027-12-06T09:00:00Z), +2h, "tomorrow 9am", "fri 17:30".
                          Plain times are read in this machine's timezone (set TZ to change it)
      --next              Each account's next open posting slot

Media (on the first part):
      --image <path|url>  Add an image (repeat for more). A path is uploaded; an https link is fetched
      --video <path|url>  Add a video (MP4 or MOV, up to 1 GB; sent in parts straight from disk)
      --alt <text>        Describe each image or video, in the order given

X Article (long-form, on X accounts with X Premium):
      --article <title>   Publish the text as an Article with this title. The text is Markdown: headings,
                          bold, lists, quotes, code blocks, tables
      --cover <path|url>  Its cover image

Other:
      --idempotency-key <key>  Send the same key again and you get the first post back, not a second one.
                               One is generated per run when you don't pass it
      --dry-run           Show the request and send nothing (no key needed)
  -w, --wait              Wait until every network has answered; exit 8 if any failed
  -q, --quiet             Print only the post id

${GLOBAL}

Examples:
  socialmcp post "Shipped v2 today" -n x -n linkedin
  socialmcp post --file release.md --thread --at 2027-12-06T09:00:00Z
  git log -1 --pretty=%B | socialmcp post - --next
  socialmcp post "New look" --image shot.png --alt "The new dashboard"
  socialmcp post --file build-times.md --article "How we cut our build time in half" --cover cover.png -n x`,

  'posts list': `Your posts, newest first (earliest first with --from, least recently changed first with --updated-since).

Usage: socialmcp posts list [flags]

  -s, --status <s>    scheduled, publishing, published, partial, failed, missed, canceled. Repeat or comma-separate
  -L, --limit <n>     How many (1-500, default 20)
      --from <time>   Posts scheduled from this time (ISO, today, yesterday, -7d, tomorrow 9am…)
      --to <time>     …up to this time
      --updated-since <time>  Posts that changed (published, failed, edited…) at or after this time
      --cursor <c>    The next page (printed under the list, or nextCursor in --json)
      --all           Every page

Piped, rows are tab-separated with no header: id, status, when, networks, text.

${GLOBAL}`,

  'posts get': `A post and how it did on each network.

Usage: socialmcp posts get <id>

${GLOBAL}`,

  'posts edit': `Change a post that hasn't gone out.

Usage: socialmcp posts edit <id> [flags]

  -t, --text <text>       New text ("-" reads stdin)
  -f, --file <path>       New text from a file
  -p, --part <text>       New thread parts (repeat)
      --thread            Split the text into a thread (see socialmcp post --help)
      --at <time>         New time (see socialmcp post --help)
      --next              Move it to the next posting slot open on all its accounts
      --override <n=text> A network's own version
      --article <title>   An X Article's new title, with its new text (new text alone keeps the title and cover)
      --cover <path|url>  Its new cover image

${GLOBAL}`,

  'posts cancel': `Cancel what hasn't gone out yet.

Usage: socialmcp posts cancel <id>

${GLOBAL}`,

  'posts retry': `Post failed or missed networks again now.

Usage: socialmcp posts retry <id>

${GLOBAL}`,

  'posts delete': `Delete a post from your calendar.

Usage: socialmcp posts delete <id> [flags]

      --from-networks  Also delete what already went out on the networks (can't be undone)
  -y, --yes            Don't ask first (needed when not in a terminal)

${GLOBAL}`,

  'accounts list': `Your connected accounts, with their posting slots.

Usage: socialmcp accounts list

${GLOBAL}`,

  'accounts connect': `Connect an account: opens SocialMCP in your browser, already signed in.

Usage: socialmcp accounts connect <network>

      --print   Print the link instead of opening it (single use, valid 10 minutes)

${GLOBAL}`,

  networks: `Networks you can post to, with their character and image limits.

Usage: socialmcp networks

${GLOBAL}`,

  'slots list': `Your posting slots: the times you like to post. --next fills the next free one, like a queue.

Usage: socialmcp slots list [flags]

  -a, --account <id>    Only these accounts
  -n, --network <id>    Only accounts on these networks

${GLOBAL}`,

  'slots set': `Set your posting slots. Replaces the ones you had on those accounts.

Usage: socialmcp slots set <slot>... [flags]

A slot is a time (in your SocialMCP timezone) and days: "09:00 mon-fri", "17:30 sat,sun", "9am daily",
"12:30 weekdays", "8pm mon,wed,fri". With no days: every day.

  -a, --account <id>    Only these accounts (default: every connected account)
  -n, --network <id>    Only accounts on these networks
      --none            Turn posting slots off

${GLOBAL}

Example:
  socialmcp slots set "09:00 mon-fri" "17:30 sat,sun"`,

  'slots next': `When a new post would go out with --next, per account. Nothing is saved.

Usage: socialmcp slots next [flags]

  -a, --account <id>    These accounts (default: all)
  -n, --network <id>    Accounts on these networks
      --units <n>       Slots a thread would take

${GLOBAL}`,

  'slots open': `Open posting slots (no post yet) coming up.

Usage: socialmcp slots open [--days 7]

${GLOBAL}`,

  login: `Save an API key. It's checked first, then kept in your config folder, readable by you alone.

Usage: socialmcp login [flags]

  Paste the key when asked, pipe it in (echo "$KEY" | socialmcp login), or pass --api-key.
  Create a key at https://getsocialmcp.com/app/settings?section=developers

      --with-token      Read the key from stdin
      --base-url <url>  Log in to another API (saved with the key)

SOCIALMCP_API_KEY, when set, is used instead of the saved key. In CI, set it as a secret and skip login.
Config folder: $SOCIALMCP_CONFIG_DIR, else ~/.config/socialmcp ($XDG_CONFIG_HOME), %APPDATA%\\socialmcp on Windows.

${GLOBAL}`,

  logout: `Remove the saved API key.

Usage: socialmcp logout

${GLOBAL}`,

  whoami: `Who the key belongs to, your plan and connected accounts.

Usage: socialmcp whoami

${GLOBAL}`,

  open: `Open the dashboard in your browser, already signed in.

Usage: socialmcp open [post-id | settings | developers | /app/...]

      --print   Print the link instead of opening it (single use, valid 10 minutes)

${GLOBAL}`,
}

HELP.posts = `Usage: socialmcp posts <list|get|edit|cancel|retry|delete> [flags]

  list            Your posts, newest first
  get <id>        A post and how it did on each network
  edit <id>       Change the text or time of a post that hasn't gone out
  cancel <id>     Cancel what hasn't gone out yet
  retry <id>      Post failed or missed networks again now
  delete <id>     Delete a post

Run socialmcp posts <command> --help for its flags.`
HELP.accounts = `Usage: socialmcp accounts <list|connect>

  list                Your connected accounts
  connect <network>   Connect an account (opens the browser)`
HELP.slots = `Usage: socialmcp slots <list|set|next|open>

Posting slots are the times you like to post. \`socialmcp post --next\` fills the next free one, like a queue.

  list              Your posting slots
  set <slot>...     Set them, e.g. "09:00 mon-fri" "17:30 sat,sun"
  next              When a new post would go out with --next
  open              Open slots in the next days`
