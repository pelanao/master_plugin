import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
	addCommand,
	addRibbonIcon,
	addStatusBarItem,
} from '../src/modules/plugin-parts';
import { fakeApp, type FakeElement } from './support/fakes';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function pluginWith(fake = fakeApp()): any {
	const log: string[] = [];
	const pluginCleanups: (() => void)[] = [];
	return {
		app: fake.app,
		manifest: { id: 'master_plugin', name: 'Master Plugin' },
		log,
		pluginCleanups,
		fake,
		// Like Obsidian's Plugin methods: they also register cleanup on the plugin.
		addCommand(c: { id: string }) {
			log.push('plugin.addCommand');
			c.id = `master_plugin:${c.id}`;
			fake.commands.set(c.id, c as never);
			pluginCleanups.push(() => fake.commands.delete(c.id));
			return c;
		},
		removeCommand(id: string) {
			fake.commands.delete(`master_plugin:${id}`);
		},
		addRibbonIcon() {
			log.push('plugin.addRibbonIcon');
			pluginCleanups.push(() => {});
			return { detached: 0, detach() { this.detached++; } };
		},
		addStatusBarItem() {
			log.push('plugin.addStatusBarItem');
			pluginCleanups.push(() => {});
			return { detached: 0, detach() { this.detached++; } };
		},
	};
}

describe('with Obsidian internals', () => {
	test('commands keep Obsidian\'s ID and name format and are removed', () => {
		const p = pluginWith();
		const cmd = addCommand(p, { id: 'fetch-link-title-paste', name: 'Paste' });
		assert.equal(cmd.value.id, 'master_plugin:fetch-link-title-paste');
		assert.equal(cmd.value.name, 'Master Plugin: Paste');
		assert.ok(p.fake.commands.has(cmd.value.id));
		cmd.remove();
		assert.equal(p.fake.commands.size, 0);
	});

	test('ribbon buttons are removed from Obsidian\'s ribbon list too', () => {
		const p = pluginWith();
		const rib = addRibbonIcon(p, 'rat', 'Do thing', () => {});
		assert.ok(p.fake.ribbonActions.has('master_plugin:Do thing'));
		rib.remove();
		assert.equal(p.fake.ribbonActions.size, 0);
		assert.equal((rib.value as unknown as FakeElement).detached, 1);
	});

	test('status bar items get the plugin class and are removed', () => {
		const p = pluginWith();
		const bar = addStatusBarItem(p);
		const el = bar.value as unknown as FakeElement;
		assert.deepEqual(el.classes, ['plugin-master_plugin']);
		bar.remove();
		assert.equal(el.detached, 1);
	});

	test('switching a module on and off repeatedly leaves nothing on the plugin', () => {
		const p = pluginWith();
		for (let i = 0; i < 3; i++) {
			addCommand(p, { id: 'x', name: 'X' }).remove();
			addRibbonIcon(p, 'rat', 'T', () => {}).remove();
			addStatusBarItem(p).remove();
		}
		assert.equal(p.pluginCleanups.length, 0);
		assert.deepEqual(p.log, []);
	});
});

describe('without Obsidian internals (fallback)', () => {
	test('uses the plugin methods and still removes things', () => {
		const p = pluginWith(fakeApp(false));
		const original = { id: 'x', name: 'X' };
		const cmd = addCommand(p, original);
		assert.equal(original.id, 'x', 'caller\'s object not changed');
		assert.ok(p.fake.commands.has('master_plugin:x'));
		cmd.remove();
		assert.equal(p.fake.commands.size, 0);

		const rib = addRibbonIcon(p, 'rat', 'T', () => {});
		rib.remove();
		assert.equal((rib.value as unknown as FakeElement).detached, 1);
		assert.deepEqual(p.log, ['plugin.addCommand', 'plugin.addRibbonIcon']);
	});
});
