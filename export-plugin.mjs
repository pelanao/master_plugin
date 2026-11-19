// Builds the plugin and copies the files Obsidian needs into
// export/<yyyy-mm-dd>/<plugin id>/, ready to copy into a vault's
// .obsidian/plugins/ folder. Each day gets its own folder, so earlier
// versions are kept; exporting again on the same day replaces that day's.
//
//   npm run export
//
// Only runs on main with everything committed, after the tests pass,
// because main is the deployable branch (see CLAUDE.md).

import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

/** What Obsidian needs. data.json (this vault's settings) is never copied. */
const FILES = ['main.js', 'manifest.json', 'styles.css'];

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

/** Today's date as yyyy-mm-dd, in local time. */
function today() {
	const now = new Date();
	const pad = (n) => String(n).padStart(2, '0');
	return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

const branch = git('branch', '--show-current');
if (branch !== 'main') stop(`you're on "${branch}". Only main is deployable; switch to main first.`);
if (git('status', '--porcelain', '--untracked-files=no') !== '') {
	stop('there are uncommitted changes. Commit them first.');
}

npmRun('test');
npmRun('build');

const manifest = JSON.parse(readFileSync('manifest.json', 'utf8'));
const target = join('export', today(), manifest.id);
const replaced = existsSync(target);
rmSync(target, { recursive: true, force: true });
mkdirSync(target, { recursive: true });
for (const file of FILES) cpSync(file, join(target, file));

const commit = git('rev-parse', '--short', 'HEAD');
const tag = git('tag', '--points-at', 'HEAD').split('\n').find(Boolean);
console.log(`\n${replaced ? 'Replaced' : 'Created'} ${target}/ (${FILES.join(', ')})`);
console.log(
	`Version ${manifest.version}, commit ${commit}` +
		(tag ? `, tag ${tag}.` : '. Not tagged, so not a release yet.'),
);
console.log(`Copy the ${manifest.id} folder into your vault's .obsidian/plugins/ folder.`);
