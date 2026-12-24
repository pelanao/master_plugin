// Runs the test suite: bundles each tests/*.test.ts with esbuild (with
// 'obsidian' replaced by a stand-in, since the real package only exists
// inside the Obsidian app) into a temporary folder, then runs the bundles
// with Node's built-in test runner.
//
//   npm test            run every test file
//   npm test -- url     run only test files whose name contains "url"

import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const filter = process.argv[2] ?? '';
const files = (await readdir(here))
	.filter((f) => f.endsWith('.test.ts') && f.includes(filter))
	.sort();

if (files.length === 0) {
	console.error(`No test files match "${filter}".`);
	process.exit(1);
}

const out = await mkdtemp(join(tmpdir(), 'master-plugin-tests-'));
try {
	await build({
		entryPoints: files.map((f) => join(here, f)),
		bundle: true,
		platform: 'node',
		format: 'esm',
		outdir: out,
		outExtension: { '.js': '.mjs' },
		alias: {
			obsidian: join(here, 'support', 'obsidian-stub.ts'),
			// Made by esbuild.config.mjs from the built viewer files; tests pass their own.
			'viewer-hashes': join(here, 'support', 'viewer-hashes.ts'),
		},
		// Bundled CommonJS packages (yaml) require Node's built-ins, which ES modules lack.
		banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
		sourcemap: 'inline',
		logLevel: 'warning',
	});
	const result = spawnSync(
		process.execPath,
		[
			'--enable-source-maps',
			'--test',
			...files.map((f) => join(out, f.replace(/\.ts$/, '.mjs'))),
		],
		{ stdio: 'inherit' },
	);
	process.exitCode = result.status ?? 1;
} finally {
	await rm(out, { recursive: true, force: true });
}
