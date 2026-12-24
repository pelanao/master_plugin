import type MasterPlugin from '../main';
import type { ModuleState } from '../settings';
import type { FeatureModule } from './feature-module';
import { MODULES } from './index';

/**
 * Creates the registered modules and turns them on and off.
 *
 * A module runs only while both the master switch and its own switch are
 * on. Turning the master switch off pauses every module but keeps each
 * one's own choice for when it's turned back on.
 */
export class ModuleManager {
	readonly all: FeatureModule<object>[];
	/** Modules currently loaded as children of the plugin. */
	private readonly running = new Set<FeatureModule<object>>();
	/** Called after any switch changes. */
	private readonly listeners: (() => void)[] = [];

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

	/** Load saved settings into each module and start the ones that should run. */
	loadAll(): void {
		for (const module of this.all) {
			const saved = this.state(module).settings;
			module.settings = Object.assign(
				{},
				module.defaultSettings,
				module.upgradeSettings?.(saved) ?? saved,
			);
		}
		this.sync();
	}

	get masterEnabled(): boolean {
		return this.plugin.settings.enabled;
	}

	async setMasterEnabled(enabled: boolean): Promise<void> {
		if (this.masterEnabled === enabled) return;
		this.plugin.settings.enabled = enabled;
		this.sync();
		await this.plugin.saveSettings();
	}

	/** The module's own switch, regardless of the master switch. */
	isEnabled(module: FeatureModule<object>): boolean {
		return this.state(module).enabled;
	}

	/** Whether the module is actually running right now. */
	isRunning(module: FeatureModule<object>): boolean {
		return this.running.has(module);
	}

	async setEnabled(
		module: FeatureModule<object>,
		enabled: boolean,
	): Promise<void> {
		if (this.isEnabled(module) === enabled) return;
		this.state(module).enabled = enabled;
		this.sync();
		await this.plugin.saveSettings();
	}

	async saveModuleSettings(module: FeatureModule<object>): Promise<void> {
		this.state(module).settings = { ...module.settings };
		await this.plugin.saveSettings();
	}

	/** Run `listener` whenever the master switch or a module's switch changes. */
	onChange(listener: () => void): void {
		this.listeners.push(listener);
	}

	/** Start or stop modules so exactly the ones that should run are running. */
	private sync(): void {
		this.syncRunning();
		for (const listener of this.listeners) listener();
	}

	private syncRunning(): void {
		for (const module of this.all) {
			const shouldRun = this.masterEnabled && this.isEnabled(module);
			if (shouldRun && !this.running.has(module)) {
				this.running.add(module);
				this.plugin.addChild(module);
				module.addOwnCommands();
			} else if (!shouldRun && this.running.has(module)) {
				this.running.delete(module);
				this.plugin.removeChild(module);
			}
		}
	}

	/** Saved state for a module, created from its defaults on first use. */
	private state(module: FeatureModule<object>): ModuleState {
		const modules = this.plugin.settings.modules;
		let state = modules[module.id];
		if (!state) {
			state = splitState(module, modules) ?? { enabled: module.enabledByDefault, settings: {} };
			modules[module.id] = state;
		}
		return state;
	}
}

/** First state of a module split from another: that one's switch, and what it saved of this one's settings. */
function splitState(module: FeatureModule<object>, modules: Record<string, ModuleState>): ModuleState | undefined {
	const old = module.splitFrom === undefined ? undefined : modules[module.splitFrom];
	const settings = Object.entries(old?.settings ?? {}).filter(([key]) => key in module.defaultSettings);
	return old && settings.length > 0 ? { enabled: old.enabled, settings: Object.fromEntries(settings) } : undefined;
}
