import './support/observer';
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ChangeSpec, EditorState, Text, TransactionSpec } from '@codemirror/state';
import { stringify } from 'yaml';
import { FakeElement, Hotkey, Notice, Scope, Setting, TFile } from 'obsidian';
import { bracesEnter, bracketsEnter, codeBlockTab, inCodeBlock } from '../src/modules/code-blocks/code-block-keys';
import { BLOCK_COMMENTS, CodeComments, LINE_COMMENTS, toggleCodeComment } from '../src/modules/code-blocks/code-comments';
import { forgetChangedFlag, wasFlagged } from '../src/modules/properties/flagged';
import { CreatedDate, createdFix, dateLink, fillActiveNote, isOwnEdit, isWrongCreated, ModifiedDate } from '../src/modules/properties/dater';
import { deleteSelections, inTable, newItemAtSameLevel } from '../src/modules/commands/enter-selection';
import { cellLineStart, continueCellList, groupLines, listDecorations, listLines, renumberCellLists, toggleCellList, toggleRowList } from '../src/modules/commands/table-bullets';
import { stopSidebarMomentum } from '../src/ui/open-settings';
import { MAX_PAGES, onlyInSettings, SettingsHistory, SettingsNav } from '../src/modules/commands/settings-nav';
import { CloseToOpener } from '../src/modules/commands/close-to-opener';
import { moveTab, ReopenInPlace } from '../src/modules/commands/tabs';
import { deleteGroup } from '../src/modules/commands/word-delete';
import { drawDefinitions } from './support/draw-definitions';
import { fakeApp, fakePlugin } from './support/fakes';

const DAY = new Date(2026, 0, 5, 23, 30).getTime();

function note(path = 'a.md', ctime = DAY, mtime = DAY): TFile {
	const file = new TFile(path);
	file.stat = { ctime, mtime, size: 0 };
	return file;
}

/** App parts the dater uses. Properties live in `frontmatter`, keyed by path; `writes` counts property writes. */
function fakeVault(activeFile: TFile | null = null) {
	const frontmatter: Record<string, Record<string, unknown>> = {};
	const handlers: ((file: unknown) => void)[] = [];
	const vault = {
		frontmatter,
		handlers,
		writes: 0,
		stored: {} as Record<string, unknown>,
		loadLocalStorage: (key: string) => vault.stored[key] ?? null,
		saveLocalStorage: (key: string, value: unknown) => (vault.stored[key] = JSON.parse(JSON.stringify(value))),
		create: (file: unknown) => handlers.forEach((h) => h(file)),
		workspace: { layoutReady: false, getActiveFile: () => activeFile, on: () => ({}), containerEl: {}, onLayoutReady() {}, getLeavesOfType: () => [] },
		metadataCache: { getFileCache: (file: TFile) => ({ frontmatter: frontmatter[file.path] }), on: () => ({}) },
		vault: {
			read: (file: TFile) => Promise.resolve(`---\n${stringify(frontmatter[file.path] ?? {})}---\n`),
			// Only `create` handlers are kept: the ones the tests run and count.
			on: (name: string, h: (file: unknown) => void) => {
				if (name === 'create') handlers.push(h);
				return { off: () => handlers.includes(h) && handlers.splice(handlers.indexOf(h), 1) };
			},
		},
		fileManager: {
			async processFrontMatter(file: TFile, fn: (fm: Record<string, unknown>) => void) {
				vault.writes++;
				fn((frontmatter[file.path] ??= {}));
			},
		},
	};
	return vault;
}
// The fakes only have the members the code under test uses.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyApp = any;

describe('dater', () => {
	test('dates are [[yyyy-mm-dd]] in local time', () => {
		assert.equal(dateLink(DAY), '[[2026-01-05]]');
	});

	test('created: new notes only, not files reported while the vault loads', async () => {
		const app = fakeVault();
		const created = new CreatedDate(app as AnyApp);
		created.load();
		app.create(note('old.md'));
		app.workspace.layoutReady = true;
		app.create(note('new.md'));
		app.create(note('image.png'));
		await Promise.resolve();
		assert.deepEqual(app.frontmatter, { 'new.md': { created: '[[2026-01-05]]' } });
		created.unload();
		app.create(note('later.md'));
		assert.equal(app.frontmatter['later.md'], undefined, 'stops when switched off');
	});

	test('created: flags dates that are clearly wrong', () => {
		const today = '[[2026-01-05]]';
		assert.equal(isWrongCreated(undefined, undefined, today), false, 'no created');
		assert.equal(isWrongCreated('[[2026-01-01]]', '[[2026-01-03]]', today), false);
		assert.equal(isWrongCreated('[[2026-01-04]]', 'not a date', today), false, 'unusable modified is ignored');
		assert.equal(isWrongCreated('2026-01-01', undefined, today), true);
		assert.equal(isWrongCreated('[[2026-02-30]]', undefined, today), true);
		assert.equal(isWrongCreated(20260101, undefined, today), true);
		assert.equal(isWrongCreated('[[2026-01-06]]', undefined, today), true);
		assert.equal(isWrongCreated('[[2026-01-04]]', '[[2026-01-03]]', today), true);
	});

	test('created: another day than the file is flagged until you keep it', () => {
		const app = fakeVault();
		const created = new CreatedDate(app as AnyApp);
		const file = note('a.md'); // created 2026-01-05
		app.frontmatter['a.md'] = { created: '[[2026-01-01]]' };
		created.check(file);
		assert.equal(Notice.shown.at(-1), 'Inconsistent date');
		Notice.last?.hide();
		const before = Notice.shown.length;
		app.frontmatter['a.md'] = { created: '[[2026-01-02]]', modified: '[[2026-01-02]]' };
		created.check(file);
		assert.equal(Notice.shown.length, before, 'as the fix sets it for a file older than its own date');
		app.frontmatter['a.md'] = { created: '[[2026-01-05]]' };
		created.check(file);
		assert.equal(Notice.shown.length, before, 'same day');
		app.frontmatter['a.md'] = { created: '[[2026-01-06]]', modified: '[[2026-01-09]]' };
		created.check(file);
		assert.equal(Notice.shown.at(-1), 'Inconsistent date');
		assert.deepEqual(Notice.last?.buttons.map((b) => b.text), ['Keep 2026-01-06', 'Use 2026-01-05']);
		created.check(file);
		assert.equal(Notice.shown.length, before + 1, 'not stacked while it is up');
		Notice.last?.hide();
		created.check(file);
		assert.equal(Notice.shown.length, before + 2, 'ignored: flagged again');
		Notice.last?.buttons[0]?.onClick();
		created.check(file);
		assert.equal(Notice.shown.length, before + 2, 'kept: not again');
		app.frontmatter['a.md'] = { created: '[[2026-01-07]]', modified: '[[2026-01-09]]' };
		Notice.last?.hide();
		created.check(file);
		assert.equal(Notice.shown.length, before + 3, 'again once the date changes');
		Notice.last?.buttons[0]?.onClick();
		forgetChangedFlag(app as AnyApp, 'a.md', undefined);
		Notice.last?.hide();
		created.check(file);
		assert.equal(Notice.shown.length, before + 4, 'again after created was removed and put back');
		Notice.last?.hide();
	});

	test('created: changing it checks it again, in place of the last warning', () => {
		const app = fakeVault();
		const created = new CreatedDate(app as AnyApp);
		const file = note('a.md');
		const set = (day: string) => {
			app.frontmatter['a.md'] = { created: `[[${day}]]` };
			created.changed(file);
		};
		app.frontmatter['a.md'] = { created: '[[2026-01-05]]' };
		created.check(file);
		const before = Notice.shown.length;
		set('2026-01-02');
		const first = Notice.last!;
		assert.equal(Notice.shown.length, before + 1);
		set('2026-01-02');
		assert.equal(Notice.shown.length, before + 1, 'saved with the same date');
		set('2026-01-03');
		assert.equal(first.messageEl.isConnected, false);
		assert.equal(Notice.shown.length, before + 2);
		set('2026-01-05');
		assert.equal(Notice.last?.messageEl.isConnected, false, 'gone once right');
		assert.equal(Notice.shown.length, before + 2);
	});

	test('created: clear mistakes offer only the fix', () => {
		const app = fakeVault();
		app.frontmatter['a.md'] = { created: '[[2999-01-01]]' };
		new CreatedDate(app as AnyApp).check(note('a.md'));
		assert.deepEqual(Notice.last?.buttons.map((b) => b.text), ['Use 2026-01-05']);
		Notice.last?.hide();
	});

	test('created: the fix keeps a date in another format, else takes the earlier of file date and modified', () => {
		assert.equal(createdFix('2026-01-01', undefined, DAY), '[[2026-01-01]]');
		assert.equal(createdFix('[[2026-01-01', undefined, DAY), '[[2026-01-01]]');
		assert.equal(createdFix('[[2999-01-01]]', undefined, DAY), '[[2026-01-05]]', 'future: file date');
		assert.equal(createdFix('[[2026-01-04]]', '[[2026-01-03]]', DAY), '[[2026-01-03]]', 'modified is earlier');
		assert.equal(createdFix('2026-02-30', '[[2026-01-07]]', DAY), '[[2026-01-05]]', 'not a calendar day');
	});

	test('created: opening a note warns about a wrong created date, with a button that fixes it', async () => {
		const app = fakeVault();
		const created = new CreatedDate(app as AnyApp);
		app.frontmatter['a.md'] = { created: '[[2999-01-01]]' };
		created.check(note('a.md'));
		assert.equal(Notice.shown.at(-1), 'Inconsistent date');
		const [button] = Notice.last?.buttons ?? [];
		assert.equal(button?.text, 'Use 2026-01-05');
		button?.onClick();
		await Promise.resolve();
		assert.equal(app.frontmatter['a.md'].created, '[[2026-01-05]]');
		await new Promise((r) => setTimeout(r));
		assert.equal(wasFlagged(app as AnyApp, 'a.md', '[[2026-01-05]]'), true, 'kept, as Keep does');
		Notice.last?.hide();
	});

	test('own edits: typing, deleting, moving, undo and redo; not loads or syncs', () => {
		const state = EditorState.create({ doc: 'abc' });
		const edit = (userEvent?: string) => [state.update({ changes: { from: 0, insert: 'x' }, userEvent })];
		for (const event of ['input.type', 'input.paste', 'delete.backward', 'move.drop', 'undo', 'redo']) {
			assert.equal(isOwnEdit(edit(event)), true, event);
		}
		assert.equal(isOwnEdit(edit()), false, 'no user event, as when a note loads');
		assert.equal(isOwnEdit(edit('set')), false);
		assert.equal(isOwnEdit([state.update({ selection: { anchor: 1 }, userEvent: 'select' })]), false, 'no text change');
	});

	test('modified: set to today once a day, after Obsidian saves your edit', async () => {
		const app = fakeVault();
		const modified = new ModifiedDate(app as AnyApp, () => () => {});
		const file = note('a.md');
		app.frontmatter['a.md'] = { modified: '[[2020-01-01]]' };
		modified.edited(file);
		modified.edited(file);
		assert.equal(app.writes, 0, 'not before Obsidian saves the note');
		modified.saved(file);
		await new Promise((r) => setTimeout(r));
		assert.deepEqual(app.frontmatter['a.md'], { modified: dateLink(Date.now()) });
		assert.equal(app.writes, 1);
		modified.edited(file);
		modified.saved(file);
		assert.equal(app.writes, 1, 'once a day');
		modified.saved(note('b.md'));
		assert.equal(app.writes, 1, 'not for notes you did not edit');
		modified.edited(note('b.md'));
		modified.saved(note('b.md'));
		await new Promise((r) => setTimeout(r));
		assert.equal(app.writes, 2, 'each note');
	});

	test('fill command keeps created and overwrites modified, from the file', async () => {
		const file = note('a.md', DAY, new Date(2026, 1, 1).getTime());
		const app = fakeVault(file);
		app.frontmatter['a.md'] = { created: '[[2020-01-01]]', modified: '[[1999-01-01]]' };
		assert.equal(fillActiveNote(app as AnyApp, true), true);
		fillActiveNote(app as AnyApp, false);
		await new Promise((r) => setTimeout(r));
		assert.deepEqual(app.frontmatter['a.md'], { created: '[[2020-01-01]]', modified: '[[2026-02-01]]' });
		assert.equal(Notice.shown.at(-1), 'Inconsistent date');
		Notice.last?.buttons[0]?.onClick();
		Notice.last?.hide();
		fillActiveNote(app as AnyApp, false);
		assert.equal(app.writes, 1, 'dates already right: no write');
		assert.equal(Notice.shown.at(-1), 'Dates already tracked.');
		app.frontmatter['a.md']!.created = '[[2026-03-01]]';
		fillActiveNote(app as AnyApp, false);
		assert.equal(Notice.shown.at(-1), 'Inconsistent date', 'warns instead');
		Notice.last?.hide();
		app.frontmatter['a.md'] = { created: '[[2999-01-01]]' };
		fillActiveNote(app as AnyApp, false);
		await new Promise((r) => setTimeout(r));
		assert.equal(Notice.shown.at(-1), 'Inconsistent date', 'warns after writing too');
		assert.equal(fillActiveNote(fakeVault(null) as AnyApp, true), false, 'no note open');
	});
});

describe('feature switches', () => {
	function load(settings: Record<string, unknown>, id = 'commands') {
		const fake = fakeApp();
		const vault = fakeVault();
		Object.assign(fake.app, { vault: vault.vault, metadataCache: vault.metadataCache, workspace: { ...(fake.app.workspace as object), ...vault.workspace } });
		const p = fakePlugin({ enabled: true, modules: { [id]: { enabled: true, settings } } }, fake);
		const mod = p.modules.all.find((m: { id: string }) => m.id === id);
		const toggle = (name: string) => {
			Setting.drawn.length = 0;
			drawDefinitions(mod.settingDefinitions());
			return Setting.drawn.find((s) => s.name === name)?.toggles[0];
		};
		return { p, mod, vault, toggle };
	}

	test('the settings navigation options show only while it is on, and start off', async () => {
		const { mod, toggle } = load({});
		assert.equal(toggle('Stop sidebar glide'), undefined);
		await toggle('Settings navigation')?.changed?.(true);
		assert.equal(toggle('Stop sidebar glide')?.value, false);
		assert.equal(toggle('Remember scroll position')?.value, false);
		assert.ok(Setting.drawn.find((row) => row.name === 'Remember scroll position')?.classes.has('master-plugin-suboption'), 'drawn as part of the row above');
		await toggle('Stop sidebar glide')?.changed?.(true);
		assert.equal(mod.settings.settingsNavStopGlide, true);
	});

	test('off by default', () => {
		const { mod, vault, toggle } = load({}, 'properties');
		assert.equal(vault.handlers.length, 0);
		assert.equal(toggle('Created date')?.value, false);
		assert.equal(toggle('Modified date')?.value, false);
		assert.equal(mod.settings.createdDate, false);
	});

	test('a switch starts and stops its feature; turning the module off stops it too', async () => {
		const { p, mod, vault, toggle } = load({}, 'properties');
		await toggle('Created date')?.changed?.(true);
		assert.equal(vault.handlers.length, 1);
		assert.equal(mod.settings.createdDate, true);
		await toggle('Created date')?.changed?.(true);
		assert.equal(vault.handlers.length, 1, 'not started twice');
		await toggle('Created date')?.changed?.(false);
		assert.equal(vault.handlers.length, 0);

		await toggle('Created date')?.changed?.(true);
		await p.modules.setEnabled(mod, false);
		assert.equal(vault.handlers.length, 0);
		await p.modules.setEnabled(mod, true);
		assert.equal(vault.handlers.length, 1, 'back on with the module');
	});

	test('the first saved name of Newline on selected text still loads', () => {
		assert.equal(load({ enterOnSelection: true }).mod.settings.newlineOnSelection, true);
		assert.equal('enterOnSelection' in load({ enterOnSelection: true }).mod.settings, false);
	});

	test('a switch changed while the module is off only saves', async () => {
		const { p, mod, vault, toggle } = load({}, 'properties');
		await p.modules.setEnabled(mod, false);
		await toggle('Created date')?.changed?.(true);
		assert.equal(vault.handlers.length, 0);
		await p.modules.setEnabled(mod, true);
		assert.equal(vault.handlers.length, 1);
	});
});

describe('tab and enter in code blocks', () => {
	/** `|` marks the cursor. */
	const at = (text: string) => {
		const head = text.indexOf('|');
		return EditorState.create({ doc: text.replace('|', ''), selection: { anchor: head } });
	};
	const apply = (state: EditorState, spec: TransactionSpec | null) => {
		if (!spec) return null;
		const next = state.update(spec).state;
		const head = next.selection.main.head;
		return next.doc.sliceString(0, head) + '|' + next.doc.sliceString(head);
	};
	const tab = (text: string, unit = '\t') => apply(at(text), codeBlockTab(at(text), unit));
	const enter = (text: string, unit = '\t') => apply(at(text), bracesEnter(at(text), unit));

	test('code block lines only, not fences or text around', () => {
		const doc = Text.of(['a', '````js', 'x', '```', '~~~', 'y', '````', 'b', '~~~', 'z']);
		assert.deepEqual(
			[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => inCodeBlock(doc, n)),
			[false, false, true, true, true, true, false, false, false, true],
			'a fence closes only with the same mark at least as long; an unclosed block runs to the end',
		);
		assert.equal(inCodeBlock(Text.of(['- item', '  ```', '  x', '  ```']), 3), true, 'indented, as in a list');
	});

	test('tab types an indent at the cursor', () => {
		assert.equal(tab('```\nint a;|\n```'), '```\nint a;\t|\n```');
		assert.equal(tab('```\nab|c\n```', '    '), '```\nab  |c\n```', 'spaces up to the next stop');
		assert.equal(tab('```\nabcd|\n```', '    '), '```\nabcd    |\n```', 'a full indent at a stop');
		assert.equal(tab('```\n\ta|\n```', '    '), '```\n\ta   |\n```', 'a tab counts to its stop');
	});

	test('tab outside code blocks, or with text selected, is left to Obsidian', () => {
		assert.equal(tab('text|'), null);
		assert.equal(tab('```|\nx\n```'), null, 'on the fence');
		const lines = EditorState.create({ doc: '```\nabc\ndef\n```', selection: { anchor: 5, head: 9 } });
		assert.equal(codeBlockTab(lines, '\t'), null, 'selected across lines: Obsidian indents them');
	});

	test('tab replaces text selected within one line', () => {
		const selected = EditorState.create({ doc: '```\nabcd\n```', selection: { anchor: 7, head: 5 } });
		assert.equal(apply(selected, codeBlockTab(selected, '\t')), '```\na\t|d\n```');
		assert.equal(apply(selected, codeBlockTab(selected, '    ')), '```\na   |d\n```', 'spaces from where the selection starts');
	});

	test('enter keeps the indent', () => {
		assert.equal(enter('```\n\tif (a)|\n```'), '```\n\tif (a)\n\t|\n```');
		assert.equal(enter('```\nx|\n```'), '```\nx\n|\n```');
	});

	test('enter after ( or [ works the same; a closing bracket that doesn\'t match stays', () => {
		assert.equal(enter('```\nf(|)\n```'), '```\nf(\n\t|\n)\n```');
		assert.equal(enter('```\n\ta = [|]\n```'), '```\n\ta = [\n\t\t|\n\t]\n```');
		assert.equal(enter('```\nf(|]\n```'), '```\nf(\n\t|]\n```');
		assert.equal(enter('```\nf(|x)\n```'), '```\nf(\n\t|x)\n```', 'text after the cursor follows');
	});

	test('enter after { adds a level, and a } after the cursor goes below', () => {
		assert.equal(enter('```\nf() {|\n```'), '```\nf() {\n\t|\n```');
		assert.equal(enter('```\n\tf() {|}\n```'), '```\n\tf() {\n\t\t|\n\t}\n```');
		assert.equal(enter('```\nf() { |  }\n```', '  '), '```\nf() { \n  |\n  }\n```');
	});

	test('enter outside code blocks is left to Obsidian', () => {
		assert.equal(enter('- item {|}'), null);
	});

	test('enter between brackets in other text indents as in code', () => {
		const brackets = (text: string) => apply(at(text), bracketsEnter(at(text), '\t'));
		assert.equal(brackets('hello (|)'), 'hello (\n\t|\n)');
		assert.equal(brackets('\ta [|]'), '\ta [\n\t\t|\n\t]');
		for (const text of ['hello (|', 'hello (|x)', 'hello (|]', 'hello|', '- a (|)', '1. a (|)', '> a (|)', '---\ntags: [|]\n---\n']) {
			assert.equal(brackets(text), null, `left to Obsidian: ${text}`);
		}
	});
});

describe('code block switches', () => {
	test('tab and enter switch on separately', async () => {
		const fake = fakeApp();
		const added: unknown[] = [];
		const p = fakePlugin({ enabled: true, modules: { 'code-blocks': { enabled: true, settings: {} } } }, fake);
		p.registerEditorExtension = (list: unknown[]) => added.push(list);
		const mod = p.modules.all.find((m: { id: string }) => m.id === 'code-blocks');
		const toggle = (name: string) => {
			Setting.drawn.length = 0;
			drawDefinitions(mod.settingDefinitions());
			return Setting.drawn.find((s) => s.name === name)?.toggles[0];
		};
		await toggle('Tab in code blocks')?.changed?.(true);
		assert.deepEqual([mod.settings.codeBlockTab, mod.settings.bracesAutoIndent], [true, false]);
		await toggle('Braces auto indent')?.changed?.(true);
		await toggle('Tab in code blocks')?.changed?.(false);
		assert.deepEqual([mod.settings.codeBlockTab, mod.settings.bracesAutoIndent], [false, true]);
		assert.equal((added[0] as unknown[]).length, 1, 'only Enter\'s key is left');
	});

	test('switches saved while they were on the Commands page are kept', () => {
		const load = (modules: Record<string, { enabled: boolean; settings: Record<string, unknown> }>) => {
			const p = fakePlugin({ enabled: false, modules });
			const mod = p.modules.all.find((m: { id: string }) => m.id === 'code-blocks');
			return [p.modules.isEnabled(mod), mod.settings];
		};
		const off = { codeBlockTab: false, bracesAutoIndent: false, codeComments: false };
		const commands = { enabled: true, settings: { codeBlockTab: true, wordDelete: true } };
		assert.deepEqual(load({ commands }), [true, { ...off, codeBlockTab: true }]);
		assert.deepEqual(load({ commands, 'code-blocks': { enabled: false, settings: {} } }), [false, off], 'its own once it has them');
		assert.deepEqual(load({}), [false, off], 'off on a new install');
	});
});

describe('comments in code blocks', () => {
	/** `[` and `]` mark the selection (one `|` for a cursor). */
	const state = (text: string) => {
		const cursor = text.indexOf('|');
		if (cursor >= 0) return EditorState.create({ doc: text.replace('|', ''), selection: { anchor: cursor } });
		const from = text.indexOf('[');
		const to = text.indexOf(']') - 1;
		return EditorState.create({ doc: text.replace('[', '').replace(']', ''), selection: { anchor: from, head: to } });
	};
	const toggle = (text: string) => {
		const start = state(text);
		const spec = toggleCodeComment(start);
		return spec ? start.update(spec).state.doc.toString() : null;
	};
	/** The text after toggling, with `|` at the cursor. */
	const toggleAt = (text: string) => {
		const start = state(text);
		const next = start.update(toggleCodeComment(start) ?? {}).state;
		const head = next.selection.main.head;
		return next.doc.sliceString(0, head) + '|' + next.doc.sliceString(head);
	};

	test('line comments in the block\'s language, at the lines\' smallest indent', () => {
		assert.equal(toggle('```js\n\tlet a|;\n```'), '```js\n\t// let a;\n```');
		assert.equal(toggle('```python\n[if a:\n    b\n\n]```'), '```python\n# if a:\n#     b\n\n```', 'blank lines skipped; a selection ending at a line start leaves that line');
	});

	test('all commented: back in, with the space after the mark', () => {
		assert.equal(toggle('```ts\n[// a\n  //b]\n```'), '```ts\na\n  b\n```');
		assert.equal(toggle('```ts\n[// a\nb]\n```'), '```ts\n// // a\n// b\n```', 'some not commented: all get one');
	});

	test('the cursor goes after the mark, and toggling twice gives the line back', () => {
		assert.equal(toggleAt('```python\n|x\n```'), '```python\n# |x\n```');
		assert.equal(toggleAt('```sh\n\t|x\n```'), '```sh\n\t# |x\n```');
		assert.equal(toggleAt('```js\nab|\n```'), '```js\n// ab|\n```');
		assert.equal(toggleAt('```html\n|a\n```'), '```html\n<!-- |a -->\n```');
		assert.equal(toggleAt('```html\na|\n```'), '```html\n<!-- a| -->\n```', 'stays before the closing mark');
		assert.equal(toggleAt('```html\n|\n```'), '```html\n<!-- | -->\n```', 'empty line: between the marks');
		assert.equal(toggleAt('```css\n  |\n```'), '```css\n  /* | */\n```');
		for (const lang of ['json', 'python', 'html', 'css']) {
			const once = `\`\`\`${lang}\n${toggleAt(`\`\`\`${lang}\n{"a": 1}|\n\`\`\``).split('\n')[1]}\n\`\`\``;
			assert.equal(toggle(once), `\`\`\`${lang}\n{"a": 1}\n\`\`\``, lang);
		}
	});

	/** Each language's comment marks, written out here rather than taken from the code. */
	const EXPECTED: Record<string, [string, string?]> = {};
	const expect = (marks: [string, string?], languages: string) => {
		for (const lang of languages.split(' ')) EXPECTED[lang] = marks;
	};
	expect(['//'], 'js javascript jsx ts typescript tsx java c h cpp c++ cs csharp go rust rs swift kotlin kt scala php dart groovy json jsonc json5 objc zig glsl scss less dataviewjs');
	expect(['#'], 'python py sh bash zsh shell fish ruby rb perl pl r yaml yml toml make makefile dockerfile powershell ps1 nix julia elixir ex coffee conf gitignore');
	expect(['--'], 'sql lua haskell hs elm ada');
	expect(['%'], 'matlab tex latex erlang prolog');
	expect([';'], 'lisp clojure clj scheme asm ini');
	expect(['"'], 'vim');
	expect(['<!--', '-->'], 'html xml svg markdown md vue');
	expect(['/*', '*/'], 'css');

	test('every language the code knows is checked here', () => {
		const known = [...Object.values(LINE_COMMENTS).flat(), ...BLOCK_COMMENTS.flatMap(([, , langs]) => langs)];
		assert.deepEqual(known.sort(), Object.keys(EXPECTED).sort());
	});

	for (const [lang, [open, close]] of Object.entries(EXPECTED)) {
		test(`${lang}: comments out with ${close ? `${open} … ${close}` : open}, cursor after the mark, and back`, () => {
			const commented = close ? `${open} |x = 1 ${close}` : `${open} |x = 1`;
			const block = (line: string) => `\`\`\`${lang}\n${line}\n\`\`\``;
			assert.equal(toggleAt(block('|x = 1')), block(commented));
			assert.equal(toggleAt(block(commented)), block('|x = 1'));
			assert.equal(toggleAt(block(`  x = 1|`)), block(close ? `  ${open} x = 1| ${close}` : `  ${open} x = 1|`), 'cursor at the end');
			const twoLines = close ? `${open} a\n  b ${close}` : `${open} a\n${open}   b`;
			assert.equal(toggle(block('[a\n  b]')), block(twoLines), 'two lines, from the smallest indent');
		});
	}

	test('block comments for HTML and CSS', () => {
		assert.equal(toggle('```html\n  <b>x</b>|\n```'), '```html\n  <!-- <b>x</b> -->\n```');
		assert.equal(toggle('```css\n[a {}\nb {}]\n```'), '```css\n/* a {}\nb {} */\n```');
		assert.equal(toggle('```css\n/* a {} */|\n```'), '```css\na {}\n```');
	});

	test('left to Obsidian: no language, an unknown one, outside blocks, or mixed', () => {
		assert.equal(toggle('```\nx|\n```'), null);
		assert.equal(toggle('```brainfuck\nx|\n```'), null);
		assert.equal(toggle('text|'), null);
		assert.equal(toggle('```js\n[a\n```\n\n```py\nb]\n```'), null);
	});

	test('wraps Obsidian\'s command while on, and gives it back', () => {
		const calls: string[] = [];
		const command = { editorCallback: () => calls.push('obsidian') };
		const app = { commands: { commands: { 'editor:toggle-comments': command } } };
		const obsidian = command.editorCallback;
		const comments = new CodeComments(app as AnyApp);
		comments.load();
		const view = { state: state('```js\na|\n```'), dispatch: () => calls.push('ours') };
		command.editorCallback({ cm: view } as AnyApp, {} as AnyApp);
		command.editorCallback({ cm: { ...view, state: state('a|') } } as AnyApp, {} as AnyApp);
		assert.deepEqual(calls, ['ours', 'obsidian']);
		comments.unload();
		assert.equal(command.editorCallback, obsidian, 'Obsidian\'s own is back');
	});
});

describe('word delete stops at brackets', () => {
	const press = (text: string, dir: -1 | 1, times = 1, brackets?: string) => {
		let s = EditorState.create({ doc: text.replace('|', ''), selection: { anchor: text.indexOf('|') } });
		for (let i = 0; i < times; i++) s = s.update(deleteGroup(s, dir, brackets) ?? {}).state;
		const head = s.selection.main.head;
		return s.doc.sliceString(0, head) + '|' + s.doc.sliceString(head);
	};

	test('the example, press by press', () => {
		assert.equal(press('hello]). hello|', -1), 'hello]). |');
		assert.equal(press('hello]). |', -1), 'hello])|');
		assert.equal(press('hello])|', -1), 'hello]|');
		assert.equal(press('hello]|', -1), 'hello|');
		assert.equal(press('hello|', -1), '|');
	});

	test('forward, the same way', () => {
		assert.equal(press('|hello]). x', 1), '|]). x');
		assert.equal(press('|]). x', 1), '|). x');
		assert.equal(press('|). x', 1), '|. x');
		assert.equal(press('|. x', 1), '| x');
	});

	test('brackets stop: "[[many]]. " press by press', () => {
		assert.equal(press('[[many]]. |', -1), '[[many]]|');
		assert.equal(press('[[many]]|', -1), '[[many|');
		assert.equal(press('[[many|', -1), '[[|');
		assert.equal(press('[[|', -1), '|');
		assert.equal(press('a]])|', -1), 'a]]|', 'each bracket type apart');
		assert.equal(press('a]]|', -1), 'a|');
		assert.equal(press('[[many]] |', -1), '[[many]]|', 'a space next to brackets goes alone');
		assert.equal(press('a| ((b', 1), 'a|((b');
	});

	test('only the bracket types switched on stop', () => {
		assert.equal(press('a]).|', -1, 1, '[]'), 'a]|', '( ) off: joins the other punctuation');
		assert.equal(press('a]).|', -1, 1, ''), 'a|', 'all off: the same as Obsidian');
	});

	test('without brackets, the same as Obsidian', () => {
		assert.equal(press('foo.bar|', -1), 'foo.|');
		assert.equal(press('foo.|', -1), 'foo|');
		assert.equal(press('a... |', -1), 'a|');
		assert.equal(press('f, |', -1), 'f|');
		assert.equal(press('a   b|', -1, 2), 'a|', 'more than one space is a group');
		assert.equal(press('|. x', 1), '| x');
	});

	test('line starts and ends: the line break', () => {
		assert.equal(press('a\n|b', -1), 'a|b');
		assert.equal(press('a|\nb', 1), 'a|b');
		assert.equal(press('a\n   |b', -1), 'a\n|b', 'indent only');
	});

	test('text selected: left to Obsidian', () => {
		const s = EditorState.create({ doc: 'abc', selection: { anchor: 0, head: 2 } });
		assert.equal(deleteGroup(s, -1), null);
	});
});

/** `|` marks a cursor; `[` and `]` a selection. Returns the text after `make`, with `|` at the cursor. */
function edit(text: string, make: (s: EditorState) => TransactionSpec | null): string | null {
	const cursor = text.indexOf('|');
	const state =
		cursor >= 0
			? EditorState.create({ doc: text.replace('|', ''), selection: { anchor: cursor } })
			: EditorState.create({
					doc: text.replace('[', '').replace(']', ''),
					selection: { anchor: text.indexOf('['), head: text.indexOf(']') - 1 },
				});
	const spec = make(state);
	if (!spec) return null;
	const next = state.update(spec).state;
	const head = next.selection.main.head;
	return next.doc.sliceString(0, head) + '|' + next.doc.sliceString(head);
}

describe('enter on selected text', () => {
	test('deletes the selection first, leaving a cursor for Enter', () => {
		assert.equal(edit('- a [bc]', deleteSelections), '- a |');
		assert.equal(edit('- a|', deleteSelections), null, 'nothing selected: Enter as usual');
	});

	test('in a list item: a new item at the same level, even above sub-items', () => {
		assert.equal(edit('- a [bc]\n\t- child', newItemAtSameLevel), '- a \n- |\n\t- child');
		assert.equal(edit('\t- a[b]c', newItemAtSameLevel), '\t- a\n\t- |c', 'text after the selection moves along');
		assert.equal(edit('- used [by] extends', newItemAtSameLevel), '- used \n- |extends', 'the new item starts on the text, not its leading space');
		assert.equal(edit('1. a[b]', newItemAtSameLevel), '1. a\n2. |');
		assert.equal(edit('1. a[b]\n\t1. sub\n2. c\n3. d\n\ntext', newItemAtSameLevel), '1. a\n2. |\n\t1. sub\n3. c\n4. d\n\ntext', 'later items renumbered, sub-items kept');
		assert.equal(edit('* a[b]', newItemAtSameLevel), '* a\n* |');
		assert.equal(edit('2) a[b]', newItemAtSameLevel), '2) a\n3) |');
		// Given as offsets, since [ ] marks the selection in `edit`.
		const task = EditorState.create({ doc: '- [x] ab', selection: { anchor: 7, head: 8 } });
		assert.equal(task.update(newItemAtSameLevel(task) ?? {}).state.doc.toString(), '- [x] a\n- [ ] ');
	});

	test('in tables, where Enter moves to the next row, nothing is touched', () => {
		const view = (doc: string, inCell: boolean) => ({
			dom: { closest: () => (inCell ? {} : null) },
			state: EditorState.create({ doc, selection: { anchor: 0, head: doc.length } }),
		});
		assert.equal(inTable(view('cell text', true)), true, 'Live Preview cell editor');
		assert.equal(inTable(view('| a | b |', false)), true, 'source mode table row');
		assert.equal(inTable(view('- item', false)), false);
	});

	test('not a list item, an emptied item, or across lines: left to the plain way', () => {
		assert.equal(edit('a[b]', newItemAtSameLevel), null);
		assert.equal(edit('- [ab]', newItemAtSameLevel), null);
		assert.equal(edit('- a[b\n- c]', newItemAtSameLevel), null);
	});
});

describe('bullets in tables', () => {
	const bullets = (state: EditorState) => toggleCellList(state, false);
	const numbers = (state: EditorState) => toggleCellList(state, true);
	test('cell editor: toggles "- " on each selected line', () => {
		assert.equal(edit('a|', bullets), '- a|');
		assert.equal(edit('|a', bullets), '- |a', 'a cursor at the line start ends up next to the text');
		assert.equal(edit('[a\nb]', bullets)?.replace('|', ''), '- a\n- b');
		assert.equal(edit('[- a\n- b]', bullets)?.replace('|', ''), 'a\nb', 'all bulleted: removed');
		assert.equal(edit('[- a\nb]', bullets)?.replace('|', ''), '- a\n- b', 'some: all get one');
		assert.equal(edit('[- a\n3. b\nc]', numbers)?.replace('|', ''), '1. a\n1. b\n1. c', 'numbered: "1. " on each, as Obsidian does');
		assert.equal(edit('[1. a\n2) b]', numbers)?.replace('|', ''), 'a\nb', 'all numbered: removed');
		assert.equal(edit('[1. a\nb]', bullets)?.replace('|', ''), '- a\n- b', 'numbers replaced by bullets');
		assert.equal(edit('|a', numbers), '1. |a');
	});

	test('source mode: at the start of the cell line, after | or <br>', () => {
		assert.equal(cellLineStart('| a | bc |', 7), 6);
		assert.equal(cellLineStart('| a | x<br>yz |', 13), 11);
		assert.equal(cellLineStart('| a \\| b |', 9), 2, 'an escaped | is text');
		// The cursor is given as an offset here, since | is the table's own mark.
		const toggleAt = (row: string, ch: number) => {
			const state = EditorState.create({ doc: row, selection: { anchor: ch } });
			const spec = toggleRowList(state, false);
			return spec ? state.update(spec).state.doc.toString() : null;
		};
		assert.equal(toggleAt('| a | b<br>c |', 12), '| a | b<br>- c |');
		assert.equal(toggleAt('| a | - b |', 9), '| a | b |', 'already a bullet: removed');
		const numberAt = (row: string, ch: number) => {
			const state = EditorState.create({ doc: row, selection: { anchor: ch } });
			return state.update(toggleRowList(state, true) ?? {}).state.doc.toString();
		};
		assert.equal(numberAt('| a | - b |', 9), '| a | 1. b |');
		assert.equal(numberAt('| a | 2. b |', 10), '| a | b |');
		const cursorAfter = (row: string, ch: number) => {
			const state = EditorState.create({ doc: row, selection: { anchor: ch } });
			return state.update(toggleRowList(state, false) ?? {}).state.selection.main.head;
		};
		assert.equal(cursorAfter('| a | b |', 6), 8, 'a cursor at the cell line start ends up next to the text');
		assert.equal(toggleAt('not a table', 3), null);
	});

	test('drawn cells: bullet lines run from a "- " at a line start to the next <br>', () => {
		const nodes = (...names: string[]) =>
			names.map((n) => (n === 'br' ? { nodeName: 'BR', textContent: '' } : n.startsWith('<') ? { nodeName: 'A', textContent: n } : { nodeName: '#text', textContent: n }));
		assert.deepEqual(listLines(nodes('- a ', '<link>', ' b', 'br', '- c', 'br', 'd - e')), [[0, 3, '-'], [4, 5, '-']]);
		assert.deepEqual(listLines(nodes('x', 'br', 'not - a bullet')), []);
		assert.deepEqual(listLines(nodes('<link>', '- after a link')), [], 'only at a line start');
		assert.deepEqual(listLines(nodes('a', 'br', '-')), [[2, 3, '-']], 'a bare "-" is an empty bullet');
		assert.deepEqual(listLines(nodes('3. a', 'br', '4) b', 'br', '1.', 'br', '1.5 kg')), [[0, 1, '.'], [2, 3, ')']], 'a bare "1." or "1.5" is text');
		assert.deepEqual(groupLines([[0, 3, '-'], [4, 5, '-'], [7, 8, '-']]), [[[0, 3, '-'], [4, 5, '-']], [[7, 8, '-']]], 'lines one <br> apart form one list');
		assert.deepEqual(groupLines([[0, 1, '-'], [2, 3, '.']]), [[[0, 1, '-']], [[2, 3, '.']]], 'a new kind starts a new list');
	});

	test('cell being edited: each bullet line gets a bullet over its dash and space, a numbered line keeps its number; both a hanging indent', () => {
		const found: [number, number, string][] = [];
		listDecorations(EditorState.create({ doc: '1. a\n- b\nc - d\n-' })).between(0, 99, (from, to, deco) => {
			found.push([from, to, String(deco.spec.class)]);
		});
		assert.deepEqual(found, [
			[0, 0, 'master-plugin-cell-list-line'],
			[0, 3, 'cm-formatting-list master-plugin-cell-number'],
			[5, 5, 'master-plugin-cell-list-line'],
			[5, 7, 'list-bullet'],
			[15, 15, 'master-plugin-cell-list-line'],
			[15, 16, 'list-bullet'],
		]);
	});

	test('cell being edited: the dash shows only while the cursor touches the dash', () => {
		const dashShown = (anchor: number) => {
			const classes: string[] = [];
			listDecorations(EditorState.create({ doc: '- a\n- bc', selection: { anchor } })).between(0, 99, (from, to, deco) => {
				if (to > from) classes.push(String(deco.spec.class));
			});
			return classes.map((c) => c.includes('bullet-dash'));
		};
		assert.deepEqual(dashShown(4), [false, true], 'before the dash');
		assert.deepEqual(dashShown(5), [false, true], 'after the dash');
		assert.deepEqual(dashShown(6), [false, false], 'after the space, where the text starts');
		assert.deepEqual(dashShown(7), [false, false], 'further along the line');
	});

	test('cell being edited: numbered lists are renumbered after each edit', () => {
		const renumbered = (doc: string, change: ChangeSpec) => {
			const state = EditorState.create({ doc, extensions: EditorState.transactionFilter.of(renumberCellLists) });
			return state.update({ changes: change }).state.doc.toString();
		};
		assert.equal(renumbered('1. a\n2. b\n3. c', { from: 4, insert: '\n2. x' }), '1. a\n2. x\n3. b\n4. c', 'an item added');
		assert.equal(renumbered('1. a\n2. b\n3. c', { from: 4, to: 9 }), '1. a\n2. c', 'an item deleted');
		assert.equal(renumbered('1. a\n2. b', { from: 0, to: 5 }), '1. b', 'the first deleted: the list still starts at 1');
		assert.equal(renumbered('1. a\n2. b\n3. c', { from: 5, to: 8, insert: 'x' }), '1. a\nxb\n2. c', 'text right under an item keeps the list going');
		assert.equal(renumbered('1. a\n\nt\n7. b', { from: 0, insert: 'x' }), 'x1. a\n\nt\n1. b', 'text after an empty line ends it; the next list starts at 1');
		assert.equal(renumbered('1. f\n2. f\n3. f\n\n\n4. f\nt\n9. g', { from: 4, insert: 'x' }), '1. fx\n2. f\n3. f\n\n\n4. f\nt\n5. g', 'empty lines between items keep it going');
		assert.equal(renumbered('1. a\n# h\n7. b', { from: 0, insert: 'x' }), 'x1. a\n# h\n1. b', 'a heading ends it');
		assert.equal(renumbered('1. a\n2. b\n\n7. c', { from: 4, insert: 'x' }), '1. ax\n2. b\n\n3. c', 'one empty line keeps it going');
		assert.equal(renumbered('1. a\n3.\n4.\n5. g', { from: 4, insert: 'x' }), '1. ax\n3.\n4.\n2. g', 'a bare number is text, as outside tables');
		assert.equal(renumbered('3. a\nb', { from: 5, insert: '1. ' }), '3. a\n4. b', 'counts on from the first item');
		assert.equal(renumbered('1. a\n- b\n1) c', { from: 4, insert: 'x' }), '1. ax\n- b\n1) c', 'bullets and other delimiters are other lists');
		assert.equal(renumbered('1. a\n3) b', { from: 4, insert: 'x' }), '1. ax\n1) b', 'a list right after another starts at 1');
	});

	test('Shift+Enter in a cell: continues a bullet, ends an empty one', () => {
		assert.equal(edit('- a|', continueCellList), '- a\n- |');
		assert.equal(edit('- a\n- |', continueCellList), '- a\n|');
		assert.equal(edit('a|', continueCellList), null, 'not a bullet line: Obsidian\'s new line');
		assert.equal(edit('- a[bc]d', continueCellList), '- a\n- |d', 'selected text replaced');
		assert.equal(edit('- [ab]', continueCellList), '|', 'all text selected: the bullet ends');
		assert.equal(edit('1. a|\n2. b', continueCellList), '1. a\n2. |\n2. b', 'next number; renumbering is the filter\'s');
		assert.equal(edit('4) a|', continueCellList), '4) a\n5) |');
		assert.equal(edit('1. a\n2. |', continueCellList), '1. a\n|');
	});
});

describe('tabs', () => {
	/** A tab group as Obsidian 1.15.1 keeps it: removing the shown tab shows the one now at its place. */
	function group(names: string[]) {
		const g = {
			children: names.map((name) => ({ name, parent: null as unknown })),
			shown: 0,
			selectTabIndex(i: number) {
				g.shown = i;
			},
			insertChild(i: number, child: { parent: unknown }) {
				g.children.splice(i, 0, child as never);
				child.parent = g;
			},
			removeChild(child: never) {
				const i = g.children.indexOf(child);
				g.children.splice(i, 1);
				if (i === g.shown) g.shown = Math.min(i, g.children.length - 1);
			},
		};
		for (const child of g.children) child.parent = g;
		return g;
	}
	test('a reopened tab goes back to its place', () => {
		const g = group(['a', 'b', 'c']);
		const reopened = g.children[2] as AnyApp;
		moveTab(reopened, 0);
		assert.deepEqual(g.children.map((c) => c.name), ['c', 'a', 'b']);
		assert.equal(g.shown, 0);
		moveTab(reopened, 9);
		assert.deepEqual(g.children.map((c) => c.name), ['a', 'b', 'c'], 'past the end: last');
	});

	test('undo close tab is wrapped while on and given back', () => {
		const calls: string[] = [];
		const reopen = { checkCallback: (checking: boolean) => (checking || calls.push('reopen'), true) };
		const app = {
			commands: { commands: { 'workspace:undo-close-pane': reopen } },
			workspace: { iterateAllLeaves: () => {}, on: () => ({}), undoHistory: [] },
		};
		const original = reopen.checkCallback;
		const inPlace = new ReopenInPlace(app as AnyApp);
		inPlace.load();
		assert.equal(reopen.checkCallback(true), true, 'still listed in the command palette');
		reopen.checkCallback(false);
		assert.deepEqual(calls, ['reopen']);
		inPlace.unload();
		assert.equal(reopen.checkCallback, original);
	});
});

describe('settings navigation', () => {
	test('history goes back and forward like a browser', () => {
		const h = new SettingsHistory();
		h.visit('a');
		h.visit('b');
		h.visit('c');
		assert.equal(h.go(-1), 'b');
		assert.equal(h.go(-1), 'a');
		assert.equal(h.canGoBack, false);
		assert.equal(h.go(1), 'b');
		h.visit('d');
		assert.equal(h.canGoForward, false, 'a new page drops the forward pages');
		assert.equal(h.go(-1), 'b');
		h.visit('b');
		assert.equal(h.canGoForward, true, 'reopening the shown page is no new visit');
	});

	test('going back or forward scrolls the page\'s sidebar entry into view', () => {
		const options = { stopGlide: false, rememberScroll: false };
		// A 100px sidebar with 20px entries: 'a' sits at its top edge, 'b' in the middle.
		const sidebar = {
			scrollTop: 0,
			getBoundingClientRect: () => ({ top: 0, bottom: 100, height: 100 }),
			win: { setTimeout, clearTimeout },
			addEventListener() {},
			removeEventListener() {},
		};
		const tops: Record<string, number> = { a: 0, b: 40 };
		const tab = (id: string) => ({
			id,
			navEl: {
				closest: () => sidebar,
				getBoundingClientRect: () => ({ top: tops[id] ?? 0, bottom: (tops[id] ?? 0) + 20, height: 20 }),
			},
		});
		const settings = {
			activeTab: tab('a') as ReturnType<typeof tab> | null,
			openTab(t: ReturnType<typeof tab>) {
				settings.activeTab = t;
			},
			openTabById(id: string) {
				settings.openTab(tab(id));
			},
			getPopoutWindow: () => null,
			scope: new Scope(),
		};
		const nav = new SettingsNav({ setting: settings } as AnyApp, { back: 'back', forward: 'forward' }, 'scroll-history', () => options);
		nav.load();
		settings.openTab(tab('a'));
		settings.openTab(tab('b'));
		assert.equal(sidebar.scrollTop, 0, 'opening a page by hand scrolls nothing');
		nav.go(-1);
		assert.equal(sidebar.scrollTop, -40, 'an entry at the edge is centred');
		sidebar.scrollTop = 0;
		nav.go(1);
		assert.equal(sidebar.scrollTop, 0, 'an entry in clear view stays put');
		nav.unload();
	});

	test('going back or forward returns to where the page was scrolled, if switched on', () => {
		const pages = new Map<string, { scrollTop: number }>();
		const tab = (id: string) => {
			if (!pages.has(id)) pages.set(id, { scrollTop: 0 });
			return { id, containerEl: pages.get(id) };
		};
		const options = { stopGlide: false, rememberScroll: true };
		const settings = {
			activeTab: tab('a') as ReturnType<typeof tab> | null,
			openTab(t: ReturnType<typeof tab>) {
				settings.activeTab = t;
				t.containerEl!.scrollTop = 0; // Obsidian draws a page afresh, at the top.
			},
			openTabById(id: string) {
				settings.openTab(tab(id));
			},
			getPopoutWindow: () => null,
			scope: new Scope(),
		};
		const nav = new SettingsNav({ setting: settings } as AnyApp, { back: 'back', forward: 'forward' }, 'remember-history', () => options);
		nav.load();
		pages.get('a')!.scrollTop = 300;
		settings.openTab(tab('b'));
		pages.get('b')!.scrollTop = 120;
		nav.go(-1);
		assert.equal(pages.get('a')!.scrollTop, 300, 'back returns to where a was');
		nav.go(1);
		assert.equal(pages.get('b')!.scrollTop, 120, 'and forward to where b was');
		settings.openTab(tab('a'));
		assert.equal(pages.get('a')!.scrollTop, 0, 'opening a page by hand starts at the top');
		options.rememberScroll = false;
		pages.get('a')!.scrollTop = 50;
		settings.openTab(tab('b'));
		nav.go(-1);
		assert.equal(pages.get('a')!.scrollTop, 0, 'switched off, back starts at the top');
		nav.unload();
	});

	test('going back or forward stops the sidebar\'s trackpad momentum', async () => {
		const listeners = new Map<string, () => void>();
		const sidebar = {
			scrollTop: 40,
			win: { setTimeout, clearTimeout },
			addEventListener: (type: string, listener: () => void) => listeners.set(type, listener),
			removeEventListener: (type: string) => listeners.delete(type),
		};
		const glide = () => {
			sidebar.scrollTop += 30;
			listeners.get('scroll')?.();
		};
		const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
		stopSidebarMomentum({ closest: () => sidebar } as unknown as HTMLElement);
		await wait(100);
		glide();
		assert.equal(sidebar.scrollTop, 40, 'the glide is undone');
		await wait(100);
		glide();
		assert.equal(sidebar.scrollTop, 40, 'for as long as it keeps scrolling');
		await wait(200);
		assert.equal(listeners.size, 0, 'and let go once it stops');
		glide();
		assert.equal(sidebar.scrollTop, 70, 'then it scrolls again');
	});

	test('arrows in the title bar follow the pages opened, and go away when off', () => {
		const bar = new FakeElement('titlebar-button-container mod-left');
		const popout = { document: { querySelector: () => bar } };
		let windowOpen = false;
		const settings = {
			activeTab: { id: 'a' },
			openTab(tab: { id: string }) {
				settings.activeTab = tab;
			},
			openTabById(id: string) {
				settings.openTab({ id });
			},
			getPopoutWindow: () => (windowOpen ? popout : null),
			scope: new Scope(),
		};
		const original = settings.openTab;
		const defaults: Record<string, Hotkey[]> = {
			back: [{ modifiers: ['Alt'], key: 'ArrowLeft' }],
			forward: [{ modifiers: ['Alt'], key: 'ArrowRight' }],
		};
		const hotkeyManager = {
			getHotkeys: (): Hotkey[] | undefined => undefined,
			getDefaultHotkeys: (id: string) => defaults[id],
			setHotkeys() {},
			removeHotkeys() {},
			save: async () => {},
		};
		const nav = new SettingsNav({ setting: settings, hotkeyManager } as AnyApp, { back: 'back', forward: 'forward' }, 'history', () => ({ stopGlide: false, rememberScroll: false }));
		nav.load();
		assert.equal(bar.children.length, 0, 'no title bar while settings are closed');
		windowOpen = true;
		settings.openTab({ id: 'a' });
		const [back, forward] = bar.children;
		assert.deepEqual([back?.ariaDisabled, forward?.ariaDisabled], ['true', 'true']);
		settings.openTab({ id: 'b' });
		assert.equal(back?.ariaDisabled, 'false');
		back?.click();
		assert.deepEqual([settings.activeTab.id, back?.ariaDisabled, forward?.ariaDisabled], ['a', 'true', 'false']);
		forward?.click();
		assert.equal(settings.activeTab.id, 'b');
		const press = (modifiers: string, vkey: string) =>
			settings.scope.handlers.reduce<false | undefined>((r, h) => r ?? (h.func({} as KeyboardEvent, { modifiers, vkey }) as false | undefined), undefined);
		assert.equal(press('Alt', 'ArrowLeft'), false, 'the back hotkey is handled');
		assert.equal(settings.activeTab.id, 'a');
		press('Alt', 'ArrowRight');
		assert.equal(settings.activeTab.id, 'b', 'the forward hotkey goes forward');
		assert.equal(press('Ctrl', 'ArrowLeft'), undefined, 'other keys are left alone');
		hotkeyManager.getHotkeys = () => [{ modifiers: ['Ctrl'], key: 'ArrowLeft' }];
		press('Ctrl', 'ArrowLeft');
		assert.equal(settings.activeTab.id, 'a', 'changed hotkeys are used');
		settings.openTab({ id: 'b' });
		assert.equal(bar.children.length, 2, 'arrows are added once per title bar');
		nav.unload();
		assert.equal(bar.children.length, 0);
		assert.equal(settings.openTab, original);
		assert.equal(settings.scope.handlers.length, 0, 'the keys go too');
	});

	test(`history keeps the last ${MAX_PAGES} pages, counting the one shown`, () => {
		const h = new SettingsHistory();
		for (let i = 1; i <= MAX_PAGES + 10; i++) h.visit(`p${i}`);
		let back = 0;
		while (h.go(-1) !== null) back++;
		assert.equal(back + 1, MAX_PAGES);
		assert.equal(h.saved.current, 'p11', 'the oldest pages are dropped');
	});

	test('the history is kept in sessionStorage, so a reload keeps it', () => {
		const stored = new Map<string, string>();
		const g = globalThis as Record<string, unknown>;
		const hadWindow = 'window' in g;
		const before = g.window;
		g.window = {
			sessionStorage: {
				getItem: (k: string) => stored.get(k) ?? null,
				setItem: (k: string, v: string) => void stored.set(k, v),
			},
		};
		try {
			const settings = {
				activeTab: { id: 'a' } as { id: string } | null,
				openTab(tab: { id: string }) {
					settings.activeTab = tab;
				},
				openTabById(id: string) {
					settings.openTab({ id });
				},
				getPopoutWindow: () => null,
				scope: new Scope(),
			};
			const start = () => {
				const nav = new SettingsNav({ setting: settings } as AnyApp, { back: 'back', forward: 'forward' }, 'history', () => ({ stopGlide: false, rememberScroll: false }));
				nav.load();
				return nav;
			};
			const first = start();
			settings.openTab({ id: 'b' });
			settings.openTab({ id: 'c' });
			first.go(-1);
			first.unload();
			settings.activeTab = null; // A reload closes the plugin's page.
			const second = start();
			second.go(-1);
			assert.equal(settings.activeTab?.id, 'a', 'back still works');
			second.go(1);
			second.go(1);
			assert.equal(settings.activeTab?.id, 'c', 'and forward');
			second.unload();
			stored.set('history', '{"back": 5}');
			assert.equal(start().go(-1, true), false, 'a damaged entry starts empty');
		} finally {
			if (hadWindow) g.window = before;
			else delete g.window;
		}
	});
});

describe('Settings navigation hotkeys', () => {
	test("Obsidian's hotkeys find the commands only while settings have the keyboard, so their keys work in notes", () => {
		const registry: Record<string, unknown> = { back: { id: 'back' }, other: { id: 'other' } };
		const findCommand = (id: string) => registry[id];
		const state = { isConnected: false, focused: false };
		const containerEl = { get isConnected() { return state.isConnected; }, doc: { hasFocus: () => state.focused } };
		const commands = { commands: registry, findCommand };
		const undo = onlyInSettings({ commands, setting: { containerEl } } as never, ['back']);
		assert.equal(commands.findCommand('back'), undefined, 'settings closed');
		assert.equal(commands.findCommand('other'), registry.other, 'other commands as before');
		Object.assign(state, { isConnected: true, focused: false });
		assert.equal(commands.findCommand('back'), undefined, 'settings open in a window of its own, typing in a note');
		state.focused = true;
		assert.equal(commands.findCommand('back'), registry.back, 'in settings');
		state.focused = false;
		assert.equal(Object.values(registry).length, 2, 'still listed, as on the Hotkeys page');
		undo();
		assert.equal(commands.findCommand, findCommand);
	});
});

describe('close tab returns to opener', () => {
	/** A workspace whose tabs open and close like Obsidian's: closing the active tab activates the one beside it. */
	function workspace() {
		const sidebar = {};
		const main = {};
		const tabs: { name: string; getRoot(): unknown }[] = [];
		let active: (typeof tabs)[number] | null = null;
		let featureSwitches = 0;
		const listeners: ((leaf: unknown) => void)[] = [];
		const activate = (leaf: (typeof tabs)[number] | null) => {
			active = leaf;
			for (const listener of [...listeners]) listener(leaf);
		};
		const ws = {
			leftSplit: sidebar,
			rightSplit: {},
			on: (_name: string, listener: (leaf: unknown) => void) => {
				listeners.push(listener);
				return { off: () => listeners.splice(listeners.indexOf(listener), 1) };
			},
			iterateAllLeaves: (cb: (leaf: unknown) => void) => tabs.forEach(cb),
			getMostRecentLeaf: () => active,
			setActiveLeaf: (leaf: (typeof tabs)[number]) => {
				featureSwitches++;
				activate(leaf);
			},
		};
		const open = (name: string, { background = false, root = main } = {}) => {
			const leaf = { name, getRoot: () => root };
			tabs.push(leaf);
			if (!background) activate(leaf);
			return leaf;
		};
		const close = (leaf: (typeof tabs)[number]) => {
			const i = tabs.indexOf(leaf);
			tabs.splice(i, 1);
			if (active === leaf) activate(tabs[Math.min(i, tabs.length - 1)] ?? null);
		};
		const activeName = () => active?.name;
		return { app: { workspace: ws } as AnyApp, open, close, activate, activeName, sidebar, listeners, switches: () => featureSwitches };
	}

	test('closing a tab opened from another goes back to it, not the one beside it', () => {
		const w = workspace();
		const a = w.open('a');
		w.open('b');
		w.activate(a);
		const feature = new CloseToOpener(w.app);
		feature.load();
		const c = w.open('c'); // a link in a opens c
		w.close(c);
		assert.equal(w.activeName(), 'a');
		feature.unload();
		assert.equal(w.listeners.length, 0, 'unload removes its listener');
	});

	test('without it, or for tabs opened in the background or already open, Obsidian picks as usual', () => {
		const w = workspace();
		const a = w.open('a');
		const b = w.open('b');
		const feature = new CloseToOpener(w.app);
		feature.load();
		w.activate(a);
		w.close(a);
		assert.equal(w.activeName(), 'b', 'a was open before: no opener');
		const c = w.open('c', { background: true });
		w.activate(c);
		w.close(c);
		assert.equal(w.activeName(), 'b');
		feature.unload();
	});

	test('as in Chrome, switching tabs by hand forgets the opener', () => {
		const w = workspace();
		const a = w.open('a');
		const b = w.open('b');
		w.activate(a);
		const feature = new CloseToOpener(w.app);
		feature.load();
		const c = w.open('c');
		w.activate(b);
		w.activate(c);
		const before = w.switches();
		w.close(c);
		assert.equal(w.switches(), before, 'Obsidian picks as usual');
		feature.unload();
	});

	test('a chain of tabs goes back one opener at a time', () => {
		const w = workspace();
		const a = w.open('a');
		w.open('x');
		w.activate(a);
		const feature = new CloseToOpener(w.app);
		feature.load();
		const b = w.open('b');
		const c = w.open('c');
		w.close(c);
		assert.equal(w.activeName(), 'b');
		w.close(b);
		assert.equal(w.activeName(), 'a', 'going back is not a switch by hand');
		feature.unload();
	});

	test('a closed opener, or a sidebar, is not gone back to', () => {
		const w = workspace();
		const a = w.open('a');
		w.open('b');
		const feature = new CloseToOpener(w.app);
		feature.load();
		w.activate(a);
		const c = w.open('c');
		w.close(a);
		w.activate(c);
		w.close(c);
		assert.equal(w.activeName(), 'b');
		w.open('outline', { root: w.sidebar });
		const d = w.open('d');
		const before = w.switches();
		w.close(d);
		assert.equal(w.switches(), before, 'd was opened from the sidebar: no opener');
		feature.unload();
	});
});
