import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { trimEditor } from '../src/modules/trim-whitespace';
import { hookSaveCommand } from '../src/modules/trim-whitespace/save-hook';
import { DEFAULT_TRIM_WHITESPACE_SETTINGS } from '../src/modules/trim-whitespace/settings';
import {
	applyTrimEdits,
	findTrimEdits,
	TrimOptions,
} from '../src/modules/trim-whitespace/trim';

// Each test turns on the options it checks.
const defaults = { ...DEFAULT_TRIM_WHITESPACE_SETTINGS, leadingSpaces: false, multipleSpaces: false };

function trim(text: string, options: Partial<TrimOptions> = {}): string {
	const opts = { ...defaults, ...options };
	return applyTrimEdits(text, findTrimEdits(text, opts));
}

describe('trimming', () => {
	test('removes trailing spaces and tabs on each line', () => {
		assert.equal(trim('a  \nb\t\nc \t \nd'), 'a\nb\nc\nd');
	});

	test('keeps leading and inner whitespace', () => {
		assert.equal(trim('  - a  b\n\t- c'), '  - a  b\n\t- c');
	});

	test('spaces only or tabs only', () => {
		assert.equal(trim('a \t\nb\t ', { trailingTabs: false, trailingLines: false }), 'a \t\nb\t');
		assert.equal(trim('a \t\nb\t ', { trailingSpaces: false, trailingLines: false }), 'a \nb\t ');
	});

	test('trailing lines: removed, or a set number kept', () => {
		const keep = (lines: number) => ({ keepTrailingLines: true, trailingLinesToKeep: lines });
		assert.equal(trim('a\n\n\n  \n'), 'a');
		assert.equal(trim('a\n\n\n', { trailingLinesToKeep: 3 }), 'a', 'none kept while the switch is off');
		assert.equal(trim('a\n\n\n', keep(1)), 'a\n');
		assert.equal(trim('a', keep(1)), 'a\n');
		assert.equal(trim('a  \n\n', keep(2)), 'a\n\n');
		assert.equal(trim('a\n\n', { trailingLines: false }), 'a\n\n');
	});

	test('inner blank lines stay', () => {
		assert.equal(trim('a\n\n\nb\n'), 'a\n\n\nb');
	});

	test('empty or blank notes are left alone', () => {
		assert.deepEqual(findTrimEdits('', defaults), []);
		assert.equal(trim('\n\n', { trailingSpaces: false }), '\n\n');
	});

	test('nothing to trim: no edits', () => {
		assert.deepEqual(findTrimEdits('a\nb', defaults), []);
	});

	test('edits are in order and never overlap', () => {
		const edits = findTrimEdits('a \nb\t\n  \n\n', defaults);
		for (let i = 1; i < edits.length; i++) {
			const prev = edits[i - 1];
			const edit = edits[i];
			assert.ok(prev && edit && prev.to <= edit.from);
		}
	});
});

describe('start of lines', () => {
	const on = { leadingSpaces: true };

	test('off', () => {
		assert.equal(trim('  a\n\tb'), '  a\n\tb');
	});

	test('removes spaces from indentation, keeping tabs', () => {
		assert.equal(trim('  a\n\tb\n \t c\n\t\t  d', on), 'a\n\tb\n\tc\n\t\td');
	});

	test('the example: spaces after a tab go, tab levels stay', () => {
		const note = 'random text\n\tqfewh\n\t  vwecs je. 3rewf. 2.\n\t\tersdfe';
		assert.equal(trim(note, on), 'random text\n\tqfewh\n\tvwecs je. 3rewf. 2.\n\t\tersdfe');
	});

	test('one edit per run of spaces, nothing else touched', () => {
		assert.deepEqual(findTrimEdits(' \t  a b', { ...defaults, ...on }), [
			{ from: 0, to: 1, text: '' },
			{ from: 2, to: 4, text: '' },
		]);
	});

	test('space-only list items get tabs at the same nesting, unless told not to', () => {
		const note = '- a\n  - b\n\t 1. c\n  text';
		assert.equal(trim(note, on), '- a\n\t- b\n\t1. c\ntext');
		assert.equal(trim(note, { ...on, preserveIndentedLists: false }), '- a\n- b\n\t1. c\ntext');
	});

	test('the bullet example: spaces go from tab-indented bullets', () => {
		const note = '* random text\n\t* qfewh\n\t  * v. wecs je. 3rewf. 2.\n\t\t* ersdfe';
		assert.equal(
			trim(note, on),
			'* random text\n\t* qfewh\n\t* v. wecs je. 3rewf. 2.\n\t\t* ersdfe',
		);
		assert.equal(trim(' \t- a\n\t \t- b', on), '\t- a\n\t\t- b');
	});

	test('the note from lutein.md: 5 spaces become one tab level', () => {
		const note = '- produced in [[cempasúchil]]\n     - random text\n\t- qfewh\n\t- v. wecs je. 3rewf. 2.\n\t\t- ersdfe\n';
		assert.equal(
			trim(note, on),
			'- produced in [[cempasúchil]]\n\t- random text\n\t- qfewh\n\t- v. wecs je. 3rewf. 2.\n\t\t- ersdfe',
		);
	});

	test('nesting follows the items above, at any depth', () => {
		const note = '- a\n  - b\n    - c\n  - d\n- e\n   - f';
		assert.equal(trim(note, on), '- a\n\t- b\n\t\t- c\n\t- d\n- e\n\t- f');
	});

	test('tab width decides how deep mixed and spaced items are', () => {
		// Two spaces are less deep than a 4-wide tab, but deeper than a 1-wide one.
		const note = '- a\n\t- b\n  - c';
		const opts = { ...defaults, ...on };
		assert.equal(applyTrimEdits(note, findTrimEdits(note, opts, 4)), '- a\n\t- b\n\t- c');
		assert.equal(applyTrimEdits(note, findTrimEdits(note, opts, 1)), '- a\n\t- b\n\t\t- c');
	});

	test('space-indented items with no list above keep their spaces', () => {
		assert.equal(trim('# Heading\n  - a', on), '# Heading\n  - a');
		assert.equal(trim('- x\ntext\n  - a', on), '- x\ntext\n  - a', 'a paragraph ends the list');
	});

	test('an empty list item keeps the space after its marker', () => {
		assert.equal(trim('a\n- \nb'), 'a\n- \nb');
		assert.equal(trim('a\n-  \t\n1. \n- [ ]  \n> - \nb'), 'a\n- \n1. \n- [ ] \n> - \nb');
		assert.equal(trim('a\n- \n\n'), 'a\n- ', 'also at the end of the note');
		assert.equal(trim('a\n- ', { keepTrailingLines: true, trailingLinesToKeep: 1 }), 'a\n- \n');
		assert.equal(trim('a\n-', {}), 'a\n-', 'nothing is added');
	});

	test('a dash that is not a list marker is not kept', () => {
		assert.equal(trim('  -word', on), '-word');
	});

	test('whitespace-only lines become empty', () => {
		assert.equal(trim('a\n \t \nb', { ...on, trailingSpaces: false, trailingTabs: false }), 'a\n\t\nb');
	});
});

describe('repeated whitespace', () => {
	test('off', () => {
		assert.equal(trim('a  b\n\n\n\nc'), 'a  b\n\n\n\nc');
	});

	test('collapses runs of spaces and tabs between words', () => {
		assert.equal(trim('a   b  c', { multipleSpaces: true }), 'a b c');
		assert.equal(trim('a\t\t\tb', { multipleTabs: true }), 'a\tb');
		assert.equal(trim('a  b\t\tc', { multipleSpaces: true }), 'a b\t\tc');
	});

	test('leaves indentation, table padding and inline code', () => {
		const opts = { multipleSpaces: true };
		assert.equal(trim('    a  b', opts), '    a b');
		assert.equal(trim('|  a  |  b   |', opts), '|  a  |  b   |');
		assert.equal(trim('x  `a  b`  y', opts), 'x `a  b` y');
		assert.equal(trim('x  ``a ` b``  y', opts), 'x ``a ` b`` y');
		assert.equal(trim('x  `open  code', opts), 'x `open  code');
	});

	test('collapses runs of blank lines into one', () => {
		const opts = { multipleLines: true };
		assert.equal(trim('a\n\n\n\nb', opts), 'a\n\nb');
		assert.equal(trim('a\n  \n\t\n\nb', opts), 'a\n\nb');
		assert.equal(trim('a\n\nb', opts), 'a\n\nb');
		assert.equal(trim('\n\n\na', opts), '\na');
	});

	test('blank lines at the end with trailing lines off', () => {
		assert.equal(trim('a\n\n\n', { multipleLines: true, trailingLines: false }), 'a\n');
	});

	test('all rules on: edits never overlap and match one pass', () => {
		const opts = {
			leadingSpaces: true,
			multipleSpaces: true,
			multipleTabs: true,
			multipleLines: true,
			keepTrailingLines: true,
			trailingLinesToKeep: 1,
		};
		const note = '  a  b  \n\n \t\n\n\t-  c\t\t\n\n\n';
		const edits = findTrimEdits(note, { ...defaults, ...opts });
		for (let i = 1; i < edits.length; i++) {
			const prev = edits[i - 1];
			const edit = edits[i];
			assert.ok(prev && edit && prev.to <= edit.from, JSON.stringify(edits));
		}
		assert.equal(trim(note, opts), 'a b\n\n\t- c\n');
	});
});

describe('protected lines', () => {
	const all = {
		leadingSpaces: true,
		multipleSpaces: true,
		multipleLines: true,
	};

	test('properties keep indentation and spacing, only lose trailing whitespace', () => {
		const note = '---\ntags:  \n  nested:  a  b\n\n\n---\n  text  here';
		assert.equal(trim(note, all), '---\ntags:\n  nested:  a  b\n\n\n---\ntext here');
	});

	test('--- later in the note is not frontmatter', () => {
		assert.equal(trim('a\n---\n  b', all), 'a\n---\nb');
	});

	test('code blocks keep indentation and spacing', () => {
		const note = '  ```js  \n  if  (a)\n\n\n    b()\n  ```\n  c';
		assert.equal(trim(note, all), '  ```js\n  if  (a)\n\n\n    b()\n  ```\nc');
	});
});

describe('code blocks', () => {
	const note = 'x \n```js\nconst a = 1;  \n\t\n```  \ny \n';

	test('lines inside fences are untouched', () => {
		assert.equal(trim(note), 'x\n```js\nconst a = 1;  \n\t\n```\ny');
	});

	test('trimmed too when preserving is off', () => {
		assert.equal(
			trim(note, { preserveCodeBlocks: false }),
			'x\n```js\nconst a = 1;\n\n```\ny',
		);
	});

	test('tilde fences, longer fences, fences in quotes and lists', () => {
		assert.equal(trim('~~~\na \n~~~\nb '), '~~~\na \n~~~\nb');
		assert.equal(trim('````\na \n```\nb \n````\nc '), '````\na \n```\nb \n````\nc');
		assert.equal(trim('> ```\n> a \n> ```\nb '), '> ```\n> a \n> ```\nb');
		assert.equal(trim('- ```\n  a \n  ```\nb '), '- ```\n  a \n  ```\nb');
	});

	test('inline code is not a fence', () => {
		assert.equal(trim('```a``` \nb '), '```a```\nb');
	});

	test('a note ending in an unclosed fence keeps its end', () => {
		assert.equal(trim('a \n```\nb \n\n'), 'a\n```\nb \n\n');
	});
});

describe('editor', () => {
	test('applies all edits in one transaction, by position', () => {
		const text = 'a \nb\n\n';
		const calls: unknown[] = [];
		const editor = {
			getValue: () => text,
			offsetToPos: (offset: number) => {
				const before = text.slice(0, offset).split('\n');
				return { line: before.length - 1, ch: before[before.length - 1]?.length ?? 0 };
			},
			transaction: (tx: unknown) => calls.push(tx),
		};
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		trimEditor(editor as any, defaults);
		assert.deepEqual(calls, [
			{
				changes: [
					{ from: { line: 0, ch: 1 }, to: { line: 0, ch: 2 }, text: '' },
					{ from: { line: 1, ch: 1 }, to: { line: 3, ch: 0 }, text: '' },
				],
			},
		]);
	});

	test('no transaction when nothing changes', () => {
		let calls = 0;
		const editor = { getValue: () => 'a', transaction: () => calls++ };
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		trimEditor(editor as any, defaults);
		assert.equal(calls, 0);
	});
});

/** An app whose save command behaves like Obsidian 1.15.1's. */
function appWithSave() {
	const log: string[] = [];
	const command = {
		id: 'editor:save-file',
		name: 'Save current file',
		checkCallback: (checking: boolean): boolean => {
			if (!checking) log.push('save');
			return true;
		},
	};
	const app = { commands: { commands: { 'editor:save-file': command } } };
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	return { app: app as any, command, log };
}

describe('save hook', () => {
	test('trims before saving, and only when the command runs', () => {
		const { app, command, log } = appWithSave();
		hookSaveCommand(app, () => log.push('trim'));

		assert.equal(command.checkCallback(true), true, 'still available');
		assert.deepEqual(log, [], 'checking does nothing');

		assert.equal(command.checkCallback(false), true);
		assert.deepEqual(log, ['trim', 'save']);
	});

	test('still saves if trimming fails', () => {
		const { app, command, log } = appWithSave();
		const error = console.error;
		console.error = () => {};
		try {
			hookSaveCommand(app, () => {
				throw new Error('boom');
			});
			command.checkCallback(false);
		} finally {
			console.error = error;
		}
		assert.deepEqual(log, ['save']);
	});

	test('unhooking restores the original command', () => {
		const { app, command } = appWithSave();
		const original = command.checkCallback;
		const unhook = hookSaveCommand(app, () => {});
		assert.notEqual(command.checkCallback, original);
		unhook?.();
		assert.equal(command.checkCallback, original);
	});

	test('unhooking under another wrapper leaves it and stops trimming', () => {
		const { app, command, log } = appWithSave();
		const unhook = hookSaveCommand(app, () => log.push('trim'));
		const ours = command.checkCallback;
		const theirs = (checking: boolean) => {
			if (!checking) log.push('theirs');
			return ours(checking);
		};
		command.checkCallback = theirs;

		unhook?.();
		assert.equal(command.checkCallback, theirs);
		command.checkCallback(false);
		assert.deepEqual(log, ['theirs', 'save']);
	});

	test('no save command: returns null', () => {
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		assert.equal(hookSaveCommand({} as any, () => {}), null);
	});
});
