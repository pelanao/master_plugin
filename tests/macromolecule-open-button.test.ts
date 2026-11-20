import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { FakeElement } from 'obsidian';
import { OpenInTabButton } from '../src/modules/macromolecule-viewer/open-button';

const file = { path: 'proteins/sh2.pdb' };
function fakeApp() {
	const opened: [string, unknown][] = [];
	const app = { workspace: { getLeaf: (where: unknown) => ({ openFile: async (f: { path: string }) => void opened.push([f.path, where]) }) } };
	return { app, opened };
}
const classesOf = (el: FakeElement | undefined) => [...(el?.classes ?? [])].join(' ');

describe('the open-in-tab button', () => {
	test("in a Live Preview block, left of Obsidian's edit button, and removed with the viewer", () => {
		const { app, opened } = fakeApp();
		const widget = new FakeElement('cm-embed-block');
		const viewerEl = widget.createDiv('master-plugin-molecule');
		const bar = widget.createDiv('embed-actions');
		bar.createDiv('embed-action edit-block-button');
		const button = new OpenInTabButton(app as never, viewerEl as never, file as never);
		assert.deepEqual(bar.children.map(classesOf), ['embed-action master-plugin-molecule-open', 'embed-action edit-block-button']);
		assert.equal((button.el as unknown as { tooltip: string }).tooltip, 'Open in new tab');
		assert.equal(viewerEl.children.length, 0, 'no bar of its own');
		let bubbled = true;
		(button.el as unknown as FakeElement).click({ stopPropagation: () => (bubbled = false) });
		assert.deepEqual(opened, [['proteins/sh2.pdb', 'tab']]);
		assert.equal(bubbled, false);
		button.remove();
		assert.deepEqual(bar.children.map(classesOf), ['embed-action edit-block-button'], "Obsidian's button stays");
	});

	test('elsewhere, in a bar of its own that survives a redraw', () => {
		const { app } = fakeApp();
		const viewerEl = new FakeElement('master-plugin-molecule');
		const button = new OpenInTabButton(app as never, viewerEl as never, file as never);
		assert.deepEqual(viewerEl.children.map(classesOf), ['embed-actions']);
		viewerEl.empty();
		viewerEl.createDiv('master-plugin-molecule-viewer');
		button.reattach(viewerEl as never);
		assert.deepEqual(viewerEl.children.map(classesOf), ['embed-actions', 'master-plugin-molecule-viewer']);
		button.remove();
		assert.deepEqual(viewerEl.children.map(classesOf), ['master-plugin-molecule-viewer']);
	});
});
