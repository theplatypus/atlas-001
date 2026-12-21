import type { Locator, Page } from '@playwright/test';

/** Opens a parameter topic, if it is not open already. */
export async function openTopic(page: Page, topic: string): Promise<void> {
	const chip = page.getByTestId(`topic-${topic}`);
	if ((await chip.getAttribute('aria-expanded')) !== 'true') await chip.click();
}

/**
 * The field of a stage parameter, shown: its topic opened, and its More fold
 * too if the parameter waits behind it.
 */
export async function showParam(
	page: Page,
	topic: string,
	step: string,
	key: string
): Promise<Locator> {
	await openTopic(page, topic);
	const field = page.getByTestId(`param-${step}-${key}`);
	if (!(await field.isVisible())) await page.getByTestId(`more-${topic}`).click();
	return field;
}
