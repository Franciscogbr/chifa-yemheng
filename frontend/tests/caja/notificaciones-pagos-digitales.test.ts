import { expect, test, type Page } from '@playwright/test';

async function guardarSesion(page: Page, tipo: 'CAJERO' | 'ADMINISTRADOR') {
  await page.addInitScript((tipoUsuario) => {
    sessionStorage.setItem('chifa.app.session-started', '1');
    const payload = btoa(JSON.stringify({
      exp: Math.floor(Date.now() / 1000) + 3600,
      tipo: tipoUsuario,
      debeCambiarClave: false,
    }));
    localStorage.setItem('chifa.token', `e30.${payload}.sig`);
    localStorage.setItem('chifa.user', JSON.stringify({
      id: 12,
      logeo: 'caja-test',
      tipo: tipoUsuario,
      empleado: 'Caja',
      cargo: tipoUsuario,
    }));
    localStorage.setItem('chifa.permisos', JSON.stringify(['CAJ_APERTURAR', 'VEN_COBRAR']));
  }, tipo);
}

async function mockCaja(
  page: Page,
  alMarcarLeida?: () => void,
  netoPorMedio?: { medio: string; total: number }[],
) {
  let leida = false;
  await page.route('**/api/v1/caja/**', async (route) => {
    const request = route.request();
    const requestHeaders = request.headers();
    const corsHeaders = {
      'access-control-allow-origin': requestHeaders['origin'] ?? 'http://localhost:5174',
      'access-control-allow-methods':
        requestHeaders['access-control-request-method'] ?? 'GET, PATCH, OPTIONS',
      'access-control-allow-headers':
        requestHeaders['access-control-request-headers'] ?? 'authorization, content-type',
    };
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: corsHeaders });
      return;
    }

    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/notificaciones/pagos-digitales')) {
      await route.fulfill({
        headers: corsHeaders,
        json: leida ? [] : [{
          idNotificacion: 8,
          idVenta: 31,
          idPedido: 72,
          metodoPago: 'Yape',
          monto: 24.5,
          fechaPago: '2026-12-04T20:00:00Z',
        }],
      });
      return;
    }
    if (route.request().method() === 'PATCH' && path.endsWith('/leida')) {
      leida = true;
      alMarcarLeida?.();
      await route.fulfill({ status: 204, headers: corsHeaders });
      return;
    }
    if (path.endsWith('/maestros')) {
      const cajas = netoPorMedio
        ? [{
            id: 1,
            nombre: 'Caja E2E',
            aperturada: 'S',
            montoBase: 0,
            turnoId: 1001,
            montoSistema: 20,
            netoPorMedio,
          }]
        : [];
      await route.fulfill({ headers: corsHeaders, json: { cajas, metodosPago: [], conceptos: [] } });
      return;
    }
    if (path.endsWith('/pendientes')) {
      await route.fulfill({ headers: corsHeaders, json: [] });
      return;
    }
    if (path.includes('/comprobantes-dia/')) {
      await route.fulfill({ headers: corsHeaders, json: { data: [], total: 0, limit: 100 } });
      return;
    }
    await route.fulfill({ headers: corsHeaders, json: [] });
  });
}

test('Caja puede marcar como leída una notificación de pago digital ya registrado', async ({ page }) => {
  let lecturaRegistrada = false;
  await mockCaja(page, () => { lecturaRegistrada = true; });
  await guardarSesion(page, 'CAJERO');
  await page.goto('/admin/caja', { waitUntil: 'domcontentloaded' });

  const botonNotificaciones = page.getByRole('button', { name: /notificaciones/i });
  await expect(botonNotificaciones).toBeVisible();
  await expect(botonNotificaciones).toContainText('1');
  await botonNotificaciones.click();
  await expect(page.getByText('Yape recibido')).toBeVisible();
  await expect(page.getByText('Pedido #72 · Venta #31')).toBeVisible();
  const respuestaLectura = page.waitForResponse((response) =>
    response.request().method() === 'PATCH' && new URL(response.url()).pathname.endsWith('/leida'),
  );
  await page.getByRole('button', { name: 'Marcar como leído' }).click();
  expect((await respuestaLectura).status()).toBe(204);

  await expect(page.getByText('Yape recibido')).toHaveCount(0);
  expect(lecturaRegistrada).toBe(true);
});

test('las notificaciones de pagos digitales no aparecen fuera del usuario de Caja', async ({ page }) => {
  await mockCaja(page);
  await guardarSesion(page, 'ADMINISTRADOR');
  await page.goto('/admin/caja', { waitUntil: 'domcontentloaded' });

  await expect(page.getByRole('button', { name: /notificaciones/i })).toHaveCount(0);
});

test('Caja oculta saldos negativos por medio de pago', async ({ page }) => {
  await mockCaja(page, undefined, [
    { medio: 'Yape', total: -9 },
    { medio: 'Efectivo', total: 0 },
    { medio: 'Plin', total: 12.5 },
  ]);
  await guardarSesion(page, 'CAJERO');
  await page.goto('/admin/caja', { waitUntil: 'domcontentloaded' });

  const saldoCard = page.locator('article.card').filter({ hasText: 'Saldo por medio de pago' });
  await expect(saldoCard).toContainText('S/ 0.00');
  await expect(saldoCard).toContainText('S/ 12.50');
  await expect(saldoCard).not.toContainText('S/ -9.00');
});
