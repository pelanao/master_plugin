import type { StructureStyle } from './renderer';

/** A 3Dmol atom selection and the style it gets, applied in order. */
export type StyleRule = [selection: object, style: object];

const WATER = ['HOH', 'WAT', 'DOD', 'H2O'];

/*
 * Cartoon only draws chains, so, as PyMOL and Mol* do, everything else
 * (ligands, small molecules, other hetero atoms, which 3Dmol marks with
 * hetflag, as it does every atom of a small-molecule mmCIF) is drawn as
 * sticks, and water is hidden.
 */
export const STYLE_RULES: Record<StructureStyle, StyleRule[]> = {
	cartoon: [
		[{}, { cartoon: { color: 'spectrum' } }],
		[{ hetflag: true, not: { resn: WATER } }, { stick: {} }],
		[{ resn: WATER }, {}],
	],
	stick: [[{}, { stick: {} }]],
	sphere: [[{}, { sphere: {} }]],
	line: [[{}, { line: {} }]],
};
