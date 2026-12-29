import type { Page } from '@playwright/test';

/** Opens the map's layers menu, if it is not open already. */
export async function openLayers(page: Page): Promise<void> {
	const toggle = page.getByTestId('layers-toggle');
	if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
}

/** Opens the preferences menu, if it is not open already. */
export async function openPreferences(page: Page): Promise<void> {
	const toggle = page.getByTestId('preferences-toggle');
	if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
}

/** Opens the World panel's export menu, if it is not open already. */
export async function openExport(page: Page): Promise<void> {
	const toggle = page.getByTestId('export-toggle');
	if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
}

/** Shows a field as the map: a chip, or a season under Temperature. */
export async function chooseMap(page: Page, layer: string): Promise<void> {
	await openLayers(page);
	if (layer === 'summer' || layer === 'winter') {
		await page.getByTestId('map-temperature').click();
		await page.getByTestId(`season-${layer}`).click();
		return;
	}
	await page.getByTestId(`map-${layer}`).click();
}

/** Tints the regions: plain, land, plate or debug. */
export async function chooseTint(page: Page, tint: string): Promise<void> {
	await openLayers(page);
	await page.getByTestId(`tint-${tint}`).click();
}

/** Closes the layers menu, so it covers none of the map a test clicks on. */
export async function closeLayers(page: Page): Promise<void> {
	const toggle = page.getByTestId('layers-toggle');
	if ((await toggle.getAttribute('aria-expanded')) === 'true') await toggle.click();
}

/**
 * The editing view: region borders shown, control points as the handles. The
 * default view shows neither, so tests that click regions or drag points set
 * this up first.
 */
export async function showRegionsAndPoints(page: Page): Promise<void> {
	await openLayers(page);
	if (!(await page.getByTestId('show-regions').isChecked())) {
		await page.getByTestId('show-regions').check();
	}
	await page.getByTestId('handles-regions').click();
	await closeLayers(page);
}
