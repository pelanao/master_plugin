import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { EditorState } from '@codemirror/state';
import { Notice, Setting, TFile } from 'obsidian';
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
