import { expect, test, type Page } from '@playwright/test';

const workers = (page: Page, name: RegExp) => page.workers().filter((w) => name.test(w.url()));
const GENERATION = /\/(skeleton|height|flow|climate|rows)\.worker/;

/** Every name and percentage the progress has shown, in order. */
async function recordProgress(page: Page): Promise<void> {
	await page.addInitScript(() => {
		const seen: [string, number][] = [];
		(window as unknown as { __seen: typeof seen }).__seen = seen;
		new MutationObserver(() => {
			const bar = document.querySelector(
				'[data-testid="generation-progress"] [role="progressbar"]'
			);
			const stage = document.querySelector('[data-testid="generation-stage"]')?.textContent;
			if (bar && stage && seen.at(-1)?.[0] !== stage)
				seen.push([stage, Number(bar.getAttribute('aria-valuenow'))]);
		}).observe(document, { subtree: true, childList: true, characterData: true });
	});
}
const progressSeen = (page: Page) =>
	page.evaluate(() => (window as unknown as { __seen: [string, number][] }).__seen);

const made = (page: Page) =>
	expect(page.getByTestId('stage-biomeMap')).toHaveAttribute('data-state', 'valid');

test('generation shows its progress, and keeps its workers on a desktop', async ({ page }) => {
	await recordProgress(page);
	await page.goto('/');
	await page.getByTestId('welcome-generate').click();
	await made(page);
	await expect(page.getByTestId('generation-progress')).toHaveCount(0);
	const seen = await progressSeen(page);
	expect(seen.map(([stage]) => stage)).toContain('Elevation');
	const shares = seen.map(([, share]) => share);
	expect(shares).toEqual([...shares].sort((a, b) => a - b));
	expect(workers(page, GENERATION).length).toBeGreaterThanOrEqual(4);
});

test.describe('on a phone', () => {
	test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

	test('the generation workers stop once the world is made, and edits still regenerate', async ({
		page
	}) => {
		await page.goto('/');
		await page.getByTestId('welcome-generate').click();
		await made(page);
		await expect.poll(() => workers(page, GENERATION).length).toBe(0);
		expect(workers(page, /\/tile\.worker/)).toHaveLength(1);

		await page.getByTestId('toggle-left-panel').click();
		await page.getByTestId('stage-skeleton').click();
		await page.getByTestId('run-skeleton').click();
		await expect(page.getByTestId('status')).toContainText('Relief skeleton');
		await page.getByTestId('run-all').click();
		await made(page);
		await expect(page.getByTestId('status')).toContainText('Computed');
		await expect.poll(() => workers(page, GENERATION).length).toBe(0);
	});
});
