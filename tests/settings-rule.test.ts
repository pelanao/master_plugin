/*
 * The rule in CLAUDE.md: a setting does exactly what its name and
 * description say. These tests draw the real settings pages and check
 * every number setting against it: the box is a number field, its
 * description states the range the box enforces, values outside the
 * range are marked and not saved while typing, leaving the box sets a
 * value past a limit to that limit (as the description says), and the
 * code uses the saved value as it is.
 */

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { FakeInput, Setting } from 'obsidian';
import { TrimWhitespaceModule } from '../src/modules/trim-whitespace';
import {
	DEFAULT_TRIM_WHITESPACE_SETTINGS,
	trimWhitespaceSettingDefinitions,
} from '../src/modules/trim-whitespace/settings';
import {
	DEFAULT_FETCH_LINK_TITLE_SETTINGS,
	fetchLinkTitleSettingDefinitions,
} from '../src/modules/fetch-link-title/settings';
import { drawDefinitions } from './support/draw-definitions';
import { shortenTitle } from '../src/modules/fetch-link-title/url';
import { describeRange, hasTooManyDigits, NumberRange } from '../src/ui/number-input';

const INVALID = 'master-plugin-invalid';

interface Page {
	name: string;
	/** Settings as saved: changed by the page, read back by the tests. */
	settings: Record<string, unknown>;
	saves: number;
	draw(settings: Record<string, unknown>, save: () => Promise<void>): void;
}

function pages(overrides: Record<string, unknown> = {}): Page[] {
	const page = (
		name: string,
		defaults: object,
		draw: (settings: never, save: () => Promise<void>) => void,
	): Page => ({
		name,
		settings: {
			...defaults,
			...Object.fromEntries(Object.entries(overrides).filter(([key]) => key in defaults)),
		},
		saves: 0,
		draw: (settings, save) => draw(settings as never, save),
	});
	return [
		page('Trim whitespace', DEFAULT_TRIM_WHITESPACE_SETTINGS, (s, save) =>
			drawDefinitions(trimWhitespaceSettingDefinitions(s, save)),
		),
		page('Fetch link title', DEFAULT_FETCH_LINK_TITLE_SETTINGS, (s, save) =>
			drawDefinitions(fetchLinkTitleSettingDefinitions(s, save)),
		),
	];
}

interface NumberBox {
	page: Page;
	setting: Setting;
	input: FakeInput;
	/** The range the box enforces, read from its attributes and, for decimals, its description. */
	range: Omit<NumberRange, 'digits'>;
	/** The saved setting this box changes. */
	key: string;
	/** Most digits the box should take: just enough for its largest value. */
	digits: number;
}

/** Draw `page` and return its number boxes. */
function numberBoxes(page: Page): NumberBox[] {
	Setting.drawn = [];
	page.draw(page.settings, async () => {
		page.saves++;
	});
	const boxes: NumberBox[] = [];
	for (const setting of Setting.drawn) {
		for (const text of setting.texts) {
			const input = text.inputEl as unknown as FakeInput;
			if (input.type !== 'number') continue;
			const range: NumberBox['range'] = {
				min: Number(input.min),
				...(input.max === '' ? {} : { max: Number(input.max) }),
				decimals: Number(/up to (\d+) decimal/.exec(setting.desc)?.[1] ?? 0),
			};
			const digits = String(range.max).length + range.decimals;
			boxes.push({ page, setting, input, range, key: keyShownIn(page, input), digits });
		}
	}
	return boxes;
}

/** The numeric setting whose saved value the box shows. */
function keyShownIn(page: Page, input: FakeInput): string {
	const keys = Object.keys(page.settings).filter(
		(key) => typeof page.settings[key] === 'number' && String(page.settings[key]) === input.value,
	);
	assert.equal(keys.length, 1, `${page.name}: can't tell which setting "${input.value}" belongs to`);
	return keys[0] ?? '';
}

function allBoxes(overrides?: Record<string, unknown>): NumberBox[] {
	return pages(overrides).flatMap(numberBoxes);
}

/** An allowed value other than the saved one. */
function otherAllowedValue(box: NumberBox): number {
	const saved = box.page.settings[box.key] as number;
	const candidates = [box.range.min, box.range.max ?? box.range.min + 7, box.range.min + 1];
	return candidates.find((value) => value !== saved) ?? box.range.min;
}

describe('every number setting does what it shows', () => {
	test('each numeric setting has a number box', () => {
		for (const page of pages()) {
			const numeric = Object.keys(page.settings).filter(
				(key) => typeof page.settings[key] === 'number',
			);
			const shown = numberBoxes(page).map((box) => box.key);
			assert.deepEqual(shown.sort(), numeric.sort(), page.name);
		}
	});

	test('the description states exactly the range the box enforces', () => {
		for (const box of allBoxes()) {
			assert.ok(
				box.setting.desc.includes(describeRange(box.range)),
				`${box.setting.name}: "${box.setting.desc}" doesn't state ${describeRange(box.range)}`,
			);
		}
	});

	test('the saved default is inside the stated range', () => {
		for (const box of allBoxes()) {
			assert.equal(box.input.attributes['aria-invalid'], 'false', box.setting.name);
		}
	});

	test('an allowed value is saved exactly as typed', () => {
		for (const box of allBoxes()) {
			const value = otherAllowedValue(box);
			assert.ok(box.input.typeIn(String(value)), box.setting.name);
			assert.equal(box.page.settings[box.key], value, box.setting.name);
			assert.equal(box.input.classes.has(INVALID), false, box.setting.name);
		}
	});

	test('values outside the range are marked and not saved while typing', () => {
		for (const box of allBoxes()) {
			const outside = [box.range.min - 1, ...(box.range.max === undefined ? [] : [box.range.max + 1])];
			if (box.range.decimals === 0) outside.push(box.range.min + 0.5);
			// Values with too many digits can't be typed at all (tested below).
			for (const value of outside.filter((v) => !hasTooManyDigits(String(v), box.digits))) {
				const saved = box.page.settings[box.key];
				const savesBefore = box.page.saves;
				box.input.force(String(value));
				assert.equal(box.page.settings[box.key], saved, `${box.setting.name}: ${value}`);
				assert.equal(box.page.saves, savesBefore, `${box.setting.name}: ${value}`);
				assert.ok(box.input.classes.has(INVALID), `${box.setting.name}: ${value} not marked`);
				assert.equal(box.input.attributes['aria-invalid'], 'true');
			}
		}
	});

	test('an empty box is marked, not saved as 0', () => {
		for (const box of allBoxes()) {
			const saved = box.page.settings[box.key];
			box.input.force('');
			assert.equal(box.page.settings[box.key], saved, box.setting.name);
			assert.ok(box.input.classes.has(INVALID), box.setting.name);
		}
	});

	test('leaving the box sets a value past a limit to that limit, and saves it', () => {
		for (const box of allBoxes()) {
			const limits: [string, number][] = [[String(box.range.min - 1), box.range.min]];
			if (box.range.max !== undefined) limits.push([String(box.range.max + 1), box.range.max]);
			for (const [typed, limit] of limits.filter(([t]) => !hasTooManyDigits(t, box.digits))) {
				box.page.settings[box.key] = box.range.min + 1; // Saved value isn't the limit.
				box.input.force(typed);
				box.input.dispatch('blur');
				assert.equal(box.input.value, String(limit), `${box.setting.name}: ${typed}`);
				assert.equal(box.page.settings[box.key], limit, `${box.setting.name}: ${typed}`);
				assert.equal(box.input.classes.has(INVALID), false, box.setting.name);
			}
		}
	});

	test('a value outside the range is explained under the box, as Obsidian does', () => {
		for (const box of allBoxes()) {
			const cases: [string, string][] = [
				[String(box.range.min - 1), `Value must be at least ${box.range.min}`],
				['', 'Invalid number'],
				['1,2,3', 'Invalid number'],
			];
			if (box.range.max !== undefined) cases.push([String(box.range.max + 1), `Value must be at most ${box.range.max}`]);
			for (const [typed, message] of cases.filter(([t]) => !hasTooManyDigits(t, box.digits))) {
				box.input.force(typed);
				assert.equal(box.setting.errorMessage, message, `${box.setting.name}: "${typed}"`);
			}
			box.input.force(String(box.range.min));
			assert.equal(box.setting.errorMessage, null, `${box.setting.name}: kept once valid`);
		}
	});

	test('leaving the box clears the explanation', () => {
		for (const box of allBoxes()) {
			for (const typed of [String(box.range.min - 1), '']) {
				box.input.force(typed);
				box.input.blur();
				assert.equal(box.setting.errorMessage, null, `${box.setting.name}: "${typed}"`);
			}
		}
	});

	test('Escape puts the saved value back and leaves the box', () => {
		for (const box of allBoxes()) {
			const saved = box.page.settings[box.key];
			let left = false;
			box.input.addEventListener('blur', () => (left = true));
			box.input.force(String(box.range.min - 1));
			assert.equal(box.input.press('Escape'), false, `${box.setting.name}: Escape not handled`);
			assert.equal(box.input.value, String(saved), box.setting.name);
			assert.equal(box.page.settings[box.key], saved, box.setting.name);
			assert.equal(box.input.classes.has(INVALID), false, box.setting.name);
			assert.equal(box.setting.errorMessage, null, box.setting.name);
			assert.ok(left, `${box.setting.name}: still in the box`);
			assert.ok(box.input.press('a'), `${box.setting.name}: other keys are left alone`);
		}
	});

	test('leaving an empty box shows the value in effect again', () => {
		for (const box of allBoxes()) {
			const saved = box.page.settings[box.key];
			box.input.force('');
			box.input.dispatch('blur');
			assert.equal(box.input.value, String(saved), box.setting.name);
			assert.equal(box.page.settings[box.key], saved, box.setting.name);
			assert.equal(box.input.classes.has(INVALID), false, box.setting.name);
		}
	});

	test('a box takes the digits its largest value needs, and refuses a further digit', () => {
		for (const box of allBoxes()) {
			assert.ok(box.range.max !== undefined, `${box.setting.name}: no upper limit stated`);
			assert.ok(!hasTooManyDigits(String(box.range.max), box.digits), `${box.setting.name}: max ${box.range.max}`);
			assert.ok(box.input.typeIn('1'), box.setting.name);
			box.input.force('1'.padEnd(box.digits + 1, '2')); // e.g. "122"
			assert.equal(box.input.value, '1', box.setting.name);
			assert.equal(box.page.settings[box.key], 1, box.setting.name);
		}
	});

	test('a decimal past the allowed ones is refused', () => {
		for (const box of allBoxes().filter((b) => b.range.decimals > 0)) {
			const allowed = `0.${'5'.repeat(box.range.decimals)}`; // e.g. "0.5"
			assert.ok(box.input.typeIn(allowed), box.setting.name);
			box.input.force(`${allowed}5`);
			assert.equal(box.input.value, allowed, box.setting.name);
			assert.equal(box.page.settings[box.key], Number(allowed), box.setting.name);
		}
	});

	test('characters that are not part of a number cannot be typed', () => {
		for (const box of allBoxes()) {
			for (const text of ['e', 'E', '+', '-', '1e3']) {
				assert.equal(box.input.typeIn(text), false, `${box.setting.name}: ${text}`);
			}
			if (box.range.decimals === 0) assert.equal(box.input.typeIn('.'), false, box.setting.name);
		}
	});

	test('a saved value outside the range is shown as invalid', () => {
		const boxes = allBoxes({ autoTrimDelay: 10, trailingLinesToKeep: -1, maxTitleLength: -1 });
		for (const box of boxes) {
			const saved = box.page.settings[box.key] as number;
			const inRange = saved >= box.range.min && (box.range.max === undefined || saved <= box.range.max);
			assert.equal(box.input.classes.has(INVALID), !inRange, box.setting.name);
			assert.equal(box.setting.errorMessage !== null, !inRange, box.setting.name);
		}
	});
});

describe('the code uses the saved value as it is', () => {
	test('trim while typing waits exactly the saved delay, 0 included', () => {
		const waits: number[] = [];
		const globals = globalThis as Record<string, unknown>;
		const previous = globals.window;
		globals.window = {
			setTimeout: (_: () => void, ms: number) => waits.push(ms),
			clearTimeout: () => {},
		};
		try {
			for (const delay of [0, 0.5, 2.5, 5]) {
				// eslint-disable-next-line @typescript-eslint/no-explicit-any
				const module = new TrimWhitespaceModule({ app: {} } as any);
				module.settings = { ...DEFAULT_TRIM_WHITESPACE_SETTINGS, autoTrimDelay: delay };
				// eslint-disable-next-line @typescript-eslint/no-explicit-any
				(module as any).autoTrimmer.changed('editor', () => false);
			}
		} finally {
			globals.window = previous;
		}
		assert.deepEqual(waits, [0, 500, 2500, 5000]);
	});

	test('titles are cut exactly when longer than the maximum length', () => {
		for (let max = 1; max <= 10; max++) {
			for (let length = 0; length <= 20; length++) {
				const title = 'x'.repeat(length);
				const expected = length > max ? `${'x'.repeat(max)}...` : title;
				assert.equal(shortenTitle(title, max), expected, `max ${max}, length ${length}`);
			}
		}
		assert.equal(shortenTitle('x'.repeat(500), 0), 'x'.repeat(500));
	});
});
