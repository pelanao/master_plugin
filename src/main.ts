import { Plugin } from 'obsidian';
import { ModuleManager } from './modules/module-manager';
import {
	DEFAULT_SETTINGS,
	MasterSettings,
	MasterSettingTab,
	PLUGIN_ICON,
} from './settings';
import { openPluginSettings } from './ui/open-settings';

export default class MasterPlugin extends Plugin {
	settings!: MasterSettings;
	modules!: ModuleManager;

	async onload() {
		await this.loadSettings();
		this.modules = new ModuleManager(this);
		this.modules.loadAll();
		this.addSettingTab(new MasterSettingTab(this.app, this));
		this.addRibbonIcon(PLUGIN_ICON, 'Open master plugin settings', () =>
			openPluginSettings(this),
		);
	}

	async loadSettings() {
		const saved = (await this.loadData()) as Partial<MasterSettings> | null;
		this.settings = {
			...DEFAULT_SETTINGS,
			modules: { ...saved?.modules },
		};
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}
}