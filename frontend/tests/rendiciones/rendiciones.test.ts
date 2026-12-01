import { test, expect } from '@playwright/test';
import { login } from '../utils/helpers';

test('página de rendiciones se carga', async ({ page }) => {
  await login(page, 'cajero1');
  await page.goto('/admin/rendiciones');
  await expect(page.locator('body')).toContainText(/rendicion|cierre/i);
});

test('Caja recibe automáticamente el aviso de entrega del repartidor', async ({ page }) => {
  test.setTimeout(60_000);
  let avisoVisible = false;

  await page.route('**/api/v1/rendiciones**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/repartidores')) {
      await route.fulfill({ json: [{ id: 12, nombre: 'Repartidor de prueba' }] });
      return;
    }
    if (url.pathname.endsWith('/pendientes')) {
      await route.fulfill({
        json: [{
          idPedidoDelivery: 41,
          pedidoId: 72,
          cliente: 'Ana Rojas',
          direccion: 'Av. Central 123',
          total: 18.5,
          metodoPago: 'Efectivo',
          fechaEntrega: '2026-11-26T10:00:00Z',
          estadoRendicion: 'P',
          avisoEntregado: avisoVisible,
          fechaAviso: avisoVisible ? '2026-11-26T10:05:00Z' : null,
        }],
      });
      return;
    }
    if (url.pathname.endsWith('/rendiciones')) {
      await route.fulfill({ json: { data: [], page: 1, limit: 200, hasMore: false } });
      return;
    }
    await route.continue();
  });

  await page.addInitScript(() => {
    sessionStorage.setItem('chifa.app.session-started', '1');
    const payload = btoa(JSON.stringify({
      exp: Math.floor(Date.now() / 1000) + 3600,
      tipo: 'CAJERO',
      debeCambiarClave: false,
    }));
    localStorage.setItem('chifa.token', `e30.${payload}.sig`);
    localStorage.setItem('chifa.user', JSON.stringify({
      id: 12,
      logeo: 'caja-test',
      tipo: 'CAJERO',
      empleado: 'Caja',
      cargo: 'CAJERO',
    }));
    localStorage.setItem('chifa.permisos', JSON.stringify(['REN_VER', 'REN_REGISTRAR']));
  });
  await page.goto('/admin/rendiciones');
  await page.getByRole('combobox').first().selectOption('12');
  await expect(page.getByText('Sin aviso')).toBeVisible();

  avisoVisible = true;
  await expect(page.getByText('Repartidor avisó a Caja')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Aviso de entrega recibido')).toBeVisible();
});