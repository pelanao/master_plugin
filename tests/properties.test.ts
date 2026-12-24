import { FakeObserver } from './support/observer';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MarkdownView } from 'obsidian';
import { PropertiesButton, PropertiesToggle } from '../src/modules/properties/button';
import { KeptCheckbox } from '../src/modules/properties/kept-checkbox';
import { rememberFlag, wasFlagged } from '../src/modules/properties/flagged';
import { PropertiesUndo } from '../src/modules/properties/undo';
import { afterShowCommands, redirectAddAlias } from '../src/modules/properties/add-alias';

// The fakes only have the members the code uses.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

function fakeElement() {
	const classes = new Set<string>();
	return {
		removed: false,
		classList: { contains: (cls: string) => classes.has(cls) },
		toggleClass: (cls: string, on: boolean) => void (on ? classes.add(cls) : classes.delete(cls)),
		removeClass: (cls: string) => void classes.delete(cls),
		remove() {
			this.removed = true;
		},
	};
}

function fakeView() {
	const container = fakeElement();
	const button = fakeElement();
	let onClick = () => {};
	const view: Any = {
		file: { path: 'a.md' },
		containerEl: container,
		addAction: (_icon: string, _title: string, callback: () => void) => ((onClick = callback), button),
	};
	const shown = () => container.classList.contains('master-plugin-show-properties');
	return { view, button, shown, click: () => onClick() };
}

test('properties start hidden for each note and the button shows them', () => {
	const { view, shown, click } = fakeView();
	const toggle = new PropertiesToggle(view, () => {});

	toggle.sync();
	assert.equal(shown(), false);
	click();
	assert.equal(shown(), true);
	toggle.hide(); // the hide command
	assert.equal(shown(), false);
	toggle.hide();
	assert.equal(shown(), false, 'hide never shows');
	click();
	toggle.sync(); // same note: leave it shown
	assert.equal(shown(), true);
	view.file = { path: 'b.md' };
	toggle.sync();
	assert.equal(shown(), false);
});

test('showing the properties with the button reports the note; hiding them, or showing them otherwise, does not', () => {
	const { view, click } = fakeView();
	const opened: string[] = [];
	const toggle = new PropertiesToggle(view, (file) => opened.push(file.path));
	toggle.sync();
	toggle.show();
	click();
	assert.deepEqual(opened, []);
	click();
	assert.deepEqual(opened, ['a.md']);
});

test('remove takes the button away and hides the properties again', () => {
	const { view, button, shown, click } = fakeView();
	const toggle = new PropertiesToggle(view, () => {});
	toggle.sync();
	click();
	toggle.remove();
	assert.equal(shown(), false);
	assert.equal(button.removed, true);
});

test('Add alias goes to the note while it can, and is restored on undo', () => {
	const calls: string[] = [];
	const command: Any = { checkCallback: () => (calls.push('sidebar'), true) };
	const app: Any = { commands: { commands: { 'markdown:add-alias': command } } };
	let inNote = true;
	const undo = redirectAddAlias(app, () => inNote && (calls.push('note'), true));

	command.checkCallback(false);
	inNote = false;
	command.checkCallback(false);
	undo();
	inNote = true;
	command.checkCallback(false);
	assert.deepEqual(calls, ['note', 'sidebar', 'sidebar']);
});

test("Obsidian's commands that show properties are followed up once they ran, until undone", () => {
	const calls: string[] = [];
	const alias: Any = { checkCallback: (checking: boolean) => (checking || calls.push('alias'), true) };
	const add: Any = { checkCallback: () => false };
	const show: Any = { callback: () => calls.push('sidebar') };
	const app: Any = { commands: { commands: { 'markdown:add-alias': alias, 'markdown:add-metadata-property': add, 'properties:open-local': show } } };
	const undo = afterShowCommands(app, () => calls.push('then'));
	assert.equal(alias.checkCallback(true), true);
	assert.deepEqual(calls, [], 'only asking whether it can run');
	alias.checkCallback(false);
	assert.equal(add.checkCallback(false), false);
	show.callback();
	assert.deepEqual(calls, ['alias', 'then', 'sidebar', 'then']);
	undo();
	alias.checkCallback(false);
	show.callback();
	assert.deepEqual(calls.slice(4), ['alias', 'sidebar']);
	assert.equal(show.checkCallback, undefined);
	afterShowCommands({ commands: { commands: {} } } as Any, () => {})(); // Properties core plugin off
});

test('properties shown before a reload are shown again after it', () => {
	const stored: Record<string, unknown> = {};
	const views = ['a.md', 'b.md'].map((path) => {
		const fake = fakeView();
		fake.view.file = { path };
		return { ...fake, view: Object.assign(Object.create(MarkdownView.prototype), fake.view) };
	});
	const app: Any = {
		commands: { commands: {} },
		loadLocalStorage: (key: string) => stored[key] ?? null,
		saveLocalStorage: (key: string, value: unknown) => (stored[key] = value),
		workspace: { on: () => ({}), onLayoutReady: (cb: () => void) => cb(), getLeavesOfType: () => views.map(({ view }) => ({ view })) },
	};
	const load = () => {
		const button = new PropertiesButton(app, () => {});
		button.load();
		return button;
	};
	const first = load();
	views[0]!.click();
	first.unload();
	assert.equal(views[0]!.shown(), false, 'unloading hides them');
	const second = load();
	assert.deepEqual(views.map((v) => v.shown()), [true, false]);
	second.unload();
	load();
	assert.deepEqual(views.map((v) => v.shown()), [true, false], 'kept over several reloads');
});

test('the created row gets a kept checkbox that keeps the date, and goes on unload', () => {
	const checkboxes: Any[] = [];
	/** A created row as Obsidian draws it; `redraw` replaces it, as Obsidian does on each change. */
	let row: Any;
	const redraw = () => {
		let box: Any = null;
		row = {
			querySelector: () => box,
			createEl: () => {
				box = { checked: false, listeners: [] as ((e: unknown) => void)[], removed: false };
				box.addEventListener = (_: string, l: (e: unknown) => void) => box.listeners.push(l);
				box.remove = () => (box.removed = true);
				box.click = () => ((box.checked = !box.checked), box.listeners.forEach((l: (e: unknown) => void) => l({ currentTarget: box })));
				checkboxes.push(box);
				return box;
			},
		};
	};
	redraw();
	const view = Object.assign(Object.create(MarkdownView.prototype), {
		file: { path: 'a.md', stat: { ctime: new Date(2026, 0, 2).getTime() } },
		containerEl: { querySelectorAll: (sel: string) => (sel.includes('created') ? [row] : checkboxes.filter((b) => !b.removed)) },
	});
	let created = '[[2026-01-06]]';
	let changed = () => {};
	const stored: Record<string, unknown> = {};
	const app: Any = {
		loadLocalStorage: (key: string) => stored[key] ?? null,
		saveLocalStorage: (key: string, value: unknown) => (stored[key] = JSON.parse(JSON.stringify(value))),
		metadataCache: { getFileCache: () => ({ frontmatter: { created } }), on: (_: string, cb: () => void) => ((changed = cb), {}) },
		workspace: { containerEl: {}, onLayoutReady: (cb: () => void) => cb(), getLeavesOfType: () => [{ view }] },
	};
	const kept = new KeptCheckbox(app);
	kept.load();
	assert.equal(checkboxes.length, 1);
	assert.equal(checkboxes[0].checked, false);
	checkboxes[0].click();
	assert.equal(wasFlagged(app, 'a.md', '[[2026-01-06]]'), true, 'ticking keeps the date');
	redraw();
	FakeObserver.fire();
	assert.equal(checkboxes.length, 2, 'added again to the redrawn row');
	assert.equal(checkboxes[1].checked, true);
	checkboxes[1].click();
	assert.equal(wasFlagged(app, 'a.md', '[[2026-01-06]]'), false, 'unticking forgets it');
	rememberFlag(app, 'a.md', '[[2026-01-05]]'); // Use, before Obsidian has read the date it wrote
	assert.equal(checkboxes[1].checked, false);
	created = '[[2026-01-05]]';
	changed();
	assert.equal(checkboxes[1].checked, true, 'ticked once it has');
	created = '[[2026-01-04]]';
	changed();
	assert.equal(checkboxes[1].checked, false, 'another date');
	created = '[[2026-01-02]]';
	changed();
	assert.equal(checkboxes[1].checked, true, "the file's date, without keeping it");
	checkboxes[1].click();
	assert.equal(checkboxes[1].checked, true, 'and it stays ticked');
	kept.unload();
	assert.equal(checkboxes.every((b) => b.removed), true, 'removed on unload');
	assert.equal(FakeObserver.live.size, 0, 'stops watching');
});

test("undo and redo in the properties run the note's, except over unsaved typing, elsewhere and in reading view", () => {
	const listeners: Record<string, (evt: Any) => void> = {};
	const doc: Any = { addEventListener: (type: string, listener: (evt: Any) => void) => (listeners[type] = listener) };
	(globalThis as Any).document = doc;
	const box: Any = { textContent: 'a', matches: () => true };
	const calls: string[] = [];
	let mode = 'source';
	const view = Object.assign(Object.create(MarkdownView.prototype), {
		getMode: () => mode,
		containerEl: { doc },
		metadataEditor: { containerEl: { contains: (el: unknown) => el === box, focus: () => calls.push('leave box') } },
		editor: { undo: () => calls.push('undo'), redo: () => calls.push('redo'), getValue: () => '', cm: { scrollSnapshot: () => null, dispatch() {} } },
	});
	const app: Any = { workspace: { on: () => ({}), getLeavesOfType: () => [{ view }], getActiveViewOfType: () => view } };
	const undo = new PropertiesUndo(app);
	undo.load();
	const press = (keys: object, target: unknown = box) => {
		calls.length = 0;
		let prevented = false;
		listeners.keydown!({ key: 'z', metaKey: true, target, preventDefault: () => (prevented = true), ...keys });
		assert.equal(prevented, calls.length > 0, 'the key is left alone unless used');
		return [...calls];
	};
	listeners.focusin!({ target: box });
	assert.deepEqual(press({}), ['leave box', 'undo']);
	assert.deepEqual(press({ key: 'Z', shiftKey: true }), ['leave box', 'redo']);
	assert.deepEqual(press({ metaKey: false }), []);
	assert.deepEqual(press({ altKey: true }), []);
	assert.deepEqual(press({ key: 'y' }), [], 'not on macOS');
	assert.deepEqual(press({ defaultPrevented: true }), []);
	assert.deepEqual(press({}, {}), [], 'outside the properties');
	box.textContent = 'ab';
	assert.deepEqual(press({}), [], 'typing not saved yet');
	box.textContent = 'a';
	mode = 'preview';
	assert.deepEqual(press({}), []);
	undo.unload();
	delete (globalThis as Any).document;
});
