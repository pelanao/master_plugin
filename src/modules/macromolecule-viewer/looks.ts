import { App, Component, Menu, setIcon, setTooltip, TFile } from 'obsidian';
import { STYLE_NAMES, StructureStyle } from './renderer';

/** Prototype looks for the viewers, imitating Obsidian's own file views. */
export type ViewerLook = 'pdf' | 'image' | 'note';

export const LOOK_NAMES: Record<ViewerLook, string> = {
	pdf: 'PDF',
	image: 'Image',
	note: 'Note',
};

const ZOOM_STEP = 1.25;

export interface ToolbarControls {
	zoom(factor: number): void;
	resetView(): void;
	/** The style this viewer draws in, and changing it for this viewer only. */
	readonly style: StructureStyle;
	setStyle(style: StructureStyle): void;
	/** False for a style that draws nothing for this structure (Cartoon in a small molecule would look just like Sticks). */
	canDraw(style: StructureStyle): boolean;
}

/**
 * Obsidian's PDF toolbar (checked against 1.15.1), with zoom buttons like
 * the PDF view's, and a style button opening a menu of the styles, like
 * the PDF view's sidebar options. If `collapsible`, it lies over the viewer (see
 * styles.css) and a chevron at its end collapses it, leaving, like the
 * graph view's closed controls, only a chevron in that same place to open
 * it again. It starts open. Returns it and the element in its middle for the file name.
 */
export function addPdfToolbar(el: HTMLElement, controls: ToolbarControls, collapsible: boolean): { toolbarEl: HTMLElement; titleEl: HTMLElement } {
	const toolbarEl = el.createDiv(collapsible ? 'master-plugin-molecule-toolbar mod-collapsible' : 'master-plugin-molecule-toolbar');
	const barEl = toolbarEl.createDiv('pdf-toolbar');
	const leftEl = barEl.createDiv('pdf-toolbar-left');
	const button = (parentEl: HTMLElement, cls: string, icon: string, tooltip: string, onClick: (buttonEl: HTMLElement) => void) => {
		const buttonEl = parentEl.createDiv(cls);
		setIcon(buttonEl, icon);
		setTooltip(buttonEl, tooltip);
		buttonEl.addEventListener('click', (evt) => {
			evt.stopPropagation();
			onClick(buttonEl);
		});
	};
	button(leftEl, 'clickable-icon', 'lucide-zoom-out', 'Zoom out', () => controls.zoom(1 / ZOOM_STEP));
	leftEl.createDiv('pdf-toolbar-divider');
	button(leftEl, 'clickable-icon', 'lucide-zoom-in', 'Zoom in', () => controls.zoom(ZOOM_STEP));
	leftEl.createDiv('pdf-toolbar-spacer');
	button(leftEl, 'clickable-icon', 'lucide-rotate-ccw', 'Reset view', () => controls.resetView());
	leftEl.createDiv('pdf-toolbar-divider');
	button(leftEl, 'clickable-icon', 'lucide-shapes', 'Style', (buttonEl) => {
		const menu = new Menu();
		for (const [style, name] of Object.entries(STYLE_NAMES) as [StructureStyle, string][]) {
			menu.addItem((item) =>
				item
					.setTitle(name)
					.setChecked(controls.style === style)
					.setDisabled(!controls.canDraw(style))
					.onClick(() => controls.setStyle(style)),
			);
		}
		const { x, bottom, width } = buttonEl.getBoundingClientRect();
		menu.setParentElement(buttonEl).showAtPosition({ x, y: bottom, width, overlap: true });
	});
	const titleEl = barEl.createDiv('master-plugin-molecule-toolbar-title');
	if (!collapsible) return { toolbarEl, titleEl };

	const cornerEl = toolbarEl.createDiv('graph-controls is-close');
	cornerEl.toggle(false);
	const open = (on: boolean) => {
		barEl.toggle(on);
		cornerEl.toggle(!on);
	};
	button(barEl.createDiv('pdf-toolbar-right'), 'clickable-icon', 'lucide-chevron-up', 'Collapse toolbar', () => open(false));
	button(cornerEl, 'clickable-icon graph-controls-button mod-open', 'lucide-chevron-down', 'Expand toolbar', () => open(true));
	return { toolbarEl, titleEl };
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
