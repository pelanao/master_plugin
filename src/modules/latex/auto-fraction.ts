import { EditorSelection, EditorState, Prec, StateEffect, StateField, TransactionSpec } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { Component } from 'obsidian';
import type { AddExtension } from '../switches-module';
import { mathAt } from './math';

/*
 * As in Latex Suite: in math, `/` turns what's before the cursor into the
 * numerator of a fraction, `x/` → `\frac{x}{|}`, and Tab then jumps past
 * it. The numerator runs back to a space, `$`, an opening bracket, the
 * line start or one of `+-=&<>` and tab; bracketed groups count as one, and
 * outer round brackets are dropped: `(a+b)/` → `\frac{a+b}{}`. A space
 * after a Greek letter doesn't end it (`\alpha x/`). With text selected,
 * the selection is the numerator. A sign that starts a term is part of the
 * numerator, `= -E/` → `= \frac{-E}{|}`, but not one between terms: `a-b/` →
 * `a-\frac{b}{|}`. Not inside `\pu{…}`.
 *
 * Unlike Latex Suite, what directly follows is the denominator, by the same
 * rules: `E|RT` → `\frac{E}{|RT}`. It also ends at punctuation and at commands
 * other than Greek letters and those with a `{…}` group, so `\right)` and
 * `\cdot` stay outside.
 */

const BREAKING = ' $([{\t+-=&<>';
/** What a sign comes after when it starts a term: nothing, an opening bracket, an operator, a comma or a new row. */
const BEFORE_TERM = /(?:^|[([{=&<>+\-,]|\\\\)\s*$/;
const GREEK = 'alpha|beta|gamma|Gamma|delta|Delta|epsilon|varepsilon|zeta|eta|theta|Theta|iota|kappa|lambda|Lambda|mu|nu|omicron|xi|Xi|pi|Pi|rho|sigma|Sigma|tau|upsilon|Upsilon|varphi|phi|Phi|chi|psi|Psi|omega|Omega';
const GREEK_SPACE = new RegExp(`(${GREEK}) (?=[^ ])`, 'g');
const EXCLUDED = '\\pu{';
const OPEN: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

/** Index of the bracket opening the one closed at `close` in `text`, or null if none. */
function openingBracket(text: string, close: number): number | null {
	const closer = text.charAt(close);
	const opener = OPEN[closer];
	for (let i = close, depth = 0; i >= 0; i--) {
		if (text[i] === closer) depth++;
		else if (text[i] === opener && --depth === 0) return i;
	}
	return null;
}

/** Where a numerator ending at the end of `math` starts, or null if brackets don't match. */
export function numeratorStart(math: string): number | null {
	const text = math.replace(GREEK_SPACE, '$1#');
	for (let i = text.length - 1; i >= 0; i--) {
		const char = text.charAt(i);
		if (char in OPEN) {
			const open = openingBracket(text, i);
			if (open === null) return null;
			i = open;
		} else if (BREAKING.includes(char)) {
			const startsTerm = '+-'.includes(char) && BEFORE_TERM.test(text.slice(0, i)) && i + 1 < text.length;
			return startsTerm ? i : i + 1;
		}
	}
	return 0;
}

/** One piece of a denominator, besides bracketed groups. */
const DENOMINATOR_PIECE = new RegExp(
	`^(?:\\\\(?:${GREEK})(?![a-zA-Z])(?: (?=[\\w\\\\]))?|\\\\(?!begin|end)[a-zA-Z]+(?=\\{)|\\.(?=\\d)|[^\\\\\\s()[\\]{}+\\-−=&<>,;:.|/*~%])`,
);

/** Where a denominator starting at the start of `math` ends; 0 if there is none. */
export function denominatorEnd(math: string): number {
	if (/^[\^_'!]/.test(math)) return 0; // Belongs to what's before it.
	let end = 0;
	while (end < math.length) {
		if ('([{'.includes(math.charAt(end))) {
			let close = end + 1;
			while (close < math.length && openingBracket(math, close) !== end) close++;
			if (close === math.length) return end;
			end = close + 1;
		} else {
			const piece = DENOMINATOR_PIECE.exec(math.slice(end))?.[0];
			if (!piece) return end;
			end += piece.length;
		}
	}
	return end;
}

/** Whether the end of `math` is inside an EXCLUDED group. */
function inExcluded(math: string): boolean {
	for (let at = math.indexOf(EXCLUDED); at >= 0; at = math.indexOf(EXCLUDED, at + 1)) {
		let depth = 1;
		for (const char of math.slice(at + EXCLUDED.length)) depth += char === '{' ? 1 : char === '}' ? -1 : 0;
		if (depth > 0) return true;
	}
	return false;
}

/** Drop round brackets around the whole of `part`. */
function unwrap(part: string): string {
	const wrapped = part.endsWith(')') && openingBracket(part, part.length - 1) === 0;
	return wrapped ? part.slice(1, -1) : part;
}

/** Positions Tab jumps to, in order, after a fraction; empty when none are left. */
const setStops = StateEffect.define<number[]>();
export const tabStops = StateField.define<number[]>({
	create: () => [],
	update(stops, tr) {
		for (const effect of tr.effects) if (effect.is(setStops)) return effect.value;
		// Moving the cursor without typing, or going past the last stop, ends the jumps.
		if (tr.selection && !tr.docChanged) return [];
		const mapped = stops.map((pos) => tr.changes.mapPos(pos));
		const last = mapped[mapped.length - 1];
		return last === undefined || tr.state.selection.main.head > last ? [] : mapped;
	},
});

/** `/` at each cursor: the fraction, or null to type `/` as usual. */
export function autoFraction(state: EditorState): TransactionSpec | null {
	const fractions = state.selection.ranges.map((range, i) => {
		const bounds = mathAt(state.doc, range.head);
		if (!bounds) return null;
		const math = state.sliceDoc(Math.max(bounds.from, state.doc.lineAt(range.from).from), range.from);
		if (inExcluded(math)) return null;
		const from = range.empty ? numeratorStart(math) : math.length;
		if (from === null || (range.empty && from === math.length)) return null;
		const numeratorFrom = range.from - math.length + from;
		const nextCursor = state.selection.ranges[i + 1]?.from ?? Infinity;
		const after = state.sliceDoc(range.to, Math.min(bounds.to, state.doc.lineAt(range.to).to, nextCursor));
		const denominator = after.slice(0, denominatorEnd(after));
		return {
			from: numeratorFrom,
			to: range.to + denominator.length,
			numerator: unwrap(state.sliceDoc(numeratorFrom, range.to)),
			denominator: unwrap(denominator),
		};
	});
	if (fractions.some((fraction) => fraction === null)) return null;
	let index = 0;
	let stops: number[] = [];
	const spec = state.changeByRange(() => {
		const { from, to, numerator, denominator } = fractions[index++]!;
		const insert = `\\frac{${numerator}}{${denominator}}`;
		const numeratorPos = from + '\\frac{'.length;
		const denominatorPos = numeratorPos + numerator.length + '}{'.length;
		const end = from + insert.length;
		const [cursor, ...rest] = numerator === '' ? [numeratorPos, denominatorPos, end] : [denominatorPos, end];
		if (state.selection.ranges.length === 1) stops = rest;
		return { changes: { from, to, insert }, range: EditorSelection.cursor(cursor) };
	});
	return { ...spec, effects: setStops.of(stops), scrollIntoView: true, userEvent: 'input.type' };
}

/** Tab: jump to the next stop, or null if none. */
export function nextStop(state: EditorState): TransactionSpec | null {
	const [next, ...rest] = state.field(tabStops, false) ?? [];
	if (next === undefined) return null;
	return { selection: EditorSelection.cursor(next), effects: setStops.of(rest), scrollIntoView: true };
}

export class AutoFraction extends Component {
	constructor(private readonly addExtension: AddExtension) {
		super();
	}

	onload(): void {
		const run = (make: (state: EditorState) => TransactionSpec | null) => (view: EditorView) => {
			const spec = make(view.state);
			if (spec) view.dispatch(spec);
			return spec !== null;
		};
		const keys = keymap.of([
			{ key: '/', run: run(autoFraction) },
			{ key: 'Tab', run: run(nextStop) },
		]);
		this.register(this.addExtension([tabStops, Prec.highest(keys)]));
	}
}
