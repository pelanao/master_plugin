import type {
	Setting,
	SettingDefinition,
	SettingDefinitionItem,
	TextComponent,
	ToggleComponent,
} from 'obsidian';
import { NumberRange, setUpNumberInput } from '../../ui/number-input';
import { settingRow } from '../../ui/setting-definitions';
import type { TrimOptions } from './trim';

export interface TrimWhitespaceSettings extends TrimOptions {
	/** Also trim a short while after the last edit, not only on save. */
	autoTrim: boolean;
	/** Seconds to wait after the last edit before trimming. */
	autoTrimDelay: number;
}

/** The user's chosen defaults. */
export const DEFAULT_TRIM_WHITESPACE_SETTINGS: TrimWhitespaceSettings = {
	autoTrim: false,
	autoTrimDelay: 1,
	trailingSpaces: true,
	trailingTabs: true,
	trailingLines: true,
	trailingLinesToKeep: 0,
	leadingSpaces: true,
	leadingSpacesToTabs: false,
	spacesPerTab: 4,
	multipleSpaces: true,
	multipleTabs: false,
	multipleLines: false,
	listGaps: false,
	preserveCodeBlocks: true,
};

const DELAY_RANGE: NumberRange = { min: 0, max: 5, decimals: 1, digits: 2 };
const SPACES_PER_TAB_RANGE: NumberRange = { min: 1, max: 8, decimals: 0, digits: 1 };
const LINES_RANGE = { min: 0, max: 5, decimals: 0, digits: 1 } satisfies NumberRange;

/**
 * Older saved settings: for a while line breaks to keep had its own
 * switch (off meant none), and before that it allowed up to 99.
 */
export function upgradeTrimWhitespaceSettings(
	saved: Partial<TrimWhitespaceSettings> & { keepTrailingLines?: boolean },
): Partial<TrimWhitespaceSettings> {
	const { keepTrailingLines, ...rest } = saved;
	const lines = keepTrailingLines === false ? 0 : rest.trailingLinesToKeep;
	return lines === undefined ? rest : { ...rest, trailingLinesToKeep: Math.min(lines, LINES_RANGE.max) };
}

type Settings = TrimWhitespaceSettings;
type KeyOf<V> = { [K in keyof Settings]: Settings[K] extends V ? K : never }[keyof Settings];

/** The module's settings, as rows for its settings page. */
export function trimWhitespaceSettingDefinitions(
	settings: Settings,
	save: () => Promise<void>,
): SettingDefinitionItem[] {
	const set =
		<K extends keyof Settings>(key: K) =>
		async (value: Settings[K]) => {
			settings[key] = value;
			await save();
		};
	const toggleInput = (key: KeyOf<boolean>) => (t: ToggleComponent) =>
		t.setValue(settings[key]).onChange(set(key));
	const numberInput = (row: Setting, range: NumberRange, key: KeyOf<number>) => (text: TextComponent) =>
		setUpNumberInput(row, text, range, () => settings[key], set(key));

	const toggle = (name: string, desc: string, key: KeyOf<boolean>) =>
		settingRow(name, desc, (row) => row.addToggle(toggleInput(key)));
	const group = (heading: string, items: SettingDefinition[]): SettingDefinitionItem => ({
		type: 'group',
		heading,
		items,
	});

	return [
		settingRow(
			'Trim while typing',
			'Also trim the note this many seconds after you stop typing, not only when you save. 0 trims right after each change. Whitespace at the cursor and anything selected are left alone.',
			(row) =>
				row
					.addText(numberInput(row, DELAY_RANGE, 'autoTrimDelay'))
					.addToggle(toggleInput('autoTrim')),
		),
		toggle(
			'Preserve code blocks',
			'Leave lines inside fenced code blocks untouched. Properties (frontmatter) and fence lines only lose trailing whitespace.',
			'preserveCodeBlocks',
		),

		group('End of lines', [
			toggle(
				'Trim trailing spaces',
				'Remove spaces at the end of each line. This also removes two-space line breaks.',
				'trailingSpaces',
			),
			toggle('Trim trailing tabs', 'Remove tabs at the end of each line.', 'trailingTabs'),
			settingRow(
				'Trim trailing lines',
				'Remove empty lines at the end of the note, keeping this many line breaks.',
				(row) =>
					row
						.addText(numberInput(row, LINES_RANGE, 'trailingLinesToKeep'))
						.addToggle(toggleInput('trailingLines')),
			),
		]),

		group('Start of lines', [
			toggle(
				'Trim leading spaces',
				'Remove spaces from the indentation of each line, also when they come after a tab. Tabs are kept. Text indented only with spaces, such as indented code blocks or lists, loses its indentation.',
				'leadingSpaces',
			),
			settingRow(
				'Turn leading spaces into tabs',
				'Turn each run of this many spaces in the indentation of a line into a tab. With trim leading spaces on, the spaces left over are then removed.',
				(row) =>
					row
						.addText(numberInput(row, SPACES_PER_TAB_RANGE, 'spacesPerTab'))
						.addToggle(toggleInput('leadingSpacesToTabs')),
			),
		]),

		group('Repeated whitespace', [
			toggle(
				'Collapse multiple spaces',
				'Turn runs of spaces between words into one space. Table padding and inline code are kept.',
				'multipleSpaces',
			),
			toggle(
				'Collapse multiple tabs',
				'Turn runs of tabs between words into one tab.',
				'multipleTabs',
			),
			toggle(
				'Collapse multiple blank lines',
				'Turn runs of blank lines into one blank line.',
				'multipleLines',
			),
			toggle(
				'Remove blank lines in lists',
				'Remove blank lines between two list items, also between items of different levels.',
				'listGaps',
			),
		]),
	];
}
