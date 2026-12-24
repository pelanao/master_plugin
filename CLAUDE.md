@AGENTS.md

Claude can write useful instructions in this module, but not in the default AGENTS.md
The instructions should be exteremely concise so as to have the corrrect result with minimal writing.

The objective is to replicate the desired core functionality of existing plugins with own code, such that there are no dwependencies, and much of the code is trimmed down and refactored.


## Answers

Answer as briefly as possible: the result first, no restating the
question, no recaps of what wasn't asked, no lists where a sentence does.
Never cut what matters: failures, skipped steps, what to check, and
decisions waiting on the user.

## Scope: core functionality first

Replicate the original plugins' core features. Bugs the original also has
go in `KNOWN_ISSUES.md` and are not fixed unless the user asks.

## Code style: legible and concise

Write the shortest code that stays obvious to read: clear names over
comments, no dead code, no duplicate logic, no needless abstraction.
Comments say why, never restate what. Refactoring must not change
behaviour; `npm test` passes before and after.

**Unload first.** When adding a feature, write its `onunload` (undo
everything `onload` registers: views, extensions, listeners, DOM) before
the feature itself, and test that **Reload** with the feature on and its
views open leaves no errors or duplicates.
Use the `register*` helpers ([anatomy](https://docs.obsidian.md/plugins/anatomy));
anything they don't cover needs its own `register(() => …)`: listeners on
`window`/`document` (also those a library adds and never removes, such
as 3Dmol's), observers, timers, keymap scopes, waits that may never end
(a hidden viewer never gets a size), and what outlives the plugin
(Electron windows and sessions).

## Dependencies: check before installing

The only runtime dependency is `3dmol` (Macromolecule viewer), a
deliberate exception: writing an own molecule renderer isn't worth it.
Its download code is cut at build time. Add no others.

Before `npm install` of any package or version: its publish date is at
least 2 weeks old, its maintainer and repo match the known project, it
has no install scripts (`npm view <pkg>@<ver> scripts`), `npm audit` is
clean, and the same holds for its dependencies. Pin exact versions,
install with `--ignore-scripts`, commit `package-lock.json`.
Never run `npx`, `npm exec`, `pnpm dlx`, `yarn dlx` or `bunx`: they download
and run any package not installed. Run tools with `npm run …` or
`./node_modules/.bin/…`; a worktree without `node_modules` links the
project's. (`.claude/settings.json` denies these commands, and `npm init`
and `npm create`, which do the same.)

## Branching: `dev` and `main`, tagged releases

- `main` is production: always deployable to the notes vault. Never
  commit code to `main`; docs-only changes (`CLAUDE.md`, `KNOWN_ISSUES.md`)
  may go straight to `main` when the user asks.
- `dev` is the only development branch: code work is committed there.
  Only a new large feature gets a short-lived `feature/<name>` branch off
  `dev`, merged back into it when done. No other long-lived branches.
- Merge `dev` into `main` only when the user asks, and only if `npm test`,
  `npm run lint` and `npm run build` pass, the user has tried it in the dev
  vault, new features are off by default, and older saved settings load.
  An unfinished feature must not block a merge: keep it switched off, or
  leave it uncommitted until it's ready.
- Release = bump `manifest.json`/`versions.json` and the README's
  **Version on `main`** line, tag `main` (`x.y.z`, no
  `v`). Only tagged `main` goes to the notes vault, as exported by
  `npm run export` (`export/<version> (<date>)/`). Its `data.json` holds only the
  dev vault's on/off switches (each module's and those in its settings),
  and only for modules that version has; never the dev vault's own
  `data.json`.
- Committing, merging, tagging, renaming, deleting or pushing: only when
  the user explicitly asks. The user writes most commit messages; say which
  files belong together and draft a message only if asked.
- One commit per logical change; small related changes share one. The subject
  is short and plain and says what changed for the user; add one or two plain
  lines on why only when it isn't obvious.
- Work on several features at once is fine, uncommitted side by side.
  When committing, each feature (module) gets its own commits: stage only
  its files (`git add <paths>`, or `git add -p` for a file two features
  share), never `git add -A`.
- **Checkpoints.** When building several features in a row, once one
  passes `npm test` and works after **Reload**, propose a commit on `dev`
  (or its feature branch) and wait for a yes before starting the next, so a later
  break can be rolled back.

## Behaviour must match what's shown

No hidden behaviour: what a setting does must be exactly what its name and
description say (no silent minimums, clamps or fallbacks). Number inputs
show their range under the description ("Range: 1-1000"; each range sets
how many decimals and digits its box takes, digits just enough for its
max), stay `type="number"`, and mark input outside it as invalid while
typing; leaving the box sets a value past a limit to that limit. Use `setUpNumberInput`
(`src/ui/number-input.ts`); `tests/settings-rule.test.ts` checks every
number setting on the settings pages against this rule.

## No overlapping settings or features

Before adding or changing a setting, check every settings page for one
it overlaps or contradicts (two switches for one choice, a value that
only matters while another switch is on, a feature switch in a module
whose **Enabled** switch already does the same). Merge them into one row, such
as a box beside the switch (**Trim trailing lines**), and report any
remaining overlap to the user.
Likewise, before adding a feature, check that no module, Obsidian
itself or another of its settings already does it; reuse or extend that
instead of building a second one.

## UI: native elements only

Build every UI (settings, views, modals, menus, notices) from Obsidian's
own components (`Setting`, `Modal`, `Menu`, `Notice`, `setIcon`, …) and
its CSS classes, icons and labels, so it looks and behaves like the rest
of the app. No custom controls or restyling of what Obsidian already
draws; `styles.css` only fills gaps Obsidian's classes leave. If Obsidian
has no equivalent, ask the user before building one.

## Settings UI: avoiding layout bugs

Lessons from bugs in this plugin's settings pages. The user sees them in
Obsidian; Claude can't, so check these before calling UI work done.

**Mirror Obsidian before inventing.** For a control Obsidian has but
doesn't expose in its API (hotkey rows, toggles with buttons, lists),
read how Obsidian builds it and copy its elements and classes. The app's
code is plain JS/CSS in
`~/Library/Application Support/obsidian/obsidian-<version>.asar`; search
it with a short Python script (`data.find(...)` on the bytes). Avoid
`re.finditer` with open-ended patterns like `[^{}]*...` on the whole file:
they can run for minutes.

**Don't redraw a whole settings page for a small change.** A tab's
`containerEl` is itself the scroll area. `containerEl.empty()` followed by
a rebuild resets the scroll position, so the page jumps. For changes
inside one section (a hotkey added or deleted), keep references to the
affected elements and redraw only those, the way Obsidian's Hotkeys page
does (`HotkeyList.renderRows` in `src/ui/hotkey-list.ts`). When a full
redraw is unavoidable (a switch that changes what's shown), wrap it in
`keepScroll(containerEl, () => this.display())` from `src/ui/keep-scroll.ts`.

**Watch for pages being replaced, not just redrawn.** Anything that
unloads and reloads the plugin (the **Reload** button) or removes and
re-adds a settings tab creates new pages that start at the top. Check
every path that ends with a page being shown again: remember the open
page and both scroll positions (page and settings sidebar) beforehand and
restore them afterwards, as `src/ui/reload-plugin.ts` does. Don't scroll
or re-centre anything the user didn't ask to move.

**Keep a row's layout the same in every state.** Adding or removing a
control depending on state (for example a ⚙ button only while a feature
is on) changes the width left for the description, so the text rewraps
when the state flips. Prefer controls that are always present; if one
must go, hide it with `visibility: hidden` rather than removing it.

**Put things where Obsidian puts them.** Hotkeys, buttons and toggles
belong in the setting's `controlEl` (right side), not in its description.
Elements styled for one area (like `.setting-hotkey`) stretch or misalign
in another.

**Obsidian's own CSS can hide what the code adds.** If something is
created but not visible, search Obsidian's CSS for a rule hiding it before
changing the code (for example, community plugins' settings sidebar icons
are hidden by `display: none`; `styles.css` overrides that for this
plugin only).

**Changes only show after a reload.** `npm run dev` rebuilds `main.js`,
but Obsidian keeps running the old copy until the plugin reloads (the
**Reload** button on the Master Plugin page, or toggling the plugin). Ask
whether the user reloaded before debugging "it doesn't work".

**Test what can be tested without the app.** UI logic that doesn't need
the screen (what a click saves, which sections redraw, which elements a
state shows) can be tested with `npm test` and the fakes in
`tests/support/`. Layout and scrolling can't: describe exactly what the
user should check after reloading.
