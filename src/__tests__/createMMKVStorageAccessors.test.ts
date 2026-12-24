import { createDeviceMMKV } from '../__fixtures__/deviceMMKV';

type Module = typeof import('../essentials/utils/createMMKVStorageAccessors');
type Instance = Module['storageAccessorsInstance'];

/** One installed app: its data outlives every `coldStart()`. */
type Install = { instance: Instance; os: 'ios' | 'web' };

/** A fresh copy of the module over the data that is already stored. */
function coldStart({ instance, os }: Install): Module {
  jest.resetModules();
  jest.doMock('react-native', () => ({ Platform: { OS: os } }));
  jest.doMock('react-native-mmkv', () => ({ createMMKV: () => instance }));
  return require('../essentials/utils/createMMKVStorageAccessors');
}

function createLocalStorage() {
  const items: Record<string, any> = {};
  const hidden = (name: string, value: unknown) =>
    Object.defineProperty(items, name, { value, enumerable: false });
  hidden('getItem', (key: string) => items[key] ?? null);
  hidden('setItem', (key: string, value: string) => (items[key] = value));
  hidden('removeItem', (key: string) => delete items[key]);
  return items;
}

const installs: Record<string, () => Install> = {
  'device': () => ({
    os: 'ios',
    instance: createDeviceMMKV(new Map()) as unknown as Instance,
  }),
  'jest mock': () => ({
    os: 'ios',
    instance: jest
      .requireActual('react-native-mmkv/src/createMMKV/createMockMMKV')
      .createMockMMKV({ id: 'x' }),
  }),
  'web': () => {
    const localStorage = createLocalStorage();
    const document = { createElement: () => null };
    Object.assign(globalThis, { localStorage, window: { document } });
    jest.resetModules();
    const { createMMKV } = jest.requireActual(
      'react-native-mmkv/src/createMMKV/createMMKV.web'
    );
    return { os: 'web', instance: createMMKV({ id: 'x' }) };
  },
};

/** Shares its low byte with the length prefix of a 7 character string. */
const numberThatLooksLikeText = new DataView(
  Uint8Array.of(7, 0x41, 0x42, 0x43, 0x44, 0x45, 0x46, 0x40).buffer
).getFloat64(0, true);

const values: [string, unknown][] = [
  ['true', true],
  ['false', false],
  ['0', 0],
  ['1', 1],
  ['-1', -1],
  ['0.1', 0.1],
  ['99.99', 99.99],
  ['a timestamp', 1735027200123],
  ['a number that looks like text', numberThatLooksLikeText],
  ['an empty string', ''],
  ['a short string', 'abc'],
  ['a 7 character string', '1234567'],
  ['a 7 byte string with a control character', '\u001b[31mab'],
  ['a long string', 'hello '.repeat(60)],
  ['a non-ASCII string', 'héllo 👋'],
  ['a numeric string', '12345'],
  ['the string "0"', '0'],
  ['the string "true"', 'true'],
  ['the string "false"', 'false'],
  ['the string "null"', 'null'],
  ['a string holding JSON', '{"a":1}'],
  ['a string in quotes', '"quoted"'],
  ['an object', { a: 1, b: { c: [false, 0, ''] } }],
  ['an array', [1, 'two', null]],
  ['an empty object', {}],
  ['null', null],
];

afterEach(() => {
  delete (globalThis as any).localStorage;
  delete (globalThis as any).window;
});

describe.each(Object.keys(installs))('storage accessors (%s)', (name) => {
  let install: Install;
  beforeEach(() => {
    install = installs[name]!();
  });

  describe('createStorageAccessors', () => {
    it.each(values)('keeps %s after a cold start', (_, value) => {
      const before = coldStart(install).createStorageAccessors('key');
      before.store(value);
      expect(before.retrieve()).toStrictEqual(value);

      const after = coldStart(install).createStorageAccessors('key');
      expect(after.retrieve()).toStrictEqual(value);
      // The first read must not change how later ones are decoded.
      expect(after.retrieve()).toStrictEqual(value);
    });

    it('reads the right value when the stored type changes', () => {
      const accessors = coldStart(install).createStorageAccessors('key');
      for (const [, value] of [...values, ...[...values].reverse()]) {
        accessors.store(value);
        const cold = coldStart(install).createStorageAccessors('key');
        expect(cold.retrieve()).toStrictEqual(value);
      }
    });

    it('gives listeners the new value', () => {
      const accessors = coldStart(install).createStorageAccessors('key');
      const seen: unknown[] = [];
      install.instance.addOnValueChangedListener(
        (key) => key === 'key' && seen.push(accessors.retrieve())
      );
      for (const [, value] of values) accessors.store(value);
      expect(seen).toStrictEqual(values.map(([, value]) => value));
    });

    it('returns undefined when nothing is stored', () => {
      const accessors = coldStart(install).createStorageAccessors('key');
      expect(accessors.retrieve()).toBeUndefined();
      accessors.store('');
      expect(accessors.remove()).toBe('');
      expect(accessors.retrieve()).toBeUndefined();
      accessors.store('');
      accessors.store(undefined);
      expect(accessors.retrieve()).toBeUndefined();
      expect(install.instance.getAllKeys()).toEqual([]);
    });
  });

  describe('createStorageAccessorsDynamic', () => {
    it('keeps every value after a cold start', () => {
      const before = coldStart(install).createStorageAccessorsDynamic('base');
      values.forEach(([, value], i) => before.store(String(i), value));

      const after = coldStart(install).createStorageAccessorsDynamic('base');
      values.forEach(([, value], i) =>
        expect(after.retrieve(String(i))).toStrictEqual(value)
      );
      expect(after.retrieveAll()).toStrictEqual(values.map(([, v]) => v));
    });

    it('tracks ids that are part of another id', () => {
      const accessors =
        coldStart(install).createStorageAccessorsDynamic<string>('base');
      accessors.store('10', 'ten');
      accessors.store('1', 'one');
      expect(accessors.retrieveAll()).toEqual(['ten', 'one']);
    });

    it('removes only the id it is given', () => {
      const accessors =
        coldStart(install).createStorageAccessorsDynamic<string>('base');
      accessors.store('10', 'ten');
      accessors.store('1', 'one');
      accessors.store('100', 'hundred');
      expect(accessors.remove('1')).toBe('one');
      expect(accessors.retrieveAll()).toEqual(['ten', 'hundred']);
      accessors.store('10', undefined as unknown as string);
      expect(accessors.retrieveAll()).toEqual(['hundred']);

      const after =
        coldStart(install).createStorageAccessorsDynamic<string>('base');
      expect(after.retrieveAll()).toEqual(['hundred']);
    });

    it('removes everything', () => {
      const accessors = coldStart(install).createStorageAccessorsDynamic('b');
      accessors.store('1', '');
      accessors.store('10', 2);
      accessors.removeAll();
      expect(accessors.retrieveAll()).toEqual([]);
      expect(accessors.retrieve('1')).toBeUndefined();
      expect(accessors.retrieve('10')).toBeUndefined();
    });

    it('keeps ids that contain the delimiter', () => {
      const accessors = coldStart(install).createStorageAccessorsDynamic('b');
      accessors.store('x||y', 1);
      accessors.store('x', 2);
      accessors.store('y', 3);
      expect(accessors.retrieveAll()).toEqual([1, 2, 3]);
      accessors.remove('x');
      expect(accessors.retrieveAll()).toEqual([1, 3]);
    });
  });
});

// What 1.15.2 and earlier wrote: the bare value, and nothing about its type.
describe('data saved by earlier versions', () => {
  const written: [string, string | number | boolean, unknown][] = [
    ['true', true, true],
    ['false', false, false],
    ['0', 0, 0],
    ['5', 5, 5],
    ['0.1', 0.1, 0.1],
    ['a short string', 'abc', 'abc'],
    ['a 7 character string', '1234567', '1234567'],
    ['a numeric string', '12345', '12345'],
    ['a long string', 'hello world', 'hello world'],
    ['an object', '{"a":1}', { a: 1 }],
    ['an array', '[1,2]', [1, 2]],
    ['null', 'null', null],
    ['a Date', JSON.stringify(new Date(0)), '1970-01-01T00:00:00.000Z'],
  ];

  it.each(written)('reads %s', (_, raw, expected) => {
    const install = installs.device!();
    install.instance.set('key', raw);
    install.instance.set('base-1', raw);
    install.instance.set('#base#', '||base-1');
    const module = coldStart(install);
    expect(module.createStorageAccessors('key').retrieve()).toStrictEqual(
      expected
    );
    const dynamic = module.createStorageAccessorsDynamic('base');
    expect(dynamic.retrieve('1')).toStrictEqual(expected);
    expect(dynamic.retrieveAll()).toStrictEqual([expected]);
  });

  it('tells numbers from strings that share a length prefix', () => {
    const install = installs.device!();
    const { retrieve } = coldStart(install).createStorageAccessors('key');
    for (let low = 1; low <= 9; low++) {
      const bytes = Uint8Array.of(low, 0x41, 2, 0xff, 0x44, 0x9c, 0x46, 0x40);
      const number = new DataView(bytes.buffer).getFloat64(0, true);
      install.instance.set('key', number);
      expect(retrieve()).toBe(number);
    }
  });

  it('keeps the key index readable by earlier versions', () => {
    const install = installs.device!();
    const accessors = coldStart(install).createStorageAccessorsDynamic('base');
    accessors.store('10', 'ten');
    accessors.store('1', 'one');
    accessors.store('2', 'two');
    accessors.remove('1');
    expect(install.instance.getString('#base#')).toBe('||base-10||base-2');
  });

  it('drops the debris left by the old substring removal', () => {
    const install = installs.device!();
    // '||base-10||base-1' after removing "1" with String.replace
    install.instance.set('#base#', '0||base-1');
    install.instance.set('base-10', 'ten');
    const accessors = coldStart(install).createStorageAccessorsDynamic('base');
    expect(accessors.retrieveAll()).toEqual([]);
    accessors.store('10', 'ten');
    expect(accessors.retrieveAll()).toEqual(['ten']);
  });
});

// [stored value, getString, getBoolean, getNumber] printed by MMKVCore 2.4.0.
describe('device mock', () => {
  it.each([
    [true, undefined, true, undefined],
    [false, '', false, undefined],
    ['', '', false, undefined],
    ['abc', 'abc', true, undefined],
    [0, '', false, 0],
    [12345, '', false, 12345],
    [0.1, undefined, true, 0.1],
    [numberThatLooksLikeText, 'ABCDEF@', true, numberThatLooksLikeText],
  ])('decodes %p like the native library', (value, string, boolean, number) => {
    const device = createDeviceMMKV(new Map());
    device.set('key', value);
    expect(device.getString('key')).toBe(string);
    expect(device.getBoolean('key')).toBe(boolean);
    expect(device.getNumber('key')).toBe(number);
  });
});
