import {
	App,
	Component,
	EditableFileView,
	FileView,
	Menu,
	Notice,
	TFile,
	View,
	ViewStateResult,
	WorkspaceLeaf,
} from 'obsidian';
import { formatOf, readStructure, STRUCTURE_EXTENSIONS } from './block';
import { LiveViewer, Structure, StructureDrawing } from './drawing';
import { addNoteFooter, addNoteLayout, LOOK_NAMES, ViewerLook } from './looks';
import { STYLE_NAMES, StructureStyle } from './renderer';
import {
	BLOCK_HEIGHT,
	MacromoleculeViewerSettings,
	sizeChanged,
	viewerHeight,
} from './settings';
import type { ViewerFiles } from './viewer-files';

export const STRUCTURE_VIEW_TYPE = 'master-plugin-structure';
const STRUCTURE_ICON = 'dna';
/** What Obsidian's unknown-view tab shows (checked against 1.15.1). */
const GHOST_ICON = 'lucide-ghost';

/** The tab menu's section for the looks. */
const LOOK_SECTION = 'master-plugin-look';

/**
 * A structure file in its own tab, like Obsidian's PDF view: the 3D viewer
 * fills the tab, renaming is the tab header's title, the tab's menu has
 * the file's options (rename, delete, those of the file menu), and
 * backlinks are the core Backlinks pane's. In the Note look it's laid out like a note
 * instead. Follows settings changes while open.
 */
export class StructureFileView extends EditableFileView implements LiveViewer {
	private readonly drawing: StructureDrawing;
	/** The Note and PDF looks' layout (with the backlinks footer), the Note look's inline title and the body the drawing goes in; rebuilt on each redraw. */
	private layout: Component | null = null;
	private inlineTitleEl: HTMLElement | null = null;
	private bodyEl: HTMLElement | null = null;
	private structure: Structure | null = null;
	/** The style this tab was opened with from an embed, in place of the default style until that changes. */
	private style: StructureStyle | null = null;
	/** Scroll to put back once the structure is drawn: from before a redraw, or before Reload (see setEphemeralState). */
	private pendingScroll: number | null = null;
	private redrawing = false;
	/** Bumped on each file change, so a file read that finishes late is dropped. */
	private loads = 0;

	constructor(
		leaf: WorkspaceLeaf,
		private readonly settings: () => MacromoleculeViewerSettings,
		private readonly viewers: Set<LiveViewer>,
		files: ViewerFiles,
		private readonly setLook: (look: ViewerLook) => Promise<void>,
	) {
		super(leaf);
		this.contentEl.addClass('master-plugin-molecule-view');
		this.drawing = new StructureDrawing(this.contentEl, files, settings, true);
	}

	getViewType(): string {
		return STRUCTURE_VIEW_TYPE;
	}

	getIcon(): string {
		return STRUCTURE_ICON;
	}

	canAcceptExtension(extension: string): boolean {
		return STRUCTURE_EXTENSIONS.includes(extension);
	}

	/** The tab's menu also picks the look, like the Viewer look setting, in a group of its own above the view options. */
	onPaneMenu(menu: Menu, source: string): void {
		super.onPaneMenu(menu, source);
		// Menu sections aren't public (checked against 1.15.1); a section it doesn't list would go last.
		const sections = (menu as Menu & { sections?: string[] }).sections;
		if (sections && !sections.includes(LOOK_SECTION)) {
			const view = sections.indexOf('view');
			sections.splice(view < 0 ? sections.length : view, 0, LOOK_SECTION);
		}
		for (const [look, name] of Object.entries(LOOK_NAMES) as [
			ViewerLook,
			string,
		][]) {
			menu.addItem((item) =>
				item
					.setSection(LOOK_SECTION)
					.setTitle(`${name} look`)
					.setChecked(this.settings().look === look)
					.onClick(() => void this.setLook(look)),
			);
		}
	}

	async setState(state: unknown, result: ViewStateResult): Promise<void> {
		const style = (state as { style?: unknown } | null)?.style;
		if (typeof style === 'string' && style in STYLE_NAMES) this.style = style as StructureStyle;
		await super.setState(state, result);
	}

	getState(): Record<string, unknown> {
		return this.style ? { ...super.getState(), style: this.style } : super.getState();
	}

	getEphemeralState(): Record<string, unknown> {
		return { ...super.getEphemeralState(), scroll: this.scrollEl().scrollTop };
	}

	setEphemeralState(state: unknown): void {
		super.setEphemeralState(state);
		const scroll = (state as { scroll?: unknown } | null)?.scroll;
		if (typeof scroll !== 'number') return;
		this.pendingScroll = scroll;
		if (!this.redrawing) this.applyPendingScroll();
	}

	async onOpen(): Promise<void> {
		await super.onOpen(); // makes the header's title rename the file
		this.viewers.add(this);
	}

	async onLoadFile(file: TFile): Promise<void> {
		const load = ++this.loads;
		const format = formatOf(file);
		if (!format) return;
		const data = await readStructure(this.app, file, format);
		if (load !== this.loads) return; // file changed or tab closed meanwhile
		this.structure = { data, format };
		await this.redraw();
	}

	async onUnloadFile(): Promise<void> {
		this.loads++;
		this.structure = null;
		this.drawing.dispose();
		this.clear();
	}

	async onRename(file: TFile): Promise<void> {
		await super.onRename(file);
		this.inlineTitleEl?.setText(file.basename);
		this.drawing.setTitle(file.name);
	}

	/** FileView.onClose unloads the file, which frees the viewer. */
	async onClose(): Promise<void> {
		this.viewers.delete(this);
		await super.onClose();
	}

	/** Pane resizes resize the drawing, keeping its zoom and rotation. */
	onResize(): void {
		this.setNoteHeight();
		this.drawing.resize();
	}

	settingsChanged(before: MacromoleculeViewerSettings): void {
		const now = this.settings();
		this.drawing.settingsChanged(before);
		if (now.renderer !== before.renderer || now.look !== before.look)
			return void this.redraw();
		if (now.style !== before.style) {
			this.style = null;
			this.drawing.setStyle(now.style);
		}
		if (sizeChanged(now, before, BLOCK_HEIGHT)) {
			this.setNoteHeight();
			this.drawing.refit();
		}
	}

	resetView(): void {
		this.drawing.resetView();
	}

	shutDown(): void {
		this.leaf.detach();
	}

	private async redraw(): Promise<void> {
		if (!this.structure || !this.file) return;
		const { renderer, look } = this.settings();
		const style = this.style ?? this.settings().style;
		this.drawing.setTitle(this.file.name);
		// Emptying the tab resets its scroll; put it back once drawn.
		this.pendingScroll ??= this.scrollEl().scrollTop;
		this.redrawing = true;
		this.drawing.dispose();
		this.clear();
		this.contentEl.toggleClass('mod-pdf', look === 'pdf');
		this.contentEl.toggleClass('mod-note', look === 'note');
		if (look === 'note') {
			this.layout = this.addChild(new Component());
			const { titleEl, bodyEl } = addNoteLayout(
				this.app,
				this.layout,
				this.contentEl,
				this.file,
			);
			this.inlineTitleEl = titleEl;
			this.bodyEl = bodyEl;
			this.setNoteHeight();
		}
		if (look === 'pdf') {
			this.layout = this.addChild(new Component());
			this.bodyEl = this.contentEl.createDiv('master-plugin-molecule-page');
			addNoteFooter(this.app, this.layout, this.contentEl, this.file);
		}
		this.drawing.el = this.bodyEl ?? this.contentEl;
		try {
			await this.drawing.draw(this.structure, renderer, style);
		} catch (error) {
			this.drawing.showError(`Couldn't show the structure: ${String(error)}`);
		}
		this.redrawing = false;
		this.applyPendingScroll();
	}

	/** The Note look scrolls like a note, the PDF look the whole tab. */
	private scrollEl(): HTMLElement {
		return this.bodyEl?.closest<HTMLElement>('.cm-scroller') ?? this.contentEl;
	}

	private applyPendingScroll(): void {
		if (this.pendingScroll === null) return;
		this.scrollEl().scrollTop = this.pendingScroll;
		this.pendingScroll = null;
	}

	/**
	 * In the Note look, the viewer is as high as the Viewer size setting
	 * says: in px, or in % of the tab's height below the file name, so 100%
	 * reaches the bottom of the tab.
	 */
	private setNoteHeight(): void {
		if (this.settings().look !== 'note' || !this.bodyEl) return;
		const scrollerEl = this.bodyEl.closest('.cm-scroller');
		const above = scrollerEl
			? this.bodyEl.getBoundingClientRect().y - scrollerEl.getBoundingClientRect().y + scrollerEl.scrollTop
			: 0;
		const px = viewerHeight(
			this.settings(),
			BLOCK_HEIGHT,
			this.contentEl.clientHeight - above,
		);
		this.bodyEl?.setCssProps({
			'--master-plugin-molecule-height': `${px}px`,
		});
	}

	private clear(): void {
		if (this.layout) this.removeChild(this.layout);
		this.layout = null;
		this.inlineTitleEl = null;
		this.bodyEl = null;
		this.contentEl.empty();
	}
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
export function registerStructureFileView(
	app: App,
	settings: () => MacromoleculeViewerSettings,
	viewers: Set<LiveViewer>,
	files: ViewerFiles,
	setLook: (look: ViewerLook) => Promise<void>,
	/** When undone: leave the tabs open, for Obsidian to reopen when the view is back. */
	keepTabs: () => boolean,
): () => void {
	const found = (app as App & { viewRegistry?: Partial<ViewRegistry> })
		.viewRegistry;
	if (
		!found?.registerView ||
		!found.unregisterView ||
		!found.registerExtensions ||
		!found.unregisterExtensions
	) {
		new Notice(
			"Macromolecule viewer: this Obsidian version can't open structure files in a tab.",
		);
		return () => {};
	}
	const registry = found as ViewRegistry;
	/*
	 * Registering rebuilds each loaded structure tab from what it shows now,
	 * an unknown-view (ghost) tab after Reload; a hidden one becomes an
	 * unloaded placeholder copying that icon and title. So ghosts show the
	 * file first, and are left to that rebuild rather than reopened below.
	 */
	const rebuiltByObsidian = new WeakSet<View>();
	for (const leaf of app.workspace.getLeavesOfType(STRUCTURE_VIEW_TYPE)) {
		const ghost = leaf.view;
		const file = app.vault.getFileByPath(String(leaf.getViewState().state?.file));
		if (leaf.isDeferred || ghost.getIcon() !== GHOST_ICON || !file) continue;
		ghost.getIcon = () => STRUCTURE_ICON;
		ghost.getDisplayText = () => file.basename;
		rebuiltByObsidian.add(ghost);
	}
	registry.registerView(
		STRUCTURE_VIEW_TYPE,
		(leaf) =>
			new StructureFileView(leaf, settings, viewers, files, setLook),
	);

	const claimed: string[] = [];
	const taken: string[] = [];
	for (const extension of STRUCTURE_EXTENSIONS) {
		try {
			registry.registerExtensions([extension], STRUCTURE_VIEW_TYPE);
			claimed.push(extension);
		} catch {
			taken.push(extension); // another plugin or Obsidian opens these already
		}
	}
	if (taken.length > 0) {
		new Notice(
			`Macromolecule viewer: ${taken.map((ext) => `.${ext}`).join(', ')} files already open in another view, so they won't open in the 3D viewer.`,
		);
	}

	/*
	 * On Reload, Obsidian rebuilds each structure tab when the view type goes
	 * and again when it's back; if the first rebuild ends last, the tab is
	 * left as an unknown-view (ghost) tab. Rebuild any such tab again, as
	 * Obsidian does: through an empty view, since setting the same type only
	 * updates the view's state. Icon and title are left out, or a background
	 * tab would get them (a ghost and the view type) as a placeholder.
	 */
	const reopenGhosts = () => {
		for (const leaf of app.workspace.getLeavesOfType(STRUCTURE_VIEW_TYPE)) {
			const working = (leaf as WorkspaceLeaf & { working?: boolean }).working;
			const { view } = leaf;
			if (view instanceof StructureFileView || leaf.isDeferred || working || rebuiltByObsidian.has(view)) continue;
			const { type, state } = leaf.getViewState();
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
		if (!keepTabs()) app.workspace.detachLeavesOfType(STRUCTURE_VIEW_TYPE);
		registry.unregisterView(STRUCTURE_VIEW_TYPE);
	};
}
