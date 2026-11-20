import { App, debounce, Events, FileView, Notice, TFile, Vault, WorkspaceLeaf } from 'obsidian';
import { BacklinksSection } from './backlinks';
import { formatOf, STRUCTURE_EXTENSIONS } from './block';
import { LiveViewer, Structure, StructureDrawing } from './drawing';
import { sizeChanged, MacromoleculeViewerSettings, TAB_HEIGHT, viewerHeight } from './settings';
import type { ViewerFiles } from './viewer-files';

export const STRUCTURE_VIEW_TYPE = 'master-plugin-structure';

/** Wait after the last link change before updating the backlinks, as typing changes links often. */
const BACKLINKS_DELAY = 500;

/** Not in the public typings: Obsidian's own views read their settings this way. */
type VaultConfig = Vault & Events & { getConfig?(key: string): unknown };

/**
 * A structure file in its own tab, built like a note in reading view, with
 * its elements and classes (checked against Obsidian 1.15.1): inline title,
 * then the 3D viewer where the note's text would be, at the Structure tab
 * height setting, then its backlinks. Follows settings changes while open.
 */
export class StructureFileView extends FileView implements LiveViewer {
	/** The scrolling page, as in a note's reading view. */
	private readonly previewEl: HTMLElement;
	private readonly sizerEl: HTMLElement;
	/** Not `titleEl`: ItemView's is the tab header's title. */
	private readonly inlineTitleEl: HTMLElement;
	/** Holds the 3D viewer, above the backlinks. */
	private readonly stageEl: HTMLElement;
	private readonly drawing: StructureDrawing;
	private readonly backlinks: BacklinksSection;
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
		const readingEl = this.contentEl.createDiv('markdown-reading-view');
		readingEl.setCssProps({ width: '100%', height: '100%' });
		this.previewEl = readingEl.createDiv('markdown-preview-view markdown-rendered');
		const sizerEl = (this.sizerEl = this.previewEl.createDiv('markdown-preview-sizer markdown-preview-section'));
		sizerEl.createDiv('markdown-preview-pusher').setCssProps({ width: '1px', height: '0.1px' });
		// Obsidian's CSS hides it while Show inline title is off.
		this.inlineTitleEl = sizerEl.createDiv('mod-header mod-ui').createDiv('inline-title');
		this.stageEl = sizerEl.createDiv('master-plugin-molecule-stage');
		this.drawing = new StructureDrawing(this.stageEl, files, settings);
		this.backlinks = new BacklinksSection(sizerEl.createDiv('mod-footer mod-ui'), this.app);
		this.setUpTitle();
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
		this.updateLineWidth();
		this.registerEvent(
			(this.app.vault as VaultConfig).on('config-changed', (key: unknown) => {
				if (key === 'readableLineLength') this.updateLineWidth();
			}),
		);
		const update = debounce(() => void this.backlinks.show(this.file), BACKLINKS_DELAY, true);
		this.registerEvent(this.app.metadataCache.on('resolve', update));
		this.register(() => update.cancel());
	}

	async onLoadFile(file: TFile): Promise<void> {
		const load = ++this.loads;
		const format = formatOf(file);
		this.inlineTitleEl.setText(file.basename);
		this.fitPage();
		if (!format) return;
		const data = await this.app.vault.cachedRead(file);
		if (load !== this.loads) return; // file changed or tab closed meanwhile
		this.structure = { data, format };
		await Promise.all([this.redraw(), this.backlinks.show(file)]);
	}

	async onUnloadFile(): Promise<void> {
		this.loads++;
		this.structure = null;
		this.drawing.dispose();
		this.stageEl.empty();
		await this.backlinks.show(null);
	}

	/** FileView.onClose unloads the file, which frees the viewer. */
	async onClose(): Promise<void> {
		this.viewers.delete(this);
		await super.onClose();
	}

	async onRename(file: TFile): Promise<void> {
		if (file === this.file) this.inlineTitleEl.setText(file.basename);
		await super.onRename(file);
	}

	/** Pane resizes resize the drawing, keeping its zoom and rotation. */
	onResize(): void {
		this.fitPage();
		this.drawing.resize();
	}

	settingsChanged(before: MacromoleculeViewerSettings): void {
		const now = this.settings();
		if (sizeChanged(now, before, TAB_HEIGHT)) {
			this.fitPage();
			this.drawing.resize();
		}
		this.drawing.settingsChanged(before);
		if (now.renderer !== before.renderer) void this.redraw();
		else if (now.style !== before.style) this.drawing.setStyle(now.style);
	}

	shutDown(): void {
		this.leaf.detach();
	}

	/**
	 * The viewer's height, and the space below the backlinks that a note's
	 * reading view adds (half the page) so its end can scroll up.
	 */
	private fitPage(): void {
		const page = this.previewEl.clientHeight;
		this.sizerEl.setCssProps({ '--master-plugin-page-end': `${Math.round(page / 2)}px` });
		this.stageEl.setCssProps({ '--master-plugin-molecule-height': `${viewerHeight(this.settings(), TAB_HEIGHT, page)}px` });
	}

	/** Obsidian's Readable line length (Settings → Editor); on, Obsidian's default, if it can't be read. */
	private updateLineWidth(): void {
		const readable = (this.app.vault as VaultConfig).getConfig?.('readableLineLength') !== false;
		this.previewEl.toggleClass('is-readable-line-width', readable);
	}

	/** Like a note's: edit it to rename the file; Enter keeps the name, Escape puts it back. */
	private setUpTitle(): void {
		const title = this.inlineTitleEl;
		title.contentEditable = 'true';
		title.spellcheck = false;
		title.addEventListener('keydown', (evt: KeyboardEvent) => {
			if (evt.key === 'Escape') title.setText(this.file?.basename ?? '');
			if (evt.key === 'Enter' || evt.key === 'Escape') {
				evt.preventDefault();
				title.blur();
			}
		});
		title.addEventListener('blur', () => void this.renameFromTitle());
	}

	private async renameFromTitle(): Promise<void> {
		const { file } = this;
		const name = this.inlineTitleEl.getText().trim();
		if (!file || !name || name === file.basename) return this.inlineTitleEl.setText(file?.basename ?? '');
		const folder = file.parent && !file.parent.isRoot() ? `${file.parent.path}/` : '';
		try {
			await this.app.fileManager.renameFile(file, `${folder}${name}.${file.extension}`);
		} catch (error) {
			new Notice(`Couldn't rename "${file.name}": ${String(error)}`);
			this.inlineTitleEl.setText(file.basename);
		}
	}

	private async redraw(): Promise<void> {
		if (!this.structure) return;
		const { renderer, style } = this.settings();
		this.stageEl.empty();
		try {
			await this.drawing.draw(this.structure, renderer, style);
		} catch (error) {
			this.drawing.dispose();
			this.stageEl.empty();
			this.stageEl.createDiv({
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
