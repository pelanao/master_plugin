import { App, Component, setIcon, setTooltip, TFile } from 'obsidian';

/** Prototype looks for the viewers, imitating Obsidian's own file views. */
export type ViewerLook = 'standard' | 'pdf' | 'image' | 'note';

export const LOOK_NAMES: Record<ViewerLook, string> = {
	standard: 'Standard',
	pdf: 'PDF',
	image: 'Image',
	note: 'Note',
};

const ZOOM_STEP = 1.25;

export interface ZoomControls {
	zoom(factor: number): void;
	resetView(): void;
}

/** Obsidian's PDF toolbar (checked against 1.15.1), with zoom buttons like the PDF view's. */
export function addPdfToolbar(el: HTMLElement, controls: ZoomControls): void {
	const barEl = el.createDiv('pdf-toolbar').createDiv('pdf-toolbar-left');
	const button = (icon: string, tooltip: string, onClick: () => void) => {
		const buttonEl = barEl.createDiv('clickable-icon');
		setIcon(buttonEl, icon);
		setTooltip(buttonEl, tooltip);
		buttonEl.addEventListener('click', (evt) => {
			evt.stopPropagation();
			onClick();
		});
	};
	button('lucide-zoom-out', 'Zoom out', () => controls.zoom(1 / ZOOM_STEP));
	barEl.createDiv('pdf-toolbar-divider');
	button('lucide-zoom-in', 'Zoom in', () => controls.zoom(ZOOM_STEP));
	barEl.createDiv('pdf-toolbar-spacer');
	button('lucide-rotate-ccw', 'Reset view', () => controls.resetView());
}

/** An embed's `|300` or `|300x200`, which sizes it in the Image look, like an image. */
export interface ImageSize {
	width: number;
	height?: number;
}

export function parseImageSize(alt: string | null): ImageSize | undefined {
	const [, width, height] = /^\s*(\d+)(?:x(\d+))?\s*$/.exec(alt ?? '') ?? [];
	return width ? { width: Number(width), ...(height && { height: Number(height) }) } : undefined;
}

/** Obsidian's backlinks footer (not public): what the core Backlinks pane and notes show. */
interface BacklinkList extends Component {
	file: TFile | null;
	update(): void;
}
type BacklinkListClass = new (app: App, el: HTMLElement) => BacklinkList;

/** Taken from the Backlinks pane (checked against 1.15.1); null while the core Backlinks plugin is off. */
async function backlinkListClass(app: App): Promise<BacklinkListClass | null> {
	const leaf = app.workspace.getLeavesOfType('backlink')[0];
	if (!leaf) return null;
	await leaf.loadIfDeferred();
	const list = (leaf.view as { backlink?: object }).backlink;
	return (list?.constructor as BacklinkListClass | undefined) ?? null;
}

/**
 * A note in Live Preview as Obsidian builds it (checked against 1.15.1):
 * the inline title, `bodyEl` where the editor's text goes, then the
 * backlinks footer (see addBacklinks). Returns the inline title, for
 * renames, and the body.
 */
export function addNoteLayout(
	app: App,
	layout: Component,
	el: HTMLElement,
	file: TFile,
): { titleEl: HTMLElement; bodyEl: HTMLElement } {
	const sizerEl = addLivePreview(app, el);
	const titleEl = sizerEl.createDiv({ cls: 'inline-title', text: file.basename });
	const bodyEl = sizerEl.createDiv('cm-contentContainer').createDiv('cm-content');
	addBacklinks(app, layout, sizerEl, file);
	return { titleEl, bodyEl };
}

/** Live Preview's elements down to the column the note's lines go in, which Obsidian sizes (margins, readable line width). */
function addLivePreview(app: App, el: HTMLElement): HTMLElement {
	const sourceEl = el.createDiv('markdown-source-view cm-s-obsidian mod-cm6 is-live-preview');
	const config = app.vault as unknown as { getConfig?(key: string): unknown };
	sourceEl.toggleClass('is-readable-line-width', config.getConfig?.('readableLineLength') === true);
	return sourceEl.createDiv('cm-editor').createDiv('cm-scroller').createDiv('cm-sizer');
}

/** A note's backlinks footer, laid out as at the end of a note in Live Preview. */
export function addNoteFooter(app: App, layout: Component, el: HTMLElement, file: TFile): void {
	addBacklinks(app, layout, addLivePreview(app, el), file);
}

/** A note's backlinks footer for `file`, loaded as a child of `layout` so it goes with it. */
function addBacklinks(app: App, layout: Component, el: HTMLElement, file: TFile): void {
	const backlinksEl = el.createDiv('embedded-backlinks');
	void backlinkListClass(app).then((List) => {
		if (!List || !backlinksEl.isConnected) return;
		const list = layout.addChild(new List(app, backlinksEl));
		list.file = file;
		list.update();
	});
}
