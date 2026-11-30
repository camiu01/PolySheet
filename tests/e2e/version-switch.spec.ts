/** @file A character moves to a newer installed version of its game after reviewing the plan. */
import { expect, test, type Page } from '@playwright/test';
import { demo } from '../../src/demo';
import { it } from '../../src/ui/it';

async function navigate(page: Page, name: string | RegExp) {
  const menu = page.getByRole('button', { name: 'Navigazione principale', exact: true });
  if (await menu.isVisible() && await menu.getAttribute('aria-expanded') !== 'true') await menu.click();
  await page.locator('.sidebar').getByRole('button', { name, exact: true }).click();
}

test('the sheet offers the newer version, shows blockers or the plan, and switches without losing values', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: it.importSystem, exact: true }).click();
  await page.getByRole('button', { name: it.demoAction, exact: true }).click();
  await page.getByRole('button', { name: it.newCharacter, exact: true }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox', { name: it.chooseSystem, exact: true }).selectOption({ index: 1 });
  await dialog.getByLabel(it.name, { exact: true }).fill('Aria');
  await dialog.getByRole('button', { name: it.create, exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Aria', exact: true })).toBeVisible();
  await page.getByRole('button', { name: it.characterSetup, exact: true }).click();
  const setup = page.getByRole('dialog', { name: 'Modifica personaggio', exact: true });
  await setup.getByRole('spinbutton', { name: 'Vigore', exact: true }).fill('7');
  await setup.getByRole('button', { name: it.save, exact: true }).click();
  await expect(setup).not.toBeVisible();
  await expect(page.getByText(it.migrationAvailable('Sentieri', '1.1.0'))).toHaveCount(0);

  // A 1.1.0 that renames `vigore` blocks the move; a compatible 1.2.0 is offered next.
  for (const [version, stats] of [['1.1.0', demo.character_stats.map(s => s.id === 'vigore' ? { ...s, id: 'forza' } : s)],
    ['1.2.0', demo.character_stats]] as const) {
    await navigate(page, it.systems);
    await page.getByLabel(it.localFile).setInputFiles({ name: `sentieri-${version}.json`, mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ ...demo, version, character_stats: stats })) });
    await page.getByRole('dialog', { name: it.importPreview }).getByRole('button', { name: it.confirmImport }).click();
    await navigate(page, /^Personaggi/);
    await page.getByRole('button', { name: /Aria/ }).first().click();
    await page.getByRole('button', { name: it.migrationAction(version), exact: true }).click();
    const plan = page.getByRole('dialog', { name: it.migrationTitle });
    if (version === '1.1.0') {
      await expect(plan.getByRole('alert')).toHaveText(it.migrationBlocked);
      await expect(plan).toContainText(it.migrationFieldRemoved('vigore'));
      await expect(plan.getByRole('button', { name: it.migrationConfirm })).toBeDisabled();
      await page.screenshot({ path: `.reference/ui-review/${test.info().project.name}-version-blocked.png` });
      await plan.getByRole('button', { name: it.cancel }).click();
    } else {
      await expect(plan).toContainText(it.migrationReady(0));
      await plan.getByRole('button', { name: it.migrationConfirm }).click();
      await expect(plan).not.toBeVisible();
    }
  }
  await expect(page.getByText('Sentieri · v1.2.0', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Passa alla v/ })).toHaveCount(0);
  await page.getByRole('button', { name: it.characterSetup, exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Modifica personaggio', exact: true })
    .getByRole('spinbutton', { name: 'Vigore', exact: true })).toHaveValue('7');
});
