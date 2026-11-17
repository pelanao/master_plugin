import { App, PluginSettingTab, Setting } from 'obsidian';
import type MasterPlugin from './main';

export interface ModuleState {
	enabled: boolean;
	settings: Record<string, unknown>;
}

export interface MasterSettings {
	/** Saved state per module, keyed by module ID. */
	modules: Record<string, ModuleState>;
}

export const DEFAULT_SETTINGS: MasterSettings = {
	modules: {},
};

/** Icon for the ribbon button and the settings sidebar. */
export const PLUGIN_ICON = 'rat';

/** One toggle per module, plus each enabled module's own settings. */
export class MasterSettingTab extends PluginSettingTab {
	constructor(
		app: App,
		private readonly plugin: MasterPlugin,
	) {
		super(app, plugin);
		// Shown beside the plugin's name in the settings sidebar (Obsidian 1.11+).
		this.icon = PLUGIN_ICON;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		const modules = this.plugin.modules.all;
		if (modules.length === 0) {
			containerEl.createEl('p', {
				text: 'No modules yet. Add one in src/modules/index.ts.',
			});
			return;
		}

		for (const module of modules) {
			const enabled = this.plugin.modules.isEnabled(module);

			new Setting(containerEl)
				.setName(module.name)
				.setDesc(module.description)
				.setHeading()
				.addToggle((toggle) =>
					toggle.setValue(enabled).onChange(async (value) => {
						await this.plugin.modules.setEnabled(module, value);
						this.display();
					}),
				);

			if (enabled && module.displaySettings) {
				module.displaySettings(containerEl.createDiv());
			}
		}
	}
}
