import type { Hotkey } from 'obsidian';
import { formatHotkey } from './command-hotkeys';

/*
 * Filtering for a hotkey list, with the same rules as Obsidian 1.15.1's
 * Hotkeys page: text search on name or ID, a status chip, and a hotkey.
 */

/** Status chips, in Obsidian's order and with its labels. */
export const STATUS_FILTERS = {
	'show-conflicts': 'Conflicts',
	'show-all': 'All',
	'show-assigned': 'Assigned',
	'show-user-assigned': 'Assigned by me',
	'show-unassigned': 'Unassigned',
} as const;
export type StatusFilter = keyof typeof STATUS_FILTERS;

/** A command's hotkeys: `custom` if the user changed them, else `defaults`. */
export interface CommandState {
	id: string;
	name: string;
	custom?: Hotkey[];
	defaults?: Hotkey[];
}

export interface Filters {
	/** Text search, or null when the box is empty. */
	matches: ((text: string) => boolean) | null;
	status: StatusFilter;
	/** Only commands with this hotkey (as `formatHotkey` shows it). */
	hotkey: string | null;
	/** IDs of commands with a hotkey another command also has. */
	conflicting: ReadonlySet<string>;
}

export function isShown(command: CommandState, filters: Filters): boolean {
	const { id, name, custom, defaults } = command;
	if (filters.matches && !filters.matches(name) && !filters.matches(id)) return false;
	const shown = custom ?? defaults ?? [];
	if (filters.hotkey && !shown.some((h) => formatHotkey(h) === filters.hotkey)) {
		return false;
	}
	const isCustom = custom !== undefined;
	const hasDefault = defaults !== undefined;
	switch (filters.status) {
		case 'show-conflicts':
			return filters.conflicting.has(id);
		case 'show-assigned':
			return isCustom || hasDefault;
		case 'show-user-assigned':
			return isCustom;
		case 'show-unassigned':
			return !isCustom && !hasDefault;
		default:
			return true;
	}
}

/** Commands by each hotkey they have (as `formatHotkey` shows it). */
export function commandsByHotkey(commands: CommandState[]): Map<string, CommandState[]> {
	const byHotkey = new Map<string, CommandState[]>();
	for (const command of commands) {
		for (const hotkey of command.custom ?? command.defaults ?? []) {
			const text = formatHotkey(hotkey);
			const list = byHotkey.get(text) ?? [];
			if (!list.some((c) => c.id === command.id)) list.push(command);
			byHotkey.set(text, list);
		}
	}
	return byHotkey;
}

/** IDs of commands sharing a hotkey with another command. */
export function conflictingIds(byHotkey: Map<string, CommandState[]>): Set<string> {
	const ids = new Set<string>();
	for (const list of byHotkey.values()) {
		if (list.length > 1) for (const c of list) ids.add(c.id);
	}
	return ids;
}
