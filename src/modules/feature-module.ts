import { App, Command, Component, Hotkey, Notice, SettingDefinitionItem } from 'obsidian';
import type MasterPlugin from '../main';
import {
	Added,
	addCommand,
	addRibbonIcon,
	addStatusBarItem,
} from './plugin-parts';

/**
 * Base class for every feature of the master plugin.
 *
 * A module is an Obsidian `Component`: anything it registers with
 * `this.register*` (events, DOM events, intervals) or with the helpers below
 * (commands, ribbon icons) is cleaned up automatically when the module is
 * turned off in settings or the plugin unloads.
 *
 * To add a feature: copy `src/modules/_template/`, rename it, and add the
 * class to the `MODULES` list in `src/modules/index.ts`.
 */
export abstract class FeatureModule<
	S extends object = Record<string, never>,
> extends Component {
	/** Stable ID. Used for saved settings and as a command ID prefix; don't rename once used. */
	abstract readonly id: string;
	/** Name shown in the settings tab. */
	abstract readonly name: string;
	/** One-line description shown in the settings tab. */
	abstract readonly description: string;
	/** Lucide icon name for the module's entry in the settings sidebar. */
	readonly icon: string = 'puzzle';
	/** Whether the module starts enabled on a fresh install. */
	readonly enabledByDefault: boolean = false;
	/** Default values for this module's own settings. */
	abstract readonly defaultSettings: S;

	/** Optional: ID of the module this one's settings were part of; its saved ones are used until this module has its own. */
	readonly splitFrom?: string;

	/**
	 * Optional: adapt settings saved by an older version of the module,
	 * before they're merged with the defaults.
	 */
	upgradeSettings?(saved: Partial<S>): Partial<S>;

	/** Current settings, merged from defaults and saved data before `onload` runs. */
	settings!: S;

	constructor(protected readonly plugin: MasterPlugin) {
		super();
	}

	get app(): App {
		return this.plugin.app;
	}

	/**
	 * Optional: this module's settings, as rows for its own settings page
	 * (nested under Master Plugin in the settings sidebar), below its
	 * on/off switch. Shown whether or not the module is running, and found
	 * by settings search. See `settingRow` in `src/ui/setting-definitions.ts`.
	 * `refresh` re-checks which rows are `visible`.
	 */
	settingDefinitions?(refresh: () => void): SettingDefinitionItem[];

	/*
	 * Obsidian unloads a plugin's children one after another, then its own
	 * cleanups (like settings tabs); an error stops all that midway. So an
	 * error unloading one module is reported here and the rest goes on.
	 */
	unload(): void {
		try {
			super.unload();
		} catch (error) {
			console.error(`Master Plugin: the "${this.name}" module failed to unload`, error);
			new Notice(`Master Plugin: the "${this.name}" module failed to unload. See the developer console.`);
		}
	}

	/**
	 * While unloading: whether the plugin unloads without the user turning it
	 * off (Reload, quitting). Like Obsidian for its plugins' views (checked
	 * against 1.15.1), a module's tabs then stay open, and Obsidian reopens
	 * them once the view is registered again.
	 */
	protected pluginReloads(): boolean {
		const userDisabled = (this.plugin as { _userDisabled?: boolean })._userDisabled === true;
		return this.plugin.modules.isRunning(this) && !userDisabled;
	}

	/** Persist `this.settings`. */
	protected async saveSettings(): Promise<void> {
		await this.plugin.modules.saveModuleSettings(this);
	}

	/**
	 * Optional: the commands this module adds while it runs. IDs only need
	 * to be unique within the module; they're prefixed with the module ID.
	 * Declared here rather than added in `onload`, so the settings pages
	 * can list them and their hotkeys while the module is off.
	 */
	protected defineCommands?(): Command[];

	/**
	 * Full IDs of commands from Obsidian or elsewhere whose hotkeys matter
	 * to this module (for example Obsidian's save command). Their hotkeys
	 * are listed with the module's own.
	 */
	readonly relatedCommandIds: readonly string[] = [];

	/**
	 * Add the commands from `defineCommands`. Called by the module manager
	 * each time the module starts; they're removed when it stops.
	 */
	addOwnCommands(): void {
		for (const command of this.defineCommands?.() ?? []) {
			this.keep(
				addCommand(this.plugin, { ...command, id: `${this.id}-${command.id}` }),
			);
		}
	}

	/** Commands whose hotkeys this module's settings show: its own, then related ones. */
	hotkeyCommands(): HotkeyCommand[] {
		const own = (this.defineCommands?.() ?? []).map((command) => ({
			id: `${this.plugin.manifest.id}:${this.id}-${command.id}`,
			name: command.name,
			searchName: `${this.plugin.manifest.name}: ${command.name}`,
			defaultHotkeys: command.hotkeys,
		}));
		const registered = (this.app as App & AppCommands).commands?.commands;
		const related = this.relatedCommandIds.map((id) => {
			const name = registered?.[id]?.name ?? id;
			return { id, name, searchName: name, related: true };
		});
		return [...own, ...related];
	}

	/** Add a ribbon icon that is removed again when the module turns off. */
	protected addRibbonIcon(
		icon: string,
		title: string,
		callback: (evt: MouseEvent) => unknown,
	): HTMLElement {
		return this.keep(addRibbonIcon(this.plugin, icon, title, callback));
	}

	/** Add a status bar item that is removed again when the module turns off. */
	protected addStatusBarItem(): HTMLElement {
		return this.keep(addStatusBarItem(this.plugin));
	}

	/** Remove `added` when this module unloads, and return its value. */
	private keep<T>(added: Added<T>): T {
		this.register(() => added.remove());
		return added.value;
	}
}

/** A command as the settings pages list it. */
export interface HotkeyCommand {
	/** Full command ID, as Obsidian's hotkey manager knows it. */
	id: string;
	/** Name shown in the list. */
	name: string;
	/** Text to search for on Obsidian's Hotkeys page. */
	searchName: string;
	/** Not one of this plugin's commands (for example Obsidian's save). */
	related?: boolean;
	/**
	 * Default hotkeys, for while the command isn't registered (Obsidian
	 * only knows a command's defaults while it's registered).
	 */
	defaultHotkeys?: Hotkey[];
}

interface AppCommands {
	commands?: { commands?: Record<string, Command | undefined> };
}

export type FeatureModuleClass = new (plugin: MasterPlugin) => FeatureModule<
	object
>;
