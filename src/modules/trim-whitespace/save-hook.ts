import type { App, Command } from 'obsidian';

/*
 * Runs code just before Obsidian's own "Save current file" command
 * (`editor:save-file`, Cmd/Ctrl+S by default), which has no event to
 * listen to.
 *
 * It wraps the command's `checkCallback`, checked against Obsidian 1.15.1,
 * where it is `(checking) => { if a file view is open: checking || save();
 * return true }`. Unlike the Trim Whitespace plugin's version, this:
 *
 * - only runs when the command really runs, not when Obsidian merely
 *   checks whether it's available (as the command palette does);
 * - passes `checking` on and returns the original result, so the command
 *   still shows up in the command palette;
 * - always saves, even if `beforeSave` throws;
 * - is undone when the module turns off.
 */

const SAVE_COMMAND_ID = 'editor:save-file';

type CheckCallback = (checking: boolean) => boolean | void;

interface AppInternals {
	commands?: { commands?: Record<string, Command | undefined> };
}

/**
 * Call `beforeSave` each time the save command runs. Returns a function
 * that removes the hook, or null if the command couldn't be found.
 */
export function hookSaveCommand(
	app: App,
	beforeSave: () => void,
): (() => void) | null {
	const command = (app as App & AppInternals).commands?.commands?.[
		SAVE_COMMAND_ID
	];
	const original = command?.checkCallback;
	if (!command || typeof original !== 'function') return null;

	let active = true;
	const wrapped: CheckCallback = (checking) => {
		if (!checking && active) {
			try {
				beforeSave();
			} catch (error) {
				console.error('Master plugin: trimming before save failed', error);
			}
		}
		return original.call(command, checking);
	};
	command.checkCallback = wrapped;

	return () => {
		active = false;
		// If another plugin wrapped the command after us, putting the
		// original back would remove its wrapper too. Ours then just passes
		// calls through.
		if (command.checkCallback === wrapped) command.checkCallback = original;
	};
}
