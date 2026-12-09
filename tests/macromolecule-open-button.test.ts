import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { FakeElement, Menu } from 'obsidian';
import { embedLinkAt, OpenInTabButton } from '../src/modules/macromolecule-viewer/open-button';

const file = { path: 'proteins/sh2.pdb' };
function fakeApp() {
	const opened: [string, unknown, unknown][] = [];
	const menus: { menu: Menu; linktext: string; sourcePath: string }[] = [];
	const app = {
		workspace: {
			getLeaf: (where: unknown) => ({ openFile: async (f: { path: string }, state: unknown) => void opened.push([f.path, where, state]) }),
			handleLinkContextMenu: (menu: Menu, linktext: string, sourcePath: string) => (menus.push({ menu, linktext, sourcePath }), true),
		},
	};
	return { app, opened, menus };
}
const classesOf = (el: FakeElement | undefined) => [...(el?.classes ?? [])].join(' ');

describe('the open-in-tab button', () => {
	test('in a bar of its own that survives a redraw', () => {
		const { app, opened } = fakeApp();
		const viewerEl = new FakeElement('master-plugin-molecule');
		const button = new OpenInTabButton(app as never, viewerEl as never, file as never, 'notes/a.md', () => 'sphere');
		assert.deepEqual(viewerEl.children.map(classesOf), ['embed-actions']);
		let bubbled = true;
		(button.el as unknown as FakeElement).click({ stopPropagation: () => (bubbled = false) });
		assert.deepEqual(opened, [['proteins/sh2.pdb', 'tab', { state: { style: 'sphere' } }]], 'the tab opens in the embed\'s style');
		assert.equal(bubbled, false);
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
		new OpenInTabButton(app as never, viewerEl as never, file as never, 'notes/a.md', () => 'sphere');
		const moreEl = viewerEl.children[0].children[0];
		moreEl.click({ stopPropagation() {} });
		assert.equal(menus.length, 1);
		assert.equal(menus[0].linktext, 'proteins/sh2.pdb');
		assert.equal(menus[0].sourcePath, 'notes/a.md');
		assert.equal(menus[0].menu.parentEl, moreEl);
		assert.notEqual(menus[0].menu.shownAt, null);
	});

	test('in Live Preview also Edit this block, between the two', () => {
		const { app } = fakeApp();
		const embedEl = new FakeElement('cm-content').createDiv('internal-embed');
		const viewerEl = embedEl.createDiv('master-plugin-molecule');
		const button = new OpenInTabButton(app as never, viewerEl as never, file as never, 'notes/a.md', () => 'sphere');
		const tooltips = viewerEl.children[0].children.map((el) => (el as unknown as { tooltip: string }).tooltip);
		assert.deepEqual(tooltips, ['More options', 'Edit this block', 'Open in new tab']);
		button.remove();
		assert.deepEqual(viewerEl.children, []);
	});
});

describe('Edit this block finds the embed link', () => {
	const line = { from: 100, text: 'see ![[a.pdb]] and ![[b.pdb]]' };
	test('from its start, where the embed sits while the link is hidden', () => {
		assert.deepEqual(embedLinkAt(line, 104), { from: 104, to: 114 });
	});
	test('from its end, where the embed sits while the link is shown', () => {
		assert.deepEqual(embedLinkAt(line, 129), { from: 119, to: 129 });
	});
	test('nothing elsewhere', () => {
		assert.equal(embedLinkAt(line, 110), null);
	});
});
