/// <reference lib="webworker" />
import { computeClimate } from './computeClimate.js';
import type { ClimateInput, ClimateOutput } from './types.js';

export interface ClimateRequest {
	id: number;
	input: ClimateInput;
}

export type ClimateResponse = { id: number; output: ClimateOutput } | { id: number; error: string };

const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.onmessage = (event: MessageEvent<ClimateRequest>) => {
	const { id, input } = event.data;
	try {
		const output = computeClimate(input);
		scope.postMessage({ id, output } satisfies ClimateResponse, [
			output.temperature.buffer,
			output.moisture.buffer,
			output.regionTemperature.buffer,
			output.regionMoisture.buffer
		]);
	} catch (error) {
		scope.postMessage({
			id,
			error: error instanceof Error ? error.message : String(error)
		} satisfies ClimateResponse);
	}
};
