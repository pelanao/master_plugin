import { App, Command, Component } from 'obsidian';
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

	/** Current settings, merged from defaults and saved data before `onload` runs. */
	settings!: S;

	constructor(protected readonly plugin: MasterPlugin) {
		super();
	}

	get app(): App {
		return this.plugin.app;
	}

	/**
	 * Optional: render this module's settings. Called inside the module's
	 * own settings page (nested under Master Plugin in the settings sidebar),
	 * below its on/off switch. Shown whether or not the module is running.
	 */
	displaySettings?(containerEl: HTMLElement): void;

	/** Persist `this.settings`. */
	protected async saveSettings(): Promise<void> {
		await this.plugin.modules.saveModuleSettings(this);
	}

	/**
	 * Add a command that is removed again when the module turns off.
	 * The ID is prefixed with the module ID, so it only needs to be unique
	 * within this module.
	 */
	protected addCommand(command: Command): Command {
		const added = this.keep(
			addCommand(this.plugin, {
				...command,
				id: `${this.id}-${command.id}`,
			}),
		);
		this.addedCommands.set(added.id, added);
		return added;
	}

	/**
	 * Commands this module has added since Obsidian started, with their
	 * full IDs and names. Kept while the module is off, for listing them
	 * on its settings page; empty if it hasn't been on yet.
	 */
	get commands(): Command[] {
		return [...this.addedCommands.values()];
	}

	private readonly addedCommands = new Map<string, Command>();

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

export type FeatureModuleClass = new (plugin: MasterPlugin) => FeatureModule<
	object
>;
