import {
	App,
	PluginSettingTab,
	SettingDefinition,
	SettingDefinitionItem,
	setIcon,
} from 'obsidian';
import type MasterPlugin from '../main';
import type { FeatureModule } from '../modules/feature-module';
import { PLUGIN_ICON } from '../settings';
import { HotkeyList, HotkeyRow } from './hotkey-list';
import { HotkeyRows, hotkeysGroup } from './hotkeys-group';
import { moduleTabId, RELATED_DESC } from './module-setting-tab';
import { openSettingsTab } from './open-settings';
import { RELOAD_COMMAND, reloadPlugin } from './reload-plugin';
import { settingRow } from './setting-definitions';

/** The Master Plugin page: the master switch and a list of features. */
export class MasterSettingTab extends PluginSettingTab {
	private readonly hotkeys: HotkeyList;

	constructor(
		app: App,
		private readonly plugin: MasterPlugin,
	) {
		super(app, plugin);
		this.hotkeys = new HotkeyList(app, this.containerEl);
		// Give back the keyboard if the plugin unloads while a hotkey is recorded or filtered.
		plugin.register(() => this.hotkeys.stop());
		// Shown beside the plugin's name in the settings sidebar (Obsidian 1.11+).
		this.icon = PLUGIN_ICON;
	}

	getSettingDefinitions(): SettingDefinitionItem[] {
		const modules = this.plugin.modules;
		const general: SettingDefinition[] = [
			settingRow(
				'Enable all features',
				'Turn off to pause every feature without turning off the plugin. Each feature keeps its own setting for when this is back on.',
				(row) =>
					row.addToggle((toggle) =>
						toggle.setValue(modules.masterEnabled).onChange(async (value) => {
							await modules.setMasterEnabled(value);
							this.update();
						}),
					),
			),
			settingRow(
				'Reload plugin',
				'Load the latest build from disk, for example after npm run dev rebuilds it. Settings are kept.',
				(row) =>
					row.addButton((button) =>
						button.setButtonText('Reload').onClick(() => {
							button.setDisabled(true);
							void reloadPlugin(this.plugin);
						}),
					),
			),
		];
		// The version heads the first group, as Features heads the next.
		const items: SettingDefinitionItem[] = [
			{ type: 'group', heading: `Version ${this.plugin.manifest.version}`, items: general },
		];

		if (modules.all.length === 0) {
			items.push({
				type: 'group',
				heading: 'Features',
				items: [{ name: 'No features yet. Add one in src/modules/index.ts.' }],
			});
			return items;
		}

		items.push(
			{
				type: 'group',
				heading: 'Features',
				items: modules.all.map((module) => this.featureRow(module)),
			},
			hotkeysGroup(this.hotkeys, () => this.hotkeyRows()),
		);
		return items;
	}

	hide(): void {
		this.hotkeys.stop(); // Stop recording a hotkey if the page closes.
		super.hide();
	}

	/** A feature's row: its icon and name, ⚙ to open its page, and its switch. */
	private featureRow(module: FeatureModule<object>): SettingDefinition {
		const modules = this.plugin.modules;
		return settingRow(module.name, module.description, (row) => {
			row.setName(
				createFragment((name) => {
					name.createSpan({ cls: 'master-plugin-feature-icon' }, (icon) =>
						setIcon(icon, module.icon),
					);
					name.appendText(module.name);
				}),
			);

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
					.setValue(modules.isEnabled(module))
					.setDisabled(!modules.masterEnabled)
					.onChange(async (value) => {
						await modules.setEnabled(module, value);
						this.update();
					}),
			);
		});
	}

	/** Reload plugin's hotkey, then those of every feature that's on, each listed once. */
	private hotkeyRows(): HotkeyRows {
		const { modules, manifest } = this.plugin;
		const reload: HotkeyRow = {
			command: {
				id: `${manifest.id}:${RELOAD_COMMAND.id}`,
				name: RELOAD_COMMAND.name,
				searchName: `${manifest.name}: ${RELOAD_COMMAND.name}`,
				defaultHotkeys: RELOAD_COMMAND.hotkeys,
			},
		};
		const rows = new Map<string, HotkeyRow & { features: string[] }>();
		for (const module of modules.all) {
			if (!modules.isRunning(module)) continue;
			for (const command of module.hotkeyCommands()) {
				const row = rows.get(command.id) ?? { command, features: [] };
				row.features.push(module.name);
				rows.set(command.id, row);
			}
		}

		return [reload, ...[...rows.values()].map(({ command, features }) => ({
			command,
			desc: [features.join(', '), command.related ? RELATED_DESC : '']
				.filter(Boolean)
				.join('. '),
		}))];
	}
}
