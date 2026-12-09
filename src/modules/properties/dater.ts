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

/** Set each property in `dates` that the note doesn't have yet. Returns the ones set. */
async function addMissing(app: App, file: TFile, dates: Record<string, number>): Promise<string[]> {
	const added: string[] = [];
	await app.fileManager.processFrontMatter(file, (frontmatter: Record<string, unknown>) => {
		for (const [key, time] of Object.entries(dates)) {
			if (frontmatter[key] != null) continue;
			frontmatter[key] = dateLink(time);
			added.push(key);
		}
	});
	return added;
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
					void addMissing(this.app, file, { [CREATED]: file.stat.ctime });
				}
			}),
		);
	}
}

/** Notes you edit get `modified` set to today. */
export class ModifiedDate extends Component {
	/** Path → day last written, so a note is written at most once a day while typing. */
	private readonly stamped = new Map<string, string>();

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
	}

	/** `file` was just edited by you. */
	edited(file: TFile): void {
		const today = dateLink(Date.now());
		const saved = this.app.metadataCache.getFileCache(file)?.frontmatter?.[MODIFIED] as unknown;
		if (saved === today || this.stamped.get(file.path) === today) return;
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

/** Give the open note whichever of `created` and `modified` it lacks, from the file's own dates. */
export function fillActiveNote(app: App, checking: boolean): boolean {
	const file = app.workspace.getActiveFile();
	if (!isNote(file)) return false;
	if (checking) return true;
	void addMissing(app, file, { [CREATED]: file.stat.ctime, [MODIFIED]: file.stat.mtime }).then(
		(added) => new Notice(added.length ? `Added ${added.join(' and ')}.` : 'This note already has both dates.'),
	);
	return true;
}
