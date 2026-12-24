import type { Transaction } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { App, Component, editorInfoField, Notice, TAbstractFile, TFile } from 'obsidian';
import type { AddExtension } from '../switches-module';
import { writeFrontmatter } from './entry-guard';
import { rememberFlag, wasFlagged } from './flagged';
import { KeptCheckbox } from './kept-checkbox';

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

const DATE_LINK = /^\[\[(\d{4})-(\d{2})-(\d{2})\]\]$/;

function isDateLink(value: unknown): value is string {
	const match = typeof value === 'string' ? DATE_LINK.exec(value) : null;
	if (!match) return false;
	const [year, month, day] = match.slice(1).map(Number) as [number, number, number];
	// Rejects days the calendar doesn't have, such as 2026-02-30.
	return dateLink(new Date(year, month - 1, day).getTime()) === value;
}

/** `yyyy-mm-dd` of a `[[yyyy-mm-dd]]` link, as the properties panel shows it. */
const day = (link: string) => link.slice(2, -2);

/** Whether `created` is clearly wrong: not a date, in the future or after the last edit. Dates compare as text since they sort that way. */
export function isWrongCreated(created: unknown, modified: unknown, today: string): boolean {
	if (created == null) return false;
	return !isDateLink(created) || created > today || (isDateLink(modified) && created > modified);
}

/**
 * The `created` a fix sets: the date `created` spells, if it is one in
 * another format; otherwise the earlier of the file's creation date and `modified`.
 */
export function createdFix(created: unknown, modified: unknown, ctime: number): string {
	const spelled = typeof created === 'string' ? `[[${/\d{4}-\d{2}-\d{2}/.exec(created)?.[0]}]]` : '';
	if (!isDateLink(created) && isDateLink(spelled)) return spelled;
	const fromFile = dateLink(ctime);
	return isDateLink(modified) && modified < fromFile ? modified : fromFile;
}

/** Whether `created` is the file's creation date, or `modified` if that is earlier: what the fix would set. */
export function matchesFile(file: TFile, created: unknown, modified: unknown): boolean {
	return isDateLink(created) && created === createdFix(created, modified, file.stat.ctime);
}

/** Path → the warning shown for it, so the same note's isn't stacked while one is up. */
const warnings = new Map<string, Notice>();

/** Warns if `file`'s `created` needs a look, with buttons to keep it, unless it's clearly wrong, or fix it. Returns whether it warned. */
function warnCreated(app: App, file: TFile, created: unknown, modified: unknown): boolean {
	const keepable = !isWrongCreated(created, modified, dateLink(Date.now()));
	if (keepable && (created == null || matchesFile(file, created, modified) || wasFlagged(app, file.path, created as string))) return false;
	if (warnings.get(file.path)?.messageEl.isConnected) return true;
	const fix = createdFix(created, modified, file.stat.ctime);
	const notice = new Notice('Inconsistent date', 10_000);
	warnings.set(file.path, notice);
	// Notice.addButton draws text links. A click also closes the notice, as anywhere on it.
	const buttonsEl = notice.containerEl.createDiv('notice-button-container');
	const addButton = (text: string, onClick: () => void) => buttonsEl.createEl('button', { text }).addEventListener('click', onClick);
	if (keepable) addButton(`Keep ${day(created as string)}`, () => rememberFlag(app, file.path, created as string));
	addButton(`Use ${day(fix)}`, () => {
		void writeFrontmatter(app, file, [CREATED], (frontmatter) => {
			frontmatter[CREATED] = fix;
		}).then(() => rememberFlag(app, file.path, fix));
	});
	return true;
}

/** Warns if `file`'s `created` needs a look. */
export function checkCreated(app: App, file: TFile): void {
	const frontmatter = app.metadataCache.getFileCache(file)?.frontmatter;
	warnCreated(app, file, frontmatter?.[CREATED], frontmatter?.[MODIFIED]);
}

async function addCreated(app: App, file: TFile): Promise<void> {
	await writeFrontmatter(app, file, [CREATED], (frontmatter) => {
		frontmatter[CREATED] ??= dateLink(file.stat.ctime);
	});
}

/** Notes created from now on get `created`, and opening a note or changing its `created` warns if that needs a look. */
export class CreatedDate extends Component {
	/** The `created` last checked, and its note. */
	private checked: { path: string; created: unknown } | null = null;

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
		this.registerEvent(this.app.workspace.on('file-open', (file) => isNote(file) && this.check(file)));
		this.registerEvent(
			this.app.metadataCache.on('changed', (file) => {
				if (file.path === this.app.workspace.getActiveFile()?.path) this.changed(file);
			}),
		);
		this.addChild(new KeptCheckbox(this.app));
	}

	check(file: TFile): void {
		this.checked = { path: file.path, created: this.app.metadataCache.getFileCache(file)?.frontmatter?.[CREATED] };
		checkCreated(this.app, file);
	}

	/** The open note was saved: check a new `created`, in place of any warning about the old one. */
	changed(file: TFile): void {
		const created = this.app.metadataCache.getFileCache(file)?.frontmatter?.[CREATED] as unknown;
		if (this.checked?.path === file.path && this.checked.created === created) return;
		warnings.get(file.path)?.hide();
		warnings.delete(file.path);
		this.check(file);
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
		void writeFrontmatter(this.app, file, [MODIFIED], (frontmatter) => {
			frontmatter[MODIFIED] = today;
		});
	}
}

const OWN_EDITS = ['input', 'delete', 'move', 'undo', 'redo'];

/** Whether the text changed through your own editing: opening a note or syncing it changes the text too. */
export function isOwnEdit(transactions: readonly Transaction[]): boolean {
	return transactions.some((tr) => tr.docChanged && OWN_EDITS.some((event) => tr.isUserEvent(event)));
}

/**
 * Give the open note `created` if it lacks one, and set `modified`, both
 * from the file's own dates. Warns instead of confirming if `created` needs a look.
 */
export function fillActiveNote(app: App, checking: boolean): boolean {
	const file = app.workspace.getActiveFile();
	if (!isNote(file)) return false;
	if (checking) return true;
	const modified = dateLink(file.stat.mtime);
	const cached = app.metadataCache.getFileCache(file)?.frontmatter;
	// Writing an unchanged note would still change its file date.
	if (cached?.[CREATED] != null && cached[MODIFIED] === modified) {
		if (!warnCreated(app, file, cached[CREATED], modified)) new Notice('Dates already tracked.');
		return true;
	}
	let created: unknown;
	void writeFrontmatter(app, file, [CREATED, MODIFIED], (frontmatter) => {
		created = frontmatter[CREATED] ??= dateLink(file.stat.ctime);
		frontmatter[MODIFIED] = modified;
	}).then(() => warnCreated(app, file, created, modified) || new Notice('Tracking dates.'));
	return true;
}
