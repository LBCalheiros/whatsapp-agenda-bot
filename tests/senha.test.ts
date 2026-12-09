import {
  gerarHashSenha,
  gerarHashSenhaAsync,
  verificarSenha,
  verificarSenhaAsync,
} from '@/infra/senha';

describe('senha', () => {
  it('reconhece a senha certa', () => {
    const hash = gerarHashSenha('minhaSenha123');
    expect(verificarSenha('minhaSenha123', hash)).toBe(true);
  });

  it('valida corretamente via funções assíncronas (compatíveis com hashes síncronos)', async () => {
    const hashAsync = await gerarHashSenhaAsync('minhaSenhaAsync123');
    expect(await verificarSenhaAsync('minhaSenhaAsync123', hashAsync)).toBe(true);
    expect(await verificarSenhaAsync('outraSenha', hashAsync)).toBe(false);

    const hashSync = gerarHashSenha('compatibilidade123');
    expect(await verificarSenhaAsync('compatibilidade123', hashSync)).toBe(true);
  });

  it('rejeita senha errada', () => {
    const hash = gerarHashSenha('minhaSenha123');
    expect(verificarSenha('outraSenha', hash)).toBe(false);
  });

  it('gera hashes diferentes pra mesma senha (salt aleatório)', () => {
    const hash1 = gerarHashSenha('minhaSenha123');
    const hash2 = gerarHashSenha('minhaSenha123');
    expect(hash1).not.toBe(hash2);
  });

  it('rejeita hash malformado ou com tamanho inválido sem quebrar', () => {
    expect(verificarSenha('qualquer', 'hashsemseparador')).toBe(false);
    expect(verificarSenha('qualquer', ':abcdef')).toBe(false);
    expect(verificarSenha('qualquer', 'salt:')).toBe(false);
    expect(verificarSenha('qualquer', 'saltvalido:deadbeef')).toBe(false);
  });
});
