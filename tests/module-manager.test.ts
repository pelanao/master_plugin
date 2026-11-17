import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { fakePlugin, savedWith } from './support/fakes';

describe('loading', () => {
	test('merges saved settings over the module\'s defaults', () => {
		const p = fakePlugin({
			enabled: true,
			modules: {
				'fetch-link-title': { enabled: true, settings: { maxTitleLength: 50 } },
			},
		});
		const mod = p.modules.all[0];
		assert.equal(mod.id, 'fetch-link-title');
		assert.equal(mod.settings.maxTitleLength, 50);
		assert.equal(mod.settings.enhancePaste, true, 'missing ones from defaults');
		assert.ok(p.modules.isRunning(mod));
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

	test('the module remembers its commands while off, for its settings page', async () => {
		const p = fakePlugin(savedWith(true));
		const mod = p.modules.all[0];
		await p.modules.setEnabled(mod, false);
		const names = mod.commands.map((c: { name: string }) => c.name);
		assert.ok(names.includes('Master Plugin: Paste web address with title'), names.join());
	});
});
