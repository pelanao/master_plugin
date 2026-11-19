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
- **Trim while typing** (branch `auto-trim`): Cmd+Z brings the whitespace
  back, and it's trimmed again after the delay. Same in the original.

## Whole plugin

- Uses Obsidian features outside its public API, checked against Obsidian
  1.15.1, while `minAppVersion` is 1.11.0. Most check first and fall back.
- The `obsidian` dev dependency is `"latest"` (not pinned). `npm audit`
  lists issues in build tools only; nothing that ships is affected.
