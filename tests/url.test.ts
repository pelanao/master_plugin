import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
	cleanTitle,
	escapeMarkdown,
	fileNameOf,
	findLinkAt,
	isBlocked,
	isImageUrl,
	isUrl,
	normalizeUrl,
	shortenTitle,
} from '../src/modules/fetch-link-title/url';

describe('isUrl', () => {
	test('accepts web addresses', () => {
		for (const url of [
			'https://example.com',
			'http://a.b.co/x?y=1',
			'www.example.com',
			' https://en.wikipedia.org/wiki/Foo_(bar) ',
		]) {
			assert.ok(isUrl(url), url);
		}
	});

	test('rejects other text', () => {
		for (const text of [
			'hello',
			'example.com',
			'https://localhost',
			'https://a.com b',
			'ftp://a.com',
			'',
			'[x](https://a.com)',
		]) {
			assert.ok(!isUrl(text), text);
		}
	});
});

test('normalizeUrl adds https:// to www. addresses only', () => {
	assert.equal(normalizeUrl('www.a.com'), 'https://www.a.com');
	assert.equal(normalizeUrl('http://a.com'), 'http://a.com');
});

test('isImageUrl looks at the path, ignoring ? settings', () => {
	assert.ok(isImageUrl('https://a.com/x.PNG'));
	assert.ok(isImageUrl('https://a.com/x.jpg?w=200'));
	assert.ok(!isImageUrl('https://a.com/page'));
});

test('fileNameOf decodes the last path part', () => {
	assert.equal(fileNameOf('https://a.com/docs/My%20File.pdf'), 'My File.pdf');
	assert.equal(fileNameOf('https://a.com/dir/'), 'dir');
	assert.equal(fileNameOf('https://a.com/'), 'a.com');
});

test('isBlocked matches comma or line separated entries', () => {
	assert.ok(isBlocked('https://www.tiktok.com/x', 'localhost, tiktok.com'));
	assert.ok(isBlocked('https://b.org', 'a.com\nb.org'));
	assert.ok(!isBlocked('https://c.net', 'a.com, ,'));
	assert.ok(!isBlocked('https://c.net', ''));
});

test('escapeMarkdown escapes once, even if already escaped', () => {
	assert.equal(escapeMarkdown('a [b] *c* | d_e'), 'a \\[b\\] \\*c\\* \\| d\\_e');
	assert.equal(escapeMarkdown('already \\*x'), 'already \\*x');
	assert.equal(escapeMarkdown('<script>'), '\\<script\\>');
});

test('cleanTitle and shortenTitle', () => {
	assert.equal(cleanTitle('  A\n  title\r\n '), 'A title');
	assert.equal(shortenTitle('abcdefghij', 0), 'abcdefghij');
	assert.equal(shortenTitle('abcdefgh', 8), 'abcdefgh');
	assert.equal(shortenTitle('abcdefghij', 8), 'abcdefgh...');
	assert.equal(shortenTitle('abcdefghijkl', 5), 'abcde...');
});

describe('findLinkAt', () => {
	test('finds a markdown link around the cursor', () => {
		const line = 'see [old](https://a.com/x) now';
		assert.deepEqual(findLinkAt(line, 6), { from: 4, to: 26, url: 'https://a.com/x' });
		assert.equal(findLinkAt(line, 20)?.url, 'https://a.com/x');
		assert.equal(findLinkAt(line, 1), null);
	});

	test('finds a bare address, leaving out sentence punctuation', () => {
		const line = 'Read https://a.com/page. Or (www.b.org/x).';
		assert.deepEqual(findLinkAt(line, 8), { from: 5, to: 23, url: 'https://a.com/page' });
		assert.deepEqual(findLinkAt(line, 32), { from: 29, to: 40, url: 'www.b.org/x' });
	});

	test('keeps brackets that belong to the address', () => {
		const wiki = 'https://en.wikipedia.org/wiki/Foo_(bar)';
		assert.equal(findLinkAt(wiki, 3)?.url, wiki);
	});
});
