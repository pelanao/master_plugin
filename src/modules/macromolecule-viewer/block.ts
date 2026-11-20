import { App, MarkdownRenderChild, TFile } from 'obsidian';
import { LiveViewer, Structure, StructureDrawing } from './drawing';
import { STYLE_NAMES, StructureFormat, StructureStyle } from './renderer';
import type { MacromoleculeViewerSettings } from './settings';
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
}

/**
 * Read a block's `key: value` lines. Returns an error message for
 * anything it doesn't understand, so nothing is silently ignored.
 */
export function parseBlock(source: string): BlockOptions | string {
	let file = '';
	let style: StructureStyle | undefined;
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
		} else {
			return `Can't read "${line.trim()}". Write "file: [[name.pdb]]" and optionally "style: cartoon".`;
		}
	}
	return file ? { file, ...(style && { style }) } : 'Add a line "file: [[name.pdb]]".';
}

export const STRUCTURE_EXTENSIONS = Object.keys(FORMATS_BY_EXTENSION);

export function formatOf(file: TFile): StructureFormat | undefined {
	return FORMATS_BY_EXTENSION[file.extension.toLowerCase()];
}

/** A code block's viewer: draws its file and follows settings changes until the block goes away. */
export class StructureBlock extends MarkdownRenderChild implements LiveViewer {
	private readonly drawing: StructureDrawing;
	private options: BlockOptions | null = null;
	private structure: Structure | null = null;
	private pane: HTMLElement | null = null;
	private gone = false;

	constructor(
		containerEl: HTMLElement,
		private readonly app: App,
		private readonly source: string,
		private readonly sourcePath: string,
		private readonly settings: () => MacromoleculeViewerSettings,
		files: ViewerFiles,
	) {
		super(containerEl);
		this.drawing = new StructureDrawing(containerEl, files);
	}

	onload(): void {
		this.containerEl.addClass('master-plugin-molecule');
		this.setHeight();
		void this.show();
	}

	onunload(): void {
		this.gone = true;
		this.drawing.dispose();
	}

	settingsChanged(before: MacromoleculeViewerSettings): void {
		const now = this.settings();
		if (
			now.heightUnit !== before.heightUnit ||
			now.height !== before.height ||
			now.heightPercent !== before.heightPercent
		) {
			this.setHeight();
			this.drawing.resize();
		}
		if (now.renderer !== before.renderer) void this.redraw();
		else if (now.style !== before.style && !this.options?.style) this.drawing.setStyle(now.style);
	}

	shutDown(): void {
		this.unload();
	}

	/** In %, waits for the pane: a block is drawn before it's put on the page. */
	private setHeight(): void {
		const { heightUnit, height, heightPercent } = this.settings();
		if (heightUnit === 'px') return this.setCssHeight(height);
		if (this.pane) this.setCssHeight(Math.round((this.pane.clientHeight * heightPercent) / 100));
	}

	private setCssHeight(px: number): void {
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
		const parsed = parseBlock(this.source);
		if (typeof parsed === 'string') return this.showError(parsed);
		const file = this.app.metadataCache.getFirstLinkpathDest(parsed.file, this.sourcePath);
		if (!file) return this.showError(`Couldn't find "${parsed.file}" in the vault.`);
		const format = formatOf(file);
		if (!format) return this.showError(`"${file.name}" isn't a PDB or mmCIF file.`);
		this.options = parsed;
		const data = await this.app.vault.cachedRead(file);
		if (this.gone) return;
		this.findPane();
		this.setHeight();
		this.structure = { data, format };
		await this.redraw();
	}

	private async redraw(): Promise<void> {
		if (!this.structure) return;
		const { renderer, style } = this.settings();
		this.containerEl.empty();
		try {
			await this.drawing.draw(this.structure, renderer, this.options?.style ?? style);
		} catch (error) {
			this.showError(`Couldn't show the structure: ${String(error)}`);
		}
	}

	private showError(message: string): void {
		this.drawing.dispose();
		this.containerEl.empty();
		this.containerEl.createDiv({ cls: 'master-plugin-molecule-error', text: message });
	}
}
