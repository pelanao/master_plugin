import { App, MarkdownRenderChild, TFile } from 'obsidian';
import { LiveViewer, Structure, StructureDrawing } from './drawing';
import type { ImageSize } from './looks';
import { OpenInTabButton } from './open-button';
import type { StructureFormat } from './renderer';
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
};

export interface BlockOptions {
	/** Path to the structure file. */
	file: string;
	/** An embed's `|300` or `|300x200`, used in the Image look. */
	imageSize?: ImageSize;
}

export const STRUCTURE_EXTENSIONS = Object.keys(FORMATS_BY_EXTENSION);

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
		this.drawing = new StructureDrawing(containerEl, files, settings);
	}

	onload(): void {
		this.containerEl.addClass('master-plugin-molecule');
		this.setWidth();
		this.setHeight();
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
			this.drawing.resize();
		}
		this.openButton?.el.toggle(now.openFiles);
		this.drawing.settingsChanged(before);
		if (now.renderer !== before.renderer || now.look !== before.look) void this.redraw();
		else if (now.style !== before.style) this.drawing.setStyle(now.style);
	}

	shutDown(): void {
		this.unload();
	}

	/** An embed's size, in the Image look. */
	private imageSize(): ImageSize | undefined {
		return this.settings().look === 'image' ? this.options.imageSize : undefined;
	}

	/** In the Image look the embed's size, else the Viewer size setting's width. */
	private setWidth(): void {
		const imageWidth = this.imageSize()?.width;
		const width = imageWidth ? `${imageWidth}px` : cssWidth(this.settings(), BLOCK_WIDTH);
		this.containerEl.setCssProps({ '--master-plugin-molecule-width': width });
	}

	/** In %, waits for the pane: a block is drawn before it's put on the page. */
	private setHeight(): void {
		const settings = this.settings();
		const imageHeight = this.imageSize()?.height;
		if (imageHeight) return this.containerEl.setCssProps({ '--master-plugin-molecule-height': `${imageHeight}px` });
		if (settings.heightUnit === '%' && !this.pane) return;
		const px = viewerHeight(settings, BLOCK_HEIGHT, this.pane?.clientHeight ?? 0);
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
		if (!format) return this.showError(`"${file.name}" isn't a PDB or mmCIF file.`);
		const data = await this.app.vault.cachedRead(file);
		if (this.gone) return;
		this.openButton = new OpenInTabButton(this.app, this.containerEl, file, this.sourcePath);
		this.openButton.el.toggle(this.settings().openFiles);
		this.findPane();
		this.setHeight();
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
		this.drawing.dispose();
		this.clear();
		this.containerEl.createDiv({ cls: 'master-plugin-molecule-error', text: message });
	}

	private clear(): void {
		this.containerEl.empty();
		this.openButton?.reattach(this.containerEl);
	}
}
