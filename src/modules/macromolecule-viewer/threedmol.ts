import { createViewer, GLModel, GLViewer } from '3dmol';
import type { StructureCentre, StructureData, StructureFormat, StructureRenderer, StructureStyle } from './renderer';
import { Ball, distance, enclosingSphereCentre, minus, Point } from './enclosing-sphere';
import { STYLE_RULES, TRACED_CARTOON } from './threedmol-styles';

/*
 * Entry point of viewer-3dmol.js (see esbuild.config.mjs), which
 * also cuts 3Dmol's download code out.
 */
export function createRenderer(container: HTMLElement): StructureRenderer {
	return new ThreeDmolRenderer(container);
}

const ZOOM_ANIMATION_MS = 150;
/** zoomTo's smallest reach from the centre, in Å. */
const MIN_REACH = 5;
/** Share of the viewer the structure fills, leaving a margin so perspective doesn't push atoms past the edge. */
const FIT_MARGIN = 0.9;
/** 3Dmol's sphere radius for elements missing from its table, in Å. */
const DEFAULT_RADIUS = 1.5;

const FORMATS: Record<StructureFormat, string> = { pdb: 'pdb', mmcif: 'cif', bcif: 'bcif', sdf: 'sdf' };

/** Watchers 3Dmol keeps but never stops (checked against 3dmol 2.5.5). */
interface ViewerWatchers {
	divwatcher?: ResizeObserver;
	intwatcher?: IntersectionObserver;
}

type Listener = [target: EventTarget, type: string, listener: EventListenerOrEventListenerObject];

/**
 * A 3Dmol viewer, and the listeners it adds to the window and the page
 * while being created (resize, mouseup, touchend; checked against 3dmol
 * 2.5.5). 3Dmol never removes them, and each keeps its viewer alive.
 */
function createViewerNotingListeners(container: HTMLElement): { viewer: GLViewer; listeners: Listener[] } {
	const listeners: Listener[] = [];
	const targets: EventTarget[] = [window, document.body];
	for (const target of targets) {
		const add = target.addEventListener.bind(target);
		target.addEventListener = (type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | AddEventListenerOptions) => {
			if (listener) listeners.push([target, type, listener]);
			add(type, listener, options);
		};
	}
	try {
		return { viewer: createViewer(container, { backgroundAlpha: 0 }), listeners };
	} finally {
		// The noting wrappers were own properties; removing them leaves the browser's own.
		for (const target of targets) delete (target as Partial<EventTarget>).addEventListener;
	}
}

/** What 3Dmol builds to draw: objects holding geometry, nested. */
interface DrawnObject {
	children: DrawnObject[];
	geometry?: { vertices: number };
}

function vertexCount(object: DrawnObject): number {
	return (object.geometry?.vertices ?? 0) + object.children.reduce((sum, child) => sum + vertexCount(child), 0);
}

class ThreeDmolRenderer implements StructureRenderer {
	private readonly viewer: GLViewer;
	private readonly listeners: Listener[];
	private loadedView: number[] = [];
	/** Pixels hidden at the container's top and bottom each (see StructureRenderer.load). */
	private covered = 0;
	private centre: StructureCentre = 'atoms';
	private style: StructureStyle = 'cartoon';
	/** Whether each style draws anything, as found by `draws`. */
	private readonly drawn = new Map<StructureStyle, boolean>();
	/** Whether Cartoon is drawn as a tube, as found by `tracesCartoon`. */
	private traced?: boolean;

	constructor(private readonly container: HTMLElement) {
		({ viewer: this.viewer, listeners: this.listeners } = createViewerNotingListeners(container));
	}

	async load(data: StructureData, format: StructureFormat, covered = 0, centre: StructureCentre = 'atoms'): Promise<void> {
		this.covered = covered;
		this.centre = centre;
		this.viewer.addModel(data, FORMATS[format]);
		const atoms = this.viewer.selectedAtoms({});
		const first = atoms[0];
		if (!first) throw new Error('no atoms found in the file');
		if (atoms.length > 1 && atoms.every((atom) => atom.x === first.x && atom.y === first.y && atom.z === first.z))
			throw new Error('the file has no coordinates: every atom is at the same point');
		this.fit();
		this.loadedView = this.viewer.getView() as number[];
	}

	setCentre(centre: StructureCentre): void {
		this.centre = centre;
		this.fit();
	}

	/*
	 * zoomTo centres on the atoms' average position and fits the atoms'
	 * centres, not their spheres, to the height only (3Dmol's field of view
	 * is vertical; checked against 3dmol 2.5.5). Then: centre as `centre`
	 * says, and zoom so the spheres (the largest any style draws) fit around
	 * that centre, in the width too and in the part the toolbar doesn't cover.
	 */
	fit(): void {
		this.viewer.zoomTo();
		const { offsetWidth: width, offsetHeight: height } = this.container;
		let share = (FIT_MARGIN * Math.min(width, height - 2 * this.covered)) / height;
		const atoms = this.viewer.selectedAtoms({}).map((atom): Ball => [
			[atom.x ?? 0, atom.y ?? 0, atom.z ?? 0],
			(GLModel.vdwRadii as Record<string, number>)[atom.elem ?? ''] ?? DEFAULT_RADIUS,
		]);
		if (atoms.length > 0) {
			const average = [0, 1, 2].map((axis) => atoms.reduce((sum, [point]) => sum + point[axis]!, 0) / atoms.length) as Point;
			const outline = [0, 1, 2].map((axis) => {
				let min = Infinity;
				let max = -Infinity;
				for (const [point] of atoms) {
					min = Math.min(min, point[axis]!);
					max = Math.max(max, point[axis]!);
				}
				return (min + max) / 2;
			}) as Point;
			const centre = { atoms: average, outline, sphere: enclosingSphereCentre(atoms) }[this.centre];
			const reach = (from: Point, radii: boolean) =>
				atoms.reduce((most, [point, radius]) => Math.max(most, distance(point, from) + (radii ? radius : 0)), MIN_REACH);
			const [, , , cameraAt, ...rotation] = this.viewer.getView() as number[];
			this.viewer.setView([...minus([0, 0, 0], centre), cameraAt!, ...rotation]);
			share *= reach(average, false) / reach(centre, true);
		}
		if (share > 0 && share !== 1) this.viewer.zoom(share);
	}

	zoom(factor: number): void {
		this.viewer.zoom(factor, ZOOM_ANIMATION_MS);
	}

	resetView(): void {
		this.viewer.setView(this.loadedView);
		this.fit();
	}

	/*
	 * Asks 3Dmol rather than guessing what each style needs: builds what the
	 * style alone would draw for every atom, as each render does
	 * (createMolObj, not public; checked against 3dmol 2.5.5), and counts its
	 * vertices. Found once per style, then the drawn style is put back.
	 */
	draws(style: StructureStyle): boolean {
		let draws = this.drawn.get(style);
		if (draws === undefined) {
			draws = style === 'cartoon' ? this.drawsLook({ cartoon: {} }) || this.tracesCartoon() : this.drawsLook({ [style]: {} });
			this.applyStyle(this.style);
			this.drawn.set(style, draws);
		}
		return draws;
	}

	/** Whether Cartoon falls back to a tube: its usual look draws nothing, a tube does. Found once; leaves the styles changed. */
	private tracesCartoon(): boolean {
		this.traced ??= !this.drawsLook({ cartoon: {} }) && this.drawsLook({ cartoon: { style: 'trace' } });
		return this.traced;
	}

	/** Leaves every atom in `look`. */
	private drawsLook(look: object): boolean {
		this.viewer.setStyle({}, look);
		const model = this.viewer.getModel() as unknown as { createMolObj(atoms: unknown[], options: object): DrawnObject };
		try {
			return vertexCount(model.createMolObj(this.viewer.selectedAtoms({}), { supportsImposters: true })) > 0;
		} catch {
			return false;
		}
	}

	setStyle(style: StructureStyle): void {
		this.style = style;
		this.applyStyle(style);
		this.viewer.render();
	}

	private applyStyle(style: StructureStyle): void {
		const rules = style === 'cartoon' && this.tracesCartoon() ? TRACED_CARTOON : STYLE_RULES[style];
		for (const [selection, look] of rules) this.viewer.setStyle(selection, look);
	}

	setBackground(color: string | null, opacity: number): void {
		if (color) this.viewer.setBackgroundColor(color, opacity);
		else this.viewer.setBackgroundColor(0x000000, 0);
	}

	resize(): void {
		this.viewer.resize();
	}

	/** 3Dmol has no dispose: this undoes what it adds and frees the WebGL context. */
	dispose(): void {
		for (const [target, type, listener] of this.listeners) target.removeEventListener(type, listener);
		const watchers = this.viewer as unknown as ViewerWatchers;
		watchers.divwatcher?.disconnect();
		watchers.intwatcher?.disconnect();
		this.viewer.clear();
		const canvas = this.viewer.getCanvas();
		const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
		gl?.getExtension('WEBGL_lose_context')?.loseContext();
		this.container.remove();
	}
}
