/*
 * Minimal stand-in for the browser's DOMParser, which Node doesn't have.
 * Enough for titleFromHtml: finds <title> (with its no-title attribute)
 * and the og:title meta tag. Import this file for its side effect.
 */

function attr(tag: string, name: string): string | null {
	const match = new RegExp(`${name}\\s*=\\s*["']([^"']*)["']`, 'i').exec(tag);
	return match?.[1] ?? null;
}

class FakeDocument {
	constructor(private readonly html: string) {}

	querySelector(selector: string): { textContent: string; getAttribute(name: string): string | null } | null {
		if (selector === 'title') {
			const match = /<title([^>]*)>([^<]*)<\/title>/i.exec(this.html);
			if (!match) return null;
			const tag = match[1] ?? '';
			return { textContent: match[2] ?? '', getAttribute: (name) => attr(tag, name) };
		}
		if (selector.includes('og:title')) {
			const match = /<meta[^>]*og:title[^>]*>/i.exec(this.html);
			if (!match) return null;
			const tag = match[0];
			return { textContent: '', getAttribute: (name) => attr(tag, name) };
		}
		return null;
	}
}

(globalThis as Record<string, unknown>).DOMParser = class {
	parseFromString(html: string): FakeDocument {
		return new FakeDocument(html);
	}
};
