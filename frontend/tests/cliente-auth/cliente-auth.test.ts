import { test, expect } from '@playwright/test';

test('página de login de cliente se carga', async ({ page }) => {
  await page.goto('/cliente/login');
  await expect(page.locator('body')).toBeVisible();
});

test('el logo del login de cliente redirige al inicio', async ({ page }) => {
  await page.goto('/cliente/login');
  await page.getByRole('link', { name: 'Ir al inicio de Yemheng' }).click();
  await expect(page).toHaveURL(/\/$/);
});