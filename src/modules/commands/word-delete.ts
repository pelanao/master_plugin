import { CharCategory, EditorSelection, EditorState, Prec, TransactionSpec } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { Component } from 'obsidian';
import type { AddExtension } from './feature';

/*
 * Opt+Delete (Ctrl+Backspace elsewhere) deletes by word, as Obsidian does,
 * but a run of brackets counts as its own group, apart from other
 * punctuation: in `hello]). ` it deletes `. `, then `])`, then `hello`.
 * Spaces go with the group next to them, except brackets: in `[[a]] `
 * only the space goes. The same goes forward (Opt+Fn+Delete, Ctrl+Delete).
 */

const BRACKETS = '()[]{}<>';

type Group = 'word' | 'bracket' | 'other';

function groupOf(state: EditorState, pos: number, char: string): Group | null {
	const category = state.charCategorizer(pos)(char);
	if (category === CharCategory.Space) return null;
	if (category === CharCategory.Word) return 'word';
	return BRACKETS.includes(char) ? 'bracket' : 'other';
}

/** Where deleting one group from `pos` stops, going back (`dir` -1) or forward (1). */
export function groupEnd(state: EditorState, pos: number, dir: -1 | 1): number {
	const line = state.doc.lineAt(pos);
	const edge = dir < 0 ? line.from : line.to;
	if (pos === edge) return pos + dir; // At the line's edge: the line break.
	const charAt = (p: number) => line.text.charAt(dir < 0 ? p - line.from - 1 : p - line.from);
	let end = pos;
	while (end !== edge && /\s/.test(charAt(end))) end += dir;
	if (end === edge) return end;
	const group = groupOf(state, end, charAt(end));
	if (end !== pos && group === 'bracket') return end;
	while (end !== edge && groupOf(state, end, charAt(end)) === group) end += dir;
	return end;
}

/** Delete one group at each cursor. Null with text selected, to leave it to Obsidian. */
export function deleteGroup(state: EditorState, dir: -1 | 1): TransactionSpec | null {
	if (state.selection.ranges.some((range) => !range.empty)) return null;
	return {
		...state.changeByRange((range) => {
			const end = Math.min(Math.max(groupEnd(state, range.head, dir), 0), state.doc.length);
			const [from, to] = dir < 0 ? [end, range.head] : [range.head, end];
			return { changes: { from, to }, range: EditorSelection.cursor(from) };
		}),
		scrollIntoView: true,
		userEvent: dir < 0 ? 'delete.group.backward' : 'delete.group.forward',
	};
}

export class WordDelete extends Component {
	constructor(private readonly addExtension: AddExtension) {
		super();
	}

	onload(): void {
		const run = (dir: -1 | 1) => (view: EditorView) => {
			const spec = deleteGroup(view.state, dir);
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
