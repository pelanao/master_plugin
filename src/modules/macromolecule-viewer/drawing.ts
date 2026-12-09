import { Keymap, setIcon } from 'obsidian';
import { addPdfToolbar, ToolbarControls } from './looks';
import { RENDERERS, RendererId, STYLE_NAMES, StructureData, StructureFormat, StructureRenderer, StructureStyle } from './renderer';
import type { ViewerFiles } from './viewer-files';
import type { MacromoleculeViewerSettings } from './settings';

/** A viewer on screen: told when the module's settings change, shut down when the module turns off. */
export interface LiveViewer {
	/** `before` is the settings as they were; the new ones are read live. */
	settingsChanged(before: MacromoleculeViewerSettings): void;
	/** Not `close`: that would override Obsidian's View.close, which detaching a tab calls. */
	shutDown(): void;
	/** As the toolbar's Reset view button. */
	resetView(): void;
	readonly containerEl: HTMLElement;
}

/** A structure file's contents, ready to draw. */
export interface Structure {
	data: StructureData;
	format: StructureFormat;
}

/** One structure drawn into `el`, redrawn or restyled in place. */
export class StructureDrawing implements ToolbarControls {
	private renderer: StructureRenderer | null = null;
	style: StructureStyle = 'cartoon';
	/** Holds the viewer and its toolbar. */
	private frameEl: HTMLElement | null = null;
	private titleEl: HTMLElement | null = null;
	/** Bumped on each draw and dispose, so a draw that finishes late is dropped. */
	private draws = 0;
	/** Stops waiting for the viewer to get a size, which a viewer closed while hidden never does. */
	private stopWaiting = () => {};

	constructor(
		/** Where the next draw goes. */
		public el: HTMLElement,
		private readonly files: ViewerFiles,
		private readonly settings: () => MacromoleculeViewerSettings,
		/** A structure file's tab, rather than a note: only there the toolbar collapses. */
		private readonly inTab = false,
		/** The file name, shown in the middle of the toolbar. */
		private title?: string,
	) {}

	/** Rename the file shown in the toolbar, now and on later draws. */
	setTitle(title: string): void {
		this.title = title;
		this.titleEl?.setText(title);
	}

	/** An empty viewer with its toolbar and Obsidian's loading spinner, while the structure loads. */
	showLoading(): void {
		this.dispose();
		this.addFrame();
	}

	/** The viewer with `message` in place of the structure, which won't load. */
	showError(message: string): void {
		this.dispose();
		const { viewerEl, spinnerEl } = this.addFrame();
		spinnerEl.remove();
		viewerEl.createDiv({ cls: 'master-plugin-molecule-error', text: message });
	}

	/** Draw `structure`, replacing what was drawn. Rejects if the backend fails. */
	async draw(structure: Structure, renderer: RendererId, style: StructureStyle): Promise<void> {
		this.dispose();
		const draw = this.draws;
		this.style = style;
		const { frameEl, toolbarEl, viewerEl, spinnerEl } = this.addFrame();
		const viewer = await this.files.load(RENDERERS[renderer].file);
		if (draw !== this.draws) return;
		const created = viewer.createRenderer(viewerEl);
		this.renderer = created;
		// Loading fits the structure to the viewer, so wait for its final size.
		const waiting = laidOut(viewerEl);
		this.stopWaiting = waiting.stop;
		await waiting.done;
		if (draw !== this.draws) return;
		// In a tab the toolbar lies over the viewer, which reaches as far below
		// the frame (see styles.css), so collapsing it doesn't move the view:
		// fit the structure to the part between the two.
		const covered = this.inTab ? toolbarEl.offsetHeight : 0;
		if (covered) {
			frameEl.setCssProps({ '--master-plugin-toolbar-height': `${covered}px` });
			created.resize();
		}
		await created.load(structure.data, structure.format, covered, this.settings().centre);
		this.setStyle(style);
		created.setBackground(...backgroundOf(this.settings()));
		spinnerEl.remove();
	}

	/** The frame, holding the toolbar and the element the viewer draws in, which shows a loading spinner. */
	private addFrame(): { frameEl: HTMLElement; toolbarEl: HTMLElement; viewerEl: HTMLElement; spinnerEl: HTMLElement } {
		// Every look frames it like a PDF, with the toolbar.
		const frameEl = (this.frameEl = this.el.createDiv('master-plugin-molecule-frame mod-pdf'));
		const { toolbarEl, titleEl } = addPdfToolbar(frameEl, this, this.inTab);
		this.titleEl = titleEl;
		if (this.title) titleEl.setText(this.title);
		const viewerEl = frameEl.createDiv('master-plugin-molecule-viewer');
		// Removed with viewerEl on dispose. Caught on the way down to 3Dmol's
		// canvas, whose wheel listener zooms and stops the page scrolling.
		const guardWheel = (evt: WheelEvent) => {
			if (this.settings().holdToZoom && !zoomsWith(evt)) evt.stopPropagation();
		};
		viewerEl.addEventListener('wheel', guardWheel, { capture: true });
		// 3Dmol pans on Ctrl+drag and never reads Cmd (checked against 3dmol 2.5.5); a Cmd+drag pans too.
		const panWithCmd = (evt: MouseEvent) => {
			if (Keymap.isModifier(evt, 'Mod') && !evt.ctrlKey) Object.defineProperty(evt, 'ctrlKey', { value: true });
		};
		viewerEl.addEventListener('mousemove', panWithCmd, { capture: true });
		const spinnerEl = viewerEl.createDiv('loader-spinner');
		setIcon(spinnerEl, 'loader-2');
		return { frameEl, toolbarEl, viewerEl, spinnerEl };
	}

	/** A style that draws nothing for this structure shows the first one that does instead, which the menu then checks. */
	setStyle(style: StructureStyle): void {
		const { renderer } = this;
		const styles = Object.keys(STYLE_NAMES) as StructureStyle[];
		this.style = !renderer || renderer.draws(style) ? style : (styles.find((other) => renderer.draws(other)) ?? style);
		renderer?.setStyle(this.style);
	}

	canDraw(style: StructureStyle): boolean {
		return this.renderer?.draws(style) ?? true;
	}

	/** Settings every viewer shares, applied in place. */
	settingsChanged(before: MacromoleculeViewerSettings): void {
		const now = this.settings();
		if (String(backgroundOf(now)) !== String(backgroundOf(before))) this.renderer?.setBackground(...backgroundOf(now));
		if (now.centre !== before.centre) this.renderer?.setCentre(now.centre);
	}

	zoom(factor: number): void {
		this.renderer?.zoom(factor);
	}

	resetView(): void {
		this.renderer?.resetView();
	}

	resize(): void {
		this.renderer?.resize();
	}

	/** After a Viewer size change: resized and fitted again, keeping the rotation. */
	refit(): void {
		this.renderer?.resize();
		this.renderer?.fit();
	}

	dispose(): void {
		this.draws++;
		this.stopWaiting();
		this.renderer?.dispose();
		this.renderer = null;
		this.frameEl?.remove();
		this.frameEl = null;
	}
}

/** The colour and opacity (0-1) behind a viewer; no colour for transparent. */
function backgroundOf(settings: MacromoleculeViewerSettings): [color: string | null, opacity: number] {
	return settings.background === 'color' ? [settings.backgroundColor, settings.backgroundOpacity / 100] : [null, 0];
}

/** Cmd (Ctrl off macOS), or Ctrl, which a trackpad pinch arrives with. */
function zoomsWith(evt: WheelEvent): boolean {
	return evt.ctrlKey || Keymap.isModifier(evt, 'Mod');
}

/**
 * `done` resolves once `el` has a size and the layout around it has
 * settled (the frame after), or once stopped. A tab or block can be drawn
 * before it's shown or sized.
 */
function laidOut(el: HTMLElement): { done: Promise<void>; stop: () => void } {
	let stop = () => {};
	const done = new Promise<void>((resolve) => {
		const observer = new ResizeObserver(() => {
			if (!el.offsetWidth || !el.offsetHeight) return;
			observer.disconnect();
			window.requestAnimationFrame(() => resolve());
		});
		observer.observe(el);
		stop = () => {
			observer.disconnect();
			resolve();
		};
	});
	return { done, stop };
}
