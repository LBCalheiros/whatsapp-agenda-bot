import { createHmac } from 'crypto';
import { verificarAssinaturaWebhook } from '@/infra/assinaturaWebhook';

describe('assinatura do webhook', () => {
  const segredo = 'segredo-de-teste';
  const payload = '{"object":"whatsapp_business_account"}';
  const secretOriginal = process.env.WHATSAPP_APP_SECRET;

  beforeEach(() => {
    process.env.WHATSAPP_APP_SECRET = segredo;
  });

  afterAll(() => {
    if (secretOriginal === undefined) {
      delete process.env.WHATSAPP_APP_SECRET;
    } else {
      process.env.WHATSAPP_APP_SECRET = secretOriginal;
    }
  });

  it('aceita uma assinatura válida', () => {
    const hash = createHmac('sha256', segredo).update(payload).digest('hex');

    expect(verificarAssinaturaWebhook(payload, `sha256=${hash}`)).toBe(true);
  });

  it('rejeita uma assinatura adulterada', () => {
    const hash = createHmac('sha256', segredo).update(payload).digest('hex');
    const adulterado = `${hash.slice(0, -1)}${hash.endsWith('0') ? '1' : '0'}`;

    expect(verificarAssinaturaWebhook(payload, `sha256=${adulterado}`)).toBe(false);
  });

  it('rejeita quando o payload foi alterado mesmo mantendo a assinatura original', () => {
    const hash = createHmac('sha256', segredo).update(payload).digest('hex');

    expect(verificarAssinaturaWebhook(`${payload} `, `sha256=${hash}`)).toBe(false);
  });

  it('rejeita uma assinatura com prefixo inválido', () => {
    const hash = createHmac('sha256', segredo).update(payload).digest('hex');

    expect(verificarAssinaturaWebhook(payload, `md5=${hash}`)).toBe(false);
  });

  it('rejeita hash não-hexadecimal ou com tamanho diferente de 64 caracteres', () => {
    const hash = createHmac('sha256', segredo).update(payload).digest('hex');

    expect(verificarAssinaturaWebhook(payload, `sha256=${hash.slice(0, -2)}zz`)).toBe(false);
    expect(verificarAssinaturaWebhook(payload, `sha256=${hash.slice(0, 32)}`)).toBe(false);
    expect(verificarAssinaturaWebhook(payload, `sha256=${hash}00`)).toBe(false);
  });

  it('rejeita assinatura ausente', () => {
    expect(verificarAssinaturaWebhook(payload, null)).toBe(false);
  });

  it('rejeita quando WHATSAPP_APP_SECRET não está configurado', () => {
    delete process.env.WHATSAPP_APP_SECRET;
    const hash = createHmac('sha256', segredo).update(payload).digest('hex');

    expect(verificarAssinaturaWebhook(payload, `sha256=${hash}`)).toBe(false);
  });
});
