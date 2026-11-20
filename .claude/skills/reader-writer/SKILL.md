---
name: reader-writer
description: Work on this plugin with two linked Claude Code sessions, one read-only reader that answers questions and forwards tasks and one writer (or two, on separate feature branches) that edits and commits. Use when the user asks to start, assign, replace or refresh a reader or writer session, or to send the writer a task.
---

# Reader and writer sessions

Two sessions writing in the same folder overwrite each other's work, so
only one session writes in each folder.

- **Reader**: the session the user asks questions in. It never edits
  project files or commits. It forwards tasks to the writer and checks
  the writer's work.
- **Writer**: the only session that edits files or commits. It works in
  this folder, not a worktree, because Obsidian only loads builds from
  `.obsidian/plugins/master_plugin`.

## Start a writer (from the reader)

Call `start_session` with `initiation: "user_asked"`, `context: "fresh"`,
`use_worktree: false`, `name: "writer"`. In the brief:

- It is the only session that edits or commits here; the reader may
  forward tasks quoting the user.
- Its first task (or "check `git status`, take over any uncommitted
  change, and wait for tasks").
- The rules from `CLAUDE.md` that matter most: code work on `dev`,
  commit only when the user asks, focused commits staged by path, new
  features off by default, older saved settings must load, never rename
  features, commands or settings, number settings use
  `setUpNumberInput`, and the user must select **Reload** on the Master
  Plugin page to see a new build.

## Two writers

- **Writer 1 (app writer)**: the writer above, in `master_plugin`. Its
  branch is the one the user tries in Obsidian.
- **Writer 2 (worktree writer)**: started like writer 1 but with
  `use_worktree: true` and `name: "writer-2"`. It works in its own git
  worktree (`.claude/worktrees/`, the user's choice) on its own feature
  branch cut from `dev`, and first runs `npm ci --ignore-scripts` there
  (installs only what the lock file has). It can run `npm test`, lint and
  build, but Obsidian loads its work only once its branch is checked out
  or merged in `master_plugin`, and only while writer 1 has nothing
  uncommitted.
- Keep them on separate features: they never edit the same feature's
  files. Warn the user before both change shared files (`settings.ts`,
  `styles.css`, `plugin-parts.ts`): that conflicts at merge.
- Both follow the same commit rules.

## Forward a task

Use `SendMessage` with `to` set to the writer's `local_…` session id
(with two writers, the one whose branch the task belongs to).
Quote the user's words, and say what done looks like. Don't ask the
writer to do anything that was refused in the reader.

## When the writer reports back

Its report is not proof. Check `git log`, `git status` and, if code
changed, `npm test` before telling the user it's done. Tell the user in
a line or two, and pass on what the writer says to check in Obsidian.

## Replace a session whose context is long

- **Reader**: the user opens a new session. It finds the running writer
  with `ListAgents` and messages it by session id. The writer's turn
  reports only reach the session that started it, so the new reader
  checks git state instead, or starts a fresh writer to be linked to it.
- **Writer**: have it commit or finish half-done work (only with the
  user's go-ahead to commit), then start a fresh writer as above, and
  offer to archive the old one.
