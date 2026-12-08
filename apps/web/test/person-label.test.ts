// El texto de una persona en cualquier lista (D-35, INV-22, D-P1).
import { describe, expect, it } from 'vitest';
import { personLabel } from '../src/components/person-label';

const t = (key: string) => `<${key}>`;

describe('personLabel', () => {
  it('enseña el alias', () => {
    expect(personLabel({ alias: 'aitlasgil', anonymized: false }, t)).toBe('aitlasgil');
    expect(personLabel({ alias: 'pilezqmur BSC' }, t)).toBe('pilezqmur BSC');
  });
  it('sin alias, o con uno vacío, «Sin alias»', () => {
    expect(personLabel({ alias: null, anonymized: false }, t)).toBe('<common.noAlias>');
    expect(personLabel({ alias: '  ' }, t)).toBe('<common.noAlias>');
  });
  it('quien eliminó sus datos es «Participante anónimo», aunque llegara un alias', () => {
    expect(personLabel({ alias: null, anonymized: true }, t)).toBe('<common.anonymous>');
    expect(personLabel({ alias: 'resto', anonymized: true }, t)).toBe('<common.anonymous>');
  });
});
