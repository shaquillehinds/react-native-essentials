import { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform } from 'react-native';
import {
  useMMKVBoolean,
  useMMKVBuffer,
  useMMKVNumber,
  useMMKVObject,
  useMMKVString,
  createMMKV,
} from 'react-native-mmkv';

export const storageAccessorsInstanceID = 'rne-csa';
export const storageAccessorsInstance = createMMKV({
  id: storageAccessorsInstanceID,
});
type SetAction<T> = T | undefined | ((curr: T | undefined) => T | undefined);

/**
 * MMKV saves raw bytes without their type, and on web everything is text. The
 * bytes nearly always show what was stored, so `readValue` works it out from
 * them, which also covers data saved before type records existed.
 *
 * A few values look exactly like another one: `''` and `false`, or the string
 * '{"a":1}' and the object. `writeValue` records the type of those, and only
 * those, under a second key.
 */
type RecordedType = 'string' | 'number';
const typeKey = (key: string) => `#type#${key}`;

/** Text a user could have typed, as opposed to the bytes of a number. */
const isPlainText = (text: string) =>
  // eslint-disable-next-line no-control-regex
  !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ufffd]/.test(text);

/** What stored text stands for when no type was recorded. */
const parseText = (text: string): unknown => {
  try {
    const parsed = JSON.parse(text);
    // Native numbers and booleans are never saved as text, so on a device
    // "12345" can only have been a string.
    const isPrimitive =
      typeof parsed === 'number' || typeof parsed === 'boolean';
    return isPrimitive && Platform.OS !== 'web' ? text : parsed;
  } catch {
    return text;
  }
};

/** The type to record, or undefined if the stored bytes are clear enough. */
const typeToRecord = (item: unknown): RecordedType | undefined => {
  if (typeof item === 'string') {
    const isClear = item !== '' && parseText(item) === item;
    return isClear && isPlainText(item) ? undefined : 'string';
  }
  if (typeof item === 'number') {
    // A number is 8 bytes. If the first is 7, it reads as a 7 byte string.
    const bytes = new Uint8Array(8);
    new DataView(bytes.buffer).setFloat64(0, item, true);
    return bytes[0] === 7 ? 'number' : undefined;
  }
  return undefined;
};

const writeValue = (key: string, item: unknown) => {
  // The type goes first, so listeners on `key` can already read the new value.
  const type = typeToRecord(item);
  if (type) storageAccessorsInstance.set(typeKey(key), type);
  else storageAccessorsInstance.remove(typeKey(key));

  switch (typeof item) {
    case 'number':
    case 'boolean':
    case 'string':
      return storageAccessorsInstance.set(key, item);
    default:
      return storageAccessorsInstance.set(key, JSON.stringify(item));
  }
};

const readValue = (key: string): unknown => {
  try {
    if (!storageAccessorsInstance.contains(key)) return undefined;
    const type = storageAccessorsInstance.getString(typeKey(key));
    const text = storageAccessorsInstance.getString(key);
    if (Platform.OS === 'web')
      return type === 'string' || !text ? text : parseText(text);

    const number = storageAccessorsInstance.getNumber(key);
    if (text === undefined)
      return number ?? storageAccessorsInstance.getBoolean(key);
    if (number !== undefined && text.length <= 7) {
      // `text` may really be the bytes of a number. A string is saved after its
      // length, so 8 bytes that hold less than 7 bytes of text are a number.
      const size = storageAccessorsInstance.getBuffer(key)?.byteLength ?? 0;
      if (size < 7) return number;
      if (size === 7 && type !== 'string')
        if (type === 'number' || !isPlainText(text)) return number;
    }
    if (type === 'string') return text;
    // Without a record, false is the likelier of the two.
    if (text === '') return storageAccessorsInstance.getBoolean(key) ?? text;
    return parseText(text);
  } catch (error) {
    console.error($lf(104), error);
    return undefined;
  }
};

const removeValue = (key: string) => {
  storageAccessorsInstance.remove(typeKey(key));
  return storageAccessorsInstance.remove(key);
};

export const createStorageAccessors = <T>(key: string) => {
  const store = (item: T) =>
    item === undefined ? removeValue(key) : writeValue(key, item);
  const retrieve = () => readValue(key) as T | undefined;
  const remove = () => {
    const item = retrieve();
    removeValue(key);
    return item;
  };
  const useString = () => useMMKVString(key, storageAccessorsInstance);
  const useNumber = () => useMMKVNumber(key, storageAccessorsInstance);
  const useBoolean = () => useMMKVBoolean(key, storageAccessorsInstance);
  const useObject = () => useMMKVObject<T>(key, storageAccessorsInstance);
  const useBuffer = () => useMMKVBuffer(key, storageAccessorsInstance);
  const use = () => {
    const [bump, setBump] = useState(0);
    //prettier-ignore
    const value = useMemo(() =>retrieve(), [storageAccessorsInstance, key, bump]);
    const set = useCallback(
      (v: T | SetAction<T>) => {
        if (typeof v === 'function')
          store((v as (curr: T | undefined) => T | undefined)(retrieve()) as T);
        else store(v as T);
      },
      [key, storageAccessorsInstance]
    );
    useEffect(() => {
      const listener = storageAccessorsInstance.addOnValueChangedListener(
        (changedKey) => changedKey === key && setBump((b) => b + 1)
      );
      return () => listener.remove();
    }, [key, storageAccessorsInstance]);
    return [value, set] as const;
  };
  return {
    store,
    retrieve,
    remove,
    use,
    useString,
    useNumber,
    useBoolean,
    useObject,
    useBuffer,
  };
};

export const createStorageAccessorsDynamic = <T>(baseKey: string) => {
  const storedKeysKey = `#${baseKey}#`;
  const KEY = baseKey + '-';
  // The index is one string: '||base-1||base-2'
  const delimiter = '||' + KEY;
  const retrieveSuffixes = () =>
    (storageAccessorsInstance.getString(storedKeysKey) ?? '')
      .split(delimiter)
      .slice(1);
  const storeSuffixes = (suffixes: string[]) =>
    storageAccessorsInstance.set(
      storedKeysKey,
      suffixes.map((suffix) => delimiter + suffix).join('')
    );
  const addSuffix = (keySuffix: string) => {
    const suffixes = retrieveSuffixes();
    if (!suffixes.includes(keySuffix)) storeSuffixes([...suffixes, keySuffix]);
  };
  const removeSuffix = (keySuffix: string) =>
    storeSuffixes(retrieveSuffixes().filter((suffix) => suffix !== keySuffix));

  const store = (keySuffix: string, item: T) => {
    const key = KEY + keySuffix;
    if (item === undefined) {
      removeSuffix(keySuffix);
      return removeValue(key);
    }
    addSuffix(keySuffix);
    return writeValue(key, item);
  };
  const retrieve = (keySuffix: string) =>
    readValue(KEY + keySuffix) as T | undefined;
  const retrieveAll = () => {
    const items: T[] = [];
    for (const keySuffix of retrieveSuffixes()) {
      const item = retrieve(keySuffix);
      if (item !== undefined) items.push(item);
    }
    return items;
  };
  const remove = (keySuffix: string) => {
    const item = retrieve(keySuffix);
    removeSuffix(keySuffix);
    removeValue(KEY + keySuffix);
    return item;
  };
  const removeAll = () => {
    for (const keySuffix of retrieveSuffixes()) removeValue(KEY + keySuffix);
  };
  const useString = (keySuffix: string) =>
    useMMKVString(KEY + keySuffix, storageAccessorsInstance);
  const useNumber = (keySuffix: string) =>
    useMMKVNumber(KEY + keySuffix, storageAccessorsInstance);
  const useBoolean = (keySuffix: string) =>
    useMMKVBoolean(KEY + keySuffix, storageAccessorsInstance);
  const useObject = (keySuffix: string) =>
    useMMKVObject<T>(KEY + keySuffix, storageAccessorsInstance);
  const useBuffer = (keySuffix: string) =>
    useMMKVBuffer(KEY + keySuffix, storageAccessorsInstance);
  const use = (keySuffix: string) => {
    const key = KEY + keySuffix;
    const [bump, setBump] = useState(0);
    //prettier-ignore
    const value = useMemo(() =>retrieve(keySuffix), [storageAccessorsInstance, keySuffix, bump]);
    const set = useCallback(
      (v: T | SetAction<T>) => {
        //prettier-ignore
        if (typeof v === 'function')store(keySuffix, (v as (curr: T | undefined) => T | undefined)(retrieve(keySuffix)) as T);
        else store(keySuffix, v as T);
      },
      [keySuffix, storageAccessorsInstance]
    );
    useEffect(() => {
      const listener = storageAccessorsInstance.addOnValueChangedListener(
        (changedKey) => changedKey === key && setBump((b) => b + 1)
      );
      return () => listener.remove();
    }, [key, storageAccessorsInstance]);
    return [value, set] as const;
  };
  return {
    store,
    retrieve,
    retrieveAll,
    use,
    remove,
    removeAll,
    useString,
    useNumber,
    useBoolean,
    useObject,
    useBuffer,
  };
};

function $lf(n: number) {
  return '$lf|essentials/utils/createMMKVStorageAccessors.ts:' + n + ' >';
  // Automatically injected by Log Location Injector vscode extension
}
