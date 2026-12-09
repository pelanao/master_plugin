import type { Transaction } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { App, Component, editorInfoField, Notice, TAbstractFile, TFile } from 'obsidian';
import type { AddExtension } from '../switches-module';

/*
 * Dater: `created` and `modified` properties written as `[[yyyy-mm-dd]]`,
 * the format of Obsidian's daily notes, so they link to the day and sort
 * as text.
 */

export const CREATED = 'created';
export const MODIFIED = 'modified';

/** `[[yyyy-mm-dd]]` for `time`, in local time. */
export function dateLink(time: number): string {
	const date = new Date(time);
	const pad = (n: number) => String(n).padStart(2, '0');
	return `[[${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}]]`;
}

function isNote(file: TAbstractFile | null | undefined): file is TFile {
	return file instanceof TFile && file.extension === 'md';
}

async function addCreated(app: App, file: TFile): Promise<void> {
	await app.fileManager.processFrontMatter(file, (frontmatter: Record<string, unknown>) => {
		frontmatter[CREATED] ??= dateLink(file.stat.ctime);
	});
}

/** Notes created from now on get `created`. */
export class CreatedDate extends Component {
	constructor(private readonly app: App) {
		super();
	}

	onload(): void {
		this.registerEvent(
			this.app.vault.on('create', (file) => {
				// Obsidian reports every existing file as created while the vault loads.
				if (this.app.workspace.layoutReady && isNote(file)) {
					void addCreated(this.app, file);
				}
			}),
		);
	}
}

/** Notes you edit get `modified` set to today. */
export class ModifiedDate extends Component {
	/** Path → day written but not yet in the metadata cache, so typing meanwhile doesn't write again. */
	private readonly stamped = new Map<string, string>();
	/** Notes edited since Obsidian last saved them. */
	private readonly unsaved = new Set<string>();

	constructor(
		private readonly app: App,
		private readonly addExtension: AddExtension,
	) {
		super();
	}

	onload(): void {
		const listener = EditorView.updateListener.of((update) => {
			const file = update.state.field(editorInfoField, false)?.file;
			if (isOwnEdit(update.transactions) && isNote(file)) this.edited(file);
		});
		this.register(this.addExtension(listener));
		this.registerEvent(this.app.vault.on('modify', (file) => isNote(file) && this.saved(file)));
		// From here on the cache holds the note's real date, including one you changed by hand.
		this.registerEvent(this.app.metadataCache.on('changed', (file) => this.stamped.delete(file.path)));
	}

	/** `file` was just edited by you. */
	edited(file: TFile): void {
		this.unsaved.add(file.path);
	}

	/**
	 * Obsidian just saved `file`. Writing the date only now, while the editor
	 * matches the file, avoids its "modified externally, merging changes" notice.
	 */
	saved(file: TFile): void {
		if (!this.unsaved.delete(file.path)) return;
		const today = dateLink(Date.now());
		const current = this.app.metadataCache.getFileCache(file)?.frontmatter?.[MODIFIED] as unknown;
		if (current === today || this.stamped.get(file.path) === today) return;
		this.stamped.set(file.path, today);
		void this.app.fileManager.processFrontMatter(file, (frontmatter: Record<string, unknown>) => {
			frontmatter[MODIFIED] = today;
		});
	}
}

const OWN_EDITS = ['input', 'delete', 'move', 'undo', 'redo'];

/** Whether the text changed through your own editing: opening a note or syncing it changes the text too. */
export function isOwnEdit(transactions: readonly Transaction[]): boolean {
	return transactions.some((tr) => tr.docChanged && OWN_EDITS.some((event) => tr.isUserEvent(event)));
}

/** Give the open note `created` if it lacks one, and set `modified`, both from the file's own dates. */
export function fillActiveNote(app: App, checking: boolean): boolean {
	const file = app.workspace.getActiveFile();
	if (!isNote(file)) return false;
	if (checking) return true;
	const modified = dateLink(file.stat.mtime);
	let addedCreated = false;
	void app.fileManager
		.processFrontMatter(file, (frontmatter: Record<string, unknown>) => {
			addedCreated = frontmatter[CREATED] == null;
			if (addedCreated) frontmatter[CREATED] = dateLink(file.stat.ctime);
			frontmatter[MODIFIED] = modified;
		})
		.then(() => new Notice(`${addedCreated ? 'Added created and set' : 'Set'} modified to ${modified}.`));
	return true;
}
