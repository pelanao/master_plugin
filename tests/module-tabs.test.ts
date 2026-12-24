import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ModuleTabs } from '../src/ui/module-tabs';
import { fakePlugin, savedWith } from './support/fakes';

function setup(fetchOn: boolean) {
	const p = fakePlugin(savedWith(fetchOn));
	const tabs = new ModuleTabs(p);
	tabs.addAll();
	p.modules.onChange(() => tabs.sync());
	return { p, tab: p.tabs[0], mod: p.modules.all[0] };
}

test('every module gets a page, nested under Master Plugin', () => {
	const { p, tab } = setup(true);
	assert.equal(p.tabs.length, p.modules.all.length);
	assert.equal(tab.id, 'master_plugin:fetch-link-title');
	assert.equal(tab.name, 'Master Plugin › Fetch link title', 'sorts after Master Plugin');
	assert.equal(tab.icon, 'search');
	assert.equal(tab.navEl.title.text, 'Fetch link title', 'short name in the sidebar');
});

test('the sidebar entry follows the module\'s own switch; the page stays', async () => {
	const { p, tab, mod } = setup(false);
	assert.equal(tab.navEl.shown, false);
	await p.modules.setEnabled(mod, true);
	assert.equal(tab.navEl.shown, true);
	await p.modules.setEnabled(mod, false);
	assert.equal(tab.navEl.shown, false);
	assert.equal(p.tabs.length, p.modules.all.length, 'never removed or added again');
});

test('the master switch alone doesn\'t hide entries', async () => {
	const { p, tab } = setup(true);
	await p.modules.setMasterEnabled(false);
	assert.equal(tab.navEl.shown, true);
});

test('Obsidian 1.16 showing every tab again when settings open keeps a switched-off module hidden', async () => {
	const { p, tab, mod } = setup(false);
	// As Obsidian 1.16.2 does, for each tab when settings open and when asked to.
	const refreshTabVisibility = (t: typeof tab) => t.navEl.toggle(t.tabVisibility?.() ?? true);
	p.app.setting = { refreshTabVisibility };
	refreshTabVisibility(tab);
	assert.equal(tab.navEl.shown, false);
	await p.modules.setEnabled(mod, true);
	assert.equal(tab.navEl.shown, true, 'at once, with settings open');
});
