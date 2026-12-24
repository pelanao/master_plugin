import { Menu } from 'obsidian';
import { addToolbar, addToolbarButton } from '../toolbar';
import { STYLE_NAMES, StructureStyle } from './renderer';

/** Prototype looks for the viewers, imitating Obsidian's own file views. */
export type ViewerLook = 'pdf' | 'note';

export const LOOK_NAMES: Record<ViewerLook, string> = {
	pdf: 'PDF',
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
 * The toolbar with zoom buttons like the PDF view's, and a style button
 * opening a menu of the styles, like the PDF view's sidebar options. If
 * `collapsible`, it lies over the viewer (see styles.css).
 */
export function addPdfToolbar(el: HTMLElement, controls: ToolbarControls, collapsible: boolean): { toolbarEl: HTMLElement; titleEl: HTMLElement } {
	const { toolbarEl, leftEl, titleEl } = addToolbar(el, collapsible);
	addToolbarButton(leftEl, 'lucide-zoom-out', 'Zoom out', () => controls.zoom(1 / ZOOM_STEP));
	leftEl.createDiv('pdf-toolbar-divider');
	addToolbarButton(leftEl, 'lucide-zoom-in', 'Zoom in', () => controls.zoom(ZOOM_STEP));
	leftEl.createDiv('pdf-toolbar-spacer');
	addToolbarButton(leftEl, 'lucide-rotate-ccw', 'Reset view', () => controls.resetView());
	leftEl.createDiv('pdf-toolbar-divider');
	addToolbarButton(leftEl, 'lucide-shapes', 'Style', (buttonEl) => {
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
	return { toolbarEl, titleEl };
}
