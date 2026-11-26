import { createViewer, GLViewer } from '3dmol';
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
/** 3Dmol's zoomTo never zooms in closer than this distance from the centre. */
const MIN_REACH = 5;

type Point = [x: number, y: number, z: number];

const FORMATS: Record<StructureFormat, string> = { pdb: 'pdb', mmcif: 'cif' };

/** Watchers 3Dmol keeps but never stops (checked against 3dmol 2.5.5). */
interface ViewerWatchers {
	divwatcher?: ResizeObserver;
	intwatcher?: IntersectionObserver;
}

class ThreeDmolRenderer implements StructureRenderer {
	private readonly viewer: GLViewer;
	private loadedView: number[] = [];

	constructor(private readonly container: HTMLElement) {
		this.viewer = createViewer(container, { backgroundAlpha: 0 });
	}

	async load(data: string, format: StructureFormat, fit = 1): Promise<void> {
		this.viewer.addModel(data, FORMATS[format]);
		this.viewer.zoomTo();
		this.centreOnBox(fit);
		this.loadedView = this.viewer.getView() as number[];
	}

	/*
	 * zoomTo centres on the atoms' average position, so a lopsided structure
	 * sits off-centre. Move the centre to the middle of its bounding box, and
	 * the camera to fit it from there the way zoomTo does: at a distance in
	 * proportion to the farthest atom (checked against 3dmol 2.5.5), and
	 * farther in proportion for a smaller `fit` share of the height.
	 */
	private centreOnBox(fit: number): void {
		const atoms: Point[] = this.viewer.selectedAtoms({}).map((atom) => [atom.x ?? 0, atom.y ?? 0, atom.z ?? 0]);
		if (atoms.length === 0) return;
		const middle = (axis: number) => {
			let min = Infinity;
			let max = -Infinity;
			for (const atom of atoms) {
				min = Math.min(min, atom[axis]!);
				max = Math.max(max, atom[axis]!);
			}
			return (min + max) / 2;
		};
		const box: Point = [middle(0), middle(1), middle(2)];
		const reach = ([x, y, z]: Point) =>
			Math.sqrt(atoms.reduce((most, [ax, ay, az]) => Math.max(most, (ax - x) ** 2 + (ay - y) ** 2 + (az - z) ** 2), MIN_REACH ** 2));
		const [px, py, pz, cameraAt, ...rotation] = this.viewer.getView() as number[];
		const average: Point = [-px!, -py!, -pz!];
		const cameraZ = (this.viewer as unknown as { CAMERA_Z: number }).CAMERA_Z;
		const fittedAt = cameraZ - (cameraZ - cameraAt!) * (reach(box) / reach(average) / fit);
		this.viewer.setView([-box[0], -box[1], -box[2], fittedAt, ...rotation]);
	}

	zoom(factor: number): void {
		this.viewer.zoom(factor, ZOOM_ANIMATION_MS);
	}

	resetView(): void {
		this.viewer.setView(this.loadedView);
		this.viewer.render();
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
