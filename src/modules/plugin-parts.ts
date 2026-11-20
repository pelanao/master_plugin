import type { Extension } from '@codemirror/state';
import type { App, Command, Plugin, Workspace } from 'obsidian';

/*
 * Add commands, ribbon buttons and status bar items for a module, with a
 * way to remove each one when the module turns off.
 *
 * Why not `plugin.addCommand` and friends: those also register their own
 * cleanup on the plugin, which only runs when the whole plugin unloads.
 * Every time a module was turned on, more of that cleanup piled up, and
 * `plugin.addRibbonIcon`'s button stayed in Obsidian's ribbon list after
 * the module removed it from the screen.
 *
 * So these call the same Obsidian parts the plugin methods use (checked
 * against Obsidian 1.15.1). Those parts aren't in the public typings, so
 * each is checked first; if a future version changes them, the plugin
 * methods are used instead, which still works with the old drawbacks.
 */

interface AppInternals {
	commands?: {
		addCommand?(command: Command): void;
		removeCommand?(id: string): void;
	};
	statusBar?: {
		registerStatusBarItem?(): HTMLElement;
	};
}

interface WorkspaceInternals {
	leftRibbon?: {
		addRibbonItemButton?(
			id: string,
			icon: string,
			title: string,
			callback: (evt: MouseEvent) => unknown,
		): HTMLElement;
		removeRibbonAction?(id: string): void;
	};
}

/** Something added to Obsidian, and how to take it away again. */
export interface Added<T> {
	value: T;
	remove(): void;
}

/** Add a command. `command.id` must be unique within the plugin. */
export function addCommand(plugin: Plugin, command: Command): Added<Command> {
	const commands = (plugin.app as App & AppInternals).commands;
	const add = commands?.addCommand?.bind(commands);
	const remove = commands?.removeCommand?.bind(commands);

	if (add && remove) {
		// Same ID and name format as Plugin.addCommand.
		const full: Command = {
			...command,
			id: `${plugin.manifest.id}:${command.id}`,
			name: `${plugin.manifest.name}: ${command.name}`,
		};
		add(full);
		return { value: full, remove: () => remove(full.id) };
	}

	const added = plugin.addCommand({ ...command });
	return { value: added, remove: () => plugin.removeCommand(command.id) };
}

/** Add a button to the left ribbon. `title` must be unique within the plugin. */
export function addRibbonIcon(
	plugin: Plugin,
	icon: string,
	title: string,
	callback: (evt: MouseEvent) => unknown,
): Added<HTMLElement> {
	const ribbon = (plugin.app.workspace as Workspace & WorkspaceInternals)
		.leftRibbon;
	const add = ribbon?.addRibbonItemButton?.bind(ribbon);
	const removeAction = ribbon?.removeRibbonAction?.bind(ribbon);

	if (add && removeAction) {
		// Same ID format as Plugin.addRibbonIcon.
		const id = `${plugin.manifest.id}:${title}`;
		const el = add(id, icon, title, callback);
		return {
			value: el,
			remove: () => {
				removeAction(id);
				el.detach();
			},
		};
	}

	const el = plugin.addRibbonIcon(icon, title, callback);
	return { value: el, remove: () => el.detach() };
}

/** Add an item to the status bar (desktop only; Obsidian ignores it on mobile). */
export function addStatusBarItem(plugin: Plugin): Added<HTMLElement> {
	const statusBar = (plugin.app as App & AppInternals).statusBar;
	const register = statusBar?.registerStatusBarItem?.bind(statusBar);

	if (register) {
		const el = register();
		// Same class as Plugin.addStatusBarItem, so CSS can target it.
		el.addClass(
			`plugin-${plugin.manifest.id.toLowerCase().replace(/[^_a-zA-Z0-9-]/, '-')}`,
		);
		return { value: el, remove: () => el.detach() };
	}

	const el = plugin.addStatusBarItem();
	return { value: el, remove: () => el.detach() };
}

/** Per plugin: the one array it registered as its editor extension, which modules add to. */
const editorExtensions = new WeakMap<Plugin, Extension[]>();

/*
 * Plugin.registerEditorExtension can't be undone before the plugin
 * unloads, but the array it's given can change: Obsidian rereads it on
 * Workspace.updateOptions (public API).
 */
export function addEditorExtension(plugin: Plugin, extension: Extension): Added<Extension> {
	let extensions = editorExtensions.get(plugin);
	if (!extensions) {
		extensions = [];
		editorExtensions.set(plugin, extensions);
		plugin.registerEditorExtension(extensions);
	}
	const list = extensions;
	list.push(extension);
	plugin.app.workspace.updateOptions();
	return {
		value: extension,
		remove: () => {
			list.splice(list.indexOf(extension), 1);
			plugin.app.workspace.updateOptions();
		},
	};
}
