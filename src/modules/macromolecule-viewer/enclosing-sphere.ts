export type Point = [x: number, y: number, z: number];
/** An atom drawn as a sphere: its centre and radius. */
export type Ball = [centre: Point, radius: number];

export const minus = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const distance = (a: Point, b: Point) => Math.hypot(...minus(a, b));
const towards = (from: Point, to: Point, length: number): Point => {
	const gap = distance(from, to);
	return gap === 0 ? from : (from.map((value, axis) => value + ((to[axis]! - value) * length) / gap) as Point);
};

/**
 * The centre of a sphere around every ball, by Ritter's algorithm: a
 * sphere across the two balls farthest apart, grown to take in any ball
 * outside it. Usually within 5-20% of the smallest such sphere, for
 * two passes over the balls instead of an exact search.
 */
export function enclosingSphereCentre(balls: Ball[]): Point {
	const farthestFrom = (point: Point) =>
		balls.reduce((most, ball) => (distance(ball[0], point) + ball[1] > distance(most[0], point) + most[1] ? ball : most));
	const [a, aRadius] = farthestFrom(balls[0]![0]);
	const [b, bRadius] = farthestFrom(a);
	// The sphere's ends: the far sides of a and b.
	const aEnd = towards(a, b, -aRadius);
	const bEnd = towards(b, a, -bRadius);
	let centre = towards(aEnd, bEnd, distance(aEnd, bEnd) / 2);
	let radius = Math.max(distance(aEnd, bEnd) / 2, aRadius, bRadius);
	for (const [point, ballRadius] of balls) {
		const gap = distance(point, centre);
		if (gap + ballRadius <= radius) continue;
		if (ballRadius - gap >= radius) {
			// The ball holds the whole sphere so far.
			[centre, radius] = [point, ballRadius];
			continue;
		}
		const grown = (radius + gap + ballRadius) / 2;
		centre = towards(centre, point, grown - radius);
		radius = grown;
	}
	return centre;
}
