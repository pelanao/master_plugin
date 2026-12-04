import { countColumn, EditorSelection, EditorState, Prec, Text, TransactionSpec } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { App, Component } from 'obsidian';
import type { AddExtension } from '../switches-module';

/*
 * Inside fenced code blocks, Tab types an indent at the cursor (Obsidian
 * indents the whole line instead), replacing text selected within one
 * line, and Enter indents as VS Code does:
 * the line's indent is kept, a level is added after an opening bracket,
 * and its closing bracket right after the cursor goes on its own line.
 * Each has its own switch. Outside code blocks, with text
 * selected across lines (or, for Enter, any text selected), or with any
 * cursor outside a code block, the keys do what Obsidian does.
 */

const FENCE = /^\s*(`{3,}|~{3,})\s*(\S*)/;

/**
 * The language named on the opening fence ('' if none) of the fenced code
 * block holding line `lineNumber` (1-based), or null outside one or on a
 * fence line.
 */
export function codeBlockLanguage(doc: Text, lineNumber: number): string | null {
	let open: { fence: string; language: string } | null = null;
	const closes = (fence: string | undefined) =>
		open !== null && fence !== undefined && fence[0] === open.fence[0] && fence.length >= open.fence.length;
	for (let n = 1; n < lineNumber; n++) {
		const match = FENCE.exec(doc.line(n).text);
		if (!match) continue;
		if (open === null) open = { fence: match[1] ?? '', language: (match[2] ?? '').toLowerCase() };
		else if (closes(match[1])) open = null;
	}
	if (open === null || closes(FENCE.exec(doc.line(lineNumber).text)?.[1])) return null;
	return open.language;
}

/** Whether line `lineNumber` (1-based) is inside a fenced code block, fence lines excluded. */
export function inCodeBlock(doc: Text, lineNumber: number): boolean {
	return codeBlockLanguage(doc, lineNumber) !== null;
}

/** Every cursor is inside a code block, and is a plain cursor or (with `oneLineSelections`) selects within one line. */
function allInCodeBlocks(state: EditorState, oneLineSelections = false): boolean {
	return state.selection.ranges.every((range) => {
		const line = state.doc.lineAt(range.head);
		const allowed = range.empty || (oneLineSelections && state.doc.lineAt(range.anchor).number === line.number);
		return allowed && inCodeBlock(state.doc, line.number);
	});
}

/**
 * Tab, as in VS Code: `unit` typed at each cursor, replacing text selected
 * within one line; with spaces, only as many as reach the next indent
 * stop. Null to leave the key to Obsidian (which indents selected lines).
 */
export function codeBlockTab(state: EditorState, unit: string): TransactionSpec | null {
	if (!allInCodeBlocks(state, true)) return null;
	return {
		...state.changeByRange((range) => {
			const line = state.doc.lineAt(range.from);
			const column = countColumn(line.text.slice(0, range.from - line.from), state.tabSize);
			const insert = unit === '\t' ? unit : ' '.repeat(unit.length - (column % unit.length));
			return {
				changes: { from: range.from, to: range.to, insert },
				range: EditorSelection.cursor(range.from + insert.length),
			};
		}),
		scrollIntoView: true,
		userEvent: 'input.type',
	};
}

const CLOSING: Record<string, string> = { '{': '}', '(': ')', '[': ']' };

/** Enter: a new line with the same indent, one more after `{`, `(` or `[`, and its closing bracket moved below. Null to leave it to Obsidian. */
export function bracesEnter(state: EditorState, unit: string): TransactionSpec | null {
	if (!allInCodeBlocks(state)) return null;
	return {
		...state.changeByRange((range) => {
			const line = state.doc.lineAt(range.head);
			const before = line.text.slice(0, range.head - line.from);
			const after = line.text.slice(range.head - line.from);
			const indent = /^\s*/.exec(line.text)?.[0] ?? '';
			const closing = CLOSING[before.trimEnd().slice(-1)];
			const inner = `\n${indent}${closing ? unit : ''}`;
			const insert = closing && after.trimStart().startsWith(closing) ? `${inner}\n${indent}` : inner;
			return {
				changes: { from: range.head, insert },
				range: EditorSelection.cursor(range.head + inner.length),
			};
		}),
		scrollIntoView: true,
		userEvent: 'input',
	};
}

interface VaultConfig {
	getConfig?(key: string): unknown;
}

/** Obsidian's indent: a tab, or four spaces with "Indent using tabs" off (as Obsidian 1.15.1 does). */
function indentUnit(app: App): string {
	return (app.vault as unknown as VaultConfig).getConfig?.('useTab') === false ? '    ' : '\t';
}

type MakeSpec = (state: EditorState, unit: string) => TransactionSpec | null;

/** One key handled in code blocks while the feature is on. */
export class CodeBlockKey extends Component {
	constructor(
		private readonly app: App,
		private readonly addExtension: AddExtension,
		private readonly key: 'Tab' | 'Enter',
		private readonly make: MakeSpec,
	) {
		super();
	}

	onload(): void {
		const run = (view: EditorView) => {
			const spec = this.make(view.state, indentUnit(this.app));
			if (spec) view.dispatch(spec);
			return spec !== null;
		};
		// Highest, so it comes before Obsidian's own Tab and Enter.
		this.register(this.addExtension(Prec.highest(keymap.of([{ key: this.key, run }]))));
	}
}
