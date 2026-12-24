import { App, PluginSettingTab, SettingDefinitionItem } from 'obsidian';
import type MasterPlugin from '../main';
import type { FeatureModule } from '../modules/feature-module';
import { HotkeyList } from './hotkey-list';
import { HotkeyRows, hotkeysGroup } from './hotkeys-group';
import { settingRow } from './setting-definitions';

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

/** Obsidian 1.16's; it reads a tab's `tabVisibility`, also each time settings open. */
interface SettingsWindow {
	refreshTabVisibility?(tab: PluginSettingTab): void;
}

/** Under commands from outside this plugin, such as Obsidian's save. */
export const RELATED_DESC =
	'Not a Master Plugin command: changing its hotkey changes it everywhere.';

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
	private readonly hotkeys: HotkeyList;
	/** Read by Obsidian 1.16+: whether this page is listed in the sidebar and in settings search. */
	readonly tabVisibility = () => this.plugin.modules.isEnabled(this.module);

	constructor(
		app: App,
		private readonly plugin: MasterPlugin,
		private readonly module: FeatureModule<object>,
	) {
		super(app, plugin);
		this.hotkeys = new HotkeyList(app, this.containerEl);
		// Give back the keyboard if the plugin unloads while a hotkey is recorded or filtered.
		plugin.register(() => this.hotkeys.stop());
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

	/** Show or hide this page's sidebar entry to match `tabVisibility`. The page itself can still be opened directly. */
	refreshSidebarEntry(): void {
		const { setting } = this.plugin.app as App & { setting?: SettingsWindow };
		if (setting?.refreshTabVisibility) setting.refreshTabVisibility(this);
		else (this as unknown as TabInternals).navEl?.toggle(this.tabVisibility());
	}

	getSettingDefinitions(): SettingDefinitionItem[] {
		const { module } = this;
		const modules = this.plugin.modules;
		return [
			{
				name: 'All features are paused. Turn them back on with the switch on the plugin\'s main page.',
				searchable: false,
				visible: () => !modules.masterEnabled,
				render: (row) => {
					row.nameEl.addClass('mod-warning');
				},
			},
			settingRow('Enabled', module.description, (row) =>
				row.addToggle((toggle) =>
					toggle.setValue(modules.isEnabled(module)).onChange(async (value) => {
						await modules.setEnabled(module, value);
						this.update();
					}),
				),
			),
			...(module.settingDefinitions?.(() => this.update()) ?? []),
			hotkeysGroup(this.hotkeys, () => this.hotkeyRows()),
		];
	}

	hide(): void {
		this.hotkeys.stop(); // Stop recording a hotkey if the page closes.
		super.hide();
	}

	/**
	 * The hotkeys of the module's commands and of related commands (such
	 * as Obsidian's save), editable whether or not the module is on.
	 */
	private hotkeyRows(): HotkeyRows {
		const commands = this.module.hotkeyCommands();
		if (commands.length === 0) return 'This feature has no commands.';
		return commands.map((command) => ({
			command,
			desc: command.related ? RELATED_DESC : undefined,
		}));
	}
}
