import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
	describeRange,
	hasTooManyDecimals,
	hasTooManyDigits,
	isAllowedInput,
	limitPassed,
	parseInRange,
} from '../src/ui/number-input';

describe('number boxes', () => {
	test('the range is spelled out', () => {
		const snap = ' Values past a limit are set to it.';
		assert.equal(describeRange({ min: 0, decimals: 1, digits: 2 }), `Allowed: a number with up to 1 decimal, 0 or more.${snap}`);
		assert.equal(describeRange({ min: 0, decimals: 0, digits: 2 }), `Allowed: a whole number, 0 or more.${snap}`);
		assert.equal(describeRange({ min: 1, max: 5, decimals: 1, digits: 2 }), `Allowed: a number with up to 1 decimal, 1 to 5.${snap}`);
	});

	test('more than the allowed decimals is too many', () => {
		for (const value of ['1', '1.', '1.5', '0,5', '']) assert.equal(hasTooManyDecimals(value, 1), false, value);
		for (const value of ['1.25', '0,12', '.01']) assert.equal(hasTooManyDecimals(value, 1), true, value);
	});

	test('more than the allowed digits is too many, wherever the decimal separator is', () => {
		for (const value of ['', '7', '42', '0.5', '9,9', '.5']) assert.equal(hasTooManyDigits(value, 2), false, value);
		for (const value of ['100', '1.25', '12.5', '0,05', '007']) assert.equal(hasTooManyDigits(value, 2), true, value);
	});

	test('the allowed decimals can differ', () => {
		assert.equal(hasTooManyDecimals('1.25', 2), false);
		assert.equal(hasTooManyDecimals('1.255', 2), true);
		assert.equal(hasTooManyDecimals('1.5', 0), true);
	});

	test('the allowed digits can differ', () => {
		assert.equal(hasTooManyDigits('1000', 4), false);
		assert.equal(hasTooManyDigits('10000', 4), true);
	});

	test('the limit a value is past', () => {
		assert.equal(limitPassed('7', { min: 0, max: 5, decimals: 1 }), 5);
		assert.equal(limitPassed('-1', { min: 0, max: 5, decimals: 1 }), 0);
		assert.equal(limitPassed('3', { min: 0, max: 5, decimals: 1 }), null);
		assert.equal(limitPassed('1000', { min: 0, decimals: 1 }), null);
		assert.equal(limitPassed('', { min: 0, max: 5, decimals: 1 }), null);
		assert.equal(limitPassed('abc', { min: 0, max: 5, decimals: 1 }), null);
	});

	test('values inside the range are taken as they are', () => {
		assert.equal(parseInRange('0', { min: 0, decimals: 1 }), 0);
		assert.equal(parseInRange('0.5', { min: 0, decimals: 1 }), 0.5);
		assert.equal(parseInRange('5', { min: 1, max: 5, decimals: 1 }), 5);
		assert.equal(parseInRange('3', { min: 0, decimals: 0 }), 3);
	});

	test('anything else is refused, never clamped', () => {
		assert.equal(parseInRange('', { min: 0, decimals: 1 }), null);
		assert.equal(parseInRange('-1', { min: 0, decimals: 1 }), null);
		assert.equal(parseInRange('6', { min: 1, max: 5, decimals: 1 }), null);
		assert.equal(parseInRange('1.5', { min: 0, decimals: 0 }), null);
		assert.equal(parseInRange('abc', { min: 0, decimals: 1 }), null);
	});
});

describe('typing in number boxes', () => {
	test('digits and a decimal point or comma can be typed', () => {
		for (const text of ['3', '0.5', '0,5', '12']) assert.equal(isAllowedInput(text, { min: 0, decimals: 1 }), true, text);
	});

	test('e, + and - are refused, and decimals in whole-number boxes', () => {
		for (const text of ['e', 'E', '+', '-', '1e3', 'abc']) {
			assert.equal(isAllowedInput(text, { min: 0, decimals: 1 }), false, text);
		}
		assert.equal(isAllowedInput('.', { min: 0, decimals: 0 }), false);
		assert.equal(isAllowedInput(',', { min: 0, decimals: 0 }), false);
	});
});
