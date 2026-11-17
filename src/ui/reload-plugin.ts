import { App, Notice, Plugin } from 'obsidian';

/*
 * Obsidian's plugin manager and settings window aren't in the public
 * typings. These are the same calls the Community plugins toggle makes
 * (checked against Obsidian 1.15.1), without saving anything to the
 * enabled-plugins list.
 */
interface PluginManager {
	disablePlugin?(id: string): Promise<void>;
	enablePlugin?(id: string): Promise<boolean>;
	loadManifest?(dir: string): Promise<void>;
}

interface SettingsTab {
	id?: string;
	containerEl?: HTMLElement;
	navEl?: HTMLElement;
}

interface SettingsWindow {
	activeTab?: SettingsTab | null;
	openTabById?(id: string): SettingsTab | null | undefined;
}

/** The scrollable part of the settings sidebar. */
const SIDEBAR_SCROLL_AREA = '.vertical-tab-header-group-container';

/**
 * Turn the plugin off and on again, so Obsidian loads the latest
 * main.js, styles.css and manifest.json from disk.
 *
 * Reloading replaces the plugin's settings pages with new ones, so the
 * open page and the sidebar would jump back to the top. The page that
 * was open is reopened, and both scroll positions are put back.
 */
export async function reloadPlugin(plugin: Plugin): Promise<void> {
	// Keep what's needed afterwards: `plugin` is the old copy once unloaded.
	const app: App = plugin.app;
	const { id, dir } = plugin.manifest;
	const manager = (app as App & { plugins?: PluginManager }).plugins;
	const setting = (app as App & { setting?: SettingsWindow }).setting;

	if (!manager?.disablePlugin || !manager.enablePlugin) {
		new Notice(
			"Couldn't reload here. Turn the plugin off and on in community plugins settings.",
		);
		return;
	}

	const before = rememberSettingsView(setting, id);

	await manager.disablePlugin(id);
	if (dir && manager.loadManifest) await manager.loadManifest(dir);
	const loaded = await manager.enablePlugin(id);

	if (!loaded) {
		new Notice(
			"Master plugin didn't load. Check the developer console for errors.",
		);
		return;
	}
	new Notice('Master plugin reloaded.');
	if (setting && before) restoreSettingsView(setting, before);
}

interface SettingsView {
	tabId: string;
	pageTop: number;
	sidebarTop: number | null;
}

/** Which of this plugin's pages is open, and how far both areas are scrolled. */
function rememberSettingsView(
	setting: SettingsWindow | undefined,
	pluginId: string,
): SettingsView | null {
	const tab = setting?.activeTab;
	const tabId = tab?.id;
	// Only this plugin's own pages are replaced by a reload.
	if (!tab || !tabId || !(tabId === pluginId || tabId.startsWith(`${pluginId}:`))) {
		return null;
	}
	return {
		tabId,
		pageTop: tab.containerEl?.scrollTop ?? 0,
		sidebarTop:
			tab.navEl?.closest<HTMLElement>(SIDEBAR_SCROLL_AREA)?.scrollTop ?? null,
	};
}

function restoreSettingsView(setting: SettingsWindow, view: SettingsView): void {
	const tab = setting.openTabById?.(view.tabId);
	if (!tab) return;
	const apply = () => {
		if (tab.containerEl) tab.containerEl.scrollTop = view.pageTop;
		const sidebar = tab.navEl?.closest<HTMLElement>(SIDEBAR_SCROLL_AREA);
		if (sidebar && view.sidebarTop !== null) sidebar.scrollTop = view.sidebarTop;
	};
	apply();
	// Again once the new page has been laid out, in case it wasn't yet.
	window.requestAnimationFrame(apply);
}
