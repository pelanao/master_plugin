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
import { MAX_PAGES, onlyInSettings, SettingsNav } from './settings-nav';
import { CloseToOpener } from './close-to-opener';
import { ReopenInPlace } from './tabs';
import { WordDelete } from './word-delete';

export interface CommandsSettings {
	createdDate: boolean;
	modifiedDate: boolean;
	codeBlockTab: boolean;
	bracesAutoIndent: boolean;
	codeComments: boolean;
	wordDelete: boolean;
	wordDeleteRound: boolean;
	wordDeleteSquare: boolean;
	wordDeleteCurly: boolean;
	wordDeleteAngle: boolean;
	newlineOnSelection: boolean;
	tableBullets: boolean;
	reopenInPlace: boolean;
	closeToOpener: boolean;
	settingsNav: boolean;
	settingsNavStopGlide: boolean;
	settingsNavRememberScroll: boolean;
}

type Key = keyof CommandsSettings;

/** Each bracket pair that Brackets break delete word can stop at, with its switch. */
const WORD_DELETE_BRACKETS: [Key, string][] = [
	['wordDeleteRound', '()'],
	['wordDeleteSquare', '[]'],
	['wordDeleteCurly', '{}'],
	['wordDeleteAngle', '<>'],
];

const FEATURES: Feature<Key>[] = [
	{
		key: 'createdDate',
		name: 'Created date',
		desc: 'Add a created property, [[yyyy-mm-dd]], to new notes. Synced notes get the day they arrive.',
		start: ({ app }) => new CreatedDate(app),
	},
	{
		key: 'modifiedDate',
		name: 'Modified date',
		desc: 'Set the modified property, [[yyyy-mm-dd]], to today when you edit a note.',
		start: ({ app, addExtension }) => new ModifiedDate(app, addExtension),
	},
	{
		key: 'codeBlockTab',
		name: 'Tab in code blocks',
		desc: 'In code blocks, Tab indents at the cursor, not the whole line. Selected lines still indent as before.',
		start: ({ app, addExtension }) => new CodeBlockKey(app, addExtension, 'Tab', codeBlockTab),
	},
	{
		key: 'bracesAutoIndent',
		name: 'Braces auto indent',
		desc: 'In code blocks, Enter keeps the indent and adds one after {, ( or [, like VS Code.',
		start: ({ app, addExtension }) => new CodeBlockKey(app, addExtension, 'Enter', bracesEnter),
	},
	{
		key: 'codeComments',
		name: 'Comments in code blocks',
		desc: 'In code blocks, Toggle comment uses the block\'s language (//, #, <!-- -->). Unknown languages keep %%.',
		start: ({ app }) => new CodeComments(app),
	},
	{
		key: 'wordDelete',
		name: 'Brackets break delete word',
		desc: 'Opt+Delete and Opt+Fn+Delete stop at brackets, deleting each bracket type apart from other punctuation and other types.',
		start: ({ addExtension, settings }) =>
			new WordDelete(addExtension, () => WORD_DELETE_BRACKETS.filter(([key]) => settings[key]).map(([, chars]) => chars).join('')),
		options: WORD_DELETE_BRACKETS.map(([key, chars]) => ({
			key,
			name: `${chars[0]} ${chars[1]}`,
			desc: `Stop at ${chars[0]} and ${chars[1]}.`,
		})),
	},
	{
		key: 'newlineOnSelection',
		name: 'Replacing text with newline continues lists',
		desc: 'Replacing selected text with a newline in a list item does not break the list.',
		start: ({ addExtension }) => new EnterOnSelection(addExtension),
	},
	{
		key: 'tableBullets',
		name: 'Bullets in tables',
		desc: 'In table cells, the bullet and numbered list commands work, and Shift+Enter continues lists, renumbering them.',
		start: ({ app, addExtension }) => new TableBullets(app, addExtension),
	},
	{
		key: 'reopenInPlace',
		name: 'Reopen tab in place',
		desc: 'Reopen Closed Tab (Cmd+Shift+T) puts it back where it was, rather than at the end.',
		start: ({ app }) => new ReopenInPlace(app),
	},
	{
		key: 'closeToOpener',
		name: 'Close tab returns to opener',
		desc: 'Closing a tab opened from another one (a link opened in a new tab, or a viewer opened in a new tab) goes back to that tab, rather than the one beside it, unless you switched tabs since, as in Chrome.',
		start: ({ app }) => new CloseToOpener(app),
	},
	{
		key: 'settingsNav',
		name: 'Settings navigation',
		desc: `Back and forward arrows in the settings window's title bar, with hotkeys (Option+← and Option+→) that work only in settings. Arrows show only when settings open in their own window. Remembers the last ${MAX_PAGES} pages.`,
		start: ({ app, settings, commandId }) =>
			new SettingsNav(
				app,
				{ back: commandId('settings-back'), forward: commandId('settings-forward') },
				commandId('settings-history'),
				() => ({ stopGlide: settings.settingsNavStopGlide, rememberScroll: settings.settingsNavRememberScroll }),
			),
		options: [
			{
				key: 'settingsNavStopGlide',
				name: 'Stop sidebar glide',
				desc: 'Going back or forward stops the sidebar\'s trackpad glide, which would otherwise carry the page\'s entry out of view.',
			},
			{
				key: 'settingsNavRememberScroll',
				name: 'Remember scroll position',
				desc: 'Going back or forward returns to where you were on that page. Opening a page from the sidebar still starts at the top.',
			},
		],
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
		wordDeleteRound: true,
		wordDeleteSquare: true,
		wordDeleteCurly: true,
		wordDeleteAngle: true,
		newlineOnSelection: false,
		tableBullets: false,
		reopenInPlace: false,
		closeToOpener: false,
		settingsNav: false,
		settingsNavStopGlide: false,
		settingsNavRememberScroll: false,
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

	/** The settings navigation commands take their keys only in settings (see onlyInSettings). */
	addOwnCommands(): void {
		super.addOwnCommands();
		this.register(onlyInSettings(this.app, [this.commandId('settings-back'), this.commandId('settings-forward')]));
	}

	/** A command's full ID, as Obsidian knows it. */
	private commandId(id: string): string {
		return `${this.plugin.manifest.id}:${this.id}-${id}`;
	}

	/** Settings navigation, while it's on. */
	private settingsNav(): SettingsNav | undefined {
		const running = this.running.get('settingsNav');
		return running instanceof SettingsNav ? running : undefined;
	}

	settingDefinitions(refresh?: () => void): SettingDefinitionItem[] {
		const toggleRow = (name: string, desc: string, key: Key, onChange: (on: boolean) => Promise<void>, cls?: string) =>
			settingRow(name, desc, (row) => {
				if (cls) row.settingEl.addClass(cls);
				row.addToggle((toggle) => toggle.setValue(this.settings[key]).onChange(onChange));
			});
		return FEATURES.flatMap((feature) => [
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
						this.settings[option.key] = on;
						await this.saveSettings();
					},
					'master-plugin-suboption',
				),
				visible: () => this.settings[feature.key],
			})),
		]);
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
		const context: FeatureContext<Key> = {
			app: this.app,
			settings: this.settings,
			addExtension: (extension) => {
				const added = addEditorExtension(this.plugin, extension);
				return () => added.remove();
			},
			commandId: (id) => this.commandId(id),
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
