/*
 * Fake versions of the Obsidian objects the plugin talks to. They record
 * what happened instead of drawing anything, so tests can check it.
 * Behaviour follows Obsidian 1.15.1 where it matters (noted inline).
 */

import { ModuleManager } from '../../src/modules/module-manager';

export interface FakeNavEl {
	shown: boolean;
	title: { text: string; setText(text: string): void };
	toggle(shown: boolean): void;
	querySelector(): FakeNavEl['title'];
}

/** A settings sidebar item: `toggle` shows or hides it. */
export function fakeNavEl(): FakeNavEl {
	const title = {
		text: '',
		setText(text: string) {
			title.text = text;
		},
	};
	const el: FakeNavEl = {
		shown: true,
		title,
		toggle(shown) {
			el.shown = shown;
		},
		querySelector: () => title,
	};
	return el;
}

export interface FakeElement {
	detached: number;
	classes: string[];
	detach(): void;
	addClass(cls: string): void;
}

export function fakeElement(): FakeElement {
	const el: FakeElement = {
		detached: 0,
		classes: [],
		detach() {
			el.detached++;
		},
		addClass(cls) {
			el.classes.push(cls);
		},
	};
	return el;
}

export interface FakeApp {
	commands: Map<string, { id: string; name: string }>;
	ribbonActions: Set<string>;
	/** The app object handed to the plugin. */
	app: Record<string, unknown>;
}

/** An app with Obsidian's internal command, ribbon and status bar parts. */
export function fakeApp(withInternals = true): FakeApp {
	const commands = new Map<string, { id: string; name: string }>();
	const ribbonActions = new Set<string>();
	const stored = new Map<string, unknown>();
	const app: Record<string, unknown> = {
		loadLocalStorage: (key: string) => stored.get(key) ?? null,
		saveLocalStorage: (key: string, value: unknown) => stored.set(key, value),
		workspace: {
			on: () => ({}),
			offref() {},
			getLeavesOfType: () => [],
			onLayoutReady() {},
			updateOptions() {},
		} };
	if (withInternals) {
		app.commands = {
			commands: {},
			addCommand: (c: { id: string; name: string }) => commands.set(c.id, c),
			removeCommand: (id: string) => commands.delete(id),
		};
		(app.workspace as Record<string, unknown>).leftRibbon = {
			addRibbonItemButton: (id: string) => {
				ribbonActions.add(id);
				return fakeElement();
			},
			removeRibbonAction: (id: string) => ribbonActions.delete(id),
		};
		app.statusBar = { registerStatusBarItem: () => fakeElement() };
	}
	return { commands, ribbonActions, app };
}

export interface SavedSettings {
	enabled: boolean;
	modules: Record<string, { enabled: boolean; settings: Record<string, unknown> }>;
}

/**
 * A plugin with a real ModuleManager, loaded with `saved` settings.
 * Records children, settings tabs and saves.
 */
// The fake only has the members the code under test uses.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function fakePlugin(saved: SavedSettings, fake = fakeApp()): any {
	const children = new Set<unknown>();
	const tabs: { navEl?: FakeNavEl }[] = [];
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	const plugin: any = {
		app: fake.app,
		manifest: { id: 'master_plugin', name: 'Master Plugin' },
		settings: saved,
		saves: 0,
		children,
		tabs,
		fake,
		addChild(c: { load(): void }) {
			if (children.has(c)) throw new Error('child added twice');
			children.add(c);
			c.load();
		},
		removeChild(c: { unload(): void }) {
			if (!children.has(c)) throw new Error('removed a non-child');
			children.delete(c);
			c.unload();
		},
		/** Like Obsidian: what the plugin registered, reread on Workspace.updateOptions. */
		editorExtensions: [] as unknown[],
		registerEditorExtension(extension: unknown) {
			plugin.editorExtensions.push(extension);
		},
		cleanups: [] as (() => void)[],
		register(cleanup: () => void) {
			plugin.cleanups.push(cleanup);
		},
		// Like Obsidian: builds the sidebar item when the tab is added.
		addSettingTab(tab: { navEl?: FakeNavEl }) {
			tab.navEl = fakeNavEl();
			tabs.push(tab);
		},
		async saveSettings() {
			plugin.saves++;
		},
		/**
		 * Like Obsidian 1.15.1's Component.unload: each child in turn, newest
		 * first, then the plugin's own cleanups, which remove its settings
		 * tabs. An error stops it there, as in Obsidian.
		 */
		unload() {
			for (const c of [...children].reverse() as { unload(): void }[]) {
				children.delete(c);
				c.unload();
			}
			for (const cleanup of plugin.cleanups.splice(0)) cleanup();
			tabs.length = 0;
		},
	};
	plugin.modules = new ModuleManager(plugin);
	plugin.modules.loadAll();
	return plugin;
}

/** Saved settings with Fetch link title on or off. */
export function savedWith(fetchOn: boolean, masterOn = true): SavedSettings {
	return {
		enabled: masterOn,
		modules: { 'fetch-link-title': { enabled: fetchOn, settings: {} } },
	};
}
