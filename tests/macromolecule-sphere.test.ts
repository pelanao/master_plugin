import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Ball, distance, enclosingSphereCentre, Point } from '../src/modules/macromolecule-viewer/enclosing-sphere';

/** How far from `centre` the farthest ball reaches: the radius a sphere there needs. */
const reach = (balls: Ball[], centre: Point) => Math.max(...balls.map(([point, radius]) => distance(point, centre) + radius));

test('a lopsided structure: centred between its ends, not on its average', () => {
	// A dense cluster at the origin and a long strand up to y = 40.
	const cluster: Ball[] = Array.from({ length: 50 }, (_, i) => [[Math.cos(i), Math.sin(i), (i % 5) - 2], 1.5]);
	const strand: Ball[] = Array.from({ length: 8 }, (_, i) => [[0, 5 * (i + 1), 0], 1.5]);
	const balls = [...cluster, ...strand];
	const centre = enclosingSphereCentre(balls);
	const average = [0, 1, 2].map((axis) => balls.reduce((sum, [point]) => sum + point[axis]!, 0) / balls.length) as Point;
	// The smallest sphere reaches from just below the cluster (y ≈ -2.5) to the strand's end (41.5): radius ≈ 22.
	assert.ok(reach(balls, centre) <= 22 * 1.05, `radius ${reach(balls, centre)}`);
	assert.ok(reach(balls, centre) < reach(balls, average));
});

test('random clouds in a cube: the centre needs no larger sphere than the cube\'s own', () => {
	let seed = 1;
	const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 40 - 20;
	for (let run = 0; run < 20; run++) {
		const balls: Ball[] = Array.from({ length: 200 }, () => [[random(), random(), random()], 1 + Math.abs(random()) / 20]);
		// The cube (side 40) fits in a sphere of radius 20·√3 ≈ 34.6, plus the largest ball (2).
		const radius = reach(balls, enclosingSphereCentre(balls));
		assert.ok(radius <= 34.65 + 2, `radius ${radius}`);
	}
});

test('one ball, and a big ball holding the rest', () => {
	assert.deepEqual(enclosingSphereCentre([[[1, 2, 3], 2]]), [1, 2, 3]);
	const centre = enclosingSphereCentre([[[0, 0, 0], 1], [[1, 0, 0], 1], [[0.5, 0, 0], 10]]);
	assert.ok(reach([[[0, 0, 0], 1], [[1, 0, 0], 1], [[0.5, 0, 0], 10]], centre) <= 10.0001);
});
