/*
 * One interface for every 3D viewer library, so the rest of the module
 * never knows which one draws. Each library is built into its own file
 * next to main.js (see esbuild.config.mjs) and loaded only when a
 * structure is first drawn with it; see viewer-files.ts.
 */

export type StructureFormat = 'pdb' | 'mmcif';
export type StructureStyle = 'cartoon' | 'stick' | 'sphere' | 'line';

export const STYLE_NAMES: Record<StructureStyle, string> = {
	cartoon: 'Cartoon',
	stick: 'Sticks',
	sphere: 'Spheres',
	line: 'Lines',
};

export interface StructureRenderer {
	/** Fitted into the middle `fit` share (0-1) of the container's height. */
	load(data: string, format: StructureFormat, fit?: number): Promise<void>;
	setStyle(style: StructureStyle): void;
	/** A CSS hex colour at `opacity` (0-1), or null for transparent (the note shows through). */
	setBackground(color: string | null, opacity: number): void;
	/** Zoom in (factor above 1) or out, keeping the rotation. */
	zoom(factor: number): void;
	/** Back to the zoom and rotation the structure was loaded with. */
	resetView(): void;
	/** Fit the drawing to the container's current size. */
	resize(): void;
	/** Free the WebGL context and everything else the viewer holds. */
	dispose(): void;
}

export type RendererId = '3dmol';

/** What each viewer file exports. */
export interface ViewerModule {
	createRenderer(container: HTMLElement): StructureRenderer;
}

interface Backend {
	name: string;
	/** Its file next to main.js. */
	file: string;
}

export const RENDERERS: Record<RendererId, Backend> = {
	'3dmol': { name: '3Dmol.js', file: 'viewer-3dmol.js' },
};
