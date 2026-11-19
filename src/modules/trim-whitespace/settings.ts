import { Setting, setTooltip } from 'obsidian';
import type { TrimOptions } from './trim';

export interface TrimWhitespaceSettings extends TrimOptions {
	/** Also trim a short while after the last edit, not only on save. */
	autoTrim: boolean;
	/** Seconds to wait after the last edit before trimming. */
	autoTrimDelay: number;
}

/** Same defaults as the Trim Whitespace plugin, except trimming while typing is off. */
export const DEFAULT_TRIM_WHITESPACE_SETTINGS: TrimWhitespaceSettings = {
	autoTrim: false,
	autoTrimDelay: 2.5,
	trailingSpaces: true,
	trailingTabs: true,
	trailingLines: true,
	trailingLinesToKeep: 0,
	leadingSpaces: false,
	preserveIndentedLists: true,
	multipleSpaces: false,
	multipleTabs: false,
	multipleLines: false,
	preserveCodeBlocks: true,
};

type ToggleKey = {
	[K in keyof TrimWhitespaceSettings]: TrimWhitespaceSettings[K] extends boolean
		? K
		: never;
}[keyof TrimWhitespaceSettings];

/** Render the module's settings into `containerEl`. */
export function renderTrimWhitespaceSettings(
	containerEl: HTMLElement,
	settings: TrimWhitespaceSettings,
	save: () => Promise<void>,
): void {
	const heading = (name: string) => new Setting(containerEl).setName(name).setHeading();
	const toggle = (name: string, desc: string, key: ToggleKey) =>
		new Setting(containerEl)
			.setName(name)
			.setDesc(desc)
			.addToggle((t) =>
				t.setValue(settings[key]).onChange(async (value) => {
					settings[key] = value;
					await save();
				}),
			);

	new Setting(containerEl)
		.setName('Trim while typing')
		.setDesc(
			"Also trim the note this many seconds after you stop typing, not only when you save. Use 0 to trim as soon as you pause. Whitespace right where you're typing is left alone.",
		)
		.addText((text) => {
			const input = text.inputEl;
			setTooltip(input, 'Seconds after your last edit');
			input.inputMode = 'decimal';
			input.addClass('master-plugin-number-input');
			text.setValue(String(settings.autoTrimDelay)).onChange(async (value) => {
				const seconds = parseSeconds(value);
				input.toggleClass('master-plugin-invalid', seconds === null);
				if (seconds === null) return;
				settings.autoTrimDelay = seconds;
				await save();
			});
			// Leaving the box with something unusable in it shows the saved value again.
			input.addEventListener('blur', () => {
				if (parseSeconds(input.value) !== null) return;
				text.setValue(String(settings.autoTrimDelay));
				input.removeClass('master-plugin-invalid');
			});
		})
		.addToggle((t) =>
			t.setValue(settings.autoTrim).onChange(async (value) => {
				settings.autoTrim = value;
				await save();
			}),
		);

	toggle(
		'Preserve code blocks',
		'Leave lines inside fenced code blocks untouched. Properties (frontmatter) and fence lines only lose trailing whitespace.',
		'preserveCodeBlocks',
	);

	heading('End of lines');
	toggle(
		'Trim trailing spaces',
		'Remove spaces at the end of each line. This also removes two-space line breaks.',
		'trailingSpaces',
	);
	toggle('Trim trailing tabs', 'Remove tabs at the end of each line.', 'trailingTabs');
	toggle(
		'Trim trailing lines',
		'Remove empty lines at the end of the note.',
		'trailingLines',
	);
	new Setting(containerEl)
		.setName('Line breaks to keep at the end')
		.setDesc('Used with trim trailing lines. Use 1 to end every note with a single line break.')
		.addText((text) => {
			text.inputEl.type = 'number';
			text.inputEl.min = '0';
			text.inputEl.addClass('master-plugin-number-input');
			text.setValue(String(settings.trailingLinesToKeep)).onChange(async (value) => {
				const count = Number(value);
				if (value.trim() === '' || !Number.isInteger(count) || count < 0) return;
				settings.trailingLinesToKeep = count;
				await save();
			});
		});

	heading('Start of lines');
	toggle(
		'Trim leading spaces',
		'Remove spaces from the indentation of each line, also when they come after a tab. Tabs are kept. Text indented only with spaces, such as indented code blocks, loses its indentation.',
		'leadingSpaces',
	);
	toggle(
		'Keep list nesting',
		'List items indented only with spaces get tabs instead, at the same nesting level. Turn off to just remove the spaces, which can un-nest them.',
		'preserveIndentedLists',
	);

	heading('Repeated whitespace');
	toggle(
		'Collapse multiple spaces',
		'Turn runs of spaces between words into one space. Table padding and inline code are kept.',
		'multipleSpaces',
	);
	toggle(
		'Collapse multiple tabs',
		'Turn runs of tabs between words into one tab.',
		'multipleTabs',
	);
	toggle(
		'Collapse multiple blank lines',
		'Turn runs of blank lines into one blank line.',
		'multipleLines',
	);
}

/** Seconds typed in a box, with a dot or a comma: 0 or more, or null if unusable. */
export function parseSeconds(value: string): number | null {
	const trimmed = value.trim().replace(',', '.');
	if (!/^\d*\.?\d+$|^\d+\.$/.test(trimmed)) return null;
	const seconds = Number(trimmed);
	return Number.isFinite(seconds) ? seconds : null;
}
