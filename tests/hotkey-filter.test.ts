import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	CommandState,
	commandsByHotkey,
	conflictingIds,
	Filters,
	isShown,
} from '../src/ui/hotkey-filter';

/* Filters of the hotkey list; rules follow Obsidian 1.15.1's Hotkeys page. */

const V = { modifiers: ['Mod', 'Shift'], key: 'V' } as const;
const E = { modifiers: ['Mod'], key: 'E' } as const;

const byDefault: CommandState = { id: 'p:paste', name: 'Paste', defaults: [{ ...V, modifiers: [...V.modifiers] }] };
const byMe: CommandState = { id: 'p:edit', name: 'Edit', custom: [{ ...E, modifiers: [...E.modifiers] }] };
const cleared: CommandState = { id: 'p:cut', name: 'Cut', custom: [], defaults: [{ modifiers: ['Mod'], key: 'X' }] };
const none: CommandState = { id: 'p:none', name: 'None' };
const all = [byDefault, byMe, cleared, none];

function shown(filters: Partial<Filters>): string[] {
	const full: Filters = { matches: null, status: 'show-all', hotkey: null, conflicting: new Set(), ...filters };
	return all.filter((c) => isShown(c, full)).map((c) => c.name);
}

test('status chips', () => {
	assert.deepEqual(shown({}), ['Paste', 'Edit', 'Cut', 'None']);
	assert.deepEqual(shown({ status: 'show-assigned' }), ['Paste', 'Edit', 'Cut'], 'a cleared default still counts, as in Obsidian');
	assert.deepEqual(shown({ status: 'show-user-assigned' }), ['Edit', 'Cut']);
	assert.deepEqual(shown({ status: 'show-unassigned' }), ['None']);
	assert.deepEqual(shown({ status: 'show-conflicts', conflicting: new Set(['p:edit']) }), ['Edit']);
});

test('text search matches name or ID', () => {
	const matches = (q: string) => (text: string) => text.toLowerCase().includes(q);
	assert.deepEqual(shown({ matches: matches('past') }), ['Paste']);
	assert.deepEqual(shown({ matches: matches('p:') }), ['Paste', 'Edit', 'Cut', 'None']);
});

test('hotkey filter uses the hotkeys shown (custom over default)', () => {
	assert.deepEqual(shown({ hotkey: '⌘ ⇧ V' }), ['Paste']);
	assert.deepEqual(shown({ hotkey: '⌘ X' }), [], 'Cut\'s default was cleared');
});

test('conflicts: commands sharing a shown hotkey', () => {
	const other: CommandState = { id: 'app:x', name: 'Other', defaults: [{ modifiers: ['Mod'], key: 'E' }] };
	const byHotkey = commandsByHotkey([...all, other]);
	assert.deepEqual(byHotkey.get('⌘ E')?.map((c) => c.id), ['p:edit', 'app:x']);
	assert.deepEqual([...conflictingIds(byHotkey)].sort(), ['app:x', 'p:edit']);
});
