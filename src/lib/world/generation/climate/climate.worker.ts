/// <reference lib="webworker" />
import { climateSteps } from './computeClimate.js';
import { takeRowThreads } from '../../parallel/browserPool.js';
import type { RowThreadsMessage } from '../../parallel/browserPool.js';
import { runRows } from '../../parallel/rows.js';
import type { ClimateInput, ClimateOutput } from './types.js';

export interface ClimateRequest {
	id: number;
	input: ClimateInput;
}

export type ClimateResponse = { id: number; output: ClimateOutput } | { id: number; error: string };

const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.onmessage = async (event: MessageEvent<ClimateRequest | RowThreadsMessage>) => {
	if (takeRowThreads(event.data)) return;
	const { id, input } = event.data;
	try {
		const output = await runRows(climateSteps(input), input.width * input.gridHeight);
		scope.postMessage({ id, output } satisfies ClimateResponse, [
			output.temperature.buffer,
			output.moisture.buffer,
			output.evaporation.buffer,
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
