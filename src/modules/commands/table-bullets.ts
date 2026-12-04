import { ChangeSpec, EditorSelection, EditorState, Line, Prec, RangeSetBuilder, Text, Transaction, TransactionSpec } from '@codemirror/state';
import { Decoration, DecorationSet, EditorView, keymap, ViewPlugin, ViewUpdate } from '@codemirror/view';
import { App, Command, Component, Editor, MarkdownFileInfo, MarkdownPreviewRenderer, MarkdownView, Notice } from 'obsidian';
import { CELL_EDITOR } from './enter-selection';
import type { AddExtension } from '../switches-module';

/*
 * Lists in table cells. A cell can't hold a real list, so an item is a
 * `- ` or `1. ` at the start of a cell line (cell lines are joined by
 * <br>), drawn as a list.
 *
 * - Obsidian's "Toggle bullet list" and "Toggle numbered list" (their
 *   hotkeys) do nothing in a table cell; with this on they add or remove
 *   the marker, replacing the other kind, as they do outside tables.
 * - In a cell being edited, Shift+Enter (the cell's new line) on an item
 *   starts the next line with the next marker, replacing any text selected
 *   in the line; on an empty item it removes it.
 * - In a cell being edited, numbered items are renumbered after every edit,
 *   as Obsidian does outside tables (it turns this off in cells), except
 *   that a list after the first starts again at 1.
 *
 * Live Preview edits a cell in its own small editor, where Obsidian 1.15.1
 * shows each <br> as a line break; in source mode the table row is one
 * line, and the marker goes after the cell's `|` or the <br> before the
 * cursor.
 */

/**
 * A cell line's list marker: `- `, a bare `-` (an empty bullet, its space
 * trimmed), or `1. ` / `1) `. A bare `1.` is text, as outside tables.
 */
const MARKER = /^(?:-(?: |$)|(\d+)([.)]) )/;

/** Which list a marker belongs to: `-`, `.` or `)`. Markdown starts a new list when it changes. */
const kindOf = (marker: RegExpExecArray) => marker[2] ?? '-';

/** What Obsidian's toggles insert (Obsidian 1.15.1 numbers every line `1. `). */
const markerFor = (numbered: boolean) => (numbered ? '1. ' : '- ');

/** A cursor where a marker is added moves past it, next to the text, as in Obsidian's own toggle. */
function withCursorsAfter(state: EditorState, spec: ChangeSpec[]): TransactionSpec {
	const changes = state.changes(spec);
	return { changes, selection: state.selection.map(changes, 1), userEvent: 'input' };
}

/**
 * Set or clear the marker starting at each of `starts`: all already of
 * this kind → all removed, else each gets this kind's marker.
 */
function toggleMarkers(state: EditorState, starts: number[], ends: (from: number) => number, numbered: boolean): TransactionSpec {
	const markers = starts.map((from) => [from, MARKER.exec(state.doc.sliceString(from, ends(from)))] as const);
	const on = !markers.every(([, marker]) => marker && (marker[1] !== undefined) === numbered);
	const insert = on ? markerFor(numbered) : '';
	const changes = markers
		.map(([from, marker]) => ({ from, to: from + (marker?.[0].length ?? 0), insert }))
		.filter(({ from, to }) => state.doc.sliceString(from, to) !== insert);
	return withCursorsAfter(state, changes);
}

/** Live Preview cell editor: toggle the marker on each selected line. */
export function toggleCellList(state: EditorState, numbered: boolean): TransactionSpec {
	const starts = new Set<number>();
	for (const range of state.selection.ranges) {
		for (let n = state.doc.lineAt(range.from).number; n <= state.doc.lineAt(range.to).number; n++) {
			starts.add(state.doc.line(n).from);
		}
	}
	return toggleMarkers(state, [...starts], (from) => state.doc.lineAt(from).to, numbered);
}

/** Where the cell line holding offset `ch` of a source-mode table row starts, after its `|` or <br> and spaces. */
export function cellLineStart(row: string, ch: number): number {
	const before = row.slice(0, ch);
	let start = 0;
	for (const match of before.matchAll(/(?<!\\)\||<br\s*\/?>/gi)) start = (match.index ?? 0) + match[0].length;
	while (row.charAt(start) === ' ') start++;
	return start;
}

const isTableRow = (text: string) => text.trimStart().startsWith('|');

/** Source mode: toggle the marker at the start of each cursor's cell line. Null if a cursor isn't in a table row. */
export function toggleRowList(state: EditorState, numbered: boolean): TransactionSpec | null {
	const starts = new Set<number>();
	for (const range of state.selection.ranges) {
		const line = state.doc.lineAt(range.head);
		if (!isTableRow(line.text)) return null;
		starts.add(line.from + cellLineStart(line.text, range.head - line.from));
	}
	return toggleMarkers(state, [...starts], (from) => state.doc.lineAt(from).to, numbered);
}

/**
 * Shift+Enter in a cell editor on a list line: continue the list
 * (replacing text selected within the line), or end it on an empty item.
 */
export function continueCellList(state: EditorState): TransactionSpec | null {
	const range = state.selection.main;
	const line = state.doc.lineAt(range.from);
	const marker = MARKER.exec(line.text);
	if (state.selection.ranges.length > 1 || range.to > line.to || !marker) return null;
	const left = line.text.slice(0, range.from - line.from) + line.text.slice(range.to - line.from);
	if (left === marker[0]) {
		return { changes: { from: line.from, to: line.to }, selection: EditorSelection.cursor(line.from), userEvent: 'delete' };
	}
	const next = marker[1] === undefined ? null : Number(marker[1]) + 1;
	const insert = `\n${next === null ? '- ' : `${next}${marker[2]} `}`;
	return {
		changes: { from: range.from, to: range.to, insert },
		selection: EditorSelection.cursor(range.from + insert.length),
		scrollIntoView: true,
		userEvent: 'input',
	};
}

/** The number a line's numbered marker holds and its delimiter, or null. */
function numberOf(doc: Text, n: number): { number: number; delimiter: string } | null {
	const marker = n >= 1 && n <= doc.lines ? MARKER.exec(doc.line(n).text) : null;
	return marker?.[1] === undefined ? null : { number: Number(marker[1]), delimiter: marker[2] ?? '' };
}

/** Lines that end a list even right under an item: quotes, headings, rules, code fences (Obsidian 1.15.1). */
const ENDS_LIST = /^\s*(?:> |#{1,6} |([-_*])(\s*\1){2,}\s*$|~~~|```)/;

/**
 * The cell's numbered lists, each as its items' line numbers. As Obsidian
 * 1.15.1 counts outside tables: empty lines between items, and text right
 * under an item, keep a list going; text after an empty line, or a
 * different delimiter, ends it.
 */
function numberedLists(doc: Text): number[][] {
	const lists: number[][] = [];
	let list: number[] | null = null;
	let emptySinceItem = false;
	for (let n = 1; n <= doc.lines; n++) {
		const text = doc.line(n).text;
		const item = numberOf(doc, n);
		if (item) {
			if (list && numberOf(doc, list[0] ?? 0)?.delimiter === item.delimiter) list.push(n);
			else lists.push((list = [n]));
			emptySinceItem = false;
		} else if (!text) emptySinceItem = true;
		else if (emptySinceItem || ENDS_LIST.test(text)) list = null;
	}
	return lists;
}

/**
 * Renumber the cell's numbered lists after an edit. A list that doesn't
 * start the cell starts at 1; the cell's first list counts on from its
 * first item, as Markdown does. Like Obsidian 1.15.1, when the edit
 * touched that list's old first item and left the new first item's marker
 * as it was, the list keeps its old start: deleting the first item doesn't
 * change where the list starts.
 */
export function renumberCellLists(tr: Transaction): Transaction | [Transaction, TransactionSpec] {
	const doc = tr.newDoc;
	const changes: ChangeSpec[] = [];
	for (const items of numberedLists(doc)) {
		let number = items[0] === 1 ? startOfFirstList(tr, doc.line(1)) : 1;
		for (const n of items) {
			const line = doc.line(n);
			const digits = MARKER.exec(line.text)?.[1] ?? '';
			if (Number(digits) !== number) changes.push({ from: line.from, to: line.from + digits.length, insert: String(number) });
			number++;
		}
	}
	return changes.length ? [tr, { changes, sequential: true, userEvent: 'input.renumber' }] : tr;
}

function startOfFirstList(tr: Transaction, first: Line): number {
	const old = tr.startState.doc;
	const oldLine = old.lineAt(tr.changes.invertedDesc.mapPos(first.to));
	const sameMarker = MARKER.exec(oldLine.text)?.[0] === MARKER.exec(first.text)?.[0];
	const oldFirst = sameMarker ? numberedLists(old).find((items) => items.includes(oldLine.number))?.[0] : undefined;
	const keepStart = oldFirst !== undefined && tr.changes.touchesRange(old.line(oldFirst).from, old.line(oldFirst).to);
	return (keepStart ? numberOf(old, oldFirst) : numberOf(tr.newDoc, 1))?.number ?? 1;
}

/** A list line in a drawn cell: its nodes [first, end) and its list's kind. */
export type ListLine = [first: number, end: number, kind: string];

/**
 * The list lines among a cell's nodes: a line starts at the start or after
 * a <br>, with text beginning with a marker, and runs up to the next <br>.
 */
export function listLines(nodes: { nodeName: string; textContent: string | null }[]): ListLine[] {
	const lines: ListLine[] = [];
	for (let i = 0; i < nodes.length; i++) {
		const startsLine = i === 0 || nodes[i - 1]?.nodeName === 'BR';
		const marker = nodes[i]?.nodeName === '#text' ? MARKER.exec(nodes[i]?.textContent ?? '') : null;
		if (!startsLine || !marker) continue;
		let end = i + 1;
		while (end < nodes.length && nodes[end]?.nodeName !== 'BR') end++;
		lines.push([i, end, kindOf(marker)]);
		i = end;
	}
	return lines;
}

/** List lines of one kind next to each other (only a <br> between them) form one list. */
export function groupLines(lines: ListLine[]): ListLine[][] {
	const groups: ListLine[][] = [];
	for (const line of lines) {
		const group = groups[groups.length - 1];
		const last = group?.[group.length - 1];
		if (group && last && last[1] + 1 === line[0] && last[2] === line[2]) group.push(line);
		else groups.push([line]);
	}
	return groups;
}

/** Room for a numbered marker, set as `--master-plugin-cell-marker` (styles.css): its digits plus `. `. */
const numberWidth = (digits: number) => `calc(${digits}ch + 0.6em)`;

/**
 * In a drawn table cell, turn list lines into a real list, built the way
 * Obsidian 1.15.1 builds lists in reading view (`ul.has-list-bullet`, each
 * `li` starting with a `span.list-bullet`; `ol` numbering its items from
 * its `start`, as Markdown does), so it looks the same.
 */
export function showCellLists(cell: Element): [Element, () => void][] {
	const nodes = Array.from(cell.childNodes);
	const undos: [Element, () => void][] = [];
	for (const group of groupLines(listLines(nodes))) {
		const start = group[0]?.[0] ?? 0;
		const last = group[group.length - 1]?.[1] ?? start;
		// The list is a block, so the <br> before it would add an empty line.
		const brBefore = nodes[start - 1]?.nodeName === 'BR' ? nodes[start - 1] : undefined;
		// What the cell held, to put back when the feature stops.
		const original = nodes.slice(brBefore ? start - 1 : start, last + 1);
		const texts = group.map(([first]) => [nodes[first], nodes[first]?.textContent ?? ''] as const);
		const first = nodes[start];
		if (!first) continue;
		const numbered = group[0]?.[2] !== '-';
		const list = numbered ? createEl('ol', { cls: CELL_LIST }) : createEl('ul', { cls: ['has-list-bullet', CELL_LIST] });
		if (numbered && list instanceof HTMLOListElement) {
			list.start = Number(MARKER.exec(first.textContent ?? '')?.[1]);
			list.style.setProperty(MARKER_WIDTH, numberWidth(String(list.start + group.length - 1).length));
		}
		first.before(list);
		brBefore?.remove();
		for (const [lineStart, end] of group) {
			const text = nodes[lineStart];
			if (text?.textContent) text.textContent = text.textContent.slice(MARKER.exec(text.textContent)?.[0].length ?? 0);
			const item = list.createEl('li');
			if (!numbered) item.createSpan({ cls: 'list-bullet' });
			item.append(...nodes.slice(lineStart, end));
			nodes[end]?.remove(); // Likewise the <br> after each line.
		}
		undos.push([
			list,
			() => {
				for (const [node, text] of texts) if (node) node.textContent = text;
				list.replaceWith(...original);
			},
		]);
	}
	return undos;
}

/** Class on lists drawn in cells; styles.css drops the list's outer spacing there. */
const CELL_LIST = 'master-plugin-cell-list';
/** Class on list lines in a cell being edited; styles.css gives them a hanging indent. */
const CELL_LIST_LINE = 'master-plugin-cell-list-line';
/** How wide a numbered marker's indent is; bullets take styles.css's 1em. */
const MARKER_WIDTH = '--master-plugin-cell-marker';

/**
 * In a cell being edited, each `- ` shows as Obsidian's bullet, the way
 * Live Preview marks list bullets (a `list-bullet` mark, Obsidian 1.15.1);
 * while the cursor or selection touches the dash, the dash shows instead.
 * Numbers always show, as in Live Preview.
 */
const cellBullet = Decoration.mark({ class: 'list-bullet' });
/**
 * `cm-formatting-list` gives the marker Live Preview's list marker colour.
 * Not `cm-formatting-list-ol`/`-ul`: their padding would push the marker out of its indent.
 */
const cellDash = Decoration.mark({ class: 'cm-formatting-list master-plugin-cell-bullet-dash' });
const cellNumber = Decoration.mark({ class: 'cm-formatting-list master-plugin-cell-number' });

export function listDecorations(state: EditorState): DecorationSet {
	const builder = new RangeSetBuilder<Decoration>();
	for (let n = 1; n <= state.doc.lines; n++) {
		const line = state.doc.line(n);
		const marker = MARKER.exec(line.text);
		if (!marker) continue;
		const markerEnd = line.from + marker[0].length;
		if (marker[1] !== undefined) {
			const style = `${MARKER_WIDTH}: ${numberWidth(marker[1].length)}`;
			builder.add(line.from, line.from, Decoration.line({ class: CELL_LIST_LINE, attributes: { style } }));
			builder.add(line.from, markerEnd, cellNumber);
			continue;
		}
		builder.add(line.from, line.from, Decoration.line({ class: CELL_LIST_LINE }));
		const touched = state.selection.ranges.some((range) => range.from <= line.from + 1 && range.to >= line.from);
		builder.add(line.from, markerEnd, touched ? cellDash : cellBullet);
	}
	return builder.finish();
}

/** Reading view passes whole tables; Live Preview passes one cell's content (`.table-cell-wrapper`). */
function showBulletsIn(el: HTMLElement): [Element, () => void][] {
	const cells = Array.from(el.querySelectorAll('td, th, .table-cell-wrapper'));
	if (el.matches('td, th, .table-cell-wrapper')) cells.push(el);
	return cells.flatMap(showCellLists);
}

interface Internals {
	commands?: { commands?: Record<string, Command | undefined> };
}

type CheckCallback = NonNullable<Command['editorCheckCallback']>;


export class TableBullets extends Component {
	constructor(
		private readonly app: App,
		private readonly addExtension: AddExtension,
	) {
		super();
	}

	/*
	 * Each list drawn and how to put its cell back, so tables show plain text
	 * again when the feature stops. Held weakly: reading view draws lists
	 * before showing them, and lists Obsidian has since redrawn away can go.
	 */
	private readonly drawn = new Set<WeakRef<Element>>();
	private readonly undos = new WeakMap<Element, () => void>();

	private keep(lists: [Element, () => void][]): void {
		for (const ref of this.drawn) if (!ref.deref()) this.drawn.delete(ref);
		for (const [list, undo] of lists) {
			this.drawn.add(new WeakRef(list));
			this.undos.set(list, undo);
		}
	}

	onload(): void {
		this.register(() => {
			// Also lists not on screen: reading view keeps sections scrolled away and shows them again.
			for (const ref of this.drawn) {
				const list = ref.deref();
				if (list) this.undos.get(list)?.();
			}
			this.drawn.clear();
		});
		this.hookToggleCommand('editor:toggle-bullet-list', false);
		this.hookToggleCommand('editor:toggle-numbered-list', true);

		const shiftEnter = (view: EditorView) => {
			const spec = view.dom.closest(CELL_EDITOR) ? continueCellList(view.state) : null;
			if (spec) view.dispatch(spec);
			return spec !== null;
		};
		this.register(this.addExtension(Prec.highest(keymap.of([{ key: 'Shift-Enter', run: shiftEnter }]))));

		// Live Preview keeps drawn tables, so cells drawn before this turned on
		// are found here; a cell already turned into a list has no `- ` left.
		const tablesInView = ViewPlugin.define((view) => {
			// Obsidian wraps its own table redraws in `observer.ignore`, so the editor doesn't read them as typing.
			const observer = (view as EditorView & { observer?: { ignore?(f: () => void): void } }).observer;
			const draw = () => this.keep(showBulletsIn(view.contentDOM));
			const run = () =>
				view.requestMeasure({ read: () => null, write: () => (observer?.ignore ? observer.ignore(draw) : draw()) });
			run();
			return { update: (update: ViewUpdate) => (update.docChanged || update.viewportChanged) && run() };
		});
		this.register(this.addExtension(tablesInView));

		// A transaction filter sees no view, so cell editors' current states are noted here.
		const cellStates = new WeakSet<EditorState>();
		const cellBullets = ViewPlugin.define(
			(view) => {
				const inCell = view.dom.closest(CELL_EDITOR) !== null;
				if (inCell) cellStates.add(view.state);
				const plugin = {
					decorations: inCell ? listDecorations(view.state) : Decoration.none,
					update(update: ViewUpdate) {
						if (!inCell) return;
						cellStates.add(update.state);
						if (update.docChanged || update.selectionSet) plugin.decorations = listDecorations(update.state);
					},
				};
				return plugin;
			},
			{ decorations: (plugin) => plugin.decorations },
		);
		this.register(this.addExtension(cellBullets));
		const renumber = EditorState.transactionFilter.of((tr) =>
			tr.docChanged && !tr.isUserEvent('input.renumber') && cellStates.has(tr.startState) ? renumberCellLists(tr) : tr,
		);
		this.register(this.addExtension(renumber));

		const processor = (el: HTMLElement) => this.keep(showBulletsIn(el));
		MarkdownPreviewRenderer.registerPostProcessor(processor);
		this.register(() => MarkdownPreviewRenderer.unregisterPostProcessor(processor));
	}

	/** Obsidian 1.15.1 reads `editorCheckCallback` each time the command runs. */
	private hookToggleCommand(id: string, numbered: boolean): void {
		const command = (this.app as App & Internals).commands?.commands?.[id];
		const original = command?.editorCheckCallback;
		if (!command || !original) {
			new Notice(`Bullets in tables: couldn't find Obsidian's ${id} command.`);
			return;
		}
		let active = true;
		const wrapped: CheckCallback = (checking: boolean, editor: Editor, ctx: MarkdownView | MarkdownFileInfo) => {
			// In a table cell, `cm` is the note's editor; `activeCM` is the cell's (Obsidian 1.15.1).
			const internals = editor as Editor & { cm?: EditorView; activeCM?: EditorView; inTableCell?: boolean };
			const view = internals.activeCM ?? internals.cm;
			const spec = !active || !view ? null : internals.inTableCell ? toggleCellList(view.state, numbered) : toggleRowList(view.state, numbered);
			if (!view || !spec) return original.call(command, checking, editor, ctx);
			if (!checking) view.dispatch(spec);
			return true;
		};
		command.editorCheckCallback = wrapped;
		this.register(() => {
			active = false;
			// If another plugin wrapped it after us, leave its wrapper; ours then passes calls on.
			if (command.editorCheckCallback === wrapped) command.editorCheckCallback = original;
		});
	}
}
