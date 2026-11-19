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
		assert.equal(describeRange({ min: 0 }), `Allowed: a number with up to 1 decimal, 0 or more.${snap}`);
		assert.equal(describeRange({ min: 0, integer: true }), `Allowed: a whole number, 0 or more.${snap}`);
		assert.equal(describeRange({ min: 1, max: 5 }), `Allowed: a number with up to 1 decimal, 1 to 5.${snap}`);
	});

	test('more than 1 decimal is too many', () => {
		for (const value of ['1', '1.', '1.5', '0,5', '']) assert.equal(hasTooManyDecimals(value), false, value);
		for (const value of ['1.25', '0,12', '.01']) assert.equal(hasTooManyDecimals(value), true, value);
	});

	test('more than 2 digits is too many, wherever the decimal separator is', () => {
		for (const value of ['', '7', '42', '0.5', '9,9', '.5']) assert.equal(hasTooManyDigits(value), false, value);
		for (const value of ['100', '1.25', '12.5', '0,05', '007']) assert.equal(hasTooManyDigits(value), true, value);
	});

	test('the limit a value is past', () => {
		assert.equal(limitPassed('7', { min: 0, max: 5 }), 5);
		assert.equal(limitPassed('-1', { min: 0, max: 5 }), 0);
		assert.equal(limitPassed('3', { min: 0, max: 5 }), null);
		assert.equal(limitPassed('1000', { min: 0 }), null);
		assert.equal(limitPassed('', { min: 0, max: 5 }), null);
		assert.equal(limitPassed('abc', { min: 0, max: 5 }), null);
	});

	test('values inside the range are taken as they are', () => {
		assert.equal(parseInRange('0', { min: 0 }), 0);
		assert.equal(parseInRange('0.5', { min: 0 }), 0.5);
		assert.equal(parseInRange('5', { min: 1, max: 5 }), 5);
		assert.equal(parseInRange('3', { min: 0, integer: true }), 3);
	});

	test('anything else is refused, never clamped', () => {
		assert.equal(parseInRange('', { min: 0 }), null);
		assert.equal(parseInRange('-1', { min: 0 }), null);
		assert.equal(parseInRange('6', { min: 1, max: 5 }), null);
		assert.equal(parseInRange('1.5', { min: 0, integer: true }), null);
		assert.equal(parseInRange('abc', { min: 0 }), null);
	});
});

describe('typing in number boxes', () => {
	test('digits and a decimal point or comma can be typed', () => {
		for (const text of ['3', '0.5', '0,5', '12']) assert.equal(isAllowedInput(text, { min: 0 }), true, text);
	});

	test('e, + and - are refused, and decimals in whole-number boxes', () => {
		for (const text of ['e', 'E', '+', '-', '1e3', 'abc']) {
			assert.equal(isAllowedInput(text, { min: 0 }), false, text);
		}
		assert.equal(isAllowedInput('.', { min: 0, integer: true }), false);
		assert.equal(isAllowedInput(',', { min: 0, integer: true }), false);
	});
});
