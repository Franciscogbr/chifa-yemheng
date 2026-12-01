import { test, expect } from '@playwright/test';

async function prepararSesionCliente(page: import('@playwright/test').Page): Promise<void> {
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
    sessionStorage.setItem('chifa.cliente.modo', 'casa');
  });
}

test('página de reservas de cliente se carga', async ({ page }) => {
  await page.goto('/cliente/reservas');
  await expect(page.locator('body')).toBeVisible();
  await expect(page.getByText('Nueva reserva')).toHaveCount(0);
});

test('permite solicitar una reserva cuando no hay reservas activas', async ({ page }) => {
  await prepararSesionCliente(page);
  await page.route('**/cliente/reservas**', (route) => {
    if (route.request().resourceType() !== 'fetch') return route.continue();
    const path = new URL(route.request().url()).pathname.replace(/\/$/, '');
    if (path.endsWith('/capacidad-maxima')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ capacidadMaxima: 8 }),
      });
    }
    if (path.endsWith('/disponibilidad')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ disponible: true }),
      });
    }
    if (path.endsWith('/cliente/reservas')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
    }
    return route.continue();
  });

  await page.goto('/cliente/reservas');

  await expect(page.getByRole('heading', { name: 'Tu próxima visita empieza aquí' })).toBeVisible();
  await page.getByRole('button', { name: 'Solicitar una reserva' }).click();
  await expect(page.getByRole('dialog', { name: 'Solicitar una reserva' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Solicitar reserva' })).toBeEnabled();
});

test('no permite solicitar otra reserva mientras exista una activa', async ({ page }) => {
  await prepararSesionCliente(page);
  await page.route('**/cliente/reservas**', (route) => {
    if (route.request().resourceType() !== 'fetch') return route.continue();
    const path = new URL(route.request().url()).pathname.replace(/\/$/, '');
    if (path.endsWith('/cliente/reservas')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([{
          id_reserva: 78,
          id_cliente: 42,
          id_mesa: null,
          f_reserva: '2026-12-01T20:00:00',
          n_personas: 3,
          adelanto: 0,
          situacion: 'P',
          observacion: null,
          pedido_id: null,
          pedido_cerrado: false,
          cliente_nombre: 'Cliente de prueba',
        }]),
      });
    }
    return route.continue();
  });

  await page.goto('/cliente/reservas');

  await expect(page.getByText('Ya tienes una reserva activa.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Solicitar una reserva' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Cancelar reserva' })).toBeVisible();
});
