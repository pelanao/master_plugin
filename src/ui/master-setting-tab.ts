import { App, PluginSettingTab, Setting, setIcon } from 'obsidian';
import type MasterPlugin from '../main';
import { PLUGIN_ICON } from '../settings';
import { moduleTabId } from './module-setting-tab';
import { openSettingsTab } from './open-settings';
import { keepScroll } from './keep-scroll';
import { reloadPlugin } from './reload-plugin';

/** The Master Plugin page: the master switch and a list of features. */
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
		const modules = this.plugin.modules;
		containerEl.empty();

		new Setting(containerEl)
			.setName('Enable all features')
			.setDesc(
				'Turn off to pause every feature without turning off the plugin. Each feature keeps its own setting for when this is back on.',
			)
			.addToggle((toggle) =>
				toggle
					.setValue(modules.masterEnabled)
					.onChange(async (value) => {
						await modules.setMasterEnabled(value);
						keepScroll(this.containerEl, () => this.display());
					}),
			);

		new Setting(containerEl)
			.setName('Reload plugin')
			.setDesc(
				'Load the latest build from disk, for example after npm run dev rebuilds it. Settings are kept.',
			)
			.addButton((button) =>
				button.setButtonText('Reload').onClick(() => {
					button.setDisabled(true);
					void reloadPlugin(this.plugin);
				}),
			);

		new Setting(containerEl).setName('Features').setHeading();

		if (modules.all.length === 0) {
			containerEl.createEl('p', {
				text: 'No features yet. Add one in src/modules/index.ts.',
			});
			return;
		}

		for (const module of modules.all) {
			const enabled = modules.isEnabled(module);
			const row = new Setting(containerEl)
				.setName(
					createFragment((name) => {
						name.createSpan({ cls: 'master-plugin-feature-icon' }, (icon) =>
							setIcon(icon, module.icon),
						);
						name.appendText(module.name);
					}),
				)
				.setDesc(module.description);

			// Opens the feature's page even while it's off, when the page has
			// no sidebar entry, so it can be set up before switching it on.
			row.addExtraButton((button) =>
				button
					.setIcon('settings')
					.setTooltip(`Open ${module.name} settings`)
					.onClick(() =>
						openSettingsTab(this.app, moduleTabId(this.plugin, module)),
					),
			);

			row.addToggle((toggle) =>
				toggle
					.setValue(enabled)
					.setDisabled(!modules.masterEnabled)
					.onChange(async (value) => {
						await modules.setEnabled(module, value);
						keepScroll(this.containerEl, () => this.display());
					}),
			);
		}
	}
}
