import { Command, Component, SettingDefinitionItem } from 'obsidian';
import { settingRow } from '../../ui/setting-definitions';
import { FeatureModule } from '../feature-module';
import { addEditorExtension } from '../plugin-parts';
import { CreatedDate, fillActiveNote, ModifiedDate } from './dater';
import type { Feature, FeatureContext } from './feature';

export interface CommandsSettings {
	createdDate: boolean;
	modifiedDate: boolean;
}

type Key = keyof CommandsSettings;

const FEATURES: Feature<Key>[] = [
	{
		key: 'createdDate',
		name: 'Created date',
		desc: 'Give each new note a created property with the day its file was created, as [[yyyy-mm-dd]]. Notes that arrive by sync or git get the day they arrive.',
		start: ({ app }) => new CreatedDate(app),
	},
	{
		key: 'modifiedDate',
		name: 'Modified date',
		desc: 'Set the modified property of a note you edit to today, as [[yyyy-mm-dd]].',
		start: ({ app, addExtension }) => new ModifiedDate(app, addExtension),
	},
];

/** Small editing and tab fixes, each with its own switch. */
export class CommandsModule extends FeatureModule<CommandsSettings> {
	readonly id = 'commands';
	readonly name = 'Commands';
	readonly icon = 'keyboard';
	readonly description = 'Small editing and tab improvements, each switched on below.';
	readonly defaultSettings: CommandsSettings = { createdDate: false, modifiedDate: false };

	/** Features switched on, while the module runs. */
	private readonly running = new Map<Key, Component>();

	onload(): void {
		for (const feature of FEATURES) if (this.settings[feature.key]) this.start(feature);
	}

	onunload(): void {
		this.running.clear(); // Obsidian unloads the children themselves.
	}

	protected defineCommands(): Command[] {
		return [
			{
				id: 'fill-dates',
				name: 'Add created and modified dates to current note',
				checkCallback: (checking) => fillActiveNote(this.app, checking),
			},
		];
	}

	settingDefinitions(): SettingDefinitionItem[] {
		return FEATURES.map((feature) =>
			settingRow(feature.name, feature.desc, (row) =>
				row.addToggle((toggle) =>
					toggle.setValue(this.settings[feature.key]).onChange((on) => this.setFeature(feature, on)),
				),
			),
		);
	}

	private async setFeature(feature: Feature<Key>, on: boolean): Promise<void> {
		this.settings[feature.key] = on;
		await this.saveSettings();
		if (!this.plugin.modules.isRunning(this)) return;
		if (on) this.start(feature);
		else this.stop(feature);
	}

	private start(feature: Feature<Key>): void {
		if (this.running.has(feature.key)) return;
		const context: FeatureContext = {
			app: this.app,
			addExtension: (extension) => {
				const added = addEditorExtension(this.plugin, extension);
				return () => added.remove();
			},
		};
		this.running.set(feature.key, this.addChild(feature.start(context)));
	}

	private stop(feature: Feature<Key>): void {
		const component = this.running.get(feature.key);
		if (!component) return;
		this.running.delete(feature.key);
		this.removeChild(component);
	}
}
