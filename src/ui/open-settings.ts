import type { App, Plugin } from 'obsidian';

/*
 * The settings window and a tab's sidebar item work but aren't in
 * Obsidian's public typings, so they're described here and every use is
 * guarded: if a future version changes them, the button does less
 * instead of throwing an error.
 */
interface SettingsWindow {
	open(): void;
	/** Opens a tab and returns it, or undefined if no tab has that ID. */
	openTabById(
		id: string,
	): { navEl?: HTMLElement; setQuery?(query: string): void } | undefined;
}

/** Open the Hotkeys settings page filtered to `query`. */
export function openHotkeys(app: App, query: string): void {
	const setting = (app as App & { setting?: SettingsWindow }).setting;
	if (!setting) return;
	setting.open();
	setting.openTabById('hotkeys')?.setQuery?.(query);
}

/** The scrollable part of the settings sidebar. */
const SIDEBAR_SCROLL_AREA = '.vertical-tab-header-group-container';

/**
 * Open the Obsidian settings window on this plugin's tab, with the
 * sidebar scrolled so the plugin's entry is in view.
 */
export function openPluginSettings(plugin: Plugin): void {
	openSettingsTab(plugin.app, plugin.manifest.id);
}

/**
 * Open the settings window (if it isn't already) on the tab with
 * `tabId`, and scroll the sidebar to that tab's entry.
 */
export function openSettingsTab(app: App, tabId: string): void {
	const setting = (app as App & { setting?: SettingsWindow }).setting;
	if (!setting) return;
	setting.open(); // Does nothing if the window is already open.
	const navEl = setting.openTabById(tabId)?.navEl;
	if (!navEl) return;

	// Obsidian finishes setting up the window (focus, layout) after
	// open() returns, so scroll once that's done: after the next frame
	// has been drawn.
	window.requestAnimationFrame(() =>
		window.setTimeout(() => centerInSidebar(navEl), 0),
	);
}

/** Scroll the settings sidebar so `navEl` sits in the middle of it. */
function centerInSidebar(navEl: HTMLElement): void {
	const scrollArea = navEl.closest<HTMLElement>(SIDEBAR_SCROLL_AREA);
	if (!scrollArea) {
		navEl.scrollIntoView({ block: 'center' });
		return;
	}
	const area = scrollArea.getBoundingClientRect();
	const item = navEl.getBoundingClientRect();
	scrollArea.scrollTop +=
		item.top - area.top - (area.height - item.height) / 2;
}

/**
 * Centre `navEl` in the settings sidebar if it's out of view or within
 * one entry's height of an edge, where the sidebar's fade covers it.
 */
export function revealInSidebar(navEl: HTMLElement): void {
	const scrollArea = navEl.closest<HTMLElement>(SIDEBAR_SCROLL_AREA);
	if (!scrollArea) return;
	const area = scrollArea.getBoundingClientRect();
	const item = navEl.getBoundingClientRect();
	if (item.top - item.height < area.top || item.bottom + item.height > area.bottom) {
		centerInSidebar(navEl);
	}
}
