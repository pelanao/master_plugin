import type MasterPlugin from '../main';
import type { ModuleState } from '../settings';
import type { FeatureModule } from './feature-module';
import { MODULES } from './index';

/** Creates the registered modules and turns them on and off. */
export class ModuleManager {
	readonly all: FeatureModule<object>[];

	constructor(private readonly plugin: MasterPlugin) {
		this.all = MODULES.map((ModuleClass) => new ModuleClass(plugin));

		const ids = new Set<string>();
		for (const module of this.all) {
			if (ids.has(module.id)) {
				throw new Error(`Duplicate module ID: ${module.id}`);
			}
			ids.add(module.id);
		}
	}

	/** Load saved settings into each module and start the enabled ones. */
	loadAll(): void {
		for (const module of this.all) {
			const state = this.state(module);
			module.settings = Object.assign(
				{},
				module.defaultSettings,
				state.settings,
			);
			if (state.enabled) this.plugin.addChild(module);
		}
	}

	isEnabled(module: FeatureModule<object>): boolean {
		return this.state(module).enabled;
	}

	async setEnabled(
		module: FeatureModule<object>,
		enabled: boolean,
	): Promise<void> {
		if (this.isEnabled(module) === enabled) return;
		this.state(module).enabled = enabled;
		if (enabled) {
			this.plugin.addChild(module);
		} else {
			this.plugin.removeChild(module);
		}
		await this.plugin.saveSettings();
	}

	async saveModuleSettings(module: FeatureModule<object>): Promise<void> {
		this.state(module).settings = { ...module.settings };
		await this.plugin.saveSettings();
	}

	/** Saved state for a module, created from its defaults on first use. */
	private state(module: FeatureModule<object>): ModuleState {
		const modules = this.plugin.settings.modules;
		let state = modules[module.id];
		if (!state) {
			state = { enabled: module.enabledByDefault, settings: {} };
			modules[module.id] = state;
		}
		return state;
	}
}
