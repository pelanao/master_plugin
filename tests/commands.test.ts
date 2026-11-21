import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { EditorState, Text, TransactionSpec } from '@codemirror/state';
import { Notice, Setting, TFile } from 'obsidian';
import { bracesEnter, codeBlockTab, inCodeBlock } from '../src/modules/commands/code-block-keys';
import { CreatedDate, dateLink, fillActiveNote, isOwnEdit, ModifiedDate } from '../src/modules/commands/dater';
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
		create: (file: unknown) => handlers.forEach((h) => h(file)),
		workspace: { layoutReady: false, getActiveFile: () => activeFile },
		metadataCache: { getFileCache: (file: TFile) => ({ frontmatter: frontmatter[file.path] }) },
		vault: {
			on: (_: string, h: (file: unknown) => void) => {
				handlers.push(h);
				return { off: () => handlers.splice(handlers.indexOf(h), 1) };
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

	test('modified: set to today once a day, not again while typing', async () => {
		const app = fakeVault();
		const modified = new ModifiedDate(app as AnyApp, () => () => {});
		const file = note('a.md');
		app.frontmatter['a.md'] = { modified: '[[2020-01-01]]' };
		modified.edited(file);
		modified.edited(file);
		await Promise.resolve();
		assert.deepEqual(app.frontmatter['a.md'], { modified: dateLink(Date.now()) });
		assert.equal(app.writes, 1);
		modified.edited(note('b.md'));
		assert.equal(app.writes, 2, 'each note');
	});

	test('fill command adds only missing dates, from the file', async () => {
		const file = note('a.md', DAY, new Date(2026, 1, 1).getTime());
		const app = fakeVault(file);
		app.frontmatter['a.md'] = { created: '[[2020-01-01]]' };
		assert.equal(fillActiveNote(app as AnyApp, true), true);
		fillActiveNote(app as AnyApp, false);
		await new Promise((r) => setTimeout(r));
		assert.deepEqual(app.frontmatter['a.md'], { created: '[[2020-01-01]]', modified: '[[2026-02-01]]' });
		assert.equal(Notice.shown.at(-1), 'Added modified.');
		assert.equal(fillActiveNote(fakeVault(null) as AnyApp, true), false, 'no note open');
	});
});

describe('feature switches', () => {
	function load(settings: Record<string, unknown>) {
		const fake = fakeApp();
		const vault = fakeVault();
		Object.assign(fake.app, { vault: vault.vault, workspace: { ...(fake.app.workspace as object), ...vault.workspace } });
		const p = fakePlugin({ enabled: true, modules: { commands: { enabled: true, settings } } }, fake);
		const mod = p.modules.all.find((m: { id: string }) => m.id === 'commands');
		const toggle = (name: string) => {
			Setting.drawn.length = 0;
			drawDefinitions(mod.settingDefinitions());
			return Setting.drawn.find((s) => s.name === name)?.toggles[0];
		};
		return { p, mod, vault, toggle };
	}

	test('off by default', () => {
		const { mod, vault, toggle } = load({});
		assert.equal(vault.handlers.length, 0);
		assert.equal(toggle('Created date')?.value, false);
		assert.equal(toggle('Modified date')?.value, false);
		assert.equal(mod.settings.createdDate, false);
	});

	test('a switch starts and stops its feature; turning the module off stops it too', async () => {
		const { p, mod, vault, toggle } = load({});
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

	test('a switch changed while the module is off only saves', async () => {
		const { p, mod, vault, toggle } = load({});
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
});

describe('code block switches', () => {
	test('tab and enter switch on separately', async () => {
		const fake = fakeApp();
		const added: unknown[] = [];
		const p = fakePlugin({ enabled: true, modules: { commands: { enabled: true, settings: {} } } }, fake);
		p.registerEditorExtension = (list: unknown[]) => added.push(list);
		const mod = p.modules.all.find((m: { id: string }) => m.id === 'commands');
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
});
