import type { SettingDefinitionItem } from 'obsidian';
import { describeRange, NumberRange, setUpNumberInput } from '../../ui/number-input';
import { settingRow } from '../../ui/setting-definitions';

const TITLE_LENGTH_RANGE: NumberRange = { min: 1, max: 1000, decimals: 0, digits: 4 };

export interface FetchLinkTitleSettings {
	/** Fetch titles when pasting a link with the normal paste. */
	enhancePaste: boolean;
	/** Fetch titles when dropping a link into a note. */
	enhanceDrop: boolean;
	/** Use selected text as the link title instead of fetching one. */
	preserveSelectionAsTitle: boolean;
	/** Cut titles longer than `maxTitleLength`. */
	limitTitleLength: boolean;
	/** Longest title to insert, in characters, while `limitTitleLength` is on. */
	maxTitleLength: number;
	/**
	 * Load the page in a hidden browser window when the quick fetch gets a
	 * bot-check page or no title (desktop only).
	 */
	useBrowser: boolean;
}

export const DEFAULT_FETCH_LINK_TITLE_SETTINGS: FetchLinkTitleSettings = {
	enhancePaste: true,
	enhanceDrop: true,
	preserveSelectionAsTitle: false,
	limitTitleLength: false,
	maxTitleLength: 100,
	useBrowser: true,
};

/**
 * Settings saved before the title length had a switch, when a length
 * of 0 meant no limit: turn the switch on for a saved length above 0.
 */
export function upgradeFetchLinkTitleSettings(
	saved: Partial<FetchLinkTitleSettings>,
): Partial<FetchLinkTitleSettings> {
	if (saved.limitTitleLength !== undefined || saved.maxTitleLength === undefined) return saved;
	return saved.maxTitleLength > 0
		? { ...saved, limitTitleLength: true }
		: { ...saved, limitTitleLength: false, maxTitleLength: DEFAULT_FETCH_LINK_TITLE_SETTINGS.maxTitleLength };
}

/** The module's settings, as rows for its settings page. */
export function fetchLinkTitleSettingDefinitions(
	settings: FetchLinkTitleSettings,
	save: () => Promise<void>,
): SettingDefinitionItem[] {
	return [
		settingRow(
			'Fetch titles on paste',
			'When you paste a web address, insert it as a link with the page title.',
			(row) =>
				row.addToggle((toggle) =>
					toggle.setValue(settings.enhancePaste).onChange(async (value) => {
						settings.enhancePaste = value;
						await save();
					}),
				),
		),
		settingRow(
			'Fetch titles on drop',
			'Do the same when you drag a web address into a note.',
			(row) =>
				row.addToggle((toggle) =>
					toggle.setValue(settings.enhanceDrop).onChange(async (value) => {
						settings.enhanceDrop = value;
						await save();
					}),
				),
		),
		settingRow(
			'Use selection as title',
			'When text is selected, paste the link with that text as its title instead.',
			(row) =>
				row.addToggle((toggle) =>
					toggle
						.setValue(settings.preserveSelectionAsTitle)
						.onChange(async (value) => {
							settings.preserveSelectionAsTitle = value;
							await save();
						}),
				),
		),
		settingRow(
			'Maximum title length',
			`When on, longer titles are cut to this many characters, followed by "...". ${describeRange(TITLE_LENGTH_RANGE)}`,
			(row) =>
				row
					.addText((text) =>
						setUpNumberInput(row, text, TITLE_LENGTH_RANGE, () => settings.maxTitleLength, async (value) => {
							settings.maxTitleLength = value;
							await save();
						}),
					)
					.addToggle((toggle) =>
						toggle.setValue(settings.limitTitleLength).onChange(async (value) => {
							settings.limitTitleLength = value;
							await save();
						}),
					),
		),
		settingRow(
			'Load protected pages in a hidden window',
			'When a site answers with a "checking your browser" page or no title, open the page in a hidden, private browser window to get its real title. Runs the page\'s scripts and takes a few seconds. Desktop only.',
			(row) =>
				row.addToggle((toggle) =>
					toggle.setValue(settings.useBrowser).onChange(async (value) => {
						settings.useBrowser = value;
						await save();
					}),
				),
		),
	];
}
