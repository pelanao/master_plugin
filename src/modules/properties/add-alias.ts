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

/** Obsidian's commands that show a note's properties, in the sidebar while they're hidden in documents. */
const SHOW_IDS = [ADD_ALIAS_ID, 'markdown:add-metadata-property', 'properties:open-local'];

/** Run `then` after each of those commands. Returns the undo. */
export function afterShowCommands(app: App, then: () => void): () => void {
	const undos = SHOW_IDS.map((id) => {
		const command = (app as unknown as AppCommands).commands.commands[id];
		if (!command) return () => {};
		const { callback, checkCallback } = command;
		if (callback) {
			command.callback = () => {
				callback();
				then();
			};
		}
		if (checkCallback) {
			command.checkCallback = (checking) => {
				const ran = checkCallback(checking);
				if (ran && !checking) then();
				return ran;
			};
		}
		return () => Object.assign(command, { callback, checkCallback });
	});
	return () => undos.forEach((undo) => undo());
}
