import { CharCategory, EditorSelection, EditorState, findClusterBreak, Prec, TransactionSpec } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { Component } from 'obsidian';
import type { AddExtension } from '../switches-module';

/*
 * Opt+Delete (Ctrl+Backspace elsewhere) deletes by word exactly as
 * Obsidian does (CodeMirror's deleteGroupBackward/Forward, copied below),
 * except that each bracket type is a group of its own instead of joining
 * other punctuation: in `hello]]).` it deletes `.`, then `)`, then `]]`,
 * then `hello`. A
 * space next to brackets goes alone: in `[[a]] ` only the space goes.
 * The same goes forward (Opt+Fn+Delete, Ctrl+Delete).
 */

const ALL_BRACKETS = '()[]{}<>';

/** A bracket's pair, such as `()`, out of `brackets` (pairs side by side); undefined for other characters. */
function pairOf(char: string, brackets: string): string | undefined {
	const at = char.length === 1 ? brackets.indexOf(char) : -1;
	return at < 0 ? undefined : brackets.slice(at - (at % 2), at - (at % 2) + 2);
}

/** CodeMirror's word, space or other, with each bracket pair apart from other. */
function groupOf(categorize: (char: string) => CharCategory, char: string, brackets: string): CharCategory | string {
	return pairOf(char, brackets) ?? categorize(char);
}

/** Where deleting one group from `pos` stops, going back (`dir` -1) or forward (1). */
export function groupEnd(state: EditorState, pos: number, dir: -1 | 1, brackets = ALL_BRACKETS): number {
	const forward = dir > 0;
	const start = pos;
	const line = state.doc.lineAt(pos);
	const categorize = state.charCategorizer(pos);
	for (let group: CharCategory | string | null = null; ; ) {
		if (pos === (forward ? line.to : line.from)) {
			if (pos === start && line.number !== (forward ? state.doc.lines : 1)) pos += dir;
			return pos;
		}
		const next = findClusterBreak(line.text, pos - line.from, forward) + line.from;
		const char = line.text.slice(Math.min(pos, next) - line.from, Math.max(pos, next) - line.from);
		const nextGroup = groupOf(categorize, char, brackets);
		if (group !== null && nextGroup !== group) return pos;
		// A single space at the cursor goes with the group after it, except brackets: it goes alone.
		if (group === null && pos !== start && pairOf(char, brackets)) return pos;
		if (char !== ' ' || pos !== start) group = nextGroup;
		pos = next;
	}
}

/** Delete one group at each cursor. Null with text selected, to leave it to Obsidian. */
export function deleteGroup(state: EditorState, dir: -1 | 1, brackets = ALL_BRACKETS): TransactionSpec | null {
	if (state.selection.ranges.some((range) => !range.empty)) return null;
	return {
		...state.changeByRange((range) => {
			const end = groupEnd(state, range.head, dir, brackets);
			const [from, to] = dir < 0 ? [end, range.head] : [range.head, end];
			return { changes: { from, to }, range: EditorSelection.cursor(from) };
		}),
		scrollIntoView: true,
		userEvent: dir < 0 ? 'delete.group.backward' : 'delete.group.forward',
	};
}

export class WordDelete extends Component {
	/** `brackets`: the bracket characters that stop, read at each press. */
	constructor(
		private readonly addExtension: AddExtension,
		private readonly brackets: () => string,
	) {
		super();
	}

	onload(): void {
		const run = (dir: -1 | 1) => (view: EditorView) => {
			const spec = deleteGroup(view.state, dir, this.brackets());
			if (spec) view.dispatch(spec);
			return spec !== null;
		};
		// The same keys as CodeMirror's own word delete, ahead of it.
		const keys = keymap.of([
			{ key: 'Mod-Backspace', mac: 'Alt-Backspace', run: run(-1) },
			{ key: 'Mod-Delete', mac: 'Alt-Delete', run: run(1) },
		]);
		this.register(this.addExtension(Prec.highest(keys)));
	}
}
