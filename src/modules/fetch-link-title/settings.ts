import { Setting } from 'obsidian';
import { describeRange, NumberRange, setUpNumberInput } from '../../ui/number-input';

const TITLE_LENGTH_RANGE: NumberRange = { min: 0, integer: true };

export interface FetchLinkTitleSettings {
	/** Fetch titles when pasting a link with the normal paste. */
	enhancePaste: boolean;
	/** Fetch titles when dropping a link into a note. */
	enhanceDrop: boolean;
	/** Use selected text as the link title instead of fetching one. */
	preserveSelectionAsTitle: boolean;
	/** Longest title to insert, in characters. 0 means no limit. */
	maxTitleLength: number;
	/** Comma or line separated text; matching links get no title fetched. */
	blocklist: string;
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
	maxTitleLength: 0,
	blocklist: '',
	useBrowser: true,
};

/** Render the module's settings into `containerEl`. */
export function renderFetchLinkTitleSettings(
	containerEl: HTMLElement,
	settings: FetchLinkTitleSettings,
	save: () => Promise<void>,
): void {
	new Setting(containerEl)
		.setName('Fetch titles on paste')
		.setDesc('When you paste a web address, insert it as a link with the page title.')
		.addToggle((toggle) =>
			toggle.setValue(settings.enhancePaste).onChange(async (value) => {
				settings.enhancePaste = value;
				await save();
			}),
		);

	new Setting(containerEl)
		.setName('Fetch titles on drop')
		.setDesc('Do the same when you drag a web address into a note.')
		.addToggle((toggle) =>
			toggle.setValue(settings.enhanceDrop).onChange(async (value) => {
				settings.enhanceDrop = value;
				await save();
			}),
		);

	new Setting(containerEl)
		.setName('Use selection as title')
		.setDesc('When text is selected, paste the link with that text as its title instead.')
		.addToggle((toggle) =>
			toggle
				.setValue(settings.preserveSelectionAsTitle)
				.onChange(async (value) => {
					settings.preserveSelectionAsTitle = value;
					await save();
				}),
		);

	new Setting(containerEl)
		.setName('Maximum title length')
		.setDesc(
			`Longer titles are cut to this many characters, followed by "...". 0 means no limit. ${describeRange(TITLE_LENGTH_RANGE)}`,
		)
		.addText((text) =>
			setUpNumberInput(text, TITLE_LENGTH_RANGE, () => settings.maxTitleLength, async (value) => {
				settings.maxTitleLength = value;
				await save();
			}),
		);

	new Setting(containerEl)
		.setName('Blocklist')
		.setDesc(
			'Links containing any of these, separated by commas or lines, are never fetched. They get the site name as their title.',
		)
		.addTextArea((text) =>
			text
				.setPlaceholder('localhost, example.com')
				.setValue(settings.blocklist)
				.onChange(async (value) => {
					settings.blocklist = value;
					await save();
				}),
		);

	new Setting(containerEl)
		.setName('Load protected pages in a hidden window')
		.setDesc(
			'When a site answers with a "checking your browser" page or no title, open the page in a hidden, private browser window to get its real title. Runs the page\'s scripts and takes a few seconds. Desktop only.',
		)
		.addToggle((toggle) =>
			toggle.setValue(settings.useBrowser).onChange(async (value) => {
				settings.useBrowser = value;
				await save();
			}),
		);
}
