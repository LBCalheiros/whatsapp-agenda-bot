import { compararSegredoSeguro } from '@/infra/seguranca';
import nextConfig from '@/next.config';

describe('infra/seguranca e headers HTTP', () => {
  it('compara segredos em tempo constante e rejeita ausentes, vazios ou divergentes', () => {
    expect(compararSegredoSeguro('segredo-abc', 'segredo-abc')).toBe(true);
    expect(compararSegredoSeguro('segredo-abd', 'segredo-abc')).toBe(false);
    expect(compararSegredoSeguro('curto', 'segredo-muito-maior')).toBe(false);
    expect(compararSegredoSeguro('', 'segredo-abc')).toBe(false);
    expect(compararSegredoSeguro(null, 'segredo-abc')).toBe(false);
    expect(compararSegredoSeguro(undefined, 'segredo-abc')).toBe(false);
    expect(compararSegredoSeguro('segredo-abc', undefined)).toBe(false);
    expect(compararSegredoSeguro('undefined', undefined)).toBe(false);
  });

  it('configura headers básicos de segurança HTTP no next.config.ts', async () => {
    expect(typeof nextConfig.headers).toBe('function');
    const regras = await nextConfig.headers!();
    const globalRule = regras.find((r) => r.source === '/:path*');
    expect(globalRule).toBeDefined();

    const headersMap = Object.fromEntries(globalRule!.headers.map((h) => [h.key, h.value]));
    expect(headersMap['X-Content-Type-Options']).toBe('nosniff');
    expect(headersMap['X-Frame-Options']).toBe('DENY');
    expect(headersMap['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
    expect(headersMap['Permissions-Policy']).toBeDefined();
  });
});
