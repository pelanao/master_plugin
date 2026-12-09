import assert from 'node:assert/strict';
import { test } from 'node:test';
import { StructureBlock } from '../src/modules/macromolecule-viewer/block';
import { StructureFileView } from '../src/modules/macromolecule-viewer/file-view';
import { fakeApp, fakePlugin } from './support/fakes';

/** A viewer of `type` that counts its resets, under the pointer if `hovered`. */
function fakeViewer(type: typeof StructureBlock | typeof StructureFileView, hovered = false) {
	const viewer = Object.create(type.prototype) as { resets: number; resetView(): void; containerEl: unknown };
	viewer.resets = 0;
	viewer.resetView = () => viewer.resets++;
	viewer.containerEl = { matches: (selector: string) => selector === ':hover' && hovered };
	return viewer;
}

test('Reset view (Cmd+R) resets the structure tab in front, or else the viewer under the pointer', () => {
	const fake = fakeApp();
	let active: unknown = null;
	Object.assign(fake.app.workspace as object, { trigger() {}, getActiveViewOfType: () => active });
	const p = fakePlugin({ enabled: true, modules: { 'macromolecule-viewer': { enabled: true, settings: {} } } }, fake);
	const mod = p.modules.all.find((m: { id: string }) => m.id === 'macromolecule-viewer');
	const command = mod.defineCommands().find((c: { id: string }) => c.id === 'reset-view');
	assert.deepEqual(command.hotkeys, [{ modifiers: ['Mod'], key: 'R' }]);

	const tab = fakeViewer(StructureFileView);
	const away = fakeViewer(StructureBlock);
	const hovered = fakeViewer(StructureBlock, true);
	assert.equal(command.checkCallback(true), false, 'no viewer: not offered');
	mod.viewers.add(away);
	assert.equal(command.checkCallback(true), false, 'a viewer in a note, not under the pointer');
	mod.viewers.add(hovered);
	command.checkCallback(false);
	assert.deepEqual([hovered.resets, away.resets], [1, 0]);
	mod.viewers.add(tab);
	active = tab;
	command.checkCallback(false);
	assert.deepEqual([tab.resets, hovered.resets], [1, 1]);
});
