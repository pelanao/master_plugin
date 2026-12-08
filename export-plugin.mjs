// Builds the plugin and copies the files Obsidian needs into
// export/<version> (<date>)/<plugin id>/, ready to copy into a vault's
// .obsidian/plugins/ folder. The date is the exported commit's, so the
// folder shows when that version was made. Every version gets its own folder, so earlier
// versions are kept. Exporting the same version again replaces its folder.
// Its data.json has only what is on and off in this (the dev) vault: the
// master switch, each module this version has, and the Commands and LaTeX switches.
// Every other setting is left to its default.
//
//   npm run export
//
// Only runs on main with everything committed, after the tests pass,
// because main is the deployable branch (see CLAUDE.md). Also runs after
// each merge into main (githooks/post-merge).

import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** What Obsidian needs. data.json is written from this vault's, not copied. */
const FILES = ['main.js', 'manifest.json', 'styles.css'];

/** Modules whose own settings are all on/off switches, copied with the module's switch. */
const SWITCH_MODULES = ['commands', 'latex'];

/** The IDs of the modules in this checkout, from each module's `readonly id = '…'`. */
function moduleIds() {
	return readdirSync('src/modules', { withFileTypes: true })
		.filter((entry) => entry.isDirectory() && existsSync(join('src/modules', entry.name, 'index.ts')))
		.map((entry) => readFileSync(join('src/modules', entry.name, 'index.ts'), 'utf8').match(/readonly id = '([^']+)'/)?.[1])
		.filter(Boolean);
}

/** This vault's saved settings, cut down to what is on and off for the modules in this version. */
function onOffSettings(saved, ids) {
	const modules = {};
	for (const [id, state] of Object.entries(saved.modules ?? {})) {
		if (!ids.includes(id)) continue;
		modules[id] = { enabled: state.enabled, settings: SWITCH_MODULES.includes(id) ? state.settings : {} };
	}
	return { enabled: saved.enabled, modules };
}

function git(...args) {
	return execFileSync('git', args, { encoding: 'utf8' }).trim();
}

function stop(reason) {
	console.error(`\nExport stopped: ${reason}`);
	process.exit(1);
}

function npmRun(script) {
	const result = spawnSync('npm', ['run', script], { stdio: 'inherit' });
	if (result.status !== 0) stop(`npm run ${script} failed.`);
}

const branch = git('branch', '--show-current');
if (branch !== 'main') stop(`you're on "${branch}". Only main is deployable; switch to main first.`);
if (git('status', '--porcelain', '--untracked-files=no') !== '') {
	stop('there are uncommitted changes. Commit them first.');
}

if (!existsSync('data.json')) stop('there is no data.json, so what is on and off in this vault is unknown.');
const saved = JSON.parse(readFileSync('data.json', 'utf8'));

npmRun('test');
npmRun('build');

const manifest = JSON.parse(readFileSync('manifest.json', 'utf8'));
const commit = git('rev-parse', '--short', 'HEAD');
const date = git('log', '-1', '--format=%cs', 'HEAD');
const target = join('export', `${manifest.version} (${date})`, manifest.id);
// This version's earlier exports, dated or not (folders named before dates were added).
const earlier = existsSync('export')
	? readdirSync('export').filter((name) => name === manifest.version || name.startsWith(`${manifest.version} (`))
	: [];
const replaced = earlier.length > 0;
for (const name of earlier) rmSync(join('export', name), { recursive: true, force: true });
mkdirSync(target, { recursive: true });
for (const file of FILES) cpSync(file, join(target, file));
writeFileSync(join(target, 'data.json'), JSON.stringify(onOffSettings(saved, moduleIds()), null, '\t'));

const tag = git('tag', '--points-at', 'HEAD').split('\n').find(Boolean);
console.log(`\n${replaced ? 'Replaced' : 'Created'} ${target}/ (${[...FILES, 'data.json'].join(', ')})`);
console.log(
	`Version ${manifest.version}, commit ${commit}` +
		(tag ? `, tag ${tag}.` : '. Not tagged, so not a release yet.'),
);
console.log(`Copy the ${manifest.id} folder into your vault's .obsidian/plugins/ folder.`);
