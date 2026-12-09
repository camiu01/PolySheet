/** @file A sheet style reorders, hides and themes sections for the game, survives a reload, and a character can override it. */
import { expect, test } from '@playwright/test';
import { it } from '../../src/ui/it';

test('game and character sheet styles apply, persist and reset', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: it.importSystem, exact: true }).click();
  await page.getByRole('button', { name: it.demoAction, exact: true }).click();
  await page.getByRole('button', { name: it.newCharacter, exact: true }).first().click();
  const create = page.getByRole('dialog');
  await create.getByRole('combobox', { name: it.chooseSystem, exact: true }).selectOption({ index: 1 });
  await create.getByLabel(it.name, { exact: true }).fill('Aria');
  await create.getByRole('button', { name: it.create, exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Aria', exact: true })).toBeVisible();

  await page.getByRole('button', { name: it.sheetStyle, exact: true }).click();
  const editor = page.getByRole('dialog', { name: it.sheetStyle });
  await editor.getByRole('button', { name: `${it.sheetStyleUp} · Il tuo taccuino` }).click();
  await editor.getByRole('listitem').filter({ hasText: 'In viaggio' }).getByLabel(it.sheetStyleVisible).uncheck();
  await editor.getByRole('button', { name: it.sheetStylePresets.pergamena, exact: true }).click();
  await editor.getByRole('button', { name: it.save, exact: true }).click();
  await expect(editor).not.toBeVisible();

  const check = async () => {
    await expect(page.locator('.sheet-main')).toHaveAttribute('data-sheet-theme', 'pergamena');
    await expect(page.locator('.sheet-navigation-links a').first()).toHaveText('I tuoi tratti');
    await expect(page.locator('.sheet-navigation-links a').nth(1)).toHaveText('Il tuo taccuino');
    await expect(page.getByRole('heading', { name: 'In viaggio' })).toHaveCount(0);
  };
  await check();
  await page.screenshot({ path: `.reference/ui-review/${test.info().project.name}-sheet-style.png`, fullPage: true });
  await page.reload();
  await page.getByRole('button', { name: /Aria/ }).first().click();
  await check();

  // A character override wins, then hands back to the game style.
  await page.getByRole('button', { name: it.sheetStyle, exact: true }).click();
  await editor.getByLabel(it.sheetStyleCharacter).check();
  await editor.getByRole('button', { name: it.sheetStylePresets.notte, exact: true }).click();
  await editor.getByRole('button', { name: it.save, exact: true }).click();
  await expect(page.locator('.sheet-main')).toHaveAttribute('data-sheet-theme', 'notte');
  await page.getByRole('button', { name: it.sheetStyle, exact: true }).click();
  await editor.getByRole('button', { name: it.sheetStyleUseGame, exact: true }).click();
  await check();
});
