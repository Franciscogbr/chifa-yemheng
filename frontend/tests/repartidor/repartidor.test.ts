import { test, expect } from '@playwright/test';

test('página de login de repartidor se carga', async ({ page }) => {
  await page.goto('/repartidor/login');
  await expect(page.locator('body')).toBeVisible();
});

test('sesión revocada ofrece volver al login', async ({ page }) => {
  await page.addInitScript(() => {
    sessionStorage.setItem('chifa.app.session-started', '1');
    const payload = btoa(JSON.stringify({ tipo: 'DELIVERY', exp: Math.floor(Date.now() / 1000) + 3600 }));
    localStorage.setItem('chifa.token', `header.${payload}.signature`);
    localStorage.setItem('chifa.user', JSON.stringify({ tipo: 'DELIVERY' }));
  });
  await page.route('**/repartidor/entregas?*', (route) =>
    route.fulfill({
      status: 401,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'SESION_REVOCADA' }),
    }),
  );

  await page.goto('/repartidor/mis-entregas');
  await expect(page.getByText('La sesión ya no es válida. Inicia sesión nuevamente para continuar.')).toBeVisible();
  await page.getByRole('button', { name: 'Iniciar sesión nuevamente' }).click();
  await expect(page).toHaveURL(/\/auth\/login$/);
});