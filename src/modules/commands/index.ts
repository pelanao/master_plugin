import { Command, Component, SettingDefinitionItem } from 'obsidian';
import { settingRow } from '../../ui/setting-definitions';
import { FeatureModule } from '../feature-module';
import { addEditorExtension } from '../plugin-parts';
import { bracesEnter, CodeBlockKey, codeBlockTab } from './code-block-keys';
import { CodeComments } from './code-comments';
import { CreatedDate, fillActiveNote, ModifiedDate } from './dater';
import type { Feature, FeatureContext } from './feature';
import { EnterOnSelection } from './enter-selection';
import { TableBullets } from './table-bullets';
import { SettingsNav } from './settings-nav';
import { ReopenInPlace } from './tabs';
import { WordDelete } from './word-delete';

export interface CommandsSettings {
	createdDate: boolean;
	modifiedDate: boolean;
	codeBlockTab: boolean;
	bracesAutoIndent: boolean;
	codeComments: boolean;
	wordDelete: boolean;
	newlineOnSelection: boolean;
	tableBullets: boolean;
	reopenInPlace: boolean;
	settingsNav: boolean;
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
	{
		key: 'codeBlockTab',
		name: 'Tab in code blocks',
		desc: 'In a code block, Tab types an indent at the cursor instead of indenting the whole line. Text selected within one line is replaced; selected lines are indented as before. With "Indent using tabs" off, it adds spaces up to the next indent stop.',
		start: ({ app, addExtension }) => new CodeBlockKey(app, addExtension, 'Tab', codeBlockTab),
	},
	{
		key: 'bracesAutoIndent',
		name: 'Braces auto indent',
		desc: 'In a code block, Enter indents as VS Code does: it keeps the line\'s indent, adds one after {, ( or [, and moves the matching closing bracket right after the cursor to its own line. Not with text selected.',
		start: ({ app, addExtension }) => new CodeBlockKey(app, addExtension, 'Enter', bracesEnter),
	},
	{
		key: 'codeComments',
		name: 'Comments in code blocks',
		desc: 'In a code block, Toggle comment (Cmd/Ctrl+/) comments the selected lines out in the block\'s language, as VS Code does: // for JavaScript, # for Python, <!-- --> for HTML and so on. Blocks with no language, or one it doesn\'t know, keep Obsidian\'s %% comments.',
		start: ({ app }) => new CodeComments(app),
	},
	{
		key: 'wordDelete',
		name: 'Parentheses stop on word delete',
		desc: 'Opt+Delete stops at parentheses and other brackets, deleting them apart from other punctuation: in "hello]). " it deletes ". ", then "])", then "hello". The same forward when using Opt+Fn+Delete.',
		start: ({ addExtension }) => new WordDelete(addExtension),
	},
	{
		key: 'newlineOnSelection',
		name: 'Newline on selected text continues lists',
		desc: 'Enter with text selected in a list item, bulleted or numbered, replaces it with a new item at the same level, right below, even on an item with sub-items; numbered items after it are renumbered. Elsewhere it deletes the text, then does what Enter does at a cursor. In tables, where Enter moves to the next row, it does nothing; with Bullets in tables on, Shift+Enter in a cell continues lists instead.',
		start: ({ addExtension }) => new EnterOnSelection(addExtension),
	},
	{
		key: 'tableBullets',
		name: 'Bullets in tables',
		desc: 'In a table cell, Toggle bullet list and Toggle numbered list (their hotkeys) add or remove "- " or "1. " at the start of the cell line, and in a cell being edited Shift+Enter on a list line starts the next line with "- " or the next number; numbered lists are renumbered after each edit as outside tables (text after an empty line ends a list), the next starting at 1. Drawn tables show these as lists.',
		start: ({ app, addExtension }) => new TableBullets(app, addExtension),
	},
	{
		key: 'reopenInPlace',
		name: 'Reopen tab in place',
		desc: 'Undo close tab (Cmd/Ctrl+Shift+T) puts the tab back where it was in its tab group, not at the end.',
		start: ({ app }) => new ReopenInPlace(app),
	},
	{
		key: 'settingsNav',
		name: 'Settings navigation',
		desc: 'Back and forward arrows in the settings window\'s title bar, going through the settings pages you\'ve opened, like a tab\'s arrows; the Go back and Go forward in settings hotkeys (Option+← and Option+→ unless changed) do the same. The arrows show only when settings open in a window of their own, which has a title bar.',
		start: ({ app, commandId }) =>
			new SettingsNav(app, { back: commandId('settings-back'), forward: commandId('settings-forward') }),
	},
];

/** Small editing and tab fixes, each with its own switch. */
export class CommandsModule extends FeatureModule<CommandsSettings> {
	readonly id = 'commands';
	readonly name = 'Commands';
	readonly icon = 'keyboard';
	readonly description = 'Small editing and tab improvements, each switched on below.';
	readonly defaultSettings: CommandsSettings = {
		createdDate: false,
		modifiedDate: false,
		codeBlockTab: false,
		bracesAutoIndent: false,
		codeComments: false,
		wordDelete: false,
		newlineOnSelection: false,
		tableBullets: false,
		reopenInPlace: false,
		settingsNav: false,
	};

	/** Newline on selected text was saved as `enterOnSelection` at first. */
	upgradeSettings(saved: Partial<CommandsSettings> & { enterOnSelection?: boolean }): Partial<CommandsSettings> {
		const { enterOnSelection, ...rest } = saved;
		return enterOnSelection === undefined ? rest : { newlineOnSelection: enterOnSelection, ...rest };
	}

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
			{
				id: 'settings-back',
				name: 'Go back in settings',
				hotkeys: [{ modifiers: ['Alt'], key: 'ArrowLeft' }],
				checkCallback: (checking) => this.settingsNav()?.go(-1, checking) ?? false,
			},
			{
				id: 'settings-forward',
				name: 'Go forward in settings',
				hotkeys: [{ modifiers: ['Alt'], key: 'ArrowRight' }],
				checkCallback: (checking) => this.settingsNav()?.go(1, checking) ?? false,
			},
		];
	}

	/** Settings navigation, while it's on. */
	private settingsNav(): SettingsNav | undefined {
		const running = this.running.get('settingsNav');
		return running instanceof SettingsNav ? running : undefined;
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
			commandId: (id) => `${this.plugin.manifest.id}:${this.id}-${id}`,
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
