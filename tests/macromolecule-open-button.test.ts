import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { FakeElement, Menu } from 'obsidian';
import { OpenInTabButton } from '../src/modules/macromolecule-viewer/open-button';

const file = { path: 'proteins/sh2.pdb' };
function fakeApp() {
	const opened: [string, unknown][] = [];
	const menus: { menu: Menu; linktext: string; sourcePath: string }[] = [];
	const app = {
		workspace: {
			getLeaf: (where: unknown) => ({ openFile: async (f: { path: string }) => void opened.push([f.path, where]) }),
			handleLinkContextMenu: (menu: Menu, linktext: string, sourcePath: string) => (menus.push({ menu, linktext, sourcePath }), true),
		},
	};
	return { app, opened, menus };
}
const classesOf = (el: FakeElement | undefined) => [...(el?.classes ?? [])].join(' ');

describe('the open-in-tab button', () => {
	test("in a Live Preview block, left of Obsidian's edit button, and removed with the viewer", () => {
		const { app, opened } = fakeApp();
		const widget = new FakeElement('cm-embed-block');
		const viewerEl = widget.createDiv('master-plugin-molecule');
		const bar = widget.createDiv('embed-actions');
		bar.createDiv('embed-action edit-block-button');
		const button = new OpenInTabButton(app as never, viewerEl as never, file as never, 'notes/a.md');
		assert.deepEqual(bar.children.map(classesOf), [
			'embed-action',
			'embed-action master-plugin-molecule-open',
			'embed-action edit-block-button',
		]);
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
		const button = new OpenInTabButton(app as never, viewerEl as never, file as never, 'notes/a.md');
		assert.deepEqual(viewerEl.children.map(classesOf), ['embed-actions']);
		const tooltips = viewerEl.children[0].children.map((el) => (el as unknown as { tooltip: string }).tooltip);
		assert.deepEqual(tooltips, ['More options', 'Open in new tab'], 'no edit button outside Live Preview');
		viewerEl.empty();
		viewerEl.createDiv('master-plugin-molecule-viewer');
		button.reattach(viewerEl as never);
		assert.deepEqual(viewerEl.children.map(classesOf), ['embed-actions', 'master-plugin-molecule-viewer']);
		button.remove();
		assert.deepEqual(viewerEl.children.map(classesOf), ['master-plugin-molecule-viewer']);
	});

	test("More options shows Obsidian's menu for the file, as on an embedded PDF", () => {
		const { app, menus } = fakeApp();
		const viewerEl = new FakeElement('master-plugin-molecule');
		new OpenInTabButton(app as never, viewerEl as never, file as never, 'notes/a.md');
		const moreEl = viewerEl.children[0].children[0];
		moreEl.click({ stopPropagation() {} });
		assert.equal(menus.length, 1);
		assert.equal(menus[0].linktext, 'proteins/sh2.pdb');
		assert.equal(menus[0].sourcePath, 'notes/a.md');
		assert.equal(menus[0].menu.parentEl, moreEl);
		assert.notEqual(menus[0].menu.shownAt, null);
	});

	test('an embed in Live Preview also gets Edit this block, between the two', () => {
		const { app } = fakeApp();
		const embedEl = new FakeElement('cm-content').createDiv('internal-embed');
		const viewerEl = embedEl.createDiv('master-plugin-molecule');
		const button = new OpenInTabButton(app as never, viewerEl as never, file as never, 'notes/a.md');
		const tooltips = viewerEl.children[0].children.map((el) => (el as unknown as { tooltip: string }).tooltip);
		assert.deepEqual(tooltips, ['More options', 'Edit this block', 'Open in new tab']);
		button.remove();
		assert.deepEqual(viewerEl.children, []);
	});
});
