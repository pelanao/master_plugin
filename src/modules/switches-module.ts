import type { Extension } from '@codemirror/state';
import type { App, Component, SettingDefinition, SettingDefinitionItem } from 'obsidian';
import { settingRow } from '../ui/setting-definitions';
import { FeatureModule } from './feature-module';
import { addEditorExtension } from './plugin-parts';

/** Add an editor extension; returns what removes it. */
export type AddExtension = (extension: Extension) => () => void;

/** What a feature gets to work with. */
export interface FeatureContext<K extends string = string> {
	app: App;
	/** The module page's switches, read live. */
	settings: Readonly<Record<K, boolean>>;
	addExtension: AddExtension;
	/** The full ID of one of the module's commands, by its short ID. */
	commandId: (id: string) => string;
}

/** One switch on a module's page, and the component that does the work while it's on. */
export interface Feature<K extends string> {
	key: K;
	name: string;
	desc: string;
	start(context: FeatureContext<K>): Component;
	/** Switches that only matter while this one is on, shown under it. */
	options?: { key: K; name: string; desc: string }[];
}

type Switches<S> = { [K in keyof S]: boolean };

/** A module made of features, each switched on separately on its page. */
export abstract class SwitchesModule<S extends Switches<S>> extends FeatureModule<S> {
	protected abstract readonly features: Feature<keyof S & string>[];

	/** Features switched on, while the module runs. */
	private readonly running = new Map<string, Component>();

	private get switches(): Record<string, boolean> {
		return this.settings;
	}

	onload(): void {
		for (const feature of this.features) if (this.switches[feature.key]) this.start(feature);
	}

	onunload(): void {
		this.running.clear(); // Obsidian unloads the children themselves.
	}

	/** A command's full ID, as Obsidian knows it. */
	protected commandId(id: string): string {
		return `${this.plugin.manifest.id}:${this.id}-${id}`;
	}

	/** The component of a feature that's on, while the module runs. */
	protected runningFeature(key: keyof S & string): Component | undefined {
		return this.running.get(key);
	}

	settingDefinitions(refresh?: () => void): SettingDefinitionItem[] {
		return this.switchRows(this.features, refresh);
	}

	/** A row for each of `features`' switches, and its options' under it. */
	protected switchRows(features: Feature<keyof S & string>[], refresh?: () => void): SettingDefinition[] {
		const toggleRow = (name: string, desc: string, key: string, onChange: (on: boolean) => Promise<void>, cls?: string) =>
			settingRow(name, desc, (row) => {
				if (cls) row.settingEl.addClass(cls);
				row.addToggle((toggle) => toggle.setValue(this.switches[key] ?? false).onChange(onChange));
			});
		return features.flatMap((feature) => [
			toggleRow(feature.name, feature.desc, feature.key, async (on) => {
				await this.setFeature(feature, on);
				refresh?.();
			}),
			...(feature.options ?? []).map((option) => ({
				...toggleRow(
					option.name,
					option.desc,
					option.key,
					async (on) => {
						this.switches[option.key] = on;
						await this.saveSettings();
					},
					'master-plugin-suboption',
				),
				visible: () => this.switches[feature.key] ?? false,
			})),
		]);
	}

	private async setFeature(feature: Feature<string>, on: boolean): Promise<void> {
		this.switches[feature.key] = on;
		await this.saveSettings();
		if (!this.plugin.modules.isRunning(this)) return;
		if (on) this.start(feature);
		else this.stop(feature);
	}

	private start(feature: Feature<string>): void {
		if (this.running.has(feature.key)) return;
		const context: FeatureContext = {
			app: this.app,
			settings: this.switches,
			addExtension: (extension) => {
				const added = addEditorExtension(this.plugin, extension);
				return () => added.remove();
			},
			commandId: (id) => this.commandId(id),
		};
		this.running.set(feature.key, this.addChild(feature.start(context)));
	}

	private stop(feature: Feature<string>): void {
		const component = this.running.get(feature.key);
		if (!component) return;
		this.running.delete(feature.key);
		this.removeChild(component);
	}
}
