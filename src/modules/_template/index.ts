import { Command, Notice, SettingDefinitionItem } from 'obsidian';
import { settingRow } from '../../ui/setting-definitions';
import { FeatureModule } from '../feature-module';

/*
 * Template for a new feature module. Not registered, so it does nothing.
 *
 * 1. Copy this folder to `src/modules/<your-feature>/`.
 * 2. Rename the class, settings interface, `id`, `name` and `description`.
 * 3. Add the class to `MODULES` in `src/modules/index.ts`.
 *
 * Split bigger features into more files inside the module's folder.
 */

interface TemplateSettings {
	greeting: string;
}

export class TemplateModule extends FeatureModule<TemplateSettings> {
	readonly id = 'template';
	readonly name = 'Template';
	readonly description = 'Starting point for a new module.';
	readonly defaultSettings: TemplateSettings = { greeting: 'Hello' };

	onload(): void {
		// Register events, ribbon icons and so on here.
	}

	/** Added while the module runs; listed with hotkeys on its settings page. */
	protected defineCommands(): Command[] {
		return [
			{
				id: 'say-hello',
				name: 'Say hello',
				callback: () => new Notice(this.settings.greeting),
			},
		];
	}

	onunload(): void {
		// Anything registered with this.register*, defineCommands,
		// this.addRibbonIcon or this.addStatusBarItem is cleaned up for you.
	}

	settingDefinitions(): SettingDefinitionItem[] {
		return [
			settingRow('Greeting', 'Text shown by the say hello command.', (row) =>
				row.addText((text) =>
					text.setValue(this.settings.greeting).onChange(async (value) => {
						this.settings.greeting = value;
						await this.saveSettings();
					}),
				),
			),
		];
	}
}
