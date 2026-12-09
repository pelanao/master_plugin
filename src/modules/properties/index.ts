import { Command } from 'obsidian';
import { Feature, SwitchesModule } from '../switches-module';
import { ADD_ALIAS_ID } from './add-alias';
import { PropertiesButton } from './button';
import { CreatedDate, fillActiveNote, ModifiedDate } from './dater';

export interface PropertiesSettings {
	createdDate: boolean;
	modifiedDate: boolean;
}

const FEATURES: Feature<keyof PropertiesSettings>[] = [
	{
		key: 'createdDate',
		name: 'Created date',
		desc: 'Add a created property, [[yyyy-mm-dd]], to new notes. Synced notes get their arrival date.',
		start: ({ app }) => new CreatedDate(app),
	},
	{
		key: 'modifiedDate',
		name: 'Modified date',
		desc: 'Set the modified property, [[yyyy-mm-dd]], to today when you edit a note.',
		start: ({ app, addExtension }) => new ModifiedDate(app, addExtension),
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
	};
	protected readonly features = FEATURES;
	readonly relatedCommandIds = [ADD_ALIAS_ID];

	private button?: PropertiesButton;

	onload(): void {
		super.onload();
		this.button = this.addChild(new PropertiesButton(this.app));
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
				checkCallback: (checking) => fillActiveNote(this.app, checking),
			},
		];
	}
}
