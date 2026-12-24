/**
 * An in-memory MMKV that decodes values the way the native library does.
 *
 * MMKV saves raw bytes and no type, so any getter "works" on any value:
 * `getString` on a stored `0` returns `''`, and `getBoolean` on a stored `0.1`
 * returns `true`. react-native-mmkv's own jest mock keeps the JS type instead,
 * which hides bugs that only show up on a device.
 *
 * Checked against MMKVCore 2.4.0; see the "device mock" test for its outputs.
 */
export function createDeviceMMKV(data: Map<string, Uint8Array>) {
  const listeners = new Set<(key: string) => void>();
  const notify = (key: string) => listeners.forEach((l) => l(key));

  const readVarint = (bytes: Uint8Array) => {
    let value = 0;
    for (let i = 0; i < Math.min(bytes.length, 5); i++) {
      value += (bytes[i]! & 0x7f) * 2 ** (7 * i);
      if (bytes[i]! < 0x80) return { value, size: i + 1 };
    }
    return undefined;
  };
  const getBytes = (key: string) => {
    const bytes = data.get(key);
    const length = bytes && readVarint(bytes);
    if (!length || length.size + length.value > bytes.length) return undefined;
    return bytes.slice(length.size, length.size + length.value);
  };

  return {
    set: (key: string, value: string | number | boolean) => {
      if (typeof value === 'boolean') {
        data.set(key, Uint8Array.of(value ? 1 : 0));
      } else if (typeof value === 'number') {
        const bytes = new Uint8Array(8);
        new DataView(bytes.buffer).setFloat64(0, value, true);
        data.set(key, bytes);
      } else {
        const text = new TextEncoder().encode(value);
        const length: number[] = [];
        let rest = text.length;
        while (rest >= 0x80) {
          length.push((rest % 0x80) + 0x80);
          rest = Math.floor(rest / 0x80);
        }
        data.set(key, Uint8Array.of(...length, rest, ...text));
      }
      notify(key);
    },
    getString: (key: string) => {
      const bytes = getBytes(key);
      return bytes && new TextDecoder().decode(bytes);
    },
    getBuffer: (key: string) => getBytes(key)?.buffer,
    getNumber: (key: string) => {
      const bytes = data.get(key);
      if (!bytes || bytes.length < 8) return undefined;
      return new DataView(bytes.buffer).getFloat64(0, true);
    },
    getBoolean: (key: string) => {
      const bytes = data.get(key);
      if (!bytes) return undefined;
      // The native read is a varint too; any non-zero first byte means true.
      return bytes[0] !== 0;
    },
    contains: (key: string) => data.has(key),
    remove: (key: string) => {
      const removed = data.delete(key);
      if (removed) notify(key);
      return removed;
    },
    getAllKeys: () => [...data.keys()],
    addOnValueChangedListener: (listener: (key: string) => void) => {
      listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    },
  };
}
