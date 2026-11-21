import { EditorSelection, EditorState, Prec, TransactionSpec } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { Component } from 'obsidian';
import type { AddExtension } from './feature';

/*
 * Enter with text selected: Obsidian replaces the selection with a plain
 * line break, so a list isn't continued. With this on, text selected
 * within a list item is replaced by a new item at the same level, right
 * below (also on an item with sub-items, where Obsidian would nest it).
 * Elsewhere the selection is deleted first and Enter then does what it
 * does at a cursor.
 */

const LIST_ITEM = /^(\s*)(?:([-*+])|(\d+)([.)]))( \[.\])? /;

/**
 * Text selected within list items: each replaced by a line break and a new
 * item at the item's level, carrying the text after the selection. Null
 * unless every selection is inside a list item with text left in it.
 */
export function newItemAtSameLevel(state: EditorState): TransactionSpec | null {
	const items = state.selection.ranges.map((range) => {
		const line = state.doc.lineAt(range.from);
		if (range.empty || range.to > line.to) return null;
		const before = line.text.slice(0, range.from - line.from);
		const match = LIST_ITEM.exec(before);
		const rest = before.slice(match?.[0].length ?? 0) + line.text.slice(range.to - line.from);
		if (!match || rest.trim() === '') return null; // An emptied item: Obsidian's Enter ends the list.
		const [, indent, bullet, number, delimiter, task] = match;
		const marker = bullet ?? `${Number(number) + 1}${delimiter}`;
		return { range, insert: `\n${indent}${marker}${task ? ' [ ]' : ''} ` };
	});
	if (items.some((item) => item === null)) return null;
	return {
		...state.changeByRange((range) => {
			const insert = items.find((item) => item?.range === range)?.insert ?? '';
			return { changes: { from: range.from, to: range.to, insert }, range: EditorSelection.cursor(range.from + insert.length) };
		}),
		scrollIntoView: true,
		userEvent: 'input',
	};
}

/** Delete the selected text, leaving a cursor where each selection was. Null if nothing is selected. */
export function deleteSelections(state: EditorState): TransactionSpec | null {
	if (state.selection.ranges.every((range) => range.empty)) return null;
	return {
		...state.changeByRange((range) => ({
			changes: { from: range.from, to: range.to },
			range: EditorSelection.cursor(range.from),
		})),
		userEvent: 'delete.selection',
	};
}

export class EnterOnSelection extends Component {
	constructor(private readonly addExtension: AddExtension) {
		super();
	}

	onload(): void {
		const run = (view: EditorView) => {
			const item = newItemAtSameLevel(view.state);
			if (item) {
				view.dispatch(item);
				return true;
			}
			const spec = deleteSelections(view.state);
			if (spec) view.dispatch(spec);
			return false; // Enter itself is still Obsidian's, now at a cursor.
		};
		this.register(this.addExtension(Prec.highest(keymap.of([{ key: 'Enter', run }]))));
	}
}
