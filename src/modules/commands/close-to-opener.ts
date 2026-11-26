import { App, Component, WorkspaceLeaf } from 'obsidian';

/*
 * Closing a tab goes back to the tab it was opened from (a link followed
 * into a new tab, or a viewer's Open in new tab), instead of the tab
 * Obsidian picks next to it. A tab is "opened from" the tab that was
 * active when it appeared and became active. Tabs opened in the
 * background, and sidebar tabs, have no opener. As in Chrome, switching
 * tabs yourself forgets every opener.
 */
export class CloseToOpener extends Component {
	/** Each tab's opener, until the next switch made by hand. */
	private openers = new WeakMap<WorkspaceLeaf, WorkspaceLeaf>();
	/** True while this goes back to an opener, a switch not made by hand. */
	private returning = false;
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
		if (!leaf || leaf === previous || !tabs.has(leaf)) return;
		if (previous && !known.has(leaf) && tabs.has(previous)) {
			this.openers.set(leaf, previous);
			return;
		}
		if (previous && !tabs.has(previous)) {
			// The active tab was closed: Obsidian picked `leaf`; go to its opener instead.
			const opener = this.openers.get(previous);
			if (opener && opener !== leaf && tabs.has(opener)) {
				this.returning = true;
				this.app.workspace.setActiveLeaf(opener, { focus: true });
				this.returning = false;
			}
		} else if (!this.returning) {
			this.openers = new WeakMap();
		}
	}
}
