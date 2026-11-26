# Known issues

Issues the original plugins also have are noted here and not fixed (see
`CLAUDE.md`). "Original" means the plugin each feature is based on.

## Fetch link title (original: Auto Link Title 1.5.5)

- **Placeholder left behind.** Switching the tab to another note, or
  closing it, while a title loads leaves `[Fetching title #xxxx](url)` in
  the note. Same in the original.
  - A fix on branch `fetch-link-title-fixes` (shelved) wrote the title into
    the saved note instead. In testing, coming back to the note then seemed
    to lose the tab's forward history and the scroll position. Not
    confirmed against the old code.
- **Pasting into code.** Pasting or dropping a web address inside a code
  block, inline code or properties still makes a `[title](url)` link. Same
  in the original. A setting to paste plainly there is on the shelved
  branch `fetch-link-title-fixes`.
- **Drop position.** A dropped link is inserted at the cursor, not where
  it's dropped. Same in the original.
- **Hotkeys.** The default Cmd/Ctrl+Shift+V and Cmd/Ctrl+Shift+E (same as
  the original) can clash with hotkeys set in a vault.

## Trim whitespace (original: Trim Whitespace 0.4.1)

- **Two-space line breaks** are removed by default (trailing spaces). Same
  default as the original; the setting's description says so.
- **First save of an old note** trims the whole note at once, which gives
  large diffs in a git-synced vault. Same in the original.
- **Trimming twice can differ** in rare cases: a first line of `--- ` becomes
  `---` and is then read as properties; with trim leading spaces on,
  re-indenting lists can take two saves. Nothing is lost.
- **Trim while typing**: Cmd+Z brings the whitespace
  back, and it's trimmed again after the delay. Same in the original.
- **Turn leading spaces into tabs** (not in the original) can change notes
  that rely on spaces:
  - With **Preserve code blocks** off, fenced code gets tabs (breaks YAML,
    Python mixing tabs and spaces).
  - A box value that doesn't match the note's indent shifts nesting: 2-space
    lists with the box at 4 and **Trim leading spaces** on lose level 1
    while level 2 becomes a tab.
  - Extra indentation inside indented (unfenced) code blocks becomes tabs
    and can look wider in reading view.
  - Text aligned under an ordered item (`1. ` is 3 wide) becomes a tab
    when the box is 1–3.

## Ideas for later

- **Fetch link title: blocklist.** The original's "Website Blacklist":
  links containing any listed text (separated by commas or lines) are never
  fetched and get the site name as their title. Removed for now. If added
  back, match whole domains (`x.com` shouldn't match `box.com`), not any
  text in the address as the original does.

## Whole plugin

- Uses Obsidian features outside its public API, checked against Obsidian
  1.15.1, while `minAppVersion` is 1.11.0. Most check first and fall back.
- The `obsidian` dev dependency is `"latest"` (not pinned). `npm audit`
  lists issues in build tools only; nothing that ships is affected.
