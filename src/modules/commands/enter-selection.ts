import { ChangeSpec, EditorSelection, EditorState, Prec, Text, TransactionSpec } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { Component } from 'obsidian';
import type { AddExtension } from '../switches-module';

/*
 * Enter with text selected: Obsidian replaces the selection with a plain
 * line break, so a list isn't continued. With this on, text selected
 * within a list item is replaced by a new item at the same level, right
 * below (also on an item with sub-items, where Obsidian would nest it);
 * numbered items after it are renumbered. In a table cell, Bullets in
 * tables handles Shift+Enter the same way.
 * Elsewhere the selection is deleted first and Enter then does what it
 * does at a cursor. In tables, where Enter moves to the next row, it does
 * nothing.
 */

const LIST_ITEM = /^(\s*)(?:([-*+])|(\d+)([.)]))( \[.\])? /;
const NUMBERED = /^(\s*)(\d+)([.)]) /;

/**
 * Renumber the numbered items after line `lineNumber` at `indent`, counting
 * on from `number`, as Obsidian does when an item is added. Sub-items are
 * skipped; the list ends at a blank line, a shallower line, or a line at
 * the same indent that isn't numbered.
 */
export function renumberAfter(doc: Text, lineNumber: number, indent: string, number: number): ChangeSpec[] {
	const changes: ChangeSpec[] = [];
	for (let n = lineNumber + 1; n <= doc.lines; n++) {
		const line = doc.line(n);
		const lineIndent = /^\s*/.exec(line.text)?.[0] ?? '';
		if (line.text.trim() === '' || lineIndent.length < indent.length) break;
		if (lineIndent.length > indent.length) continue;
		const match = NUMBERED.exec(line.text);
		if (!match) break;
		const digits = match[2] ?? '';
		number++;
		const from = line.from + lineIndent.length;
		if (Number(digits) !== number) changes.push({ from, to: from + digits.length, insert: String(number) });
	}
	return changes;
}

/**
 * Text selected within list items: each replaced by a line break and a new
 * item at the item's level, carrying the text after the selection without
 * its leading spaces, so the new item starts on the text. Null
 * unless every selection is inside a list item with text left in it.
 */
export function newItemAtSameLevel(state: EditorState): TransactionSpec | null {
	const items = state.selection.ranges.map((range) => {
		const line = state.doc.lineAt(range.from);
		if (range.empty || range.to > line.to) return null;
		const before = line.text.slice(0, range.from - line.from);
		const match = LIST_ITEM.exec(before);
		const after = line.text.slice(range.to - line.from);
		const to = range.to + (/^[ \t]*/.exec(after)?.[0].length ?? 0);
		const rest = before.slice(match?.[0].length ?? 0) + after;
		if (!match || rest.trim() === '') return null; // An emptied item: Obsidian's Enter ends the list.
		const [, indent = '', bullet, number, delimiter, task] = match;
		const next = Number(number) + 1;
		const renumber = bullet ? [] : renumberAfter(state.doc, line.number, indent, next);
		const insert = `\n${indent}${bullet ?? `${next}${delimiter}`}${task ? ' [ ]' : ''} `;
		return { range, to, insert, renumber };
	});
	if (items.some((item) => item === null)) return null;
	// Renumbering for several cursors at once could change the same lines twice.
	if (items.length > 1 && items.some((item) => item && item.renumber.length > 0)) return null;
	return {
		...state.changeByRange((range) => {
			const item = items.find((i) => i?.range === range);
			const insert = item?.insert ?? '';
			return {
				changes: [{ from: range.from, to: item?.to ?? range.to, insert }, ...(item?.renumber ?? [])],
				range: EditorSelection.cursor(range.from + insert.length),
			};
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

/** Live Preview's cell editor sits in this element (Obsidian 1.15.1). */
export const CELL_EDITOR = '.table-cell-wrapper';

/** Whether `view` is a table cell's editor, or a cursor is on a table row (source mode). */
export function inTable(view: { dom: { closest(selector: string): unknown }; state: EditorState }): boolean {
	const { state } = view;
	return (
		view.dom.closest(CELL_EDITOR) !== null ||
		state.selection.ranges.some((range) => state.doc.lineAt(range.head).text.trimStart().startsWith('|'))
	);
}

export class EnterOnSelection extends Component {
	constructor(private readonly addExtension: AddExtension) {
		super();
	}

	onload(): void {
		const run = (view: EditorView) => {
			if (inTable(view)) return false; // There Enter moves to the next row; the cell's text must stay.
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
