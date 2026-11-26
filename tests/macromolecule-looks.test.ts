import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { Component, FakeElement } from 'obsidian';
import { addNoteLayout, addPdfToolbar } from '../src/modules/macromolecule-viewer/looks';

const classesOf = (el: FakeElement) => el.children.map((c) => [...c.classes].join(' '));

describe('viewer looks', () => {
	const noZoom = { zoom() {}, resetView() {} };

	test("the PDF toolbar's buttons zoom and reset", () => {
		const calls: string[] = [];
		const el = new FakeElement();
		addPdfToolbar(el as never, { zoom: (f) => calls.push(f > 1 ? 'in' : 'out'), resetView: () => calls.push('reset') }, false);
		const barEl = el.children[0]!.children[0]!.children[0]!;
		assert.deepEqual(classesOf(barEl), ['clickable-icon', 'pdf-toolbar-divider', 'clickable-icon', 'pdf-toolbar-spacer', 'clickable-icon']);
		let stopped = 0;
		for (const b of barEl.children.filter((c) => c.hasClass('clickable-icon'))) b.click({ stopPropagation: () => stopped++ });
		assert.deepEqual(calls, ['out', 'in', 'reset']);
		assert.equal(stopped, 3, "a click doesn't reach the note");
	});

	test('in a note it has no chevron', () => {
		const el = new FakeElement();
		addPdfToolbar(el as never, noZoom, false);
		assert.deepEqual(classesOf(el.children[0]!), ['pdf-toolbar']);
		assert.deepEqual(classesOf(el.children[0]!.children[0]!), ['pdf-toolbar-left']);
	});

	test('in a tab the chevron collapses the bar to a chevron in the same place, which brings it back', () => {
		const el = new FakeElement();
		const toolbarEl = addPdfToolbar(el as never, noZoom, true);
		assert.ok((toolbarEl as unknown as FakeElement).hasClass('mod-collapsible'), 'lies over the viewer');
		const [barEl, cornerEl] = el.children[0]!.children;
		assert.equal([...cornerEl!.classes].join(' '), 'graph-controls is-close');
		assert.ok(cornerEl!.hidden && !barEl!.hidden, 'starts open');
		const collapseEl = barEl!.children[1]!.children[0]!;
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
