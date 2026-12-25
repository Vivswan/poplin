// A store seen through one folder of another: every key is read and written under the folder's prefix, and listed without it.

import { byteLength, type ForeignKey, type ListOptions, type ListPage, type ObjectInfo, type ObjectKey, type ObjectStore, parseObjectKey } from "./storage";

/** What ends a folder's prefix. */
const FOLDER_END = "/";

/**
 * Refuse a prefix that is no folder of a store. Every key under the folder keeps the key rules only where the prefix less its last `/` is a key itself.
 *
 * @param prefix - `""` for the store as it is, or a folder of it ending in `/`
 * @throws {TypeError} the prefix neither is empty nor is a key followed by `/`
 */
export function checkFolderPrefix(prefix: string): void {
  if (prefix === "") return;

  if (!prefix.endsWith(FOLDER_END) || !parseObjectKey(prefix.slice(0, -FOLDER_END.length)).ok) {
    throw new TypeError(`a folder prefix is empty or a key followed by ${FOLDER_END}, not ${JSON.stringify(prefix)}`);
  }
}

/**
 * Wrap a store so every key sits under one folder of it.
 *
 * The folder takes its share of the bytes a key may have: `keyBytes` is the inner store's less the prefix's, and a key the folder takes past the inner store's is refused.
 *
 * @param prefix - `""` for the store as it is, or a folder of it ending in `/`, as `checkFolderPrefix` takes it
 * @returns a store that reads, writes, removes, and lists under the prefix, each listed key, foreign key, and folder given without it and the cursor as the inner store made it; the budget is the inner store's
 * @throws {TypeError} `checkFolderPrefix` refused the prefix, or it leaves no byte for a key
 */
export function withPrefix(store: ObjectStore, prefix: string): ObjectStore {
  checkFolderPrefix(prefix);
  if (prefix === "") return store;

  const keyBytes = store.keyBytes - byteLength(prefix);
  if (keyBytes < 1) throw new TypeError(`the folder ${JSON.stringify(prefix)} leaves no byte for a key in a store whose longest has ${store.keyBytes}`);

  // Both parts keep the key rules, so only the length can fail: a key the folder takes past the inner store's longest.
  const under = (key: ObjectKey): ObjectKey => {
    const parsed = parseObjectKey(`${prefix}${key}`, store.keyBytes);
    if (!parsed.ok) throw new RangeError(`the key ${JSON.stringify(key)} is ${parsed.refusal} under the folder ${JSON.stringify(prefix)}`);

    return parsed.key;
  };
  const without = (key: string): string => key.slice(prefix.length);
  const infoWithout = (info: ObjectInfo): ObjectInfo => ({ ...info, key: without(info.key) as ObjectKey });
  // A foreign key is foreign with the folder's prefix on or off: the prefix is a key and a slash, so the rule it breaks lies after it.
  const foreignUnder = (key: ForeignKey): ForeignKey => `${prefix}${key}` as ForeignKey;
  const foreignWithout = (key: ForeignKey): ForeignKey => without(key) as ForeignKey;

  return {
    budget: store.budget,
    keyBytes,
    head: async (key) => {
      const head = await store.head(under(key));

      return head.kind === "missing" ? head : { kind: "found", info: infoWithout(head.info) };
    },
    read: async (key, options) => {
      const read = await store.read(under(key), options);

      return read.kind === "missing" ? read : { ...read, info: infoWithout(read.info) };
    },
    write: async (key, body, options) => {
      const info = await store.write(under(key), body, options);

      return { ...info, key };
    },
    delete: async (key) => store.delete(under(key)),
    deleteMany: async (keys, foreign) => store.deleteMany(keys.map(under), foreign.map(foreignUnder)),

    async list(options: ListOptions): Promise<ListPage> {
      const page = await store.list({ ...options, prefix: `${prefix}${options.prefix}` });
      const objects = page.objects.map((object) => ({ ...object, key: without(object.key) as ObjectKey }));
      const foreign = page.foreign.map(foreignWithout);
      const folders = page.folders.map(without);
      if (!page.more) return { objects, foreign, folders, more: false };

      return { objects, foreign, folders, more: true, cursor: page.cursor };
    },
  };
}
