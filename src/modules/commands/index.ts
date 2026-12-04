import { Command } from 'obsidian';
import { Feature, SwitchesModule } from '../switches-module';
import { bracesEnter, CodeBlockKey, codeBlockTab } from './code-block-keys';
import { CodeComments } from './code-comments';
import { CreatedDate, fillActiveNote, ModifiedDate } from './dater';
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
export class CommandsModule extends SwitchesModule<CommandsSettings> {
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
	protected readonly features = FEATURES;

	/** Newline on selected text was saved as `enterOnSelection` at first. */
	upgradeSettings(saved: Partial<CommandsSettings> & { enterOnSelection?: boolean }): Partial<CommandsSettings> {
		const { enterOnSelection, ...rest } = saved;
		return enterOnSelection === undefined ? rest : { newlineOnSelection: enterOnSelection, ...rest };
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

	/** Settings navigation, while it's on. */
	private settingsNav(): SettingsNav | undefined {
		const running = this.runningFeature('settingsNav');
		return running instanceof SettingsNav ? running : undefined;
	}
}
