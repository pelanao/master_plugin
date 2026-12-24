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
 * the selection is the numerator. A sign that starts an exponent is part of
 * the numerator: `e^{-E/` → `e^{\frac{-E}{|}`. Not inside `\pu{…}`.
 */

const BREAKING = ' $([{\t+-=&<>';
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
			const startsExponent = '+-'.includes(char) && text.slice(0, i).endsWith('^{') && i + 1 < text.length;
			return startsExponent ? i : i + 1;
		}
	}
	return 0;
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

/** Drop round brackets around the whole of `numerator`. */
function unwrap(numerator: string): string {
	const wrapped = numerator.endsWith(')') && openingBracket(numerator, numerator.length - 1) === 0;
	return wrapped ? numerator.slice(1, -1) : numerator;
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
	const fractions = state.selection.ranges.map((range) => {
		const start = mathAt(state.doc, range.head)?.from ?? null;
		if (start === null) return null;
		const lineFrom = state.doc.lineAt(range.from).from;
		const math = state.sliceDoc(Math.max(start, lineFrom), range.from);
		if (inExcluded(math)) return null;
		const from = range.empty ? numeratorStart(math) : math.length;
		if (from === null || (range.empty && from === math.length)) return null;
		const numeratorFrom = range.from - math.length + from;
		return { range, numeratorFrom, numerator: unwrap(state.sliceDoc(numeratorFrom, range.to)) };
	});
	if (fractions.some((fraction) => fraction === null)) return null;
	let index = 0;
	let stops: number[] = [];
	const spec = state.changeByRange(() => {
		const { range, numeratorFrom, numerator } = fractions[index++]!;
		const insert = `\\frac{${numerator}}{}`;
		const numeratorPos = numeratorFrom + '\\frac{'.length;
		const denominatorPos = numeratorFrom + insert.length - 1;
		const end = numeratorFrom + insert.length;
		const [cursor, ...rest] = numerator === '' ? [numeratorPos, denominatorPos, end] : [denominatorPos, end];
		if (state.selection.ranges.length === 1) stops = rest;
		return { changes: { from: numeratorFrom, to: range.to, insert }, range: EditorSelection.cursor(cursor) };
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
