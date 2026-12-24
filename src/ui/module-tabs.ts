import type MasterPlugin from '../main';
import { ModuleSettingTab } from './module-setting-tab';

/**
 * Each module's settings page. Every page always exists, so it can be
 * opened from the Master Plugin page's ⚙ buttons, but it's listed under
 * Master Plugin in the sidebar only while the module's own switch is on.
 */
export class ModuleTabs {
	private readonly tabs: ModuleSettingTab[] = [];

	constructor(private readonly plugin: MasterPlugin) {}

	/** Add a page for every module. */
	addAll(): void {
		for (const module of this.plugin.modules.all) {
			const tab = new ModuleSettingTab(this.plugin.app, this.plugin, module);
			// Through the plugin, so Obsidian removes it when the plugin unloads.
			this.plugin.addSettingTab(tab);
			tab.useShortSidebarName();
			this.tabs.push(tab);
		}
		this.sync();
	}

	/** Show the sidebar entries of modules switched on, and hide the rest. */
	sync(): void {
		for (const tab of this.tabs) tab.refreshSidebarEntry();
	}
}
