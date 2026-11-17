import type MasterPlugin from '../main';
import type { FeatureModule } from '../modules/feature-module';
import { ModuleSettingTab } from './module-setting-tab';

/**
 * Each module's settings page. Every page always exists, so it can be
 * opened from the Master Plugin page's ⚙ buttons and found by settings
 * search, but its sidebar entry under Master Plugin is shown only while
 * the module's own switch is on.
 */
export class ModuleTabs {
	private readonly tabs = new Map<FeatureModule<object>, ModuleSettingTab>();

	constructor(private readonly plugin: MasterPlugin) {}

	/** Add a page for every module. */
	addAll(): void {
		for (const module of this.plugin.modules.all) {
			const tab = new ModuleSettingTab(this.plugin.app, this.plugin, module);
			// Through the plugin, so Obsidian removes it when the plugin unloads.
			this.plugin.addSettingTab(tab);
			tab.useShortSidebarName();
			this.tabs.set(module, tab);
		}
		this.sync();
	}

	/** Show the sidebar entries of modules switched on, and hide the rest. */
	sync(): void {
		for (const [module, tab] of this.tabs) {
			tab.setSidebarEntryShown(this.plugin.modules.isEnabled(module));
		}
	}
}
