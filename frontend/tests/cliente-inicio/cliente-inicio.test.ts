import { expect, test } from '@playwright/test';

test('cliente con sesión puede abrir Perfil desde la pantalla principal', async ({ page }) => {
  await page.addInitScript(() => {
    const payload = btoa(JSON.stringify({
      exp: Math.floor(Date.now() / 1000) + 3600,
      tipo: 'CLIENTE',
    }));
    localStorage.setItem('chifa.cliente.token', `test.${payload}.test`);
    localStorage.setItem('chifa.cliente.user', JSON.stringify({
      id: 42,
      nombre: 'Cliente de prueba',
      email: 'cliente@example.test',
      puntos: 0,
    }));
  });

  await page.goto('/cliente/inicio');

  await expect(page.getByRole('heading', { name: '¿Dónde estás hoy?' })).toBeVisible();
  await page.getByRole('button', { name: 'Opciones de cuenta' }).click();
  await expect(page.getByRole('menuitem', { name: 'Perfil' })).toBeVisible();
  await page.getByRole('menuitem', { name: 'Perfil' }).click();
  await expect(page).toHaveURL(/\/cliente\/perfil$/);
  await expect(page.getByRole('heading', { name: /Hola, Cliente de prueba/ })).toBeVisible();
});
