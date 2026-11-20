import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { Notice, TFile } from 'obsidian';
import { CreatedDate, dateLink, fillActiveNote } from '../src/modules/commands/dater';
import { fakeApp, fakePlugin } from './support/fakes';

const DAY = new Date(2026, 0, 5, 23, 30).getTime();

function note(path = 'a.md', ctime = DAY, mtime = DAY): TFile {
	const file = new TFile(path);
	file.stat = { ctime, mtime, size: 0 };
	return file;
}

/** An app whose notes' properties live in `frontmatter`, keyed by path. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function fakeVault(activeFile: TFile | null = null): any {
	const frontmatter: Record<string, Record<string, unknown>> = {};
	const handlers: ((file: unknown) => void)[] = [];
	return {
		frontmatter,
		create: (file: unknown) => handlers.forEach((h) => h(file)),
		workspace: { layoutReady: false, getActiveFile: () => activeFile },
		vault: { on: (_: string, h: (file: unknown) => void) => (handlers.push(h), { off: () => handlers.splice(handlers.indexOf(h), 1) }) },
		fileManager: {
			async processFrontMatter(file: TFile, fn: (fm: Record<string, unknown>) => void) {
				fn((frontmatter[file.path] ??= {}));
			},
		},
	};
}

describe('dater', () => {
	test('dates are [[yyyy-mm-dd]] in local time', () => {
		assert.equal(dateLink(DAY), '[[2026-01-05]]');
	});

	test('created: new notes only, not files reported while the vault loads', async () => {
		const app = fakeVault();
		const created = new CreatedDate(app);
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

	test('fill command adds only missing dates, from the file', async () => {
		const file = note('a.md', DAY, new Date(2026, 1, 1).getTime());
		const app = fakeVault(file);
		app.frontmatter['a.md'] = { created: '[[2020-01-01]]' };
		assert.equal(fillActiveNote(app, true), true);
		fillActiveNote(app, false);
		await new Promise((r) => setTimeout(r));
		assert.deepEqual(app.frontmatter['a.md'], { created: '[[2020-01-01]]', modified: '[[2026-02-01]]' });
		assert.equal(Notice.shown.at(-1), 'Added modified.');
		assert.equal(fillActiveNote(fakeVault(null), true), false, 'no note open');
	});
});

describe('feature switches', () => {
	const load = (settings: Record<string, unknown>) => {
		const fake = fakeApp();
		fake.app.vault = { on: () => ({}) };
		const p = fakePlugin({ enabled: true, modules: { commands: { enabled: true, settings } } }, fake);
		return { p, mod: p.modules.all.find((m: { id: string }) => m.id === 'commands') };
	};

	test('off by default', () => {
		const { mod } = load({});
		assert.equal(mod.running.size, 0);
		assert.deepEqual(mod.settings, { createdDate: false, modifiedDate: false });
	});

	test('switching a feature starts and stops it, and the module stops all', async () => {
		const { p, mod } = load({ createdDate: true });
		assert.deepEqual([...mod.running.keys()], ['createdDate']);
		const created = mod.running.get('createdDate');
		await mod.setFeature({ key: 'createdDate', start: () => created }, false);
		assert.equal(created.unloads, 1);
		assert.equal(mod._children.length, 0);
		await mod.setFeature({ key: 'modifiedDate', start: () => created }, true);
		await p.modules.setEnabled(mod, false);
		assert.equal(created.unloads, 2);
		assert.equal(mod.running.size, 0);
	});
});
