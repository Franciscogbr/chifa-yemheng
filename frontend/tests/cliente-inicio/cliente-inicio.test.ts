import { expect, test } from '@playwright/test';

test('cliente con sesión puede abrir Perfil desde la pantalla principal', async ({ page }) => {
  await page.addInitScript(() => {
    sessionStorage.setItem('chifa.app.session-started', '1');
    const payload = btoa(JSON.stringify({
      exp: Math.floor(Date.now() / 1000) + 3600,
      tipo: 'CLIENTE',
    }));
    localStorage.setItem('chifa.cliente.token', `test.${payload}.test`);
    localStorage.setItem('chifa.cliente.user', JSON.stringify({
      id: 42,
      nombre: 'Cliente de prueba',
      email: 'cliente@example.test',
    }));
  });

  await page.goto('/cliente/inicio');

  await expect(page.getByRole('heading', { name: '¿Dónde estás hoy?' })).toBeVisible();
  await page.getByRole('button', { name: 'Opciones de cuenta' }).click();
  await expect(page.getByRole('menuitem', { name: 'Perfil' })).toBeVisible();
  await page.getByRole('menuitem', { name: 'Perfil' }).click();
  await expect(page).toHaveURL(/\/cliente\/perfil$/);
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Mi perfil' })).toBeVisible();
  await expect(page.getByRole('dialog').getByText('Cliente de prueba', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: /Mis reservas|Delivery/ })).toHaveCount(0);
  await page.route('**/cliente/pedidos/compras*', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ data: [], total: 0 }),
    }),
  );
  await page.getByRole('link', { name: /Historial de boletas/ }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Historial de boletas' })).toBeVisible();
  await expect(page.getByText('No hay compras registradas')).toBeVisible();
  await page.getByRole('button', { name: 'Cerrar historial de boletas' }).click();
  await expect(page.getByRole('heading', { name: 'Mi perfil' })).toBeVisible();
  await page.getByRole('button', { name: 'Cerrar perfil' }).click();
  await expect(page).toHaveURL(/\/cliente\/inicio$/);
  await expect(page.getByRole('heading', { name: '¿Dónde estás hoy?' })).toBeVisible();
});
