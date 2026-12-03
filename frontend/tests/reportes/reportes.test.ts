import { test, expect } from '@playwright/test';
import { login } from '../utils/helpers';

test('página de reportes se carga', async ({ page }) => {
  await login(page, 'admin');
  await page.goto('/admin/reportes');
  await expect(page.locator('body')).toContainText(/reporte/i);
});

test('notas de crédito muestra sus datos y no la grilla de actas Z', async ({ page }) => {
  await login(page, 'admin');
  await page.goto('/admin/reportes');
  await page.getByRole('tab', { name: 'Notas de crédito' }).click();

  await expect(page.getByText('Comprobante referenciado')).toBeVisible();
  await expect(page.getByText('Estado SUNAT registrado')).toBeVisible();
  await expect(page.getByText('Acta Z')).toHaveCount(0);
});