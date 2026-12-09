import type { App, Editor, EditorSuggestContext, TFile } from 'obsidian';
import { STRUCTURE_EXTENSIONS } from './block';

/** A row of Obsidian's link suggestions (checked against 1.15.1). */
export interface LinkSuggestion {
	type: string;
	file?: TFile | null;
}

/** Obsidian's link suggestions, the list `[[` opens (checked against 1.15.1). */
interface LinkSuggest {
	getSuggestions: (this: LinkSuggest, context: EditorSuggestContext) => Promise<LinkSuggestion[] | null>;
	suggestManager: { mode: string };
}

/** Obsidian's row for "no match": Enter then keeps what was typed. */
const NO_MATCH: LinkSuggestion = { type: 'none' };

function isStructureFile(file: TFile): boolean {
	return STRUCTURE_EXTENSIONS.includes(file.extension.toLowerCase());
}

/** Obsidian's file rows for structure files only, or its "no match" row if none is left. */
export function keepStructureFiles(found: LinkSuggestion[]): LinkSuggestion[] {
	const kept = found.filter((row) => row.type !== 'none' && row.file && isStructureFile(row.file));
	return kept.length > 0 ? kept : [NO_MATCH];
}

function linkSuggest(app: App): LinkSuggest | null {
	const suggests = (app.workspace as unknown as { editorSuggest?: { suggests?: unknown[] } }).editorSuggest?.suggests ?? [];
	return (suggests.find((suggest) => (suggest as Partial<LinkSuggest>).suggestManager) as LinkSuggest | undefined) ?? null;
}

/**
 * Embed structure: types `![[` like Insert embed, and while that link is
 * being typed, Obsidian's own link suggestions list only structure files.
 * Headings, blocks and display text (`#`, `^`, `|`) are left as Obsidian
 * lists them.
 */
export class StructureEmbeds {
	/** Where the query of the `![[` the command typed starts. */
	private start: { editor: Editor; line: number; ch: number } | null = null;
	readonly unload: () => void;

	constructor(app: App) {
		const suggest = linkSuggest(app);
		if (!suggest) {
			this.unload = () => {};
			return;
		}
		const hadOwn = Object.prototype.hasOwnProperty.call(suggest, 'getSuggestions');
		const original = suggest.getSuggestions;
		suggest.getSuggestions = async (context) => {
			const found = await original.call(suggest, context);
			return found && this.isOurs(context) && suggest.suggestManager.mode === 'file' ? keepStructureFiles(found) : found;
		};
		this.unload = () => {
			if (hadOwn) suggest.getSuggestions = original;
			else Reflect.deleteProperty(suggest, 'getSuggestions');
		};
	}

	/**
	 * Type `![[` before the selection. Unlike Insert embed, no `]]` until a
	 * file is picked: `![[lutein]]` is already an embed of the note
	 * lutein.md, which Obsidian would start loading.
	 */
	begin(editor: Editor): void {
		const from = editor.getCursor('from');
		const selected = editor.getSelection();
		const cursor = { line: from.line, ch: from.ch + 3 + selected.length };
		editor.transaction(
			{ changes: [{ from, to: editor.getCursor('to'), text: `![[${selected}` }], selection: { from: cursor } },
			'input.autocomplete',
		);
		this.start = { editor, line: from.line, ch: from.ch + 3 };
	}

	/** Whether `context` is the link the command typed; once suggestions are for another link, it's done. */
	private isOurs({ editor, start }: EditorSuggestContext): boolean {
		const ours = this.start?.editor === editor && this.start.line === start.line && this.start.ch === start.ch;
		if (!ours) this.start = null;
		return ours;
	}
}
