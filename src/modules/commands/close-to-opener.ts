import { App, Component, WorkspaceLeaf } from 'obsidian';

/*
 * Closing a tab goes back to the tab it was opened from (a link followed
 * into a new tab, or a viewer's Open in new tab), instead of the tab
 * Obsidian picks next to it. A tab is "opened from" the tab that was
 * active when it appeared and became active. Tabs opened in the
 * background, and sidebar tabs, have no opener.
 */
export class CloseToOpener extends Component {
	/** Each tab's opener, while both exist. */
	private readonly openers = new WeakMap<WorkspaceLeaf, WorkspaceLeaf>();
	/** The tabs as of the last switch of the active tab. */
	private known = new Set<WorkspaceLeaf>();
	private lastActive: WorkspaceLeaf | null = null;

	constructor(private readonly app: App) {
		super();
	}

	onload(): void {
		const { workspace } = this.app;
		this.known = this.tabs();
		this.lastActive = workspace.getMostRecentLeaf();
		this.registerEvent(workspace.on('active-leaf-change', (leaf) => this.activeChanged(leaf)));
	}

	/** Tabs in the main area and popout windows, not the sidebars. */
	private tabs(): Set<WorkspaceLeaf> {
		const { workspace } = this.app;
		const tabs = new Set<WorkspaceLeaf>();
		workspace.iterateAllLeaves((leaf) => {
			const root = leaf.getRoot();
			if (root !== workspace.leftSplit && root !== workspace.rightSplit) tabs.add(leaf);
		});
		return tabs;
	}

	private activeChanged(leaf: WorkspaceLeaf | null): void {
		const tabs = this.tabs();
		const previous = this.lastActive;
		this.lastActive = leaf;
		const known = this.known;
		this.known = tabs;
		if (!leaf || !tabs.has(leaf)) return;
		if (previous && !known.has(leaf) && tabs.has(previous)) {
			this.openers.set(leaf, previous);
			return;
		}
		// The active tab was closed: Obsidian picked `leaf`; go to its opener instead.
		const opener = previous && !tabs.has(previous) ? this.openers.get(previous) : undefined;
		if (opener && opener !== leaf && tabs.has(opener)) this.app.workspace.setActiveLeaf(opener, { focus: true });
	}
}
