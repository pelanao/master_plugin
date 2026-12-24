import type { Transaction } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { App, Component, editorInfoField, Notice, TAbstractFile, TFile } from 'obsidian';
import type { AddExtension } from '../switches-module';
import { writeFrontmatter } from './entry-guard';
import { forgetFlag, rememberFlag, wasFlagged } from './flagged';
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

/** Why `created` is clearly wrong, or null. Dates compare as text since they sort that way. */
export function createdProblem(created: unknown, modified: unknown, today: string): string | null {
	if (created == null) return null;
	if (!isDateLink(created)) return `${JSON.stringify(created)} is not a date written as [[yyyy-mm-dd]].`;
	if (created > today) return `${day(created)} is in the future.`;
	if (isDateLink(modified) && created > modified) return `${day(created)} is after the last edit, ${day(modified)}.`;
	return null;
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

// Obsidian has had addButton since 1.15, before the API types this plugin builds against.
type NoticeWithButtons = Notice & { addButton?: (text: string, onClick: () => void) => Notice };

/**
 * Why `file`'s `created` needs a look, or null; `keepable` when you may
 * have meant it: being later than the file's creation date, until you keep it.
 */
function problemToFlag(app: App, file: TFile, created: unknown, modified: unknown): { problem: string; keepable: boolean } | null {
	const problem = createdProblem(created, modified, dateLink(Date.now()));
	if (problem) return { problem, keepable: false };
	const fileCreated = dateLink(file.stat.ctime);
	// Earlier than the file is normal: copying and syncing reset the file's date.
	if (!isDateLink(created) || created <= fileCreated || wasFlagged(app, file.path, created)) return null;
	return { problem: `${day(created)} is after the file was created, ${day(fileCreated)}.`, keepable: true };
}

/** Path → the warning shown for it, so the same note's isn't stacked while one is up. */
const warnings = new Map<string, Notice>();

/** Warns if `file`'s `created` needs a look, with buttons to fix or keep it. Returns whether it warned. */
function warnCreated(app: App, file: TFile, created: unknown, modified: unknown): boolean {
	const flag = problemToFlag(app, file, created, modified);
	if (!flag) return false;
	if (warnings.get(file.path)?.messageEl.isConnected) return true;
	const fix = createdFix(created, modified, file.stat.ctime);
	const notice: NoticeWithButtons = new Notice(`Check the created date of ${file.basename}\n${flag.problem}`, 10_000);
	warnings.set(file.path, notice);
	const keep = () => rememberFlag(app, file.path, created as string);
	if (!notice.addButton) {
		// Without buttons there is no way to keep it, so it's flagged once.
		if (flag.keepable) keep();
		return true;
	}
	notice.addButton(`Use ${day(fix)}`, () => {
		void writeFrontmatter(app, file, [CREATED], (frontmatter) => {
			frontmatter[CREATED] = fix;
		});
		forgetFlag(app, file.path);
	});
	if (flag.keepable) notice.addButton(`Keep ${day(created as string)}`, keep);
	return true;
}

async function addCreated(app: App, file: TFile): Promise<void> {
	await writeFrontmatter(app, file, [CREATED], (frontmatter) => {
		frontmatter[CREATED] ??= dateLink(file.stat.ctime);
	});
}

/** Notes created from now on get `created`, and opening a note warns if its `created` needs a look. */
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
		this.registerEvent(this.app.workspace.on('file-open', (file) => isNote(file) && this.check(file)));
		this.addChild(new KeptCheckbox(this.app));
	}

	check(file: TFile): void {
		const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;
		warnCreated(this.app, file, frontmatter?.[CREATED], frontmatter?.[MODIFIED]);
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
 * from the file's own dates. Warns instead of confirming if `created` is clearly wrong.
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
