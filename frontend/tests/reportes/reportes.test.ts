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

test('movimientos permite descargar el PDF de registro aunque no tengan adjunto', async ({ page }) => {
  const payload = Buffer.from(JSON.stringify({
    exp: Math.floor(Date.now() / 1000) + 3600,
    tipo: 'ADMINISTRADOR',
  })).toString('base64').replace(/=+$/g, '').replace(/\+/g, '-').replace(/\//g, '_');
  await page.route('**/auth/login', async (route) => {
    if (route.request().method() !== 'POST') {
      await route.continue();
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        token: `e30.${payload}.test`,
        usuario: {
          id: 1,
          logeo: 'admin-prueba',
          tipo: 'ADMINISTRADOR',
          empleado: 'Administrador de prueba',
          cargo: 'Administrador',
        },
        roles: ['ADMINISTRADOR'],
        permisos: ['REP_VER'],
        rutaInicial: '/admin',
      }),
    });
  });
  await login(page, 'admin');
  await page.route('**/api/v1/reportes/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    const analisis = {
      ventasCanal: [],
      ventasHorario: [],
      ticketPromedio: [],
      pedidosAnulados: [],
      notasCredito: [],
      ventasPorMesa: [],
      ventasPorEmpleado: [],
      desgloseFiscal: [],
      ventasAnuladas: [],
      estadoSunat: [],
      pagosPorOperacion: [],
      reservasPorEstado: [],
      comparacionPeriodos: null,
      resumenCaja: [],
    };
    const body = path.endsWith('/movimientos-caja')
      ? [{
          id: 501,
          fecha: '2026-12-05T12:30:00.000Z',
          caja: 'Caja principal',
          turno: '3',
          tipoMovimiento: 'Ingreso',
          concepto: 'Reposición',
          metodoPago: 'Efectivo',
          monto: 35,
          afectaEfectivo: true,
          descripcion: 'Fondo de cambio',
          referencia: null,
          banco: null,
          tieneComprobante: false,
          usuario: 'cajero',
          usuarioId: 1,
        }]
      : path.endsWith('/analisis-comercial')
        ? analisis
        : [];
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });

  await page.goto('/admin/reportes');
  await expect(page.getByRole('tab', { name: 'Análisis comercial' })).toHaveCount(0);
  await page.getByRole('tab', { name: 'Caja y pagos' }).click();
  await page.getByRole('tab', { name: 'Movimientos', exact: true }).click();
  await expect(page.getByRole('columnheader', { name: 'Registro' })).toBeVisible();

  const descargaPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Descargar registro' }).click();
  const descarga = await descargaPromise;
  expect(descarga.suggestedFilename()).toBe('movimiento-caja-501.pdf');
});