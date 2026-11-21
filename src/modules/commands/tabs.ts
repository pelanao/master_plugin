import { App, Command, Component, Notice, WorkspaceLeaf } from 'obsidian';

/*
 * A fix to Obsidian's tab commands, wrapping the command, so its hotkey
 * wherever it's set and the command palette both use it. Checked against
 * Obsidian 1.15.1, which reads `checkCallback` each time a command runs:
 *
 * - "Undo close tab" (Cmd/Ctrl+Shift+T) reopens a tab at the end of its
 *   tab group; with this on it goes back where it was.
 */

/** The parts of tab groups and leaves used here; not in Obsidian's public typings. */
export interface TabGroup {
	children: unknown[];
	selectTabIndex(index: number): void;
	insertChild(index: number, child: unknown): void;
	removeChild(child: unknown): void;
}
type Leaf = WorkspaceLeaf & { id?: string; parent: unknown };

interface Internals {
	commands?: { commands?: Record<string, Command | undefined> };
}
interface WorkspaceInternals {
	undoHistory?: { leafId?: string }[];
	getLeafById?(id: string): WorkspaceLeaf | null;
}

/** The leaf's tab group, if it's in one. */
export function tabGroupOf(leaf: WorkspaceLeaf | null | undefined): TabGroup | null {
	const parent = leaf?.parent as Partial<TabGroup> | undefined;
	return parent && Array.isArray(parent.children) && typeof parent.selectTabIndex === 'function'
		? (parent as TabGroup)
		: null;
}

/** Wrap command `id`'s checkCallback: `around` runs the command itself through `run`. Returns the undo, or null if not found. */
function wrapCommand(
	app: App,
	id: string,
	around: (run: () => boolean | void) => void,
): (() => void) | null {
	const command = (app as App & Internals).commands?.commands?.[id];
	const original = command?.checkCallback;
	if (!command || typeof original !== 'function') return null;
	let active = true;
	const wrapped = (checking: boolean): boolean | void => {
		if (checking || !active) return original.call(command, checking);
		let result: boolean | void = undefined;
		around(() => (result = original.call(command, false)));
		return result;
	};
	command.checkCallback = wrapped;
	return () => {
		active = false;
		// If another plugin wrapped it after us, leave its wrapper; ours then passes calls on.
		if (command.checkCallback === wrapped) command.checkCallback = original;
	};
}

/** Move `leaf` to `index` in its tab group (clamped to the group's tabs). */
export function moveTab(leaf: WorkspaceLeaf, index: number): void {
	const group = tabGroupOf(leaf);
	if (!group) return;
	const target = Math.min(index, group.children.length - 1);
	const current = group.children.indexOf(leaf);
	if (current === -1 || current === target) return;
	group.removeChild(leaf);
	group.insertChild(target, leaf);
	group.selectTabIndex(target);
}

export class ReopenInPlace extends Component {
	/** Each tab's last known place in its group, by leaf ID; kept after it closes. */
	private readonly places = new Map<string, number>();

	constructor(private readonly app: App) {
		super();
	}

	onload(): void {
		const workspace = this.app.workspace as typeof this.app.workspace & WorkspaceInternals;
		const remember = () =>
			workspace.iterateAllLeaves((leaf) => {
				const id = (leaf as Leaf).id;
				const group = tabGroupOf(leaf);
				if (id && group) this.places.set(id, group.children.indexOf(leaf));
			});
		remember();
		this.registerEvent(workspace.on('layout-change', remember));

		const undo = wrapCommand(this.app, 'workspace:undo-close-pane', (run) => {
			const id = workspace.undoHistory?.[0]?.leafId;
			run();
			const place = id === undefined ? undefined : this.places.get(id);
			const leaf = id === undefined ? null : workspace.getLeafById?.(id);
			if (leaf && place !== undefined) {
				moveTab(leaf, place);
				workspace.setActiveLeaf(leaf, { focus: true });
			}
		});
		if (undo) this.register(undo);
		else new Notice("Reopen tab in place: couldn't find Obsidian's undo close tab command.");
	}
}
