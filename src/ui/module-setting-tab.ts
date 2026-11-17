import { App, PluginSettingTab, Setting } from 'obsidian';
import type MasterPlugin from '../main';
import type { FeatureModule } from '../modules/feature-module';
import { CommandHotkeys } from './command-hotkeys';
import { keepScroll } from './keep-scroll';
import { openHotkeys } from './open-settings';

/*
 * A settings tab's ID, name and sidebar item aren't in Obsidian's public
 * typings; Obsidian's PluginSettingTab sets `id` and `name` to the
 * plugin's, and builds `navEl` when the tab is added.
 */
interface TabInternals {
	id?: string;
	name?: string;
	navEl?: HTMLElement;
}

/** Settings tab ID for a module's own page. */
export function moduleTabId(
	plugin: MasterPlugin,
	module: FeatureModule<object>,
): string {
	return `${plugin.manifest.id}:${module.id}`;
}

/**
 * A module's own page, listed in the settings sidebar just below
 * Master Plugin and indented under it (see styles.css).
 */
export class ModuleSettingTab extends PluginSettingTab {
	private readonly hotkeys: CommandHotkeys;
	/** Each command row's control area, by command ID, for redrawing hotkeys. */
	private readonly hotkeyEls = new Map<string, HTMLElement>();

	constructor(
		app: App,
		private readonly plugin: MasterPlugin,
		private readonly module: FeatureModule<object>,
	) {
		super(app, plugin);
		// A hotkey change only redraws the hotkey controls, like Obsidian's
		// Hotkeys page, so the rest of the page stays put.
		this.hotkeys = new CommandHotkeys(app, () => this.redrawHotkeys());
		const tab = this as unknown as TabInternals;
		tab.id = moduleTabId(plugin, module);
		// Obsidian sorts plugin tabs by name, so this full name places the
		// tab right after Master Plugin. It's also the page title and what
		// settings search shows; the sidebar shows the short name.
		tab.name = `${plugin.manifest.name} › ${module.name}`;
		this.icon = module.icon;
	}

	/**
	 * Show just the module's name in the sidebar. Call after the tab has
	 * first been added, which is when Obsidian builds its sidebar item;
	 * the item is reused if the tab is removed and added again.
	 */
	useShortSidebarName(): void {
		(this as unknown as TabInternals).navEl
			?.querySelector('.vertical-tab-nav-item-title')
			?.setText(this.module.name);
	}

	/**
	 * Show or hide this page's entry in the settings sidebar. The page
	 * itself stays, so it can still be opened directly and found by
	 * settings search.
	 */
	setSidebarEntryShown(shown: boolean): void {
		(this as unknown as TabInternals).navEl?.toggle(shown);
	}

	display(): void {
		const { containerEl, module } = this;
		const modules = this.plugin.modules;
		containerEl.empty();
		this.hotkeyEls.clear();

		if (!modules.masterEnabled) {
			containerEl.createEl('p', {
				cls: 'mod-warning',
				text: 'All features are paused. Turn them back on with the switch on the plugin\'s main page.',
			});
		}

		new Setting(containerEl)
			.setName('Enabled')
			.setDesc(module.description)
			.addToggle((toggle) =>
				toggle
					.setValue(modules.isEnabled(module))
					.onChange(async (value) => {
						await modules.setEnabled(module, value);
						keepScroll(containerEl, () => this.display());
					}),
			);

		module.displaySettings?.(containerEl.createDiv());
		this.displayCommands();
	}

	hide(): void {
		this.hotkeys.stop(); // Stop recording a hotkey if the page closes.
		super.hide();
	}

	/** Redraw just the hotkey controls of each command row. */
	private redrawHotkeys(): void {
		keepScroll(this.containerEl, () => {
			for (const [commandId, controlEl] of this.hotkeyEls) {
				controlEl.empty();
				this.hotkeys.render(controlEl, commandId);
			}
		});
	}

	/**
	 * List the module's commands with hotkey controls like Obsidian's
	 * Hotkeys page.
	 */
	private displayCommands(): void {
		const { containerEl, module } = this;
		const running = this.plugin.modules.isRunning(module);
		const commands = module.commands;

		new Setting(containerEl).setName('Commands').setHeading();
		if (!running) {
			containerEl.createEl('p', {
				cls: 'setting-item-description',
				text: 'Turn the feature on to use its commands and change their hotkeys.',
			});
		}

		const prefix = `${this.plugin.manifest.name}: `;
		for (const command of commands) {
			const row = new Setting(containerEl).setName(
				command.name.startsWith(prefix)
					? command.name.slice(prefix.length)
					: command.name,
			);
			// Commands, and so their hotkeys, only exist while the module runs.
			if (!running) continue;
			if (this.hotkeys.available) {
				this.hotkeyEls.set(command.id, row.controlEl);
				this.hotkeys.render(row.controlEl, command.id);
			} else {
				row.addExtraButton((button) =>
					button
						.setIcon('plus-circle')
						.setTooltip('Customize this command')
						.onClick(() => openHotkeys(this.app, command.name)),
				);
			}
		}
	}
}
