import { App, FileView, Notice, View, WorkspaceLeaf } from 'obsidian';

/** What Obsidian's unknown-view tab shows (checked against 1.15.1). */
const GHOST_ICON = 'lucide-ghost';

/** A view a module opens files of some types in. */
export interface FileTabs {
	/** The module's name, for notices. */
	module: string;
	type: string;
	icon: string;
	extensions: string[];
	create: (leaf: WorkspaceLeaf) => FileView;
	/** When undone: leave the tabs open, for Obsidian to reopen when the view is back. */
	keepTabs: () => boolean;
}

/** Not in the public typings; what Plugin.registerView and registerExtensions use. */
interface ViewRegistry {
	registerView(type: string, create: (leaf: WorkspaceLeaf) => FileView): void;
	unregisterView(type: string): void;
	registerExtensions(extensions: string[], type: string): void;
	unregisterExtensions(extensions: string[]): void;
}

/*
 * Plugin.registerView and registerExtensions only undo themselves when the
 * whole plugin unloads, and registering a view twice throws. So this calls
 * the same registry (checked against Obsidian 1.15.1) and returns how to
 * undo it, for a setting that can be switched off and on.
 */
export function registerFileTabs(app: App, { module, type, icon, extensions, create, keepTabs }: FileTabs): () => void {
	const found = (app as App & { viewRegistry?: Partial<ViewRegistry> })
		.viewRegistry;
	if (
		!found?.registerView ||
		!found.unregisterView ||
		!found.registerExtensions ||
		!found.unregisterExtensions
	) {
		new Notice(
			`${module}: this Obsidian version can't open its files in a tab.`,
		);
		return () => {};
	}
	const registry = found as ViewRegistry;
	/*
	 * Registering rebuilds each loaded tab of this type from what it shows now,
	 * an unknown-view (ghost) tab after Reload; a hidden one becomes an
	 * unloaded placeholder copying that icon and title. So ghosts show the
	 * file first, and are left to that rebuild rather than reopened below.
	 */
	const rebuiltByObsidian = new WeakSet<View>();
	for (const leaf of app.workspace.getLeavesOfType(type)) {
		const ghost = leaf.view;
		const file = app.vault.getFileByPath(String(leaf.getViewState().state?.file));
		if (leaf.isDeferred || ghost.getIcon() !== GHOST_ICON || !file) continue;
		ghost.getIcon = () => icon;
		ghost.getDisplayText = () => file.basename;
		rebuiltByObsidian.add(ghost);
	}
	registry.registerView(type, create);

	const claimed: string[] = [];
	const taken: string[] = [];
	for (const extension of extensions) {
		try {
			registry.registerExtensions([extension], type);
			claimed.push(extension);
		} catch {
			taken.push(extension); // another plugin or Obsidian opens these already
		}
	}
	if (taken.length > 0) {
		new Notice(
			`${module}: ${taken.map((ext) => `.${ext}`).join(', ')} files already open in another view, so this module won't open them.`,
		);
	}

	/*
	 * On Reload, Obsidian rebuilds each tab of this type when the view type goes
	 * and again when it's back; if the first rebuild ends last, the tab is
	 * left as an unknown-view (ghost) tab. Rebuild any such tab again, as
	 * Obsidian does: through an empty view, since setting the same type only
	 * updates the view's state. Icon and title are left out, or a background
	 * tab would get them (a ghost and the view type) as a placeholder.
	 */
	const reopenGhosts = () => {
		for (const leaf of app.workspace.getLeavesOfType(type)) {
			const working = (leaf as WorkspaceLeaf & { working?: boolean }).working;
			const { view } = leaf;
			if (view.getIcon() !== GHOST_ICON || leaf.isDeferred || working || rebuiltByObsidian.has(view)) continue;
			const { state } = leaf.getViewState();
			void (async () => {
				await leaf.setViewState({ type: 'empty' });
				await leaf.setViewState({ type, state });
			})();
		}
	};
	const layoutChange = app.workspace.on('layout-change', reopenGhosts);
	reopenGhosts();

	return () => {
		app.workspace.offref(layoutChange);
		registry.unregisterExtensions(claimed);
		if (!keepTabs()) app.workspace.detachLeavesOfType(type);
		registry.unregisterView(type);
	};
}
