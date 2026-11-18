import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';
import type { Hotkey } from 'obsidian';
import { CommandHotkeys, formatHotkey } from '../src/ui/command-hotkeys';

/*
 * The hotkey controls on a feature's settings page. Rules follow
 * Obsidian 1.15.1's Hotkeys page; the stub runs as desktop macOS.
 */

test('formatHotkey shows hotkeys like Obsidian does on macOS', () => {
	assert.equal(formatHotkey({ modifiers: ['Mod', 'Shift'], key: 'V' }), '⌘ ⇧ V');
	assert.equal(
		formatHotkey({ modifiers: ['Shift', 'Alt', 'Mod'], key: 'ArrowUp' }),
		'⌘ ⌥ ⇧ ↑',
		'modifiers in Obsidian\'s order',
	);
	assert.equal(formatHotkey({ modifiers: ['Mod'], key: 'PageDown' }), '⌘ Page Down');
	assert.equal(formatHotkey({ modifiers: ['Ctrl'], key: ' ' }), '⌃ Space');
});

/** A fake of Obsidian's hotkey manager and keymap. */
function setup() {
	const custom = new Map<string, Hotkey[]>();
	const defaults = new Map<string, Hotkey[]>([
		['cmd', [{ modifiers: ['Mod', 'Shift'], key: 'v' }]],
	]);
	const scopes: unknown[] = [];
	let saves = 0;
	let redraws = 0;
	const app = {
		hotkeyManager: {
			getHotkeys: (id: string) => custom.get(id),
			getDefaultHotkeys: (id: string) => defaults.get(id),
			setHotkeys: (id: string, keys: Hotkey[]) => custom.set(id, keys),
			removeHotkeys: (id: string) => custom.delete(id),
			save: async () => {
				saves++;
			},
		},
		keymap: {
			pushScope: (s: unknown) => scopes.push(s),
			popScope: (s: unknown) => scopes.splice(scopes.indexOf(s), 1),
		},
	};
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	const hotkeys: any = new CommandHotkeys(app as never, () => redraws++);
	/** Simulate a key press while recording. */
	const press = (modifiers: string, vkey: string) => {
		const evt = { preventDefault() {}, stopPropagation() {} };
		hotkeys.scope.handlers[0].func(evt, { modifiers, key: vkey.toLowerCase(), vkey });
	};
	return {
		hotkeys,
		custom,
		defaults,
		scopes,
		press,
		saves: () => saves,
		redraws: () => redraws,
	};
}

describe('recording a hotkey', () => {
	let s: ReturnType<typeof setup>;
	beforeEach(() => {
		s = setup();
	});

	test('adds the pressed hotkey after the default and stops recording', () => {
		assert.ok(s.hotkeys.available);
		s.hotkeys.start('cmd');
		assert.equal(s.scopes.length, 1, 'listening for keys');
		s.press('Meta,Shift', 'B'); // Meta is ⌘ on macOS, stored as Mod
		assert.deepEqual(s.custom.get('cmd'), [
			{ modifiers: ['Mod', 'Shift'], key: 'v' },
			{ modifiers: ['Mod', 'Shift'], key: 'B' },
		]);
		assert.equal(s.scopes.length, 0, 'stopped listening');
		assert.equal(s.saves(), 1);
		assert.ok(s.redraws() > 0);
	});

	test('ignores keys Obsidian would refuse, and keeps recording', () => {
		s.hotkeys.start('cmd');
		s.press('', 'B'); // no modifier
		s.press('Shift', 'B'); // Shift plus a letter only
		assert.equal(s.custom.has('cmd'), false);
		assert.equal(s.scopes.length, 1, 'still recording');
	});

	test('allows F-keys without modifiers', () => {
		s.hotkeys.start('cmd');
		s.press('', 'F5');
		assert.deepEqual(s.custom.get('cmd')?.at(-1), { modifiers: [], key: 'F5' });
	});

	test('doesn\'t add a hotkey the command already has', () => {
		s.hotkeys.start('cmd');
		s.press('Meta,Shift', 'v');
		assert.equal(s.custom.has('cmd'), false, 'same as the default: nothing to save');
		assert.equal(s.saves(), 0);
	});

	test('Escape cancels', () => {
		s.hotkeys.start('cmd');
		assert.equal(s.hotkeys.scope.handlers[1].func(), false);
		assert.equal(s.scopes.length, 0);
		assert.equal(s.custom.has('cmd'), false);
	});

	test('a command Obsidian doesn\'t know (feature off) uses the declared defaults', () => {
		s.hotkeys.fallbackDefaults.set('off', [{ modifiers: ['Mod', 'Shift'], key: 'e' }]);
		s.hotkeys.start('off');
		s.press('Meta', 'J');
		assert.deepEqual(s.custom.get('off'), [
			{ modifiers: ['Mod', 'Shift'], key: 'e' },
			{ modifiers: ['Mod'], key: 'J' },
		]);
	});

	test('stop() ends recording, e.g. when the page closes', () => {
		s.hotkeys.start('cmd');
		s.hotkeys.stop();
		assert.equal(s.scopes.length, 0);
		s.hotkeys.stop(); // Safe to call again.
		assert.equal(s.scopes.length, 0);
	});
});

describe('deleting a hotkey (same rules as Obsidian)', () => {
	test('deleting the default keeps an explicit empty list', async () => {
		const s = setup();
		await s.hotkeys.delete('cmd', { modifiers: ['Mod', 'Shift'], key: 'v' }, undefined, s.defaults.get('cmd'));
		assert.deepEqual(s.custom.get('cmd'), [], 'so the default stays off');
	});

	test('deleting the last custom hotkey keeps an empty list when there is a default', async () => {
		const s = setup();
		s.custom.set('cmd', [{ modifiers: ['Mod'], key: 'K' }]);
		await s.hotkeys.delete('cmd', { modifiers: ['Mod'], key: 'K' }, s.custom.get('cmd'), s.defaults.get('cmd'));
		assert.deepEqual(s.custom.get('cmd'), []);
	});

	test('deleting the last custom hotkey with no default removes the entry', async () => {
		const s = setup();
		s.custom.set('x', [{ modifiers: ['Mod'], key: 'J' }]);
		await s.hotkeys.delete('x', { modifiers: ['Mod'], key: 'J' }, s.custom.get('x'), undefined);
		assert.equal(s.custom.has('x'), false);
		assert.equal(s.saves(), 1);
	});
});

test('without Obsidian\'s hotkey manager, it reports itself unavailable', () => {
	const hotkeys = new CommandHotkeys({ keymap: {} } as never, () => undefined);
	assert.equal(hotkeys.available, false);
});
