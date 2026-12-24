import { Command } from 'obsidian';
import { Feature, SwitchesModule } from '../switches-module';
import { ADD_ALIAS_ID } from './add-alias';
import { PropertiesButton } from './button';
import { checkCreated, CREATED, CreatedDate, fillActiveNote, ModifiedDate } from './dater';
import { forgetChangedFlag, forgetFlag, moveFlag } from './flagged';
import { PropertiesUndo } from './undo';

export interface PropertiesSettings {
	createdDate: boolean;
	modifiedDate: boolean;
	undo: boolean;
}

const FEATURES: Feature<keyof PropertiesSettings>[] = [
	{
		key: 'createdDate',
		name: 'Created date',
		desc: 'Add a created property, [[yyyy-mm-dd]], to new notes, before modified and aliases. Synced notes get their arrival date. Opening a note, showing its properties or changing its created date warns if that is not a date, is in the future, is later than modified, or is not the day the file was created (until you keep it).',
		start: ({ app }) => new CreatedDate(app),
	},
	{
		key: 'modifiedDate',
		name: 'Modified date',
		desc: 'Set the modified property, [[yyyy-mm-dd]], to today when you edit a note. Writing a date also puts created, modified and aliases in that order.',
		start: ({ app, addExtension }) => new ModifiedDate(app, addExtension),
	},
	{
		key: 'undo',
		name: 'Undo and redo',
		desc: "Cmd/Ctrl+Z and Cmd/Ctrl+Shift+Z (also Ctrl+Y off macOS) work in a note's properties while editing it. They step through the note's own history, so they undo changes to its text too. Typing you haven't saved in a box is undone first.",
		start: ({ app }) => new PropertiesUndo(app),
	},
];

/** A button that shows a note's hidden properties, and switches that keep their dates. */
export class PropertiesModule extends SwitchesModule<PropertiesSettings> {
	readonly id = 'properties';
	readonly name = 'Properties';
	readonly icon = 'info';
	readonly description =
		'Adds a button beside the reading view button that shows the note\'s properties while "Properties in document" is set to hidden. Add alias adds the alias there too.';
	readonly defaultSettings: PropertiesSettings = {
		createdDate: false,
		modifiedDate: false,
		undo: false,
	};
	protected readonly features = FEATURES;
	readonly relatedCommandIds = [ADD_ALIAS_ID];

	private button?: PropertiesButton;

	onload(): void {
		super.onload();
		this.button = this.addChild(new PropertiesButton(this.app, (file) => this.settings.createdDate && checkCreated(this.app, file)));
		this.registerEvent(this.app.vault.on('rename', (file, oldPath) => moveFlag(this.app, oldPath, file.path)));
		this.registerEvent(this.app.vault.on('delete', (file) => forgetFlag(this.app, file.path)));
		this.registerEvent(
			this.app.metadataCache.on('changed', (file, _data, cache) => forgetChangedFlag(this.app, file.path, cache.frontmatter?.[CREATED])),
		);
	}

	protected defineCommands(): Command[] {
		return [
			{
				id: 'hide',
				name: 'Hide properties',
				hotkeys: [{ modifiers: ['Mod'], key: ';' }],
				checkCallback: (checking) => this.button?.hideActive(checking) ?? false,
			},
			{
				id: 'fill-dates',
				name: 'Add created and modified dates to current note',
				// Name kept as released; it now also overwrites a wrong modified date.
				checkCallback: (checking) => {
					if (!fillActiveNote(this.app, checking)) return false;
					if (!checking) this.button?.showActive();
					return true;
				},
			},
		];
	}
}
