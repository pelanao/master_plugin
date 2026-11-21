import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { Component, FakeElement } from 'obsidian';
import { addNoteLayout, addPdfToolbar, parseImageSize } from '../src/modules/macromolecule-viewer/looks';

const classesOf = (el: FakeElement) => el.children.map((c) => [...c.classes].join(' '));

describe('viewer looks', () => {
	test("the PDF toolbar's buttons zoom and reset", () => {
		const calls: string[] = [];
		const el = new FakeElement();
		addPdfToolbar(el as never, { zoom: (f) => calls.push(f > 1 ? 'in' : 'out'), resetView: () => calls.push('reset') });
		const barEl = el.children[0]!.children[0]!;
		assert.deepEqual(classesOf(barEl), ['clickable-icon', 'pdf-toolbar-divider', 'clickable-icon', 'pdf-toolbar-spacer', 'clickable-icon']);
		let stopped = 0;
		for (const b of barEl.children.filter((c) => c.hasClass('clickable-icon'))) b.click({ stopPropagation: () => stopped++ });
		assert.deepEqual(calls, ['out', 'in', 'reset']);
		assert.equal(stopped, 3, "a click doesn't reach the note");
	});

	test('an embed size reads like an image size', () => {
		assert.deepEqual(parseImageSize('300'), { width: 300 });
		assert.deepEqual(parseImageSize('300x200'), { width: 300, height: 200 });
		for (const alt of [null, '', 'sh2.pdb', '300px', 'x200']) assert.equal(parseImageSize(alt), undefined);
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
