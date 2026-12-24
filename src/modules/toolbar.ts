import { setIcon, setTooltip } from 'obsidian';

export function addToolbarButton(
	parentEl: HTMLElement,
	icon: string,
	tooltip: string,
	onClick: (buttonEl: HTMLElement) => void,
	cls = 'clickable-icon',
): HTMLElement {
	const buttonEl = parentEl.createDiv(cls);
	setIcon(buttonEl, icon);
	setTooltip(buttonEl, tooltip);
	buttonEl.addEventListener('click', (evt) => {
		evt.stopPropagation();
		onClick(buttonEl);
	});
	return buttonEl;
}

/**
 * Obsidian's PDF toolbar (checked against 1.15.1), without buttons. If
 * `collapsible`, a chevron at its end collapses it, leaving, like the
 * graph view's closed controls, only a chevron in that same place to open
 * it again. It starts open. Returns it, its bar, the element at the bar's
 * start for the buttons and the one in its middle for the file name.
 */
export function addToolbar(
	el: HTMLElement,
	collapsible: boolean,
): { toolbarEl: HTMLElement; barEl: HTMLElement; leftEl: HTMLElement; titleEl: HTMLElement } {
	const toolbarEl = el.createDiv(collapsible ? 'master-plugin-toolbar mod-collapsible' : 'master-plugin-toolbar');
	const barEl = toolbarEl.createDiv('pdf-toolbar');
	const leftEl = barEl.createDiv('pdf-toolbar-left');
	const titleEl = barEl.createDiv('master-plugin-toolbar-title');
	if (!collapsible) return { toolbarEl, barEl, leftEl, titleEl };

	const cornerEl = toolbarEl.createDiv('graph-controls is-close');
	cornerEl.toggle(false);
	const open = (on: boolean) => {
		barEl.toggle(on);
		cornerEl.toggle(!on);
	};
	addToolbarButton(barEl.createDiv('pdf-toolbar-right'), 'lucide-chevron-up', 'Collapse toolbar', () => open(false));
	addToolbarButton(cornerEl, 'lucide-chevron-down', 'Expand toolbar', () => open(true), 'clickable-icon graph-controls-button mod-open');
	return { toolbarEl, barEl, leftEl, titleEl };
}
