/*
 * The built files (main.js and each viewer-*.js) must not be able to
 * download structures: 3Dmol's download code is cut out by
 * esbuild.config.mjs. Checks whatever was built last (`npm run dev` or
 * `npm run build`).
 */

import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

/** npm runs tests from the plugin folder. */
const BUILT = ['main.js', ...readdirSync(process.cwd()).filter((f) => /^viewer-.*\.js$/.test(f))];

/** Structure databases, and the browser calls that could reach them. */
const FORBIDDEN = [/rcsb\.org/i, /pubchem/i, /ncbi\.nlm\.nih\.gov/i, /\bfetch\s*\(/, /XMLHttpRequest/];

test('the built files have no structure database addresses or download calls', () => {
	assert.ok(BUILT.includes('viewer-3dmol.js'), 'viewer-3dmol.js is missing: run `npm run build` first');
	for (const file of BUILT) {
		const path = join(process.cwd(), file);
		assert.ok(existsSync(path), `${file} is missing: run \`npm run build\` first`);
		const code = readFileSync(path, 'utf8');
		for (const pattern of FORBIDDEN) {
			const at = code.search(pattern);
			assert.equal(at, -1, `${pattern} found in ${file}: …${code.slice(at - 60, at + 60)}…`);
		}
	}
});
