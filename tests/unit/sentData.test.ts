import { describe, expect, it } from 'vitest';
import type { Feature, FeatureCollection } from '$rendering/geojson.js';
import { SentData } from '$rendering/sentData.js';

const line = (id: string, coordinates: [number, number][], properties = {}): Feature => ({
	type: 'Feature',
	id,
	geometry: { type: 'LineString', coordinates },
	properties
});

const rivers = (...features: Feature[]): FeatureCollection => ({
	type: 'FeatureCollection',
	features
});

/** Made afresh each time, as the map's shapes are. */
const network = () =>
	rivers(
		line(
			'e1',
			[
				[0, 0],
				[1, 2]
			],
			{ order: 1 }
		),
		line(
			'e2',
			[
				[1, 2],
				[3, 4]
			],
			{ order: 2 }
		)
	);

describe('SentData', () => {
	it('takes the same shapes once, though they are made again', () => {
		const sent = new SentData();
		expect(sent.take('rivers', network())).toBe(true);
		expect(sent.take('rivers', network())).toBe(false);
	});

	it('takes a moved point, a changed property, and one feature less', () => {
		const sent = new SentData();
		sent.take('rivers', network());

		const moved = network();
		moved.features[1]!.geometry = {
			type: 'LineString',
			coordinates: [
				[1, 2],
				[3, 4.000001]
			]
		};
		expect(sent.take('rivers', moved)).toBe(true);

		const reordered = network();
		reordered.features[0]!.properties.order = 3;
		expect(sent.take('rivers', reordered)).toBe(true);

		expect(sent.take('rivers', rivers(network().features[0]!))).toBe(true);
		expect(sent.take('rivers', rivers())).toBe(true);
		expect(sent.take('rivers', rivers())).toBe(false);
	});

	it('sees shapes edited in place', () => {
		const sent = new SentData();
		const data = network();
		sent.take('rivers', data);
		data.features[0]!.properties.order = 5;
		expect(sent.take('rivers', data)).toBe(true);
	});

	it('keeps each source apart', () => {
		const sent = new SentData();
		sent.take('rivers', network());
		expect(sent.take('lakes', network())).toBe(true);
		expect(sent.take('rivers', network())).toBe(false);
	});

	it('gives a source its own data again after a preview', () => {
		const sent = new SentData();
		sent.take('rivers', network());
		sent.forget('rivers');
		expect(sent.take('rivers', network())).toBe(true);
	});
});
