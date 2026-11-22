import { App, MarkdownRenderChild, TFile } from 'obsidian';
import { LiveViewer, Structure, StructureDrawing } from './drawing';
import type { ImageSize } from './looks';
import { OpenInTabButton } from './open-button';
import { STYLE_NAMES, StructureFormat, StructureStyle } from './renderer';
import {
	BLOCK_HEIGHT,
	BLOCK_WIDTH,
	cssWidth,
	MacromoleculeViewerSettings,
	sizeChanged,
	SizeUnit,
	viewerHeight,
} from './settings';
import type { ViewerFiles } from './viewer-files';

export const CODE_BLOCK_LANGUAGE = 'molecule';

const FORMATS_BY_EXTENSION: Record<string, StructureFormat> = {
	pdb: 'pdb',
	ent: 'pdb',
	cif: 'mmcif',
	mmcif: 'mmcif',
};

export interface BlockOptions {
	/** Link or path to the structure file, as written in the block. */
	file: string;
	style?: StructureStyle;
	/** A CSS width, like "300px" or "50%", within the Viewer size setting's width ranges. */
	width?: string;
	/** An embed's `|300` or `|300x200`, used in the Image look. */
	imageSize?: ImageSize;
}

/** A `width:` value within the Viewer size setting's width ranges, or undefined. */
function parseWidth(value: string): string | undefined {
	const [, digits = '', unit = ''] = /^(\d+)\s*(px|%)$/.exec(value) ?? [];
	const { min, max = Infinity } = BLOCK_WIDTH.ranges[unit as SizeUnit] ?? { min: Infinity };
	const n = Number(digits);
	return n >= min && n <= max ? `${n}${unit}` : undefined;
}

/**
 * Read a block's `key: value` lines. Returns an error message for
 * anything it doesn't understand, so nothing is silently ignored.
 */
export function parseBlock(source: string): BlockOptions | string {
	let file = '';
	let style: StructureStyle | undefined;
	let width: string | undefined;
	for (const line of source.split('\n')) {
		if (!line.trim()) continue;
		const match = /^\s*(\w+)\s*:\s*(.*?)\s*$/.exec(line);
		const [, key = '', value = ''] = match ?? [];
		if (key === 'file') {
			file = value.replace(/^!?\[\[(.*?)(\|.*)?\]\]$/, '$1');
		} else if (key === 'style' && value in STYLE_NAMES) {
			style = value as StructureStyle;
		} else if (key === 'style') {
			return `Unknown style "${value}". Use one of: ${Object.keys(STYLE_NAMES).join(', ')}.`;
		} else if (key === 'width') {
			width = parseWidth(value);
			if (!width) {
				const { px, '%': percent } = BLOCK_WIDTH.ranges;
				return `Can't use width "${value}". Write ${px.min}-${px.max}px or ${percent.min}-${percent.max}%, like "width: 50%".`;
			}
		} else {
			return `Can't read "${line.trim()}". Write "file: [[name.pdb]]" and optionally "style: cartoon" and "width: 50%".`;
		}
	}
	return file ? { file, ...(style && { style }), ...(width && { width }) } : 'Add a line "file: [[name.pdb]]".';
}

export const STRUCTURE_EXTENSIONS = Object.keys(FORMATS_BY_EXTENSION);

export function formatOf(file: TFile): StructureFormat | undefined {
	return FORMATS_BY_EXTENSION[file.extension.toLowerCase()];
}

/** A code block's or embed's viewer: draws its file and follows settings changes until it goes away. */
export class StructureBlock extends MarkdownRenderChild implements LiveViewer {
	private readonly drawing: StructureDrawing;
	private options: BlockOptions | null = null;
	private structure: Structure | null = null;
	private pane: HTMLElement | null = null;
	private openButton: OpenInTabButton | null = null;
	private gone = false;

	constructor(
		containerEl: HTMLElement,
		private readonly app: App,
		/** As `parseBlock` returns it. */
		private readonly parsed: BlockOptions | string,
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
		else if (now.style !== before.style && !this.options?.style) this.drawing.setStyle(now.style);
	}

	shutDown(): void {
		this.unload();
	}

	/** An embed's size, in the Image look. */
	private imageSize(): ImageSize | undefined {
		return typeof this.parsed === 'string' || this.settings().look !== 'image' ? undefined : this.parsed.imageSize;
	}

	/** The block's own `width:` (or, in the Image look, the embed's size), else the Viewer size setting's width. */
	private setWidth(): void {
		const imageWidth = this.imageSize()?.width;
		const own = imageWidth ? `${imageWidth}px` : typeof this.parsed === 'string' ? undefined : this.parsed.width;
		this.containerEl.setCssProps({ '--master-plugin-molecule-width': own ?? cssWidth(this.settings(), BLOCK_WIDTH) });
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
		const { parsed } = this;
		if (typeof parsed === 'string') return this.showError(parsed);
		const file = this.app.metadataCache.getFirstLinkpathDest(parsed.file, this.sourcePath);
		if (!file) return this.showError(`Couldn't find "${parsed.file}" in the vault.`);
		const format = formatOf(file);
		if (!format) return this.showError(`"${file.name}" isn't a PDB or mmCIF file.`);
		this.options = parsed;
		const data = await this.app.vault.cachedRead(file);
		if (this.gone) return;
		// Now, not at load: in Live Preview, Obsidian adds its edit button after the block is drawn.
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
			await this.drawing.draw(this.structure, renderer, this.options?.style ?? style);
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
