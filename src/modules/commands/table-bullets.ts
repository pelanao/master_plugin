import { ChangeSpec, EditorSelection, EditorState, Prec, RangeSetBuilder, TransactionSpec } from '@codemirror/state';
import { Decoration, DecorationSet, EditorView, keymap, ViewPlugin, ViewUpdate } from '@codemirror/view';
import { App, Command, Component, Editor, MarkdownFileInfo, MarkdownPreviewRenderer, MarkdownView, Notice } from 'obsidian';
import { CELL_EDITOR } from './enter-selection';
import type { AddExtension } from './feature';

/*
 * Bullets in table cells. A cell can't hold a real list, so a bullet is a
 * `- ` at the start of a cell line (cell lines are joined by <br>), drawn
 * as a list.
 *
 * - Obsidian's "Toggle bullet list" (its hotkey) does nothing in a table
 *   cell; with this on it adds or removes the `- `.
 * - In a cell being edited, Shift+Enter (the cell's new line) on a bullet
 *   line starts the next line with `- `, replacing any text selected in
 *   the line; on an empty bullet it removes it.
 *
 * Live Preview edits a cell in its own small editor, where Obsidian 1.15.1
 * shows each <br> as a line break; in source mode the table row is one
 * line, and the bullet goes after the cell's `|` or the <br> before the
 * cursor.
 */

const BULLET = '- ';

/** A cursor where `- ` is added moves past it, next to the text, as in Obsidian's own toggle. */
function withCursorsAfter(state: EditorState, spec: ChangeSpec[]): TransactionSpec {
	const changes = state.changes(spec);
	return { changes, selection: state.selection.map(changes, 1), userEvent: 'input' };
}

/** Live Preview cell editor: toggle `- ` on each selected line; all bulleted → all removed. */
export function toggleCellBullets(state: EditorState): TransactionSpec {
	const lines = new Map<number, ReturnType<EditorState['doc']['line']>>();
	for (const range of state.selection.ranges) {
		for (let n = state.doc.lineAt(range.from).number; n <= state.doc.lineAt(range.to).number; n++) {
			lines.set(n, state.doc.line(n));
		}
	}
	const all = [...lines.values()];
	const bulleted = all.every((line) => line.text.startsWith(BULLET));
	const changes = all
		.filter((line) => bulleted || !line.text.startsWith(BULLET))
		.map((line) => (bulleted ? { from: line.from, to: line.from + BULLET.length } : { from: line.from, insert: BULLET }));
	return withCursorsAfter(state, changes);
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

/** Source mode: toggle `- ` at the start of each cursor's cell line. Null if a cursor isn't in a table row. */
export function toggleRowBullets(state: EditorState): TransactionSpec | null {
	const starts = new Set<number>();
	for (const range of state.selection.ranges) {
		const line = state.doc.lineAt(range.head);
		if (!isTableRow(line.text)) return null;
		starts.add(line.from + cellLineStart(line.text, range.head - line.from));
	}
	const changes = [...starts].map((from) =>
		state.doc.sliceString(from, from + BULLET.length) === BULLET
			? { from, to: from + BULLET.length }
			: { from, insert: BULLET },
	);
	return withCursorsAfter(state, changes);
}

/**
 * Shift+Enter in a cell editor on a bullet line: continue the bullets
 * (replacing text selected within the line), or end them on an empty one.
 */
export function continueCellBullet(state: EditorState): TransactionSpec | null {
	const range = state.selection.main;
	const line = state.doc.lineAt(range.from);
	if (state.selection.ranges.length > 1 || range.to > line.to || !line.text.startsWith(BULLET)) return null;
	const left = line.text.slice(0, range.from - line.from) + line.text.slice(range.to - line.from);
	if (left === BULLET) {
		return { changes: { from: line.from, to: line.to }, selection: EditorSelection.cursor(line.from), userEvent: 'delete' };
	}
	const insert = `\n${BULLET}`;
	return {
		changes: { from: range.from, to: range.to, insert },
		selection: EditorSelection.cursor(range.from + insert.length),
		scrollIntoView: true,
		userEvent: 'input',
	};
}

/** A cell line's text that makes it a bullet: `- ` and text, or a bare `-` (an empty bullet, its space trimmed). */
const isBulletText = (text: string | null | undefined) => !!text && (text === '-' || text.startsWith(BULLET));

/**
 * The bullet lines among a cell's nodes, as [first, end) index pairs: a
 * line starts at the start or after a <br>, with text beginning `- `, and
 * runs up to the next <br>.
 */
export function bulletLines(nodes: { nodeName: string; textContent: string | null }[]): [number, number][] {
	const lines: [number, number][] = [];
	for (let i = 0; i < nodes.length; i++) {
		const startsLine = i === 0 || nodes[i - 1]?.nodeName === 'BR';
		if (!startsLine || nodes[i]?.nodeName !== '#text' || !isBulletText(nodes[i]?.textContent)) continue;
		let end = i + 1;
		while (end < nodes.length && nodes[end]?.nodeName !== 'BR') end++;
		lines.push([i, end]);
		i = end;
	}
	return lines;
}

/** Bullet lines next to each other (only a <br> between them) form one list. */
export function groupLines(lines: [number, number][]): [number, number][][] {
	const groups: [number, number][][] = [];
	for (const line of lines) {
		const group = groups[groups.length - 1];
		const last = group?.[group.length - 1];
		if (group && last && last[1] + 1 === line[0]) group.push(line);
		else groups.push([line]);
	}
	return groups;
}

/**
 * In a drawn table cell, turn bullet lines into a real list, built the way
 * Obsidian 1.15.1 builds bulleted lists in reading view (`ul.has-list-bullet`,
 * each `li` starting with a `span.list-bullet`), so it looks the same.
 */
export function showCellBullets(cell: Element): [Element, () => void][] {
	const nodes = Array.from(cell.childNodes);
	const undos: [Element, () => void][] = [];
	for (const group of groupLines(bulletLines(nodes))) {
		const start = group[0]?.[0] ?? 0;
		const last = group[group.length - 1]?.[1] ?? start;
		// The list is a block, so the <br> before it would add an empty line.
		const brBefore = nodes[start - 1]?.nodeName === 'BR' ? nodes[start - 1] : undefined;
		// What the cell held, to put back when the feature stops.
		const original = nodes.slice(brBefore ? start - 1 : start, last + 1);
		const texts = group.map(([first]) => [nodes[first], nodes[first]?.textContent ?? ''] as const);
		const first = nodes[start];
		if (!first) continue;
		const list = createEl('ul', { cls: ['has-list-bullet', CELL_LIST] });
		first.before(list);
		brBefore?.remove();
		for (const [lineStart, end] of group) {
			const text = nodes[lineStart];
			if (text?.textContent) text.textContent = text.textContent.slice(text.textContent === '-' ? 1 : BULLET.length);
			const item = list.createEl('li');
			item.createSpan({ cls: 'list-bullet' });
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
/** Class on bullet lines in a cell being edited; styles.css gives them a hanging indent. */
const CELL_BULLET_LINE = 'master-plugin-cell-bullet-line';

/**
 * In a cell being edited, each `- ` shows as Obsidian's bullet, the way
 * Live Preview marks list bullets (a `list-bullet` mark, Obsidian 1.15.1);
 * while the cursor or selection touches the dash, the dash shows instead.
 */
const cellBullet = Decoration.mark({ class: 'list-bullet' });
/** `cm-formatting-list` gives the dash Live Preview's list marker colour. */
const cellDash = Decoration.mark({ class: 'cm-formatting-list master-plugin-cell-bullet-dash' });

export function bulletDecorations(state: EditorState): DecorationSet {
	const builder = new RangeSetBuilder<Decoration>();
	for (let n = 1; n <= state.doc.lines; n++) {
		const line = state.doc.line(n);
		if (!isBulletText(line.text)) continue;
		builder.add(line.from, line.from, Decoration.line({ class: CELL_BULLET_LINE }));
		const markerEnd = line.from + Math.min(line.text.length, 2);
		const touched = state.selection.ranges.some((range) => range.from <= line.from + 1 && range.to >= line.from);
		builder.add(line.from, markerEnd, touched ? cellDash : cellBullet);
	}
	return builder.finish();
}

/** Reading view passes whole tables; Live Preview passes one cell's content (`.table-cell-wrapper`). */
function showBulletsIn(el: HTMLElement): [Element, () => void][] {
	const cells = Array.from(el.querySelectorAll('td, th, .table-cell-wrapper'));
	if (el.matches('td, th, .table-cell-wrapper')) cells.push(el);
	return cells.flatMap(showCellBullets);
}

interface Internals {
	commands?: { commands?: Record<string, Command | undefined> };
}

type CheckCallback = NonNullable<Command['editorCheckCallback']>;

const TOGGLE_BULLETS = 'editor:toggle-bullet-list';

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
		this.hookToggleCommand();

		const shiftEnter = (view: EditorView) => {
			const spec = view.dom.closest(CELL_EDITOR) ? continueCellBullet(view.state) : null;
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

		const cellBullets = ViewPlugin.define(
			(view) => {
				const inCell = view.dom.closest(CELL_EDITOR) !== null;
				const plugin = {
					decorations: inCell ? bulletDecorations(view.state) : Decoration.none,
					update(update: ViewUpdate) {
						if (inCell && (update.docChanged || update.selectionSet)) plugin.decorations = bulletDecorations(update.state);
					},
				};
				return plugin;
			},
			{ decorations: (plugin) => plugin.decorations },
		);
		this.register(this.addExtension(cellBullets));

		const processor = (el: HTMLElement) => this.keep(showBulletsIn(el));
		MarkdownPreviewRenderer.registerPostProcessor(processor);
		this.register(() => MarkdownPreviewRenderer.unregisterPostProcessor(processor));
	}

	/** Obsidian 1.15.1 reads `editorCheckCallback` each time the command runs. */
	private hookToggleCommand(): void {
		const command = (this.app as App & Internals).commands?.commands?.[TOGGLE_BULLETS];
		const original = command?.editorCheckCallback;
		if (!command || !original) {
			new Notice("Bullets in tables: couldn't find Obsidian's toggle bullet list command.");
			return;
		}
		let active = true;
		const wrapped: CheckCallback = (checking: boolean, editor: Editor, ctx: MarkdownView | MarkdownFileInfo) => {
			// In a table cell, `cm` is the note's editor; `activeCM` is the cell's (Obsidian 1.15.1).
			const internals = editor as Editor & { cm?: EditorView; activeCM?: EditorView; inTableCell?: boolean };
			const view = internals.activeCM ?? internals.cm;
			const spec = !active || !view ? null : internals.inTableCell ? toggleCellBullets(view.state) : toggleRowBullets(view.state);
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
