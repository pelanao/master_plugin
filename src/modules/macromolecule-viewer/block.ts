import { App, MarkdownRenderChild, MarkdownView, TFile } from 'obsidian';
import { LiveViewer, Structure, StructureDrawing } from './drawing';
import { OpenInTabButton } from './open-button';
import type { StructureData, StructureFormat } from './renderer';
import {
	BLOCK_HEIGHT,
	BLOCK_WIDTH,
	cssWidth,
	MacromoleculeViewerSettings,
	sizeChanged,
	viewerHeight,
} from './settings';
import type { ViewerFiles } from './viewer-files';

const FORMATS_BY_EXTENSION: Record<string, StructureFormat> = {
	pdb: 'pdb',
	ent: 'pdb',
	cif: 'mmcif',
	mmcif: 'mmcif',
	bcif: 'bcif',
	sdf: 'sdf',
};

export interface BlockOptions {
	/** Path to the structure file. */
	file: string;
}

export const STRUCTURE_EXTENSIONS = Object.keys(FORMATS_BY_EXTENSION);

/** A structure file's contents, as bytes for BinaryCIF. */
export async function readStructure(app: App, file: TFile, format: StructureFormat): Promise<StructureData> {
	return format === 'bcif' ? new Uint8Array(await app.vault.readBinary(file)) : app.vault.cachedRead(file);
}

export function formatOf(file: TFile): StructureFormat | undefined {
	return FORMATS_BY_EXTENSION[file.extension.toLowerCase()];
}

/** An embed's viewer: draws its file and follows settings changes until it goes away. */
export class StructureBlock extends MarkdownRenderChild implements LiveViewer {
	private readonly drawing: StructureDrawing;
	private structure: Structure | null = null;
	private pane: HTMLElement | null = null;
	private openButton: OpenInTabButton | null = null;
	private gone = false;

	constructor(
		containerEl: HTMLElement,
		private readonly app: App,
		private readonly options: BlockOptions,
		private readonly sourcePath: string,
		private readonly settings: () => MacromoleculeViewerSettings,
		files: ViewerFiles,
	) {
		super(containerEl);
		this.drawing = new StructureDrawing(containerEl, files, settings, false, options.file.split('/').pop());
	}

	onload(): void {
		this.containerEl.addClass('master-plugin-molecule');
		this.setWidth();
		this.findPane();
		this.setHeight();
		this.drawing.showLoading();
		void this.show();
	}

	onunload(): void {
		this.gone = true;
		this.drawing.dispose();
		this.openButton?.remove();
	}

	settingsChanged(before: MacromoleculeViewerSettings): void {
		const now = this.settings();
		if (sizeChanged(now, before, BLOCK_HEIGHT) || sizeChanged(now, before, BLOCK_WIDTH) || now.look !== before.look) {
			this.setWidth();
			this.setHeight();
			this.drawing.refit();
		}
		this.openButton?.el.toggle(now.openFiles);
		this.drawing.settingsChanged(before);
		if (now.renderer !== before.renderer || now.look !== before.look) void this.redraw();
		else if (now.style !== before.style) this.drawing.setStyle(now.style);
	}

	resetView(): void {
		this.drawing.resetView();
	}

	shutDown(): void {
		this.unload();
	}

	/** On the embed the viewer is in, which takes that width (see styles.css). */
	private setWidth(): void {
		const embedEl = this.containerEl.parentElement ?? this.containerEl;
		embedEl.setCssProps({ '--master-plugin-molecule-width': cssWidth(this.settings(), BLOCK_WIDTH) });
	}

	/**
	 * In %, of the pane's height. Obsidian measures a note's parts to keep the
	 * scroll position when switching modes, so a block has its height before
	 * it's on the page (the active note's, where the switch happens) and keeps
	 * it while its pane is hidden (the other mode's, or a background tab).
	 */
	private setHeight(): void {
		const settings = this.settings();
		const paneHeight = this.pane
			? this.pane.clientHeight
			: (this.app.workspace.getActiveViewOfType(MarkdownView)?.contentEl.clientHeight ?? 0);
		if (settings.heightUnit === '%' && !paneHeight) return;
		const px = viewerHeight(settings, BLOCK_HEIGHT, paneHeight);
		this.containerEl.setCssProps({ '--master-plugin-molecule-height': `${px}px` });
	}

	/** The scrolling part of the pane showing the note (reading view or Live Preview), followed as it resizes. */
	private findPane(): void {
		if (this.pane) return;
		this.pane = this.containerEl.closest<HTMLElement>('.markdown-preview-view, .cm-scroller');
		if (!this.pane) {
			if (!this.containerEl.isConnected) {
				this.register(
					this.containerEl.onNodeInserted(() => {
						this.findPane();
						this.setHeight();
						this.drawing.resize();
					}, true),
				);
			}
			return;
		}
		const observer = new ResizeObserver(() => {
			if (this.settings().heightUnit !== '%') return;
			this.setHeight();
			this.drawing.resize();
		});
		observer.observe(this.pane);
		this.register(() => observer.disconnect());
	}

	private async show(): Promise<void> {
		const file = this.app.metadataCache.getFirstLinkpathDest(this.options.file, this.sourcePath);
		if (!file) return this.showError(`Couldn't find "${this.options.file}" in the vault.`);
		const format = formatOf(file);
		if (!format) return this.showError(`"${file.name}" isn't a PDB, mmCIF, BinaryCIF or SDF file.`);
		let data: StructureData;
		try {
			data = await readStructure(this.app, file, format);
		} catch (error) {
			return this.showError(`Couldn't read "${file.name}": ${String(error)}`);
		}
		if (this.gone) return;
		this.openButton = new OpenInTabButton(this.app, this.containerEl, file, this.sourcePath, () => this.drawing.style);
		this.openButton.el.toggle(this.settings().openFiles);
		this.structure = { data, format };
		await this.redraw();
	}

	private async redraw(): Promise<void> {
		if (!this.structure) return;
		const { renderer, style } = this.settings();
		this.clear();
		try {
			await this.drawing.draw(this.structure, renderer, style);
		} catch (error) {
			this.showError(`Couldn't show the structure: ${String(error)}`);
		}
	}

	private showError(message: string): void {
		this.clear();
		this.drawing.showError(message);
	}

	private clear(): void {
		this.containerEl.empty();
		this.openButton?.reattach(this.containerEl);
	}
}
