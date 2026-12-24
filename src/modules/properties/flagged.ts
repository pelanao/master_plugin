import type { App } from 'obsidian';

/*
 * Notes whose `created` you chose to keep although it is later than the
 * file's creation date, with the value kept, so it isn't flagged again.
 * Kept in Obsidian's per-vault local storage, as Obsidian keeps its own
 * dismissed warnings, so it stays out of the plugin's settings.
 */

const KEY = 'master-plugin-flagged-created';

type Flagged = Record<string, string>;

function load(app: App): Flagged {
	return (app.loadLocalStorage(KEY) as Flagged | null) ?? {};
}

const listeners = new Set<() => void>();

/** Run `listener` whenever a kept date changes. Returns what stops it. */
export function onKeptChange(listener: () => void): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

function update(app: App, change: (flagged: Flagged) => void): void {
	const flagged = load(app);
	change(flagged);
	app.saveLocalStorage(KEY, flagged);
	for (const listener of listeners) listener();
}

export function wasFlagged(app: App, path: string, created: string): boolean {
	return load(app)[path] === created;
}

export function rememberFlag(app: App, path: string, created: string): void {
	update(app, (flagged) => (flagged[path] = created));
}

export function forgetFlag(app: App, path: string): void {
	if (path in load(app)) update(app, (flagged) => delete flagged[path]);
}

/** Forget the kept date of `path` once its `created` is something else or gone. */
export function forgetChangedFlag(app: App, path: string, created: unknown): void {
	const kept = load(app)[path];
	if (kept !== undefined && kept !== created) forgetFlag(app, path);
}

export function moveFlag(app: App, oldPath: string, path: string): void {
	if (!(oldPath in load(app))) return;
	update(app, (flagged) => {
		flagged[path] = flagged[oldPath]!;
		delete flagged[oldPath];
	});
}
