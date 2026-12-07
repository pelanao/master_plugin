import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { EditorState, Text, TransactionSpec } from '@codemirror/state';
import { editorLivePreviewField, livePreview, Setting } from 'obsidian';
import { autoFraction, nextStop, numeratorStart, tabStops } from '../src/modules/latex/auto-fraction';
import { mathAt } from '../src/modules/latex/math';
import { previewOf } from '../src/modules/latex/math-preview';
import { drawDefinitions } from './support/draw-definitions';
import { fakeApp, fakePlugin } from './support/fakes';

/** `|` marks the cursor; `[` and `]` a selection. */
function state(text: string): EditorState {
	const extensions = [tabStops, editorLivePreviewField];
	const cursor = text.indexOf('|');
	if (cursor >= 0) return EditorState.create({ doc: text.replace('|', ''), selection: { anchor: cursor }, extensions });
	const from = text.indexOf('[');
	const to = text.indexOf(']') - 1;
	return EditorState.create({ doc: text.replace('[', '').replace(']', ''), selection: { anchor: from, head: to }, extensions });
}

function show(s: EditorState): string {
	const head = s.selection.main.head;
	return s.doc.toString().slice(0, head) + '|' + s.doc.toString().slice(head);
}

function apply(s: EditorState, make: (s: EditorState) => TransactionSpec | null): EditorState | null {
	const spec = make(s);
	return spec ? s.update(spec).state : null;
}

/** The text after typing `/` at the cursor, or null when `/` is left to type as usual. */
function slash(text: string): string | null {
	const after = apply(state(text), autoFraction);
	return after ? show(after) : null;
}

describe('math detection', () => {
	const inMath = (text: string) => {
		const pos = text.indexOf('|');
		return mathAt(Text.of(text.replace('|', '').split('\n')), pos) !== null;
	};

	test('inline and display math', () => {
		assert.equal(inMath('a $x|$ b'), true);
		assert.equal(inMath('a $x$ b|'), false);
		assert.equal(inMath('$$\nx|\n$$'), true);
		assert.equal(inMath('$$\nx\n$$\n|'), false);
		assert.equal(inMath('$x| being typed'), true);
	});

	test('not $ before a space, escaped, or in code', () => {
		assert.equal(inMath('costs $ 5|'), false);
		assert.equal(inMath('\\$x|'), false);
		assert.equal(inMath('`$x|`'), false);
		assert.equal(inMath('```\n$x|\n```'), false);
		assert.equal(inMath('`code` $x|$'), true);
	});

	test('inline math ends with its line', () => {
		assert.equal(inMath('$x\ny|'), false);
	});
});

describe('auto fraction', () => {
	test('the numerator runs back to a space, $, an opening bracket or an operator', () => {
		assert.equal(slash('$x|$'), '$\\frac{x}{|}$');
		assert.equal(slash('$a + bc|$'), '$a + \\frac{bc}{|}$');
		assert.equal(slash('$a=2x|$'), '$a=\\frac{2x}{|}$');
		assert.equal(slash('$\\sin(x|$'), '$\\sin(\\frac{x}{|}$');
	});

	test('bracketed groups count as one, and outer round brackets go', () => {
		assert.equal(slash('$(a+b)|$'), '$\\frac{a+b}{|}$');
		assert.equal(slash('$e^{a+b}|$'), '$\\frac{e^{a+b}}{|}$');
		assert.equal(slash('$(a)(b)|$'), '$\\frac{(a)(b)}{|}$');
		assert.equal(numeratorStart('a)'), null, 'unmatched bracket');
	});

	test('a space after a Greek letter does not end the numerator', () => {
		assert.equal(slash('$\\alpha x|$'), '$\\frac{\\alpha x}{|}$');
	});

	test('the selection becomes the numerator', () => {
		assert.equal(slash('$a [b + c]$'), '$a \\frac{b + c}{|}$');
	});

	test('empty brackets put the cursor in the numerator', () => {
		assert.equal(slash('$()|$'), '$\\frac{|}{}$');
	});

	test('/ types as usual outside math, at the start of math, or in ^{} and \\pu{}', () => {
		assert.equal(slash('x|'), null);
		assert.equal(slash('$a + |$'), null);
		assert.equal(slash('$e^{x|}$'), null);
		assert.equal(slash('$\\pu{m|}$'), null);
		assert.equal(slash('$e^{x} y|$'), '$e^{x} \\frac{y}{|}$');
	});

	test('Tab jumps to the next stop, then is left to Obsidian', () => {
		let s = apply(state('$()|$'), autoFraction)!;
		s = s.update({ changes: { from: s.selection.main.head, insert: 'a' }, selection: { anchor: s.selection.main.head + 1 } }).state;
		s = apply(s, nextStop)!;
		assert.equal(show(s), '$\\frac{a}{|}$');
		s = apply(s, nextStop)!;
		assert.equal(show(s), '$\\frac{a}{}|$');
		assert.equal(nextStop(s), null);
	});

	test('moving the cursor ends the jumps', () => {
		const s = apply(state('$x|$'), autoFraction)!;
		assert.equal(nextStop(s.update({ selection: { anchor: 0 } }).state), null);
	});
});

describe('math bounds', () => {
	const bounds = (text: string) => {
		const doc = text.replace('|', '');
		const math = mathAt(Text.of(doc.split('\n')), text.indexOf('|'));
		return math && doc.slice(math.from, math.to);
	};

	test('inline math ends at its closing $, or its line when unclosed', () => {
		assert.equal(bounds('a $x+|y$ b'), 'x+y');
		assert.equal(bounds('$x|+y\nz'), 'x+y');
		assert.equal(bounds('$a\\$b|$ c'), 'a\\$b');
	});

	test('display math runs to its closing $$, across lines', () => {
		assert.equal(bounds('$$\na|\nb\n$$'), '\na\nb\n');
	});
});

describe('math preview', () => {
	const show = (text: string) => previewOf(state(text))?.source ?? null;

	test('the equation, with ▶ at the cursor', () => {
		assert.equal(show('a $x^|2$ b'), 'x^▶2');
		assert.deepEqual(previewOf(state('a $x|$')), { source: 'x▶', from: 3, display: false });
	});

	test('none outside math or for empty math', () => {
		assert.equal(show('a $x$ b|'), null);
		assert.equal(show('$ |$'), null);
	});

	test('$$ blocks: in source mode, not in Live Preview', () => {
		assert.equal(show('$$\nx|\n$$'), '\nx▶\n');
		livePreview.on = true;
		try {
			assert.equal(show('$$\nx|\n$$'), null);
			assert.equal(show('$x|$'), 'x▶', 'inline math still shows');
		} finally {
			livePreview.on = false;
		}
	});
});

describe('LaTeX module', () => {
	test('off by default; the switch adds and removes its editor extension', async () => {
		const added: unknown[][] = [];
		const p = fakePlugin({ enabled: true, modules: { latex: { enabled: true, settings: {} } } }, fakeApp());
		p.registerEditorExtension = (list: unknown[]) => added.push(list);
		const mod = p.modules.all.find((m: { id: string }) => m.id === 'latex');
		const toggle = () => {
			Setting.drawn.length = 0;
			drawDefinitions(mod.settingDefinitions());
			return Setting.drawn.find((s) => s.name === 'Auto fraction')?.toggles[0];
		};
		assert.equal(toggle()?.value, false);
		await toggle()?.changed?.(true);
		assert.equal(added[0]?.length, 1);
		await toggle()?.changed?.(false);
		assert.equal(added[0]?.length, 0);
	});
});
