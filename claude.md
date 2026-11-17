@AGENTS.md

Claude can write useful instructions in this module, but not in the default AGENTS.md

## Settings UI: avoiding layout bugs

Lessons from bugs in this plugin's settings pages. The user sees them in
Obsidian; Claude can't, so check these before calling UI work done.

**Mirror Obsidian before inventing.** Before building a control that
Obsidian already has (hotkey rows, toggles with buttons, lists), read how
Obsidian builds it and reuse its CSS classes, icons and labels. The app's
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
does (`redrawHotkeys` in `src/ui/module-setting-tab.ts`). When a full
redraw is unavoidable (a switch that changes what's shown), wrap it in
`keepScroll(containerEl, () => this.display())` from `src/ui/keep-scroll.ts`.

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
