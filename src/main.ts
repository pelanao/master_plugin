import { Plugin } from 'obsidian';
import { ModuleManager } from './modules/module-manager';
import { DEFAULT_SETTINGS, MasterSettings, PLUGIN_ICON } from './settings';
import { MasterSettingTab } from './ui/master-setting-tab';
import { ModuleTabs } from './ui/module-tabs';
import { openPluginSettings } from './ui/open-settings';
import { addReloadCommand } from './ui/reload-plugin';

/** Class on the ribbon button; must match styles.css. */
const RIBBON_BUTTON_CLASS = 'master-plugin-ribbon-button';

export default class MasterPlugin extends Plugin {
	settings!: MasterSettings;
	modules!: ModuleManager;

	async onload() {
		await this.loadSettings();
		this.modules = new ModuleManager(this);
		this.modules.loadAll();

		// One settings page per module (shown while it's switched on), then
		// the main page. The main page goes last so Obsidian treats it as
		// the plugin's own settings tab.
		const moduleTabs = new ModuleTabs(this);
		moduleTabs.addAll();
		this.modules.onChange(() => moduleTabs.sync());
		this.addSettingTab(new MasterSettingTab(this.app, this));
		addReloadCommand(this);

		this.addRibbonIcon(PLUGIN_ICON, 'Open master plugin settings', () =>
			openPluginSettings(this),
		).addClass(RIBBON_BUTTON_CLASS); // styles.css keeps it at the bottom
	}

	async loadSettings() {
		const saved = (await this.loadData()) as Partial<MasterSettings> | null;
		this.settings = {
			enabled:
				typeof saved?.enabled === 'boolean'
					? saved.enabled
					: DEFAULT_SETTINGS.enabled,
			modules: { ...saved?.modules },
		};
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}
}
