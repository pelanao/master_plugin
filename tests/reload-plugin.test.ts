import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { addReloadCommand, reloadPlugin } from '../src/ui/reload-plugin';
import { Notice, Scope } from './support/obsidian-stub';

/*
 * The Reload button: Obsidian's plugin manager and settings window are
 * faked. Reloading replaces the plugin's settings pages, so the new page
 * must get the old page's scroll positions back.
 */

/** A settings page as the settings window sees it. */
function fakeTab(id: string, pageTop: number, sidebar: { scrollTop: number }) {
	return {
		id,
		containerEl: { scrollTop: pageTop },
		navEl: { closest: () => sidebar },
	};
}

function setup(activeTabId: string) {
	const calls: string[] = [];
	const sidebar = { scrollTop: 340 };
	const setting = {
		activeTab: fakeTab(activeTabId, 520, sidebar) as ReturnType<typeof fakeTab> | null,
		// After the reload, the new page starts at the top, and so does the sidebar.
		openTabById(id: string) {
			calls.push(`open ${id}`);
			sidebar.scrollTop = 0;
			const tab = fakeTab(id, 0, sidebar);
			setting.activeTab = tab;
			return tab;
		},
	};
	/** A note scrolled to line 120, which loses its scroll while the plugin is off, and a tab not loaded yet. */
	const note = { isDeferred: false, scroll: 120, getEphemeralState: () => ({ scroll: note.scroll }), setEphemeralState: (state: { scroll: number }) => void (note.scroll = state.scroll) };
	const deferred = { isDeferred: true, getEphemeralState: () => ({}), setEphemeralState: () => calls.push('deferred restored') };
	const app = {
		setting,
		workspace: { iterateAllLeaves: (each: (leaf: unknown) => void) => [note, deferred].forEach(each) },
		plugins: {
			disablePlugin: async (id: string) => {
				calls.push(`disable ${id}`);
				note.scroll = 0;
			},
			loadManifest: async (dir: string) => {
				calls.push(`manifest ${dir}`);
			},
			enablePlugin: async (id: string) => {
				calls.push(`enable ${id}`);
				return true;
			},
		},
	};
	const plugin = { app, manifest: { id: 'master_plugin', dir: '.obsidian/plugins/master_plugin' } };
	(globalThis as Record<string, unknown>).window = {
		requestAnimationFrame: (cb: () => void) => cb(),
	};
	return { plugin, setting, sidebar, calls, note };
}

afterEach(() => {
	delete (globalThis as Record<string, unknown>).window;
	Notice.shown = [];
});

test('reloads without saving the enabled-plugins list, re-reading the manifest', async () => {
	const s = setup('master_plugin');
	await reloadPlugin(s.plugin as never);
	assert.deepEqual(s.calls, [
		'disable master_plugin',
		'manifest .obsidian/plugins/master_plugin',
		'enable master_plugin',
		'open master_plugin',
	]);
	assert.deepEqual(Notice.shown, ['Master plugin reloaded.']);
});

test('the page that was open comes back at the same scroll positions', async () => {
	const s = setup('master_plugin');
	await reloadPlugin(s.plugin as never);
	assert.equal(s.setting.activeTab?.containerEl.scrollTop, 520, 'page scroll kept');
	assert.equal(s.sidebar.scrollTop, 340, 'sidebar scroll kept, not re-centred');
});

test('a feature\'s page is reopened if that was the one open', async () => {
	const s = setup('master_plugin:fetch-link-title');
	await reloadPlugin(s.plugin as never);
	assert.equal(s.calls.at(-1), 'open master_plugin:fetch-link-title');
	assert.equal(s.setting.activeTab?.containerEl.scrollTop, 520);
});

test('another plugin\'s page is left alone', async () => {
	const s = setup('hotkeys');
	await reloadPlugin(s.plugin as never);
	assert.ok(!s.calls.some((c) => c.startsWith('open')), 'nothing reopened or scrolled');
});

test('a failed load says so and reopens nothing', async () => {
	const s = setup('master_plugin');
	s.plugin.app.plugins.enablePlugin = async () => false;
	await reloadPlugin(s.plugin as never);
	assert.match(Notice.shown[0] ?? '', /didn't load/);
	assert.ok(!s.calls.some((c) => c.startsWith('open')));
});

test('the Reload plugin hotkey (Cmd+Shift+R) also works in settings, and goes on unload', async () => {
	const s = setup('master_plugin');
	const scope = new Scope();
	const unloads: (() => void)[] = [];
	const commands: { id: string; hotkeys?: unknown }[] = [];
	const hotkeyManager = {
		getHotkeys: () => undefined,
		getDefaultHotkeys: () => [{ modifiers: ['Mod', 'Shift'], key: 'r' }],
		setHotkeys() {},
		removeHotkeys() {},
		save: async () => {},
	};
	Object.assign(s.setting, { scope });
	Object.assign(s.plugin.app, { hotkeyManager });
	const plugin = Object.assign(s.plugin, {
		addCommand: (c: { id: string }) => (commands.push(c), { ...c, id: `master_plugin:${c.id}` }),
		register: (undo: () => void) => unloads.push(undo),
	});
	addReloadCommand(plugin as never);
	assert.deepEqual(commands[0]?.hotkeys, [{ modifiers: ['Mod', 'Shift'], key: 'r' }]);
	const press = (modifiers: string, vkey: string) =>
		scope.handlers.reduce<false | undefined>((r, h) => r ?? (h.func({} as KeyboardEvent, { modifiers, vkey }) as false | undefined), undefined);
	assert.equal(press('Meta,Shift', 'R'), false, 'handled in settings');
	await new Promise((r) => setTimeout(r));
	assert.equal(s.calls[0], 'disable master_plugin');
	assert.equal(press('Meta', 'R'), undefined, 'other keys are left alone');
	for (const undo of unloads) undo();
	assert.equal(scope.handlers.length, 0);
});

test('open tabs get their scroll back: notes lose their viewers while the plugin is off', async () => {
	const { plugin, calls, note } = setup('other-plugin');
	await reloadPlugin(plugin as never);
	assert.equal(note.scroll, 120);
	assert.ok(!calls.includes('deferred restored'), 'a tab not loaded yet keeps its own');
});
