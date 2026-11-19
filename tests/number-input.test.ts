import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { describeRange, isAllowedInput, parseInRange } from '../src/ui/number-input';

describe('number boxes', () => {
	test('the range is spelled out', () => {
		assert.equal(describeRange({ min: 0 }), 'Allowed: a number, 0 or more.');
		assert.equal(describeRange({ min: 0, integer: true }), 'Allowed: a whole number, 0 or more.');
		assert.equal(describeRange({ min: 1, max: 5 }), 'Allowed: a number, 1 to 5.');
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
