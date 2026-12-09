/*
 * One interface for every 3D viewer library, so the rest of the module
 * never knows which one draws. Each library is built into its own file
 * next to main.js (see esbuild.config.mjs) and loaded only when a
 * structure is first drawn with it; see viewer-files.ts.
 */

export type StructureFormat = 'pdb' | 'mmcif' | 'bcif' | 'sdf';

/** A structure file's contents: text, or bytes for BinaryCIF. */
export type StructureData = string | Uint8Array;
export type StructureStyle = 'cartoon' | 'stick' | 'sphere' | 'line';

export const STYLE_NAMES: Record<StructureStyle, string> = {
	cartoon: 'Cartoon',
	stick: 'Sticks',
	sphere: 'Spheres',
	line: 'Lines',
};

/** What a structure is centred on, and what it rotates around. */
export type StructureCentre = 'atoms' | 'outline' | 'sphere';

export const CENTRE_NAMES: Record<StructureCentre, string> = {
	atoms: 'Avg atom position (default)',
	outline: 'Middle of the outline',
	sphere: 'Middle of the enclosing sphere',
};

export interface StructureRenderer {
	/** Fitted to the container, but for `covered` pixels at its top and bottom each, centred as `centre` says. */
	load(data: StructureData, format: StructureFormat, covered?: number, centre?: StructureCentre): Promise<void>;
	/** Centre it again as `centre` says, fitted, keeping the rotation. */
	setCentre(centre: StructureCentre): void;
	/** Fit the structure to the container's current size again, keeping the rotation. */
	fit(): void;
	setStyle(style: StructureStyle): void;
	/** Whether `style` itself draws anything for this structure: Cartoon needs a chain it can trace, Sticks and Lines need bonds. */
	draws(style: StructureStyle): boolean;
	/** A CSS hex colour at `opacity` (0-1), or null for transparent (the note shows through). */
	setBackground(color: string | null, opacity: number): void;
	/** Zoom in (factor above 1) or out, keeping the rotation. */
	zoom(factor: number): void;
	/** Back to the rotation the structure was loaded with, fitted to the current size. */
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
