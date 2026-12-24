import { Text } from '@codemirror/state';
import type { Editor } from 'obsidian';
import { mathAt } from './math';

/*
 * Toggle chemical formula, like Obsidian's Toggle inline math: with the
 * selection or cursor in a `\ce{…}`, the `\ce{…}` goes (and its `$…$` too,
 * if that held nothing else); otherwise the selection, or the formula at the
 * cursor (`_{…}`, `^{…}` and charges included), becomes one. A selected `$…$` gets `\ce{…}` inside its marks, text
 * already in math gets `\ce{…}` alone, other text `$\ce{…}$`.
 */

const CE = '\\ce{';

interface Range {
	from: number;
	to: number;
}

/** One range's change: `[from, to)` becomes `insert`, with `select` (offsets in `insert`) selected after. */
interface Change extends Range {
	insert: string;
	select: Range;
}

/** Where the innermost `\ce{…}` holding `[from, to]` starts and its `}` is, in math; or null. */
function enclosingCe(text: string, doc: Text, { from, to }: Range): { start: number; close: number } | null {
	const math = mathAt(doc, from);
	if (!math) return null;
	for (let start = text.lastIndexOf(CE, from); start >= math.from; start = text.lastIndexOf(CE, start - 1)) {
		let depth = 0;
		for (let i = start + CE.length - 1; i < math.to; i++) {
			if (text[i] === '{') depth++;
			else if (text[i] === '}' && --depth === 0) {
				// Up to just after the `}` counts, so a cursor anywhere in `$\ce{…}$` finds it.
				if (i + 1 >= to) return { start, close: i };
				break;
			}
		}
	}
	return null;
}

/** The whole `$…$` or `$$…$$` just before or after a cursor at `pos`, marks included, or null. */
function adjacentMath(text: string, doc: Text, pos: number): Range | null {
	const before = /(\$\$?)[^$]+\1$/.exec(text.slice(0, pos));
	const after = /^(\$\$?)[^$]+\1/.exec(text.slice(pos));
	const found = before ?? after;
	if (!found) return null;
	const from = before ? before.index : pos;
	const to = from + found[0].length;
	const marks = found[1]!.length;
	// The marks must open and close math, not be the ends of two other formulas.
	const math = mathAt(doc, from + marks);
	return math?.from === from + marks && math.to === to - marks ? { from, to } : null;
}

/** The `\ce{…}` holding the range removed, or null if none holds it. */
function removal(text: string, doc: Text, range: Range): Change | null {
	const cursor = range.from === range.to;
	const formula = cursor ? adjacentMath(text, doc, range.from) : range;
	const [, , whole] = formula ? (/^(\$\$?)\\ce\{([^$]*)\}\1$/.exec(text.slice(formula.from, formula.to)) ?? []) : [];
	if (formula && whole !== undefined) {
		const at = formula.from === range.from ? 0 : whole.length;
		return { ...formula, insert: whole, select: cursor ? { from: at, to: at } : { from: 0, to: whole.length } };
	}
	const ce = enclosingCe(text, doc, range);
	if (!ce) return null;
	const inner = text.slice(ce.start + CE.length, ce.close);
	const math = mathAt(doc, ce.start);
	const alone = math && !math.display && math.from === ce.start && math.to === ce.close + 1 && text[math.to] === '$';
	const relative = (pos: number) => Math.min(Math.max(pos - ce.start - CE.length, 0), inner.length);
	return {
		from: alone ? ce.start - 1 : ce.start,
		to: alone ? ce.close + 2 : ce.close + 1,
		insert: inner,
		select: { from: relative(range.from), to: relative(range.to) },
	};
}

/** `_{40}` and `_2` as plain digits, which `\ce` makes subscripts itself. */
function stripSubscripts(formula: string): string {
	return formula.replace(/_\{(\d+)\}|_(\d)/g, '$1$2');
}

/**
 * Letters, digits and `_`, with `_{…}` and `^{…}` groups as one piece: `SO_4^{2-}`.
 * Then a charge, `H3O+` or `SO4^2-`, unless more follows: `A+B` and `A->B` are two formulas.
 */
const FORMULA = /(?:[_^]\{[^{}\s$]*\}|\w)+(?:(?:\^\d*)?[+\-−]+(?![\w+\-−>([{\\]))?/g;

/** The formula holding or touching a cursor at `pos`, or an empty range there if none. */
function formulaAt(text: string, pos: number): Range {
	const lineFrom = text.lastIndexOf('\n', pos - 1) + 1;
	const lineTo = text.indexOf('\n', pos);
	const line = text.slice(lineFrom, lineTo < 0 ? text.length : lineTo);
	for (const match of line.matchAll(FORMULA)) {
		const from = lineFrom + match.index;
		if (from <= pos && pos <= from + match[0].length) return { from, to: from + match[0].length };
	}
	return { from: pos, to: pos };
}

/** The range, or the math beside or formula at its cursor, made a formula. */
function addition(text: string, doc: Text, range: Range, strip: boolean): Change {
	const { from, to } = range.from === range.to ? (adjacentMath(text, doc, range.from) ?? formulaAt(text, range.from)) : range;
	const selected = text.slice(from, to);
	const [, marks, inside] = /^(\$\$?)([^$]*)\1$/.exec(selected) ?? [];
	const [open, content, close] =
		marks !== undefined && inside !== undefined
			? [`${marks}${CE}`, inside, `}${marks}`]
			: mathAt(doc, from)
				? [CE, selected, '}']
				: [`$${CE}`, selected, '}$'];
	const inner = strip ? stripSubscripts(content) : content;
	return { from, to, insert: open + inner + close, select: { from: open.length, to: open.length + inner.length } };
}

/** Each range's change, in the old text's offsets, and what to select after, in the new text's. */
export function toggleChemical(text: string, ranges: Range[], strip = false): { changes: (Range & { insert: string })[]; selections: Range[] } {
	const doc = Text.of(text.split('\n'));
	let shift = 0;
	const changes: (Range & { insert: string })[] = [];
	const selections: Range[] = [];
	for (const range of [...ranges].sort((a, b) => a.from - b.from)) {
		const { from, to, insert, select } = removal(text, doc, range) ?? addition(text, doc, range, strip);
		changes.push({ from, to, insert });
		selections.push({ from: from + shift + select.from, to: from + shift + select.to });
		shift += insert.length - (to - from);
	}
	return { changes, selections };
}

/** Toggle a chemical formula at each selection; `strip` makes number subscripts plain when adding one. */
export function toggleChemicalInEditor(editor: Editor, strip = false): void {
	const ranges = editor.listSelections().map(({ anchor, head }) => {
		const [a, b] = [editor.posToOffset(anchor), editor.posToOffset(head)];
		return { from: Math.min(a, b), to: Math.max(a, b) };
	});
	const { changes, selections } = toggleChemical(editor.getValue(), ranges, strip);
	editor.transaction({
		changes: changes.map(({ from, to, insert }) => ({ from: editor.offsetToPos(from), to: editor.offsetToPos(to), text: insert })),
	});
	// Set after the change, so offsetToPos reads the new text.
	editor.setSelections(selections.map(({ from, to }) => ({ anchor: editor.offsetToPos(from), head: editor.offsetToPos(to) })));
}
