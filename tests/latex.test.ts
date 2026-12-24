import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { EditorSelection, EditorState, Text, TransactionSpec } from '@codemirror/state';
import { editorLivePreviewField, livePreview, Setting } from 'obsidian';
import { autoFraction, nextStop, numeratorStart, tabStops } from '../src/modules/latex/auto-fraction';
import { toggleChemicalInEditor } from '../src/modules/latex/chemical';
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

// The fake editor only has the members the code uses.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyEditor = any;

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

	test('/ types as usual outside math, at the start of math, or in \\pu{}', () => {
		assert.equal(slash('x|'), null);
		assert.equal(slash('$a + |$'), null);
		assert.equal(slash('$\\pu{m|}$'), null);
		assert.equal(slash('$e^{x} y|$'), '$e^{x} \\frac{y}{|}$');
	});

	test('a sign that starts a term goes in the numerator, one between terms does not', () => {
		assert.equal(slash('$-x|$'), '$\\frac{-x}{|}$');
		assert.equal(slash('$k = -E|RT$'), '$k = \\frac{-E}{|RT}$');
		assert.equal(slash('$(-x|)$'), '$(\\frac{-x}{|})$');
		assert.equal(slash('$-(a+b)|$'), '$\\frac{-(a+b)}{|}$');
		assert.equal(slash('$a + -b|$'), '$a + \\frac{-b}{|}$');
		assert.equal(slash('$$a \\\\ -b|$$'), '$$a \\\\ \\frac{-b}{|}$$');
		assert.equal(slash('$a-b|$'), '$a-\\frac{b}{|}$');
		assert.equal(slash('$a -b|$'), '$a -\\frac{b}{|}$');
		assert.equal(slash('$x^{2}-b|$'), '$x^{2}-\\frac{b}{|}$');
		assert.equal(slash('$-|$'), null);
	});

	test('in an exponent, the numerator stays within its braces, with a sign that starts it', () => {
		assert.equal(slash('$x^{a|}$'), '$x^{\\frac{a}{|}}$');
		assert.equal(slash('$k = Ae^{−E|}$'), '$k = Ae^{\\frac{−E}{|}}$');
		assert.equal(slash('$k = Ae^{-E|}$'), '$k = Ae^{\\frac{-E}{|}}$');
		assert.equal(slash('$e^{a-b|}$'), '$e^{a-\\frac{b}{|}}$', 'between terms, a sign still ends it');
		assert.equal(slash('$e^{-|}$'), null);
	});

	test('what directly follows the cursor becomes the denominator', () => {
		assert.equal(slash('$k = Ae^{-E|RT}$'), '$k = Ae^{\\frac{-E}{|RT}}$');
		assert.equal(slash('$E|RT$'), '$\\frac{E}{|RT}$');
		assert.equal(slash('$a|(b+c)$'), '$\\frac{a}{|b+c}$', 'outer round brackets go');
		assert.equal(slash('$a|(b)(c)d$'), '$\\frac{a}{|(b)(c)d}$');
		assert.equal(slash('$a|b_1c^{x+y} d$'), '$\\frac{a}{|b_1c^{x+y}} d$');
		assert.equal(slash('$a|2.5.$'), '$\\frac{a}{|2.5}.$');
		assert.equal(slash('$a|\\pi r + 1$'), '$\\frac{a}{|\\pi r} + 1$');
		assert.equal(slash('$a|\\pi + 1$'), '$\\frac{a}{|\\pi} + 1$');
		assert.equal(slash('$a|\\sqrt{x}y$'), '$\\frac{a}{|\\sqrt{x}y}$');
		assert.equal(slash('$a [b + c]RT$'), '$a \\frac{b + c}{|RT}$', 'after a selection too');
	});

	test('the denominator stays empty when nothing fitting directly follows', () => {
		for (const after of [' b', '+b', '-b', '−b', '=b', ', y', ')', '^2', '_1', '(b', '\\right)', '\\cdot b', '\\\\ b', '\\end{x}', '|', '\n$$ b']) {
			const math = `$$\na${after}`;
			const s = EditorState.create({ doc: math, selection: { anchor: 4 }, extensions: [tabStops] });
			assert.equal(show(apply(s, autoFraction)!), `$$\n\\frac{a}{|}${after}`);
		}
	});

	test('several cursors each get their own fraction', () => {
		const extensions = [tabStops, EditorState.allowMultipleSelections.of(true)];
		const two = (doc: string, a: number, b: number) =>
			apply(EditorState.create({ doc, selection: EditorSelection.create([EditorSelection.cursor(a), EditorSelection.cursor(b)]), extensions }), autoFraction)!.doc.toString();
		assert.equal(two('$ab + cd$', 2, 7), '$\\frac{a}{b} + \\frac{c}{d}$');
		assert.equal(two('$a(b)$', 2, 4), '$\\frac{a}{}(\\frac{b}{})$', 'a cursor inside what follows');
	});

	test('Tab jumps past a filled denominator', () => {
		assert.equal(show(apply(apply(state('$E|RT$'), autoFraction)!, nextStop)!), '$\\frac{E}{RT}|$');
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

describe('toggle chemical formula', () => {
	type Pos = { line: number; ch: number };
	/** An editor over `text`; `[` and `]` mark each selection, `|` each cursor. Returns the text with the selections marked again. */
	function wrap(text: string, strip = false): string {
		let doc = '';
		const ranges: [number, number][] = [];
		for (const char of text) {
			if (char === '|') ranges.push([doc.length, doc.length]);
			else if (char === '[') ranges.push([doc.length, -1]);
			else if (char === ']') ranges[ranges.length - 1]![1] = doc.length;
			else doc += char;
		}
		const toPos = (offset: number): Pos => {
			const lines = doc.slice(0, offset).split('\n');
			return { line: lines.length - 1, ch: lines[lines.length - 1]!.length };
		};
		const toOffset = ({ line, ch }: Pos) => doc.split('\n').slice(0, line).reduce((sum, l) => sum + l.length + 1, 0) + ch;
		let selections = ranges;
		const editor = {
			getValue: () => doc,
			listSelections: () => selections.map(([a, h]) => ({ anchor: toPos(a), head: toPos(h) })),
			posToOffset: toOffset,
			offsetToPos: toPos,
			transaction({ changes }: { changes: { from: Pos; to: Pos; text: string }[] }) {
				const list = changes.map((c) => ({ from: toOffset(c.from), to: toOffset(c.to), text: c.text })).sort((a, b) => b.from - a.from);
				for (const c of list) doc = doc.slice(0, c.from) + c.text + doc.slice(c.to);
			},
			setSelections(list: { anchor: Pos; head: Pos }[]) {
				selections = list.map(({ anchor, head }) => [toOffset(anchor), toOffset(head)]);
			},
		};
		toggleChemicalInEditor(editor as AnyEditor, strip);
		let out = doc;
		for (const [a, h] of [...selections].sort((x, y) => y[0] - x[0])) {
			out = a === h ? out.slice(0, a) + '|' + out.slice(a) : out.slice(0, a) + '[' + out.slice(a, h) + ']' + out.slice(h);
		}
		return out;
	}

	test('wraps the selection, keeping it selected', () => {
		assert.equal(wrap('water is [H2O].'), 'water is $\\ce{[H2O]}$.');
	});

	test('a cursor takes the word it is in, or an empty formula between words', () => {
		assert.equal(wrap('a H2|O b'), 'a $\\ce{[H2O]}$ b');
		assert.equal(wrap('a | b'), 'a $\\ce{|}$ b');
	});

	test('a cursor takes the whole formula, subscript and superscript groups included', () => {
		assert.equal(wrap('a C_{4|0}H_{56}O_2 b'), 'a $\\ce{[C_{40}H_{56}O_2]}$ b');
		assert.equal(wrap('a C_{40}H_{56}O_2| b', true), 'a $\\ce{[C40H56O2]}$ b');
		assert.equal(wrap('|SO_4^{2-}'), '$\\ce{[SO_4^{2-}]}$');
	});

	test('a cursor takes the charge too, but not a + or - joining formulas', () => {
		assert.equal(wrap('a H3|O+ b'), 'a $\\ce{[H3O+]}$ b');
		assert.equal(wrap('H3O+|.'), '$\\ce{[H3O+]}$.');
		assert.equal(wrap('Cl-|, SO4^2-'), '$\\ce{[Cl-]}$, SO4^2-');
		assert.equal(wrap('SO|4^2-'), '$\\ce{[SO4^2-]}$');
		assert.equal(wrap('A|+B'), '$\\ce{[A]}$+B');
		assert.equal(wrap('A|->B'), '$\\ce{[A]}$->B');
		assert.equal(wrap('H2|O + H+'), '$\\ce{[H2O]}$ + H+');
	});

	test('a charged formula is taken whole with the cursor before, anywhere within, or after it, like one without a charge', () => {
		for (const formula of ['H2O', 'H3O+', 'Cl-', 'SO4^2-']) {
			for (let at = 0; at <= formula.length; at++) {
				const text = `${formula.slice(0, at)}|${formula.slice(at)}`;
				assert.equal(wrap(text), `$\\ce{[${formula}]}$`, text);
				assert.equal(wrap(`a ${text} b`), `a $\\ce{[${formula}]}$ b`, `${text} between words`);
				assert.equal(wrap(`$${text}$`).replace(/[[\]|]/g, ''), `$\\ce{${formula}}$`, `${text} in math`);
				assert.equal(wrap(`$\\ce{${text}}$`), text, `${text} toggled off`);
			}
		}
	});

	test('the selection is wrapped unchanged', () => {
		assert.equal(wrap('[H_2O]'), '$\\ce{[H_2O]}$');
	});

	test('with Strip subscripts on, number subscripts become plain numbers', () => {
		assert.equal(wrap('[C_{40}H_{56}O_2]', true), '$\\ce{[C40H56O2]}$');
		assert.equal(wrap('[$SO_4^{2-}$]', true), '$\\ce{[SO4^{2-}]}$');
		assert.equal(wrap('[C_{n}H_x]', true), '$\\ce{[C_{n}H_x]}$', 'letters stay subscripts');
	});

	test('a selected $…$ or $$…$$ gets \\ce inside its marks', () => {
		assert.equal(wrap('a [$H2O$] b'), 'a $\\ce{[H2O]}$ b');
		assert.equal(wrap('[$$H2O$$]'), '$$\\ce{[H2O]}$$');
		assert.equal(wrap('[$a$ and $b$]'), '$\\ce{[$a$ and $b$]}$', 'two formulas are not one');
	});

	test('in math, only \\ce is added', () => {
		assert.equal(wrap('$[H2O]$'), '$\\ce{[H2O]}$');
		assert.equal(wrap('$x + |$'), '$x + \\ce{|}$');
		assert.equal(wrap('$$\n[H2O]\n$$'), '$$\n\\ce{[H2O]}\n$$');
	});

	test('in or on a \\ce, it goes; with its $…$ if that held nothing else', () => {
		assert.equal(wrap('a $\\ce{H2|O}$ b'), 'a H2|O b');
		assert.equal(wrap('a $\\ce{[H2O]}$ b'), 'a [H2O] b');
		assert.equal(wrap('a [$\\ce{H2O}$] b'), 'a [H2O] b');
		assert.equal(wrap('$x + \\ce{H2|O}$'), '$x + H2|O$');
		assert.equal(wrap('$$\n\\ce{H2|O}\n$$'), '$$\nH2|O\n$$');
	});

	test('a cursor just outside other math adds \\ce inside its marks', () => {
		assert.equal(wrap('($C_{40}H_{56}O_2$|)', true), '($\\ce{[C40H56O2]}$)');
		assert.equal(wrap('|$$H2O$$'), '$$\\ce{[H2O]}$$');
	});

	test('a cursor anywhere in $\\ce{…}$ removes it', () => {
		for (const text of ['($|\\ce{H2O}$)', '($\\c|e{H2O}$)', '($\\ce{|H2O}$)', '($\\ce{H2O|}$)', '($\\ce{H2O}|$)']) {
			assert.equal(wrap(text).replace('|', ''), '(H2O)', text);
		}
		assert.equal(wrap('$x \\ce{[H2O]}$'), '$x [H2O]$', 'the selected \\ce{…}');
	});

	test('a cursor just outside a formula removes it', () => {
		assert.equal(wrap('a $\\ce{C6O5H16}$| b'), 'a C6O5H16| b');
		assert.equal(wrap('a |$$\\ce{H2O}$$ b'), 'a |H2O b');
		assert.equal(wrap('$x$\\ce{y}$|'), '$x$\\ce{y}$$\\ce{|}$', 'not a formula: its $ closes $x$');
	});

	test('toggling twice gives the text back', () => {
		assert.equal(wrap(wrap('a [H2O] b')), 'a [H2O] b');
		assert.equal(wrap(wrap('$x + [H2O]$')), '$x + [H2O]$');
	});

	test('every selection, across lines', () => {
		assert.equal(wrap('[A] and [B]\n[C]'), '$\\ce{[A]}$ and $\\ce{[B]}$\n$\\ce{[C]}$');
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

	test('Toggle chemical formula works only while its switch is on; Strip subscripts shows under it', async () => {
		const p = fakePlugin({ enabled: true, modules: { latex: { enabled: true, settings: {} } } }, fakeApp());
		const mod = p.modules.all.find((m: { id: string }) => m.id === 'latex');
		const command = mod.defineCommands()[0];
		const draw = (name: string) => {
			Setting.drawn.length = 0;
			const shown: { name?: string }[] = [];
			for (const group of mod.settingDefinitions())
				for (const item of group.items) if (item.visible?.() ?? true) shown.push(item);
			drawDefinitions(mod.settingDefinitions());
			return { toggle: Setting.drawn.find((s) => s.name === name)?.toggles[0], shown: shown.map((item) => item.name) };
		};
		assert.equal(command.editorCheckCallback(true, {}), false);
		assert.ok(!draw('Toggle chemical formula').shown.includes('Strip subscripts in chemical formulas'));
		await draw('Toggle chemical formula').toggle?.changed?.(true);
		assert.equal(command.editorCheckCallback(true, {}), true);
		assert.ok(draw('Toggle chemical formula').shown.includes('Strip subscripts in chemical formulas'));
	});
});
