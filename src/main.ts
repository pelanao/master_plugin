import { Plugin, setIcon, setTooltip } from 'obsidian';
import { ModuleManager } from './modules/module-manager';
import { DEFAULT_SETTINGS, MasterSettings, PLUGIN_ICON } from './settings';
import { MasterSettingTab } from './ui/master-setting-tab';
import { ModuleTabs } from './ui/module-tabs';
import { openPluginSettings } from './ui/open-settings';
import { addReloadCommand } from './ui/reload-plugin';

/** Classes on the ribbon button; must match styles.css. */
const RIBBON_BUTTON_CLASS = 'master-plugin-ribbon-button';
const PAUSED_CLASS = 'master-plugin-paused';
/** Lucide's slash for its "-off" icons (24×24 view box). */
const OFF_SLASH = 'm2 2 20 20';
const RIBBON_TITLE = 'Open master plugin settings';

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
		this.addSettingTab(new MasterSettingTab(this.app, this));
		addReloadCommand(this);

		const ribbon = this.addRibbonIcon(PLUGIN_ICON, RIBBON_TITLE, () => openPluginSettings(this));
		ribbon.addClass(RIBBON_BUTTON_CLASS); // styles.css keeps it at the bottom
		const showPaused = () => {
			const paused = !this.modules.masterEnabled;
			ribbon.toggleClass(PAUSED_CLASS, paused);
			setIcon(ribbon, PLUGIN_ICON);
			if (paused) ribbon.querySelector('svg')?.appendChild(createSvg('path', { attr: { d: OFF_SLASH } }));
			setTooltip(ribbon, paused ? `${RIBBON_TITLE} (all features paused)` : RIBBON_TITLE);
		};
		showPaused();
		this.modules.onChange(() => {
			moduleTabs.sync();
			showPaused();
		});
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
