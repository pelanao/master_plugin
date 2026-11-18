import { App, PluginSettingTab, Setting, setIcon } from 'obsidian';
import type MasterPlugin from '../main';
import { PLUGIN_ICON } from '../settings';
import { HotkeyList, HotkeyRow } from './hotkey-list';
import { moduleTabId, RELATED_DESC } from './module-setting-tab';
import { openSettingsTab } from './open-settings';
import { keepScroll } from './keep-scroll';
import { reloadPlugin } from './reload-plugin';

/** The Master Plugin page: the master switch and a list of features. */
export class MasterSettingTab extends PluginSettingTab {
	private readonly hotkeys: HotkeyList;

	constructor(
		app: App,
		private readonly plugin: MasterPlugin,
	) {
		super(app, plugin);
		this.hotkeys = new HotkeyList(app, this.containerEl);
		// Shown beside the plugin's name in the settings sidebar (Obsidian 1.11+).
		this.icon = PLUGIN_ICON;
	}

	display(): void {
		const { containerEl } = this;
		const modules = this.plugin.modules;
		containerEl.empty();
		this.hotkeys.clear();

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

		this.displayHotkeys();
	}

	hide(): void {
		this.hotkeys.stop(); // Stop recording a hotkey if the page closes.
		super.hide();
	}

	/** Hotkeys of every feature that's on, each listed once. */
	private displayHotkeys(): void {
		const { containerEl } = this;
		const modules = this.plugin.modules;
		new Setting(containerEl).setName('Hotkeys').setHeading();

		const rows = new Map<string, HotkeyRow & { features: string[] }>();
		for (const module of modules.all) {
			if (!modules.isRunning(module)) continue;
			for (const command of module.hotkeyCommands()) {
				const row = rows.get(command.id) ?? { command, features: [] };
				row.features.push(module.name);
				rows.set(command.id, row);
			}
		}

		if (rows.size === 0) {
			containerEl.createEl('p', {
				cls: 'setting-item-description',
				text: modules.masterEnabled
					? 'Turn on a feature to see its hotkeys here.'
					: 'All features are paused.',
			});
			return;
		}

		this.hotkeys.render(
			containerEl,
			[...rows.values()].map(({ command, features }) => ({
				command,
				desc: [features.join(', '), command.related ? RELATED_DESC : '']
					.filter(Boolean)
					.join('. '),
			})),
		);
	}
}
