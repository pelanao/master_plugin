/*
 * Only the module that fetches link titles may call Obsidian's requestUrl.
 */

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { test } from 'node:test';

/** The one module that may make requests: it fetches the titles of links the user pastes. */
const MAY_REQUEST = 'src/modules/fetch-link-title/';

test(`only ${MAY_REQUEST} calls requestUrl`, () => {
	const src = join(process.cwd(), 'src');
	const callers = readdirSync(src, { recursive: true, encoding: 'utf8' })
		.filter((f) => f.endsWith('.ts'))
		.map((f) => relative(process.cwd(), join(src, f)))
		.filter((path) => !path.startsWith(MAY_REQUEST) && /\brequestUrl\b/.test(readFileSync(path, 'utf8')));
	assert.deepEqual(callers, []);
});
