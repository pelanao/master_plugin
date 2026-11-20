import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STYLE_RULES } from '../src/modules/macromolecule-viewer/threedmol-styles';

/** Enough of 3Dmol's atom selection (plain keys must match; "not" must not) for these rules. */
function selects(selection: Record<string, unknown>, atom: Record<string, unknown>): boolean {
	return Object.entries(selection).every(([key, want]) => {
		if (key === 'not') return !selects(want as Record<string, unknown>, atom);
		return Array.isArray(want) ? want.includes(atom[key]) : atom[key] === want;
	});
}
/** The style an atom ends up with: 3Dmol's setStyle replaces, so the last matching rule wins. */
const lookOf = (atom: Record<string, unknown>) =>
	STYLE_RULES.cartoon.filter(([selection]) => selects(selection as Record<string, unknown>, atom)).at(-1)?.[1];

test('cartoon draws chains as cartoon, ligands and small molecules as sticks, and hides water', () => {
	assert.deepEqual(lookOf({ resn: 'ALA', hetflag: false }), { cartoon: { color: 'spectrum' } });
	assert.deepEqual(lookOf({ resn: 'HEM', hetflag: true }), { stick: {} });
	assert.deepEqual(lookOf({ resn: 'SUC', hetflag: true }), { stick: {} }, 'a small-molecule mmCIF');
	assert.deepEqual(lookOf({ resn: 'HOH', hetflag: true }), {});
});

test('the other styles draw everything one way', () => {
	for (const style of ['stick', 'sphere', 'line'] as const) assert.equal(STYLE_RULES[style].length, 1);
});
