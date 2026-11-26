import { App, Component, Notice, Scope, setIcon, setTooltip } from 'obsidian';
import { revealInSidebar, stopSidebarMomentum } from '../../ui/open-settings';
import { addSettingsHotkey } from '../../ui/settings-hotkey';

/*
 * Back and forward arrows in the settings window's title bar, going
 * through the settings pages opened, like a browser. They go where
 * Obsidian's own title bar styles them (`titlebar-button mod-back` and
 * `mod-forward` in its left button container), greyed out when there's
 * nowhere to go. Only a settings window of its own has a title bar: the
 * in-app settings modal hides its header.
 *
 * The same goes for the hotkeys of two commands (Option+← and Option+→ unless
 * changed). Settings have their own keys, without the app's hotkeys, so
 * the settings window runs these itself.
 *
 * Settings pages open through the settings window's `openTab`, also each
 * time the window opens with a new title bar, so it's wrapped to note each
 * page and add the arrows; not in Obsidian's public typings, checked
 * against Obsidian 1.15.1.
 *
 * The history is kept in the window's sessionStorage, so it survives
 * reloading the plugin or the app, and is gone when the window closes.
 */

interface SavedHistory {
	back: string[];
	forward: string[];
	current: string | null;
}

/** Most pages kept, counting the one shown, as in a Chrome tab. */
export const MAX_PAGES = 50;

/** Pages visited, by settings tab ID. */
export class SettingsHistory {
	private readonly back: string[];
	private forward: string[];
	private current: string | null;

	/** Start from a saved history; anything else starts empty. */
	constructor(saved?: unknown) {
		const valid = isSavedHistory(saved);
		this.back = valid ? saved.back : [];
		this.forward = valid ? saved.forward : [];
		this.current = valid ? saved.current : null;
	}

	get saved(): SavedHistory {
		return { back: [...this.back], forward: [...this.forward], current: this.current };
	}

	/** A page was opened by other means than the arrows. */
	visit(id: string): void {
		if (id === this.current) return;
		if (this.current !== null) this.back.push(this.current);
		// The shown page counts towards the cap, and a visit leaves no forward pages.
		if (this.back.length >= MAX_PAGES) this.back.splice(0, this.back.length - MAX_PAGES + 1);
		this.forward = [];
		this.current = id;
	}

	get canGoBack(): boolean {
		return this.back.length > 0;
	}

	get canGoForward(): boolean {
		return this.forward.length > 0;
	}

	/** The page to show going back (-1) or forward (1), or null if there's none. */
	go(dir: -1 | 1): string | null {
		const [from, to] = dir < 0 ? [this.back, this.forward] : [this.forward, this.back];
		const id = from.pop();
		if (id === undefined) return null;
		if (this.current !== null) to.push(this.current);
		this.current = id;
		return id;
	}
}

function isSavedHistory(value: unknown): value is SavedHistory {
	const ids = (list: unknown) => Array.isArray(list) && list.every((id) => typeof id === 'string');
	const h = value as Partial<SavedHistory> | null;
	return typeof h === 'object' && h !== null && ids(h.back) && ids(h.forward) &&
		(h.current === null || typeof h.current === 'string');
}

/** The saved history, or undefined if there's none or storage can't be read. */
function loadHistory(key: string): unknown {
	try {
		const json = window.sessionStorage.getItem(key);
		return json === null ? undefined : JSON.parse(json);
	} catch {
		return undefined;
	}
}

function saveHistory(key: string, history: SettingsHistory): void {
	try {
		window.sessionStorage.setItem(key, JSON.stringify(history.saved));
	} catch {
		// Without storage, the history just won't outlive a reload.
	}
}

interface SettingTab {
	id: string;
	/** The page, which is also its scroll area. */
	containerEl?: HTMLElement;
	/** The page's entry in the settings sidebar. */
	navEl?: HTMLElement;
}
export interface SettingsWindow {
	activeTab: SettingTab | null;
	/** Keys while settings are open. */
	scope: Scope;
	openTab: (this: SettingsWindow, tab: SettingTab) => void;
	openTabById: (this: SettingsWindow, id: string) => unknown;
	/** The settings window, when it's open in a window of its own. */
	getPopoutWindow: () => Window | null;
}

/** The switches under Settings navigation, read when they're needed. */
export interface SettingsNavOptions {
	stopGlide: boolean;
	rememberScroll: boolean;
}

/** Frames to keep trying to scroll a page back, while it's still being drawn. */
const SCROLL_TRIES = 10;

/** Full IDs of the back and forward commands. */
export interface SettingsNavCommands {
	back: string;
	forward: string;
}

export class SettingsNav extends Component {
	private readonly history: SettingsHistory;
	private settingsWindow: SettingsWindow | null = null;
	/** Set while the arrows or hotkeys open a page, which isn't a new visit. */
	private goingTo = false;
	/** How far down each page was when it was left, by settings tab ID. */
	private readonly scrollTops = new Map<string, number>();

	constructor(
		private readonly app: App,
		private readonly commands: SettingsNavCommands,
		/** Where the history is kept in sessionStorage. */
		private readonly storageKey: string,
		private readonly options: () => SettingsNavOptions,
	) {
		super();
		this.history = new SettingsHistory(loadHistory(storageKey));
	}

	private visit(id: string): void {
		this.history.visit(id);
		saveHistory(this.storageKey, this.history);
	}

	/** Go back (-1) or forward (1); with `checking`, only say whether there's a page to go to. */
	go(dir: -1 | 1, checking = false): boolean {
		const settingsWindow = this.settingsWindow;
		const can = settingsWindow !== null && (dir < 0 ? this.history.canGoBack : this.history.canGoForward);
		if (checking || !can) return can;
		const id = this.history.go(dir);
		if (id === null) return false;
		saveHistory(this.storageKey, this.history);
		this.goingTo = true;
		try {
			settingsWindow.openTabById(id);
		} finally {
			this.goingTo = false;
		}
		const { stopGlide, rememberScroll } = this.options();
		const tab = settingsWindow.activeTab;
		if (tab?.navEl) {
			revealInSidebar(tab.navEl);
			if (stopGlide) stopSidebarMomentum(tab.navEl); // After revealing, so it holds the entry in view.
		}
		const scrollTop = this.scrollTops.get(id);
		if (rememberScroll && tab?.containerEl && scrollTop !== undefined) scrollBack(tab.containerEl, scrollTop);
		return true;
	}

	onload(): void {
		const settings = (this.app as App & { setting?: Partial<SettingsWindow> }).setting;
		const methods = ['openTab', 'openTabById', 'getPopoutWindow'] as const;
		if (!settings?.scope || methods.some((m) => typeof settings[m] !== 'function')) {
			new Notice("Settings navigation: couldn't find Obsidian's settings window.");
			return;
		}
		const settingsWindow = (this.settingsWindow = settings as SettingsWindow);
		const { history } = this;
		if (settingsWindow.activeTab) this.visit(settingsWindow.activeTab.id);

		let arrows: HTMLElement[] = [];
		const update = () => {
			const [backEl, forwardEl] = arrows;
			if (backEl) backEl.ariaDisabled = String(!history.canGoBack);
			if (forwardEl) forwardEl.ariaDisabled = String(!history.canGoForward);
		};
		const arrow = (bar: HTMLElement, cls: string, icon: string, label: string, dir: -1 | 1) => {
			const el = bar.createDiv(`titlebar-button clickable-icon master-plugin-settings-nav ${cls}`);
			setIcon(el, icon);
			setTooltip(el, label);
			el.addEventListener('click', () => this.go(dir));
			return el;
		};
		const showArrows = () => {
			const bar = settingsWindow
				.getPopoutWindow()
				?.document.querySelector<HTMLElement>('.titlebar-button-container.mod-left');
			if (bar && arrows[0]?.parentElement !== bar) {
				for (const el of arrows) el.remove();
				arrows = [
					arrow(bar, 'mod-back', 'arrow-left', 'Navigate back', -1),
					arrow(bar, 'mod-forward', 'arrow-right', 'Navigate forward', 1),
				];
			}
			update();
		};
		showArrows();

		const removeKeys = [
			addSettingsHotkey(this.app, settingsWindow.scope, this.commands.back, () => this.go(-1)),
			addSettingsHotkey(this.app, settingsWindow.scope, this.commands.forward, () => this.go(1)),
		];

		const originalOpenTab = settingsWindow.openTab;
		const visit = (id: string) => {
			if (!this.goingTo) this.visit(id);
		};
		const scrollTops = this.scrollTops;
		const openTab = function (this: SettingsWindow, tab: SettingTab) {
			const leaving = this.activeTab;
			if (leaving?.containerEl) scrollTops.set(leaving.id, leaving.containerEl.scrollTop);
			originalOpenTab.call(this, tab);
			visit(tab.id);
			showArrows();
		};
		settingsWindow.openTab = openTab;
		this.register(() => {
			for (const el of arrows) el.remove();
			for (const remove of removeKeys) remove();
			this.settingsWindow = null;
			// If another plugin wrapped it after us, leave its wrapper; ours then only notes pages.
			if (settingsWindow.openTab === openTab) settingsWindow.openTab = originalOpenTab;
		});
	}
}

/**
 * Scroll a page back to `scrollTop`. A page may still be drawing its rows
 * when it opens, too short to scroll that far yet, so this tries again on
 * the next frames until it gets there.
 */
function scrollBack(pageEl: HTMLElement, scrollTop: number, tries = SCROLL_TRIES): void {
	pageEl.scrollTop = scrollTop;
	if (Math.abs(pageEl.scrollTop - scrollTop) >= 1 && tries > 1) {
		pageEl.win.requestAnimationFrame(() => scrollBack(pageEl, scrollTop, tries - 1));
	}
}

/** Whether the settings window is open and has the keyboard. */
function settingsFocused(app: App): boolean {
	const containerEl = (app as App & { setting?: { containerEl?: HTMLElement } }).setting?.containerEl;
	return Boolean(containerEl?.isConnected && containerEl.doc.hasFocus());
}

/*
 * Obsidian's hotkeys take their key wherever the app is focused, even
 * when the command can't run, so Option+← would no longer move the
 * cursor by word in notes. Its hotkeys skip a command `findCommand`
 * doesn't find, so for these commands it finds nothing unless settings
 * have the keyboard. They stay listed (Hotkeys page, command palette
 * list them from `commands` itself). Keys pressed in settings go to
 * settings' own scope, which runs them. `app.commands` isn't in
 * Obsidian's public typings; checked against Obsidian 1.15.1. Returns
 * the undo.
 */
export function onlyInSettings(app: App, ids: string[]): () => void {
	const commands = (app as App & { commands?: { findCommand?: (this: unknown, id: string) => unknown } }).commands;
	const original = commands?.findCommand;
	if (!commands || !original) return () => {};
	const findCommand = (id: string) => (ids.includes(id) && !settingsFocused(app) ? undefined : original.call(commands, id));
	commands.findCommand = findCommand;
	return () => {
		// If another plugin wrapped it after us, leave its wrapper; ours then only adds the check.
		if (commands.findCommand === findCommand) commands.findCommand = original;
	};
}
