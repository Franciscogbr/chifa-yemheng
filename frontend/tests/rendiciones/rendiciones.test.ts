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

test('Caja recibe el total de la tarjeta y usa el repartidor asignado', async ({ page }) => {
  let rendicionRegistrada: Record<string, unknown> | null = null;
  let rendido = false;

  await page.route('**/api/v1/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith('/caja/maestros')) {
      await route.fulfill({
        json: {
          cajas: [{ id: 1, nombre: 'Caja principal', aperturada: 'S', montoBase: 0, turnoId: 11, montoSistema: 0, netoPorMedio: [] }],
          metodosPago: [],
          conceptos: [],
        },
      });
      return;
    }
    if (url.pathname.endsWith('/caja/pendientes')) {
      await route.fulfill({ json: [] });
      return;
    }
    if (url.pathname.includes('/caja/comprobantes-dia/')) {
      await route.fulfill({ json: { data: [], total: 0, limit: 100 } });
      return;
    }
    if (url.pathname.endsWith('/rendiciones/repartidores')) {
      await route.fulfill({ json: [{ id: 12, nombre: 'Repartidor de prueba' }] });
      return;
    }
    if (url.pathname.endsWith('/rendiciones/pendientes')) {
      await route.fulfill({
        json: rendido ? [] : [{
          idPedidoDelivery: 41,
          pedidoId: 72,
          cliente: 'Ana Rojas',
          direccion: 'Av. Central 123',
          total: 18.5,
          metodoPago: 'Efectivo',
          fechaEntrega: '2026-12-04T10:00:00Z',
          estadoRendicion: 'P',
          fechaRendicion: null,
          motivoNoRendido: null,
        }],
      });
      return;
    }
    if (url.pathname.endsWith('/rendiciones') && request.method() === 'POST') {
      rendicionRegistrada = request.postDataJSON() as Record<string, unknown>;
      rendido = true;
      await route.fulfill({
        status: 201,
        json: { id: 99, estado: 'Rendido', diferencia: 0, totalEsperado: 18.5 },
      });
      return;
    }
    await route.fulfill({ json: [] });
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
      id: 20,
      logeo: 'caja-test',
      tipo: 'CAJERO',
      empleado: 'Caja',
      cargo: 'CAJERO',
    }));
    localStorage.setItem('chifa.permisos', JSON.stringify([
      'CAJ_APERTURAR',
      'REN_VER',
      'REN_REGISTRAR',
    ]));
  });

  await page.goto('/admin/caja');
  const tarjeta = page.locator('article').filter({ hasText: 'Pedido #72' });
  await expect(tarjeta).toContainText('Repartidor: Repartidor de prueba');
  await expect(tarjeta).toContainText('S/ 18.50');
  await tarjeta.getByRole('button', { name: 'Recibir S/ 18.50' }).click();
  const confirmacion = page.getByRole('dialog', { name: 'Confirmar recepción de efectivo' });
  await expect(confirmacion).toContainText('Repartidor de prueba');
  await expect(confirmacion).toContainText('#72');
  await expect(confirmacion).toContainText('S/ 18.50');
  expect(rendicionRegistrada).toBeNull();
  await confirmacion.getByRole('button', { name: 'Cancelar' }).click();
  await expect(confirmacion).toHaveCount(0);
  expect(rendicionRegistrada).toBeNull();

  await tarjeta.getByRole('button', { name: 'Recibir S/ 18.50' }).click();
  await page.getByRole('dialog', { name: 'Confirmar recepción de efectivo' })
    .getByRole('button', { name: 'Confirmar recepción' })
    .click();
  await expect.poll(() => rendicionRegistrada).toEqual({
    repartidorId: 12,
    pedidoIds: [72],
    montoEntregado: 18.5,
  });
  await expect(tarjeta).toHaveCount(0);
});