/**
 * @jest-environment node
 */
import { reportableError, reportableStack } from './reportable-error';

describe('reportableError (DX-087, revisión de seguridad)', () => {
  it('quita todas las líneas del mensaje, también las que empiezan por «at»', () => {
    const stack = reportableStack(new Error('fallo\n    at Juan Pérez (V-12345678)'));
    expect(stack.split('\n')[0]).toBe('Error');
    expect(stack).not.toContain('Juan');
  });

  it('con un stack que no empieza por el mensaje, solo quedan marcos reales (V8 y Firefox/Safari)', () => {
    const error = new Error('x');
    error.stack =
      'Error: otro\n    at Juan Pérez (V-12345678)\n    at render (https://a.b/c.js:1:2)\nrender@https://a.b/c.js:3:4\nJuan Pérez V-12345678';
    expect(reportableStack(error)).toBe('Error\n    at render (https://a.b/c.js:1:2)\nrender@https://a.b/c.js:3:4');
  });

  it('copia sin mensaje, con el digest y la causa tratada igual', () => {
    const original = Object.assign(new TypeError('Juan', { cause: new Error('Pérez\n    at Ana (V-1)') }), {
      digest: '2468abc',
    });
    const copy = reportableError(original);
    expect(copy).toMatchObject({ name: 'TypeError', message: '', digest: '2468abc' });
    expect((copy.cause as Error).message).toBe('');
    expect((copy.cause as Error).stack).not.toContain('Ana');
    expect(reportableError('texto').name).toBe('NonError');
  });
});
