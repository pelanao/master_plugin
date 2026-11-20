import { App, FileView, Notice, TFile, WorkspaceLeaf } from 'obsidian';
import { formatOf, STRUCTURE_EXTENSIONS } from './block';
import { LiveViewer, Structure, StructureDrawing } from './drawing';
import type { MacromoleculeViewerSettings } from './settings';
import type { ViewerFiles } from './viewer-files';

export const STRUCTURE_VIEW_TYPE = 'master-plugin-structure';

/**
 * A structure file in its own tab, like Obsidian's PDF view: the 3D viewer
 * fills the tab, renaming is the tab header's title, and backlinks are the
 * core Backlinks pane's. Follows settings changes while open.
 */
export class StructureFileView extends FileView implements LiveViewer {
	private readonly drawing: StructureDrawing;
	private structure: Structure | null = null;
	/** Bumped on each file change, so a file read that finishes late is dropped. */
	private loads = 0;

	constructor(
		leaf: WorkspaceLeaf,
		private readonly settings: () => MacromoleculeViewerSettings,
		private readonly viewers: Set<LiveViewer>,
		files: ViewerFiles,
	) {
		super(leaf);
		this.contentEl.addClass('master-plugin-molecule-view');
		this.drawing = new StructureDrawing(this.contentEl, files, settings);
	}

	getViewType(): string {
		return STRUCTURE_VIEW_TYPE;
	}

	getIcon(): string {
		return 'dna';
	}

	canAcceptExtension(extension: string): boolean {
		return STRUCTURE_EXTENSIONS.includes(extension);
	}

	async onOpen(): Promise<void> {
		this.viewers.add(this);
	}

	async onLoadFile(file: TFile): Promise<void> {
		const load = ++this.loads;
		const format = formatOf(file);
		if (!format) return;
		const data = await this.app.vault.cachedRead(file);
		if (load !== this.loads) return; // file changed or tab closed meanwhile
		this.structure = { data, format };
		await this.redraw();
	}

	async onUnloadFile(): Promise<void> {
		this.loads++;
		this.structure = null;
		this.drawing.dispose();
		this.contentEl.empty();
	}

	/** FileView.onClose unloads the file, which frees the viewer. */
	async onClose(): Promise<void> {
		this.viewers.delete(this);
		await super.onClose();
	}

	/** Pane resizes resize the drawing, keeping its zoom and rotation. */
	onResize(): void {
		this.drawing.resize();
	}

	settingsChanged(before: MacromoleculeViewerSettings): void {
		const now = this.settings();
		this.drawing.settingsChanged(before);
		if (now.renderer !== before.renderer) void this.redraw();
		else if (now.style !== before.style) this.drawing.setStyle(now.style);
	}

	shutDown(): void {
		this.leaf.detach();
	}

	private async redraw(): Promise<void> {
		if (!this.structure) return;
		const { renderer, style } = this.settings();
		this.contentEl.empty();
		try {
			await this.drawing.draw(this.structure, renderer, style);
		} catch (error) {
			this.drawing.dispose();
			this.contentEl.empty();
			this.contentEl.createDiv({
				cls: 'master-plugin-molecule-error',
				text: `Couldn't show the structure: ${String(error)}`,
			});
		}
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
): () => void {
	const found = (app as App & { viewRegistry?: Partial<ViewRegistry> }).viewRegistry;
	if (!found?.registerView || !found.unregisterView || !found.registerExtensions || !found.unregisterExtensions) {
		new Notice("Macromolecule viewer: this Obsidian version can't open structure files in a tab.");
		return () => {};
	}
	const registry = found as ViewRegistry;
	registry.registerView(STRUCTURE_VIEW_TYPE, (leaf) => new StructureFileView(leaf, settings, viewers, files));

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

	return () => {
		registry.unregisterExtensions(claimed);
		app.workspace.detachLeavesOfType(STRUCTURE_VIEW_TYPE);
		registry.unregisterView(STRUCTURE_VIEW_TYPE);
	};
}
