import { App, Command } from 'obsidian';

export const ADD_ALIAS_ID = 'markdown:add-alias';

/** Obsidian's command list; not in its public API. */
interface AppCommands {
	commands: { commands: Record<string, Command | undefined> };
}

/**
 * While properties are hidden in documents, Obsidian's "Add alias" opens
 * the sidebar properties view. Run `addInNote` instead when it can handle
 * the active note. Returns the undo.
 */
export function redirectAddAlias(app: App, addInNote: (checking: boolean) => boolean): () => void {
	const command = (app as unknown as AppCommands).commands.commands[ADD_ALIAS_ID];
	const original = command?.checkCallback;
	if (!command || !original) return () => {};
	command.checkCallback = (checking) => addInNote(checking) || original(checking);
	return () => {
		command.checkCallback = original;
	};
}
