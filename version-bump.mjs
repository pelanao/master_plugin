// Sets the next release version from today's date: YYMMDD.N.0
// (N = release number that day, starting at 1). Run with `npm run bump`.
// Updates manifest.json, versions.json and package.json; commits nothing.
import { existsSync, readFileSync, writeFileSync } from 'fs';

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const writeJson = (file, data) =>
	writeFileSync(file, JSON.stringify(data, null, '\t') + '\n');

const now = new Date();
const pad = (x) => String(x).padStart(2, '0');
const date = `${pad(now.getFullYear() % 100)}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;

const manifest = readJson('manifest.json');
const [curDate, curN] = manifest.version.split('.');
const n = curDate === date ? Number(curN) + 1 : 1;
const version = `${date}.${n}.0`;

manifest.version = version;
writeJson('manifest.json', manifest);

const versions = existsSync('versions.json') ? readJson('versions.json') : {};
versions[version] = manifest.minAppVersion;
writeJson('versions.json', versions);

const pkg = readJson('package.json');
pkg.version = version;
writeJson('package.json', pkg);

console.log(`Version set to ${version}`);
