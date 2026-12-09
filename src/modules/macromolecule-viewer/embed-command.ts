import {
	App,
	Editor,
	EditorPosition,
	EditorSuggest,
	EditorSuggestContext,
	EditorSuggestTriggerInfo,
	prepareFuzzySearch,
	renderMatches,
	SearchMatches,
	TFile,
} from 'obsidian';
import { STRUCTURE_EXTENSIONS } from './block';

export interface StructureSuggestion {
	file: TFile;
	matches: SearchMatches | null;
}

/** The vault's structure files, the only ones Embed structure lists. */
export function structureFiles(app: App): TFile[] {
	return app.vault.getFiles().filter((file) => STRUCTURE_EXTENSIONS.includes(file.extension.toLowerCase()));
}

/** `files` matching `query` by path, best first; all of them for an empty query. */
export function structureSuggestions(files: TFile[], query: string): StructureSuggestion[] {
	if (!query.trim()) return files.map((file) => ({ file, matches: null }));
	const match = prepareFuzzySearch(query.trim());
	return files
		.map((file) => ({ file, result: match(file.path) }))
		.filter((found) => found.result !== null)
		.sort((a, b) => (b.result?.score ?? 0) - (a.result?.score ?? 0))
		.map(({ file, result }) => ({ file, matches: result?.matches ?? null }));
}

/** `![[…]]` (or `![](…)`, per the user's link format) to `file`, for the note at `sourcePath`. */
export function embedLink(app: App, file: TFile, sourcePath: string): string {
	return `!${app.fileManager.generateMarkdownLink(file, sourcePath)}`;
}

/** The query typed into the `![[` that `start` follows, or null once the cursor has left it. */
export function embedQuery(lineText: string, start: EditorPosition, cursor: EditorPosition): string | null {
	if (cursor.line !== start.line || cursor.ch < start.ch || lineText.slice(start.ch - 3, start.ch) !== '![[') return null;
	const query = lineText.slice(start.ch, cursor.ch);
	return query.includes(']') ? null : query;
}

/**
 * Obsidian's link suggestions, listing only structure files: the Embed
 * structure command types `![[` as Insert embed does, and this suggest
 * answers that `![[` instead of Obsidian's, which lists every file.
 */
export class StructureEmbedSuggest extends EditorSuggest<StructureSuggestion> {
	/** Where the query of the `![[` the command typed starts, until the cursor leaves it. */
	private start: EditorPosition | null = null;

	/**
	 * Type `![[` before the selection and list structure files. Unlike
	 * Insert embed, no `]]` until a file is picked: `![[lutein]]` is already
	 * an embed of the note lutein.md, which Obsidian would start loading.
	 */
	begin(editor: Editor): void {
		const from = editor.getCursor('from');
		const selected = editor.getSelection();
		const cursor = { line: from.line, ch: from.ch + 3 + selected.length };
		editor.transaction(
			{ changes: [{ from, to: editor.getCursor('to'), text: `![[${selected}` }], selection: { from: cursor } },
			'input.autocomplete',
		);
		this.start = { line: from.line, ch: from.ch + 3 };
	}

	onTrigger(cursor: EditorPosition, editor: Editor): EditorSuggestTriggerInfo | null {
		if (!this.start) return null;
		const query = embedQuery(editor.getLine(cursor.line), this.start, cursor);
		if (query === null) {
			this.start = null;
			return null;
		}
		return { start: this.start, end: cursor, query };
	}

	getSuggestions(context: EditorSuggestContext): StructureSuggestion[] {
		return structureSuggestions(structureFiles(this.app), context.query);
	}

	/** As Obsidian draws a file in its link suggestions: the name, with the folder under it. */
	renderSuggestion({ file, matches }: StructureSuggestion, el: HTMLElement): void {
		el.addClass('mod-complex');
		const content = el.createDiv('suggestion-content');
		el.createDiv('suggestion-aux');
		const title = content.createDiv('suggestion-title');
		const note = content.createDiv('suggestion-note');
		const folder = file.path.slice(0, file.path.length - file.name.length);
		renderMatches(note, folder, matches);
		renderMatches(title, file.name, matches, -folder.length);
	}

	selectSuggestion({ file }: StructureSuggestion): void {
		const { context } = this;
		this.start = null;
		this.close();
		if (!context) return;
		const { editor, start, end } = context;
		const closed = editor.getLine(end.line).slice(end.ch).startsWith(']]');
		const from = { line: start.line, ch: start.ch - 3 };
		const link = embedLink(this.app, file, context.file.path);
		editor.replaceRange(link, from, { line: end.line, ch: end.ch + (closed ? 2 : 0) });
		editor.setCursor({ line: from.line, ch: from.ch + link.length });
	}
}
