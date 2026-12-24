import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { Component, FakeElement, Menu } from 'obsidian';
import { StructureDrawing } from '../src/modules/macromolecule-viewer/drawing';
import { addPdfToolbar } from '../src/modules/macromolecule-viewer/looks';
import { addNoteLayout } from '../src/modules/note-layout';

const classesOf = (el: FakeElement) => el.children.map((c) => [...c.classes].join(' '));

describe('viewer looks', () => {
	const noZoom = { zoom() {}, resetView() {}, style: 'cartoon' as const, setStyle() {}, canDraw: () => true };

	test("the PDF toolbar's buttons zoom and reset", () => {
		const calls: string[] = [];
		const el = new FakeElement();
		addPdfToolbar(el as never, { ...noZoom, zoom: (f) => calls.push(f > 1 ? 'in' : 'out'), resetView: () => calls.push('reset') }, false);
		const barEl = el.children[0]!.children[0]!.children[0]!;
		assert.deepEqual(classesOf(barEl), ['clickable-icon', 'pdf-toolbar-divider', 'clickable-icon', 'pdf-toolbar-spacer', 'clickable-icon', 'pdf-toolbar-divider', 'clickable-icon']);
		let stopped = 0;
		for (const b of barEl.children.filter((c) => c.hasClass('clickable-icon')).slice(0, 3)) b.click({ stopPropagation: () => stopped++ });
		assert.deepEqual(calls, ['out', 'in', 'reset']);
		assert.equal(stopped, 3, "a click doesn't reach the note");
	});

	test('the style button opens a menu of the styles, the current one checked, that restyles this viewer', () => {
		const styles: string[] = [];
		const el = new FakeElement();
		addPdfToolbar(el as never, { ...noZoom, style: 'stick', setStyle: (style) => styles.push(style), canDraw: (style) => style !== 'cartoon' }, false);
		const styleEl = el.children[0]!.children[0]!.children[0]!.children.at(-1)!;
		assert.equal(styleEl.tooltip, 'Style');
		styleEl.click({ stopPropagation() {} });
		const menu = (Menu as unknown as { last: { items: { title?: string; checked?: boolean; disabled?: boolean; onClick?: () => void }[]; parentEl: unknown } }).last;
		assert.deepEqual(menu.items.map((i) => i.title), ['Cartoon', 'Sticks', 'Spheres', 'Lines']);
		assert.deepEqual(menu.items.map((i) => i.checked), [false, true, false, false]);
		assert.deepEqual(menu.items.map((i) => i.disabled), [true, false, false, false], 'no chain: Cartoon greyed out');
		assert.equal(menu.parentEl, styleEl);
		menu.items[2]!.onClick?.();
		assert.deepEqual(styles, ['sphere']);
	});

	test('in a note it has no chevron', () => {
		const el = new FakeElement();
		addPdfToolbar(el as never, noZoom, false);
		assert.deepEqual(classesOf(el.children[0]!), ['pdf-toolbar']);
		assert.deepEqual(classesOf(el.children[0]!.children[0]!), ['pdf-toolbar-left', 'master-plugin-toolbar-title']);
	});

	test('in a tab the chevron collapses the bar to a chevron in the same place, which brings it back', () => {
		const el = new FakeElement();
		const { toolbarEl } = addPdfToolbar(el as never, noZoom, true);
		assert.ok((toolbarEl as unknown as FakeElement).hasClass('mod-collapsible'), 'lies over the viewer');
		const [barEl, cornerEl] = el.children[0]!.children;
		assert.equal([...cornerEl!.classes].join(' '), 'graph-controls is-close');
		assert.ok(cornerEl!.hidden && !barEl!.hidden, 'starts open');
		const collapseEl = barEl!.children[2]!.children[0]!;
		assert.equal(collapseEl.tooltip, 'Collapse toolbar');
		collapseEl.click({ stopPropagation() {} });
		assert.ok(barEl!.hidden && !cornerEl!.hidden);
		assert.equal(cornerEl!.children[0]!.tooltip, 'Expand toolbar');
		cornerEl!.children[0]!.click({ stopPropagation() {} });
		assert.ok(!barEl!.hidden && cornerEl!.hidden);
	});

	test("the note layout, as in Live Preview, has the title, the body and the backlinks footer, without Backlinks' list while it's off", async () => {
		const el = new FakeElement();
		el.isPageRoot = true;
		const app = { vault: {}, workspace: { getLeavesOfType: () => [] } };
		const layout = new Component();
		const { titleEl, bodyEl } = addNoteLayout(app as never, layout, el as never, { basename: 'sh2' } as never);
		const sizerEl = el.children[0]!.children[0]!.children[0]!.children[0]!;
		assert.ok(sizerEl.hasClass('cm-sizer'));
		assert.deepEqual(classesOf(sizerEl), ['inline-title', 'cm-contentContainer', 'embedded-backlinks']);
		assert.equal((titleEl as unknown as FakeElement).text, 'sh2');
		assert.equal(bodyEl as unknown, sizerEl.children[1]!.children[0]);
		await Promise.resolve();
		assert.deepEqual(sizerEl.children[2]!.children, [], "no list while Backlinks is off");
	});
});

test('styles that draw nothing for the structure are greyed out, as the renderer finds', () => {
	const drawing = new StructureDrawing({} as never, {} as never, () => ({}) as never);
	(drawing as unknown as { renderer: object }).renderer = { draws: (style: string) => style === 'sphere' };
	assert.deepEqual((['cartoon', 'stick', 'sphere', 'line'] as const).map((style) => drawing.canDraw(style)), [false, false, true, false], 'alpha carbons only (1QO1)');
});

test('a style that draws nothing shows the first one that does, and that one is checked', () => {
	const drawing = new StructureDrawing({} as never, {} as never, () => ({}) as never);
	const set: string[] = [];
	(drawing as unknown as { renderer: object }).renderer = { draws: (style: string) => style !== 'cartoon', setStyle: (style: string) => set.push(style) };
	drawing.setStyle('cartoon');
	assert.equal(drawing.style, 'stick', 'a small molecule (Lutein.sdf)');
	drawing.setStyle('line');
	assert.deepEqual(set, ['stick', 'line']);
});
