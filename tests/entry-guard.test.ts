import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { getFrontMatterInfo, Notice, TFile } from 'obsidian';
import { parse, stringify } from 'yaml';
import { entries, missingEntries, sortProperties, writeFrontmatter } from '../src/modules/properties/entry-guard';

type Frontmatter = Record<string, unknown>;

/** A vault holding one note, whose frontmatter writes parse and rewrite the YAML like Obsidian's. */
function fakeApp(text: string, lose: (frontmatter: Frontmatter, body: string) => string = (_fm, body) => body) {
	const app = {
		text,
		vault: { read: () => Promise.resolve(app.text) },
		fileManager: {
			processFrontMatter: (_file: TFile, change: (frontmatter: Frontmatter) => void) => {
				const info = getFrontMatterInfo(app.text);
				const frontmatter = ((info.exists ? parse(info.frontmatter) : null) ?? {}) as Frontmatter;
				change(frontmatter);
				const body = lose(frontmatter, app.text.slice(info.contentStart));
				app.text = `---\n${stringify(frontmatter)}---\n${body}`;
				return Promise.resolve();
			},
		},
	};
	return app;
}

const file = new TFile('Note.md');
const setModified = (frontmatter: Frontmatter) => void (frontmatter.modified = '[[2026-12-18]]');

beforeEach(() => (Notice.shown = []));

const TRICKY_NOTES = {
	'no frontmatter': 'Just text\n\n- a list\n',
	'empty frontmatter': '---\n---\nBody\n',
	'inline list': '---\ntags: [a, b, a]\naliases: [Note]\n---\nBody\n',
	'nested values': '---\nsource:\n  title: "A: B"\n  pages: [1, 2]\nempty:\nnone: null\n---\n',
	'multi-line text': '---\nsummary: |\n  line one\n  line two\nquote: "---"\n---\n# Title\n---\nText after a rule\n',
	'links and dates': '---\nmodified: "[[2020-01-01]]"\nup: "[[Index]]"\nday: 2026-12-18\nflag: true\ncount: 0\n---\n',
	'odd keys': '---\n"key with: colon": 1\nnúmero: 2\n"": empty key\n---\n',
	'windows line ends': '---\r\ntitle: x\r\n---\r\nBody\r\n',
};

for (const [name, text] of Object.entries(TRICKY_NOTES)) {
	test(`writing a date loses no entries: ${name}`, async () => {
		const app = fakeApp(text);
		await writeFrontmatter(app as never, file, ['modified'], setModified);
		assert.deepEqual(Notice.shown, []);
		assert.match(app.text, /modified: "\[\[2026-12-18\]\]"/);
	});
}

test('a write that drops a property, a list item and a body line warns with each', async () => {
	const app = fakeApp('---\ntags: [a, b]\nup: x\n---\nkeep\ngone\n', (frontmatter, body) => {
		delete frontmatter.up;
		(frontmatter.tags as string[]).pop();
		return body.replace('gone\n', '');
	});
	await writeFrontmatter(app as never, file, ['modified'], setModified);
	assert.equal(Notice.shown.length, 1);
	for (const entry of ['tags: "b"', 'up', 'up: "x"', 'body: gone']) assert.ok(Notice.shown[0]!.includes(entry), entry);
	assert.ok(!Notice.shown[0]!.includes('keep'));
});

test('the properties a write sets are not reported as removed', async () => {
	const app = fakeApp('---\nmodified: "[[2020-01-01]]"\n---\n');
	await writeFrontmatter(app as never, file, ['modified'], setModified);
	assert.deepEqual(Notice.shown, []);
});

test('a long loss lists five entries and how many more', async () => {
	const app = fakeApp(`---\n---\n${'line\n'.repeat(8)}`, () => '');
	await writeFrontmatter(app as never, file, ['modified'], setModified);
	assert.match(Notice.shown[0]!, /…and 3 more/);
});

test('missing entries count repeats', () => {
	assert.deepEqual(missingEntries(['a', 'a', 'b'], ['a', 'b']), ['a']);
	assert.deepEqual(missingEntries(['a'], ['a', 'a']), []);
});

test('entries list each property, value and nonempty body line', () => {
	assert.deepEqual(entries('---\ntags: [a]\nmodified: x\n---\none\n\ntwo', ['modified']), ['tags', 'tags: "a"', 'body: one', 'body: two']);
});

test('created, modified and aliases are put in that order, the others stay where they are', () => {
	const sorted = (...keys: string[]) => {
		const frontmatter = Object.fromEntries(keys.map((key) => [key, `${key} value`]));
		sortProperties(frontmatter);
		for (const key of keys) assert.equal(frontmatter[key], `${key} value`);
		return Object.keys(frontmatter);
	};
	assert.deepEqual(sorted('created', 'aliases', 'modified'), ['created', 'modified', 'aliases']);
	assert.deepEqual(sorted('aliases', 'tags', 'modified', 'up', 'created'), ['created', 'tags', 'modified', 'up', 'aliases']);
	assert.deepEqual(sorted('tags', 'aliases'), ['tags', 'aliases']);
	assert.deepEqual(sorted(), []);
});
