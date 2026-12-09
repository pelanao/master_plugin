import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PropertiesToggle } from '../src/modules/properties/button';
import { redirectAddAlias } from '../src/modules/properties/add-alias';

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
	const toggle = new PropertiesToggle(view);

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

test('remove takes the button away and hides the properties again', () => {
	const { view, button, shown, click } = fakeView();
	const toggle = new PropertiesToggle(view);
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
