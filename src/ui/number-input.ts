import type { TextComponent } from 'obsidian';

/*
 * Number boxes for settings. The box is a real number field (so it uses
 * your system's number format), only digits and a decimal separator
 * can be typed (at most 2 digits, at most 1 after the separator), its
 * allowed range is part of the
 * setting's description, and anything outside that range is marked in red
 * and not saved. Leaving the box sets a value past a limit to that limit;
 * anything else unusable (like an empty box) shows the saved value again.
 * Either way the box never shows a value that isn't in effect.
 */

export interface NumberRange {
	min: number;
	/** No upper limit if left out. */
	max?: number;
	/** Whole numbers only. */
	integer?: boolean;
}

/** Most digits a number box takes, before and after the decimal separator together. */
export const MAX_DIGITS = 2;

/** Most decimals a number box takes. */
export const MAX_DECIMALS = 1;

/** The range in words, for a setting's description. */
export function describeRange(range: NumberRange): string {
	const kind = range.integer
		? 'whole number'
		: `number with up to ${MAX_DECIMALS} decimal${MAX_DECIMALS === 1 ? '' : 's'}`;
	const limits =
		range.max === undefined ? `${range.min} or more` : `${range.min} to ${range.max}`;
	return `Allowed: a ${kind}, ${limits}. Values past a limit are set to it.`;
}

/** Whether a number box's `value` has more than `MAX_DECIMALS` decimals. */
export function hasTooManyDecimals(value: string): boolean {
	const decimals = /[.,](\d*)$/.exec(value)?.[1] ?? '';
	return decimals.length > MAX_DECIMALS;
}

/** Whether a number box's `value` has more than `MAX_DIGITS` digits. */
export function hasTooManyDigits(value: string): boolean {
	return (value.match(/\d/g)?.length ?? 0) > MAX_DIGITS;
}

/** The limit `value` is past (min if below it, max if above it), or null. */
export function limitPassed(value: string, range: NumberRange): number | null {
	if (value.trim() === '') return null;
	const number = Number(value);
	if (Number.isNaN(number)) return null;
	if (number < range.min) return range.min;
	if (range.max !== undefined && number > range.max) return range.max;
	return null;
}

/**
 * Whether typed or pasted `text` only has characters a number in `range`
 * can contain: digits, plus a decimal point or comma unless whole numbers
 * are required. Number fields would otherwise also accept "e", "+" and "-".
 */
export function isAllowedInput(text: string, range: NumberRange): boolean {
	return (range.integer ? /^\d*$/ : /^[\d.,]*$/).test(text);
}

/** The number in a number box's value, or null if it's empty or outside `range`. */
export function parseInRange(value: string, range: NumberRange): number | null {
	if (value.trim() === '') return null;
	const number = Number(value);
	if (!Number.isFinite(number)) return null;
	if (number < range.min || (range.max !== undefined && number > range.max)) return null;
	if (range.integer && !Number.isInteger(number)) return null;
	return number;
}

/** Make `text` a number box for `range`, saving each usable value with `save`. */
export function setUpNumberInput(
	text: TextComponent,
	range: NumberRange,
	saved: () => number,
	save: (value: number) => Promise<void>,
): void {
	const input = text.inputEl;
	input.type = 'number';
	input.min = String(range.min);
	if (range.max !== undefined) input.max = String(range.max);
	input.step = range.integer ? '1' : 'any';
	input.addClass('master-plugin-number-input');

	// A number field reports '' for text it can't read (like "1,2,3"),
	// so badInput is checked too.
	const read = () => (input.validity.badInput ? null : parseInRange(input.value, range));
	const markInvalid = (invalid: boolean) => {
		input.toggleClass('master-plugin-invalid', invalid);
		input.setAttribute('aria-invalid', String(invalid));
	};

	// Refuse characters that can't be part of an allowed number, typed or pasted.
	input.addEventListener('beforeinput', (evt) => {
		if (evt.data !== null && !isAllowedInput(evt.data, range)) evt.preventDefault();
	});

	text.setValue(String(saved()));
	// The box's text before the latest change, to undo an extra digit or decimal.
	let lastValue = input.value;
	// A saved value outside the range (from an older version) is marked too.
	markInvalid(read() === null);
	input.addEventListener('input', () => {
		if (
			hasTooManyDigits(input.value) ||
			(!range.integer && hasTooManyDecimals(input.value))
		) {
			input.value = lastValue; // Refuse the extra digit or decimal.
			return;
		}
		lastValue = input.value;
		const value = read();
		markInvalid(value === null);
		if (value !== null) void save(value);
	});
	// Leaving the box (blur) with an unusable value: a value past a limit
	// is set to that limit and saved; anything else shows the saved value.
	input.addEventListener('blur', () => {
		if (read() !== null) return;
		const limit = input.validity.badInput ? null : limitPassed(input.value, range);
		text.setValue(String(limit ?? saved()));
		lastValue = input.value;
		markInvalid(false);
		if (limit !== null) void save(limit);
	});
}
