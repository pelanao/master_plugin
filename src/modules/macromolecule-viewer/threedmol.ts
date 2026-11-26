import { createViewer, GLModel, GLViewer } from '3dmol';
import type { StructureFormat, StructureRenderer, StructureStyle } from './renderer';
import { STYLE_RULES } from './threedmol-styles';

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
/** 3Dmol's sphere radius for elements missing from its table, in Å. */
const DEFAULT_RADIUS = 1.5;

const FORMATS: Record<StructureFormat, string> = { pdb: 'pdb', mmcif: 'cif' };

/** Watchers 3Dmol keeps but never stops (checked against 3dmol 2.5.5). */
interface ViewerWatchers {
	divwatcher?: ResizeObserver;
	intwatcher?: IntersectionObserver;
}

class ThreeDmolRenderer implements StructureRenderer {
	private readonly viewer: GLViewer;
	private loadedView: number[] = [];
	/** Pixels hidden at the container's top and bottom each (see StructureRenderer.load). */
	private covered = 0;

	constructor(private readonly container: HTMLElement) {
		this.viewer = createViewer(container, { backgroundAlpha: 0 });
	}

	async load(data: string, format: StructureFormat, covered = 0): Promise<void> {
		this.covered = covered;
		this.viewer.addModel(data, FORMATS[format]);
		this.fit();
		this.loadedView = this.viewer.getView() as number[];
	}

	/*
	 * zoomTo centres on the atoms' average position and fits the atoms'
	 * centres, not their spheres, to the height only (3Dmol's field of view
	 * is vertical; checked against 3dmol 2.5.5). Zoom out further so the
	 * spheres (the largest any style draws) fit too, and the width and the
	 * part the toolbar doesn't cover.
	 */
	fit(): void {
		this.viewer.zoomTo();
		const { offsetWidth: width, offsetHeight: height } = this.container;
		const share = (Math.min(width, height - 2 * this.covered) / height) * this.centresShare();
		if (share > 0 && share < 1) this.viewer.zoom(share);
	}

	/** How far the farthest atom's centre reaches from the centre, as a share of how far its sphere reaches. */
	private centresShare(): number {
		const atoms = this.viewer.selectedAtoms({});
		if (atoms.length === 0) return 1;
		const mean = (axis: 'x' | 'y' | 'z') => atoms.reduce((sum, atom) => sum + (atom[axis] ?? 0), 0) / atoms.length;
		const [cx, cy, cz] = [mean('x'), mean('y'), mean('z')];
		let centres = MIN_REACH;
		let spheres = MIN_REACH;
		for (const atom of atoms) {
			const distance = Math.hypot((atom.x ?? 0) - cx, (atom.y ?? 0) - cy, (atom.z ?? 0) - cz);
			const radius = (GLModel.vdwRadii as Record<string, number>)[atom.elem ?? ''] ?? DEFAULT_RADIUS;
			centres = Math.max(centres, distance);
			spheres = Math.max(spheres, distance + radius);
		}
		return centres / spheres;
	}

	zoom(factor: number): void {
		this.viewer.zoom(factor, ZOOM_ANIMATION_MS);
	}

	resetView(): void {
		this.viewer.setView(this.loadedView);
		this.fit();
	}

	/** A chain's backbone atoms, as 3Dmol's cartoon traces them: alpha carbons, or phosphates. */
	hasChain(): boolean {
		return this.viewer.selectedAtoms({ hetflag: false }).some((atom) => atom.atom === 'CA' || atom.atom === 'P');
	}

	setStyle(style: StructureStyle): void {
		for (const [selection, look] of STYLE_RULES[style]) this.viewer.setStyle(selection, look);
		this.viewer.render();
	}

	setBackground(color: string | null, opacity: number): void {
		if (color) this.viewer.setBackgroundColor(color, opacity);
		else this.viewer.setBackgroundColor(0x000000, 0);
	}

	resize(): void {
		this.viewer.resize();
	}

	/*
	 * 3Dmol has no dispose. Its window resize and body mouseup listeners
	 * can't be removed (bound without a reference); with the container
	 * detached and the context lost they find a zero size and do nothing.
	 */
	dispose(): void {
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
