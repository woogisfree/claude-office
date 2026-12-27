<div align="center">

# Claude Office

**See your Claude Code sessions as employees in a pixel-art office.**

A macOS menu bar app. Every running session gets a desk, and what the session is doing shows up as what the employee is doing.

[![test](https://github.com/woogisfree/claude-office/actions/workflows/test.yml/badge.svg)](https://github.com/woogisfree/claude-office/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/github/license/woogisfree/claude-office)](LICENSE)
![Platform: macOS 13+](https://img.shields.io/badge/platform-macOS%2013%2B-lightgrey)
![Node 18+](https://img.shields.io/badge/node-18%2B-339933)
[![Stars](https://img.shields.io/github/stars/woogisfree/claude-office?style=flat)](https://github.com/woogisfree/claude-office/stargazers)

[Highlights](#highlights) •
[Quick start](#quick-start) •
[What you see](#what-you-see) •
[Menu bar settings](#menu-bar-settings) •
[Auto clock-out](#auto-clock-out) •
[Token counts](#token-counts) •
[Usage limits](#usage-limits) •
[How it works](#how-it-works) •
[Development](#development) •
[Versioning](#versioning)

<img src="docs/demo.webp" alt="Claude Office in action: employees type, wait for approval, rest in recliners, and throw papers during a caffeine rush" width="800">

<sub>Screenshots use fake demo sessions, not real ones.</sub>

</div>

## Highlights

- **Glanceable**: know which sessions are working, waiting for you, or idle without switching windows.
- **Click to jump**: select a session and land in its terminal tab or its Claude desktop chat.
- **Lightweight and local**: a dependency-free Node server that only reads `~/.claude` and listens on `127.0.0.1`.
- **Alive**: the view outside the window follows sunrise, sunset, and weather for the city you pick from the menu (Seoul, Tokyo, New York, London, or Sydney), and the wall clock shows that city's local time. Idle employees even wear party hats on Friday evenings.

> **Disclaimer**: This is an unofficial personal project and is not affiliated with Anthropic. "Claude" and "Claude Code" are trademarks of Anthropic.

## Quick start

Requirements: macOS 13+ (Apple Silicon or Intel), Node.js 18+, and a Swift compiler (Xcode or `xcode-select --install`).

```bash
git clone https://github.com/woogisfree/claude-office
cd claude-office
./build.sh
```

`./build.sh` checks that Swift and Node are installed (and tells you how to get them if not), builds the app, and launches it. If the app is already running, it quits the old one and opens the new build. Use `./build.sh --no-open` to build only.

To install into `/Applications`, quit the app and copy it:

```bash
cp -R "build/Claude Office.app" /Applications/
```

The app is built with `swiftc` and signed ad hoc, with no Xcode project. No signed release binary is provided, so build it yourself. A locally built app is not blocked by Gatekeeper.

## What you see

| Status | Employee behavior |
|---|---|
| Working | Sits at the desk and types, alternating hands. The monitor shows code. |
| Reading or searching | Holds up a book and looks down at it (Read, Grep, Glob, and web lookups). |
| Thinking | Looks up with a hand on the chin. |
| Caffeine rush | Weighted token rate above 120k per minute (see [Token counts](#token-counts)): an open mouth, shaking, and papers bursting off the stack. |
| Waiting for approval | Waves a raised hand and shows a speech bubble. The monitor turns blue. |
| Idle | Walks between the desks to the recliner. A small logo bounces on the monitor. |
| Finished | Walks to the door and goes home. |

Every session gets its own look from its ID: 8 hairstyles, 5 outfits, and a few hats and accessories. The same session always looks the same.

Employees take the gap nearest to their own seat or recliner, and never walk through desks.

<p align="center">
  <img src="docs/office-night.png" alt="Night scene" width="250">
  <img src="docs/theme-mine.png" alt="Mine theme" width="250">
  <img src="docs/theme-xmas.png" alt="Christmas theme" width="250">
</p>

The window also has a panel with a card for each session, and the remaining 5-hour and weekly limits at the top:

<p align="center">
  <img src="docs/window.png" alt="The whole window: usage limits at the top, the office on the left, and session cards grouped by status on the right" width="800">
</p>

The last line of a card shows how long the session worked today, the tokens it used today, and how full its context is.

More features:

- Hover anywhere over an employee or their desk area (monitor, recliner, name tag) to highlight that session.
- Click a session card to jump to it. Terminal sessions (tmux, cmux, Ghostty, iTerm) open the matching window and tab. Claude desktop app sessions open through the app's `claude://code/continue?session=local_…` link, which is an internal route that is not in the official docs and may change with an app update.
- Filter the cards by status or project.
- Themes: office, mine, Christmas.
- Notifications when a session waits for approval or finishes its work. Click one to jump to the session.
- Desk spacing adapts to the window size.
- The interface follows your system language (Korean or English).

## Menu bar settings

| Menu | What it does |
|---|---|
| Theme | Office, mine, or Christmas. |
| Office Size | Small, medium, or large. If the desks do not fit the window, they are drawn smaller. |
| Weather Location | The city for the weather, the daylight, and the wall clock. |
| Auto Clock-Out | Sends idle sessions home (see [below](#auto-clock-out)). |
| Notifications → Show Notifications | Turns all notifications on or off. |
| Notifications → Quiet Hours | No notifications from 22:00 to 08:00, or from 00:00 to 08:00. Off by default. |
| Open at Login | Starts the app when you log in to the Mac. |

"Work finished" is only sent when the session worked for at least 30 seconds (2 minutes for a subagent or teammate), so short answers do not interrupt you. Time spent waiting for your approval is not counted.

## Auto clock-out

Desktop app sessions keep their process alive while they are open, so a session you finished with yesterday can still be sitting in the office. Choose **Auto Clock-Out** in the menu bar menu (Off, or after 2, 4, or 8 hours idle) to send them home.

- It is off by default.
- Only resting sessions leave: the time counts from when the session became idle. A session that is working or waiting for approval never leaves, and neither does a session whose subagent or teammate is still working.
- Nothing is stopped. The session keeps running, and the employee walks back in as soon as it works or asks for approval again.
- Sessions that left are folded into one row under the cards ("N sessions clocked out"). Click the row to list them, and click a session to jump to it.

## Token counts

Two different numbers are derived from the `usage` field of each assistant message in the transcripts, subagents included.

- **Tokens on a session card**: today's plain input plus output tokens. Cache reads and cache writes are not counted, because cache reads are usually most of the traffic and would hide the work actually done.
- **Caffeine rush rate**: a weighted sum over the last 5 minutes, per minute. Input counts 1x, cache writes 1.25x, cache reads 0.1x, and output 5x, so the rate follows roughly what the requests cost. The threshold is fixed at 120k weighted tokens per minute.

These are estimates read from local files, not billing figures.

## Usage limits

The remaining percentage of the 5-hour and weekly limits is read from two sources:

1. A cache file, `~/.claude/.statusline-ratelimit-cache`, that your Claude Code [status line](https://code.claude.com/docs/en/statusline) script writes. Claude Code does not create this file by itself, so add the snippet below to your script.
2. claude.ai's internal usage API, called with the session you create through **claude.ai login** in the menu.

### Writing the cache from your status line

Claude Code passes the status line script a JSON object on stdin, and its `rate_limits` field holds the 5-hour and 7-day usage. Add these lines to your status line script (they need [`jq`](https://jqlang.org)). If your script has no `input` variable yet, read stdin once at the top with `input=$(cat)`.

```bash
# Claude Office: save the 5-hour and weekly usage as "pct|resets_at|pct|resets_at".
five_pct=$(echo "$input" | jq -r '.rate_limits.five_hour.used_percentage // empty')
five_reset=$(echo "$input" | jq -r '.rate_limits.five_hour.resets_at // empty')
week_pct=$(echo "$input" | jq -r '.rate_limits.seven_day.used_percentage // empty')
week_reset=$(echo "$input" | jq -r '.rate_limits.seven_day.resets_at // empty')
if [ -n "$five_pct$week_pct" ]; then
  cache="$HOME/.claude/.statusline-ratelimit-cache"
  # Write to a temporary file and rename it, so the app never reads a half-written line.
  printf '%s|%s|%s|%s\n' "$five_pct" "$five_reset" "$week_pct" "$week_reset" > "$cache.tmp.$$" && mv -f "$cache.tmp.$$" "$cache"
fi
```

If you have no status line yet, save the lines above with `input=$(cat)` on top as `~/.claude/statusline-command.sh`, and point `statusLine` in `~/.claude/settings.json` at it:

```json
"statusLine": { "type": "command", "command": "bash ~/.claude/statusline-command.sh" }
```

Limits of this source:

- According to the status line docs, `rate_limits` is only sent to claude.ai Pro, Max, and Ultra subscribers. On other plans or with an API key the file is never written, and the claude.ai usage API below is the only source.
- It appears only after the first API response in a session, and the file is updated only while some session's status line runs.

### claude.ai usage API

The second source is an **unofficial endpoint that is not in any official documentation**. It may change or stop working without notice, and you use it at your own risk. The login cookie is stored only in the app's WebKit storage and is never sent anywhere else. **Log out** in the menu deletes it. If a fetch fails, the last value stays visible, dimmed, with how long ago it was read.

Whichever source was read last is shown. A value older than 6 hours, or one read before the limit was reset, says nothing about the current usage, so the window shows no value and the menu bar leaves the percentage out.

## How it works

| Layer | Technology |
|---|---|
| App shell | Swift (AppKit, WKWebView) |
| Local server | Node.js, dependency-free `node:http` |
| UI | Vanilla JS, Canvas 2D |

The server reads session transcripts and process info from `~/.claude`, derives each session's status and token rate, and serves a small JSON API plus the UI. The app shell hosts the UI in a WKWebView and adds the menu bar item, notifications, and session focusing.

The only external network traffic is Open-Meteo (weather and sunrise times for the selected city) and the claude.ai call described above.

```
app/      Swift app shell, Info.plist, icon
server/   Node server (server.mjs) and UI (public/)
test/     Tests
build.sh  App bundle build script
docs/     README screenshots
```

## Development

Run the server on its own to work on the UI in a browser:

```bash
PORT=0 node server/server.mjs
```

Open the address it prints, including the `?token=` part. Every request needs this token, because other accounts on the same Mac can reach a local port too. The token is new on each start, and the app passes its own.

Run the tests (Node's built-in runner, no installation needed). They cover the server (session status, token counts, transcripts, and access control) and the parts of the UI that can run without a browser (layout, walking routes, drawing pace, auto clock-out, and usage limits):

```bash
npm test
```

To try how the app handles claude.ai usage failures (a lost login, a refused organization, a server error), run a local server that answers `/api/organizations` and `/api/organizations/<uuid>/usage`, and start the built app with its address. Only `http://127.0.0.1` and `http://localhost` addresses are accepted, and the result of each fetch is written to `~/Library/Logs/Claude Office.log`.

```bash
CLAUDE_OFFICE_USAGE_ORIGIN=http://127.0.0.1:47123 "build/Claude Office.app/Contents/MacOS/ClaudeOffice"
```

## Versioning

Versions are `MAJOR.MINOR.PATCH`. The biggest change since the last tag decides which number goes up, and the numbers after it go back to 0.

| Raise | When | Example |
|---|---|---|
| `PATCH` | Only fixes: bugs, security, or speed. Nobody has to change how they use the app or the server. | A wrong number on a card is corrected |
| `MINOR` | Something new can be done or chosen, or, before 1.0.0, something has to be used differently. | Auto clock-out is added; opening the server in a browser needs a token |
| `MAJOR` | From 1.0.0 on: something has to be used differently, or a feature or a supported macOS or Node version is dropped. | Node 18 is no longer supported |

- 1.0.0 is for when the menu, the settings, and the way to start the app are meant to stay as they are.
- Changes to documents, tests, CI, or internal structure alone do not get a version.
- To release, set the same version in `package.json` and `app/Info.plist`, merge it to `main`, and put an annotated tag `vX.Y.Z` on that commit. A published tag is never moved: a mistake gets the next `PATCH`.

## License

[MIT](LICENSE)
