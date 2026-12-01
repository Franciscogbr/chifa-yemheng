import { expect, test } from '@playwright/test';

test('cierra las sesiones guardadas al iniciar una pestaña nueva', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('chifa.token', 'staff-token');
    localStorage.setItem('chifa.user', '{"id":1}');
    localStorage.setItem('chifa.permisos', '[]');
    localStorage.setItem('chifa.cliente.token', 'cliente-token');
    localStorage.setItem('chifa.cliente.user', '{"id":2}');
  });

  await page.goto('/');

  await expect.poll(() => page.evaluate(() => [
    localStorage.getItem('chifa.token'),
    localStorage.getItem('chifa.user'),
    localStorage.getItem('chifa.permisos'),
    localStorage.getItem('chifa.cliente.token'),
    localStorage.getItem('chifa.cliente.user'),
    sessionStorage.getItem('chifa.app.session-started'),
  ])).toEqual([null, null, null, null, null, '1']);
});

test('conserva la sesión al recargar la misma pestaña', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    sessionStorage.setItem('chifa.app.session-started', '1');
    localStorage.setItem('chifa.token', 'staff-token');
  });

  await page.reload();

  await expect.poll(() => page.evaluate(() => localStorage.getItem('chifa.token')))
    .toBe('staff-token');
});
