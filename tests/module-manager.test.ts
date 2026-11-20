import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { fakeApp, fakePlugin, savedWith } from './support/fakes';

describe('loading', () => {
	test('merges saved settings over the module\'s defaults', () => {
		const p = fakePlugin({
			enabled: true,
			modules: {
				'fetch-link-title': { enabled: true, settings: { maxTitleLength: 30 } },
			},
		});
		const mod = p.modules.all[0];
		assert.equal(mod.id, 'fetch-link-title');
		assert.equal(mod.settings.maxTitleLength, 30);
		assert.equal(mod.settings.enhancePaste, true, 'missing ones from defaults');
		assert.ok(p.modules.isRunning(mod));
	});

	test('a title length saved before its switch keeps working', () => {
		const load = (saved: Record<string, unknown>) =>
			fakePlugin({
				enabled: true,
				modules: { 'fetch-link-title': { enabled: true, settings: saved } },
			}).modules.all[0].settings;
		assert.deepEqual(
			[load({ maxTitleLength: 30 }).limitTitleLength, load({ maxTitleLength: 30 }).maxTitleLength],
			[true, 30],
		);
		assert.deepEqual(
			[load({ maxTitleLength: 0 }).limitTitleLength, load({ maxTitleLength: 0 }).maxTitleLength],
			[false, 100],
			'0 meant no limit',
		);
		assert.equal(load({ limitTitleLength: false, maxTitleLength: 30 }).limitTitleLength, false);
		assert.equal(load({}).limitTitleLength, false, 'off on a fresh install');
	});

	test('line breaks to keep saved before their switch keep working', () => {
		const load = (saved: Record<string, unknown>) => {
			const { keepTrailingLines, trailingLinesToKeep } = fakePlugin({
				enabled: true,
				modules: { 'trim-whitespace': { enabled: true, settings: saved } },
			}).modules.all.find((m) => m.id === 'trim-whitespace')!.settings as Record<string, unknown>;
			return [keepTrailingLines, trailingLinesToKeep];
		};
		assert.deepEqual(load({ trailingLinesToKeep: 0 }), [false, 1], '0 meant none');
		assert.deepEqual(load({ trailingLinesToKeep: 2 }), [true, 2]);
		assert.deepEqual(load({ trailingLinesToKeep: 40 }), [true, 5], 'above the new maximum');
		assert.deepEqual(load({ keepTrailingLines: false, trailingLinesToKeep: 3 }), [false, 3]);
		assert.deepEqual(load({}), [false, 1], 'off on a fresh install');
	});

	test('fresh install: modules start off', () => {
		const p = fakePlugin({ enabled: true, modules: {} });
		assert.equal(p.children.size, 0);
		assert.equal(p.modules.isEnabled(p.modules.all[0]), false);
	});

	test('master switch saved off: nothing starts', () => {
		const p = fakePlugin(savedWith(true, false));
		assert.equal(p.children.size, 0);
	});
});

describe('switches', () => {
	test('master switch pauses and resumes, keeping each module\'s own choice', async () => {
		const p = fakePlugin(savedWith(true));
		const mod = p.modules.all[0];

		await p.modules.setMasterEnabled(false);
		assert.ok(!p.modules.isRunning(mod));
		assert.equal(mod.unloads, 1);
		assert.equal(p.modules.isEnabled(mod), true, 'own switch remembered');
		assert.equal(p.settings.enabled, false, 'saved');

		await p.modules.setMasterEnabled(true);
		assert.ok(p.modules.isRunning(mod));
		assert.equal(mod.loads, 2);
	});

	test('a module can\'t start while the master switch is off', async () => {
		const p = fakePlugin(savedWith(false, false));
		const mod = p.modules.all[0];
		await p.modules.setEnabled(mod, true);
		assert.ok(!p.modules.isRunning(mod));
		assert.equal(p.modules.isEnabled(mod), true);
	});

	test('setting the same value twice does nothing', async () => {
		const p = fakePlugin(savedWith(true));
		const mod = p.modules.all[0];
		const saves = p.saves;
		await p.modules.setMasterEnabled(true);
		await p.modules.setEnabled(mod, true);
		assert.equal(mod.loads, 1);
		assert.equal(p.saves, saves);
	});

	test('listeners hear every change', async () => {
		const p = fakePlugin(savedWith(true));
		let calls = 0;
		p.modules.onChange(() => calls++);
		await p.modules.setEnabled(p.modules.all[0], false);
		await p.modules.setMasterEnabled(false);
		assert.equal(calls, 2);
	});
});

describe('module cleanup', () => {
	test('turning a module off removes its commands', async () => {
		const p = fakePlugin(savedWith(true));
		const ids = [...p.fake.commands.keys()];
		assert.ok(ids.includes('master_plugin:fetch-link-title-paste'), ids.join());
		await p.modules.setEnabled(p.modules.all[0], false);
		assert.equal(p.fake.commands.size, 0);
	});

	test('commands and their default hotkeys are listed even if the module never ran', () => {
		const p = fakePlugin(savedWith(false));
		const mod = p.modules.all[0];
		const commands = mod.hotkeyCommands();
		const plain = commands.find((c: { id: string }) => c.id === 'master_plugin:fetch-link-title-plain-paste');
		assert.ok(plain, JSON.stringify(commands));
		assert.equal(plain.name, 'Paste without fetching title');
		assert.equal(plain.searchName, 'Master Plugin: Paste without fetching title');
		assert.deepEqual(plain.defaultHotkeys, [{ modifiers: ['Mod', 'Shift'], key: 'v' }]);
		assert.equal(p.fake.commands.size, 0, 'nothing registered while off');
	});

	test('listed IDs match the registered ones', async () => {
		const p = fakePlugin(savedWith(true));
		const listed = p.modules.all[0].hotkeyCommands().map((c: { id: string }) => c.id).sort();
		assert.deepEqual(listed, [...p.fake.commands.keys()].sort());
	});

	test('related commands use their name from Obsidian', () => {
		const fake = fakeApp();
		(fake.app.commands as Record<string, unknown>).commands = {
			'editor:save-file': { id: 'editor:save-file', name: 'Save current file' },
		};
		const p = fakePlugin({ enabled: true, modules: {} }, fake);
		const trim = p.modules.all.find((m: { id: string }) => m.id === 'trim-whitespace');
		assert.deepEqual(trim.hotkeyCommands(), [
			{ id: 'editor:save-file', name: 'Save current file', searchName: 'Save current file', related: true },
		]);
	});
});
