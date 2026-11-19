import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { trimEditor } from '../src/modules/trim-whitespace';
import { AutoTrimmer, MIN_DELAY_MS, withoutEditsAtCursors } from '../src/modules/trim-whitespace/auto-trim';
import { DEFAULT_TRIM_WHITESPACE_SETTINGS, parseSeconds } from '../src/modules/trim-whitespace/settings';
import { applyTrimEdits, findTrimEdits } from '../src/modules/trim-whitespace/trim';

const defaults = DEFAULT_TRIM_WHITESPACE_SETTINGS;

/** Trim `text` while typing, with the cursor where `|` is. */
function trimAtCursor(marked: string): string {
	const cursor = marked.indexOf('|');
	const text = marked.replace('|', '');
	const edits = withoutEditsAtCursors(text, findTrimEdits(text, defaults), [cursor]);
	const result = applyTrimEdits(text, edits);
	return result;
}

describe('whitespace at the cursor', () => {
	test('the space just typed stays, others go', () => {
		assert.equal(trimAtCursor('a  \nword |'), 'a\nword ');
	});

	test('new blank lines at the cursor stay, even at the end of the note', () => {
		assert.equal(trimAtCursor('a \nb\n\n|'), 'a\nb\n\n');
	});

	test('a cursor in the middle of a word keeps nothing extra', () => {
		assert.equal(trimAtCursor('a  \nwo|rd  '), 'a\nword');
	});

	test('a cursor inside trailing spaces keeps them all', () => {
		assert.equal(trimAtCursor('a  | \nb  '), 'a   \nb');
	});
});

/** Timers the test fires by hand. */
function manualTimers() {
	let next = 1;
	const waiting = new Map<number, { callback: () => void; ms: number }>();
	return {
		waiting,
		set: (callback: () => void, ms: number) => {
			waiting.set(next, { callback, ms });
			return next++;
		},
		clear: (id: number) => void waiting.delete(id),
		fire: () => {
			const due = [...waiting.values()];
			waiting.clear();
			for (const timer of due) timer.callback();
		},
	};
}

describe('auto-trimmer', () => {
	test('trims once, after the last change, with the set delay', () => {
		const timers = manualTimers();
		const trimmed: string[] = [];
		const trimmer = new AutoTrimmer<string>((e) => trimmed.push(e), () => 2500, timers);
		trimmer.changed('a', () => true);
		trimmer.changed('a', () => true);
		assert.equal(timers.waiting.size, 1);
		assert.equal([...timers.waiting.values()][0]?.ms, 2500);
		timers.fire();
		assert.deepEqual(trimmed, ['a']);
	});

	test('skips an editor that no longer shows the changed note', () => {
		const timers = manualTimers();
		const trimmed: string[] = [];
		const trimmer = new AutoTrimmer<string>((e) => trimmed.push(e), () => 1000, timers);
		trimmer.changed('a', () => false);
		trimmer.changed('b', () => true);
		timers.fire();
		assert.deepEqual(trimmed, ['b']);
	});

	test("the trim's own change doesn't schedule another trim", () => {
		const timers = manualTimers();
		let trimmer: AutoTrimmer<string>;
		let trims = 0;
		trimmer = new AutoTrimmer<string>(
			(e) => {
				trims++;
				trimmer.changed(e, () => true);
			},
			() => 1000,
			timers,
		);
		trimmer.changed('a', () => true);
		timers.fire();
		assert.equal(trims, 1);
		assert.equal(timers.waiting.size, 0);
	});

	test('cancel drops pending trims', () => {
		const timers = manualTimers();
		let trims = 0;
		const trimmer = new AutoTrimmer<string>(() => trims++, () => 1000, timers);
		trimmer.changed('a', () => true);
		trimmer.cancel();
		timers.fire();
		assert.equal(trims, 0);
	});

	test('a failing trim does not stop the others', () => {
		const timers = manualTimers();
		const trimmed: string[] = [];
		const trimmer = new AutoTrimmer<string>(
			(e) => {
				if (e === 'a') throw new Error('boom');
				trimmed.push(e);
			},
			() => 1000,
			timers,
		);
		const original = console.error;
		console.error = () => {};
		try {
			trimmer.changed('a', () => true);
			trimmer.changed('b', () => true);
			timers.fire();
		} finally {
			console.error = original;
		}
		assert.deepEqual(trimmed, ['b']);
	});
});

describe('editor while typing', () => {
	test('leaves the whitespace at each cursor', () => {
		const text = 'a  \nb ';
		const calls: { changes: unknown[] }[] = [];
		const editor = {
			getValue: () => text,
			listSelections: () => [{ anchor: { line: 1, ch: 2 }, head: { line: 1, ch: 2 } }],
			posToOffset: (pos: { line: number; ch: number }) => (pos.line === 1 ? 4 + pos.ch : pos.ch),
			offsetToPos: (offset: number) => {
				const before = text.slice(0, offset).split('\n');
				return { line: before.length - 1, ch: before[before.length - 1]?.length ?? 0 };
			},
			transaction: (tx: { changes: unknown[] }) => calls.push(tx),
		};
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		trimEditor(editor as any, defaults, 4, true);
		assert.deepEqual(calls, [
			{ changes: [{ from: { line: 0, ch: 1 }, to: { line: 0, ch: 3 }, text: '' }] },
		]);
	});
});

describe('delay box', () => {
	test('takes seconds with a dot or a comma, including 0', () => {
		assert.equal(parseSeconds('0'), 0);
		assert.equal(parseSeconds('0.5'), 0.5);
		assert.equal(parseSeconds('0,5'), 0.5);
		assert.equal(parseSeconds(' 3 '), 3);
		assert.equal(parseSeconds('.5'), 0.5);
		assert.equal(parseSeconds('2.'), 2);
	});

	test('refuses what is not a number of seconds', () => {
		for (const value of ['', ' ', '-1', 'abc', '1.2.3', '1e3', '1,5,0']) {
			assert.equal(parseSeconds(value), null, value);
		}
	});

	test('a delay of 0 still waits a moment', () => {
		const timers = manualTimers();
		const trimmer = new AutoTrimmer<string>(() => {}, () => 0, timers);
		trimmer.changed('a', () => true);
		assert.equal([...timers.waiting.values()][0]?.ms, MIN_DELAY_MS);
	});
});
