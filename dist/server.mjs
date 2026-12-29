// manifest.json
var manifest_default = {
  display_name: "Acsus-Kissaten",
  loading_order: 1,
  requires: [],
  optional: [],
  js: "dist/index.js",
  css: "dist/index.css",
  author: "AcSus",
  version: "0.0.14",
  auto_update: false
};

// src/shared/companion-protocol.ts
var KS_PLUGIN_ID = "acsus-kissaten";
var KS_PLUGIN_PATH = `/api/plugins/${KS_PLUGIN_ID}`;
var KS_HEALTH_PATH = `${KS_PLUGIN_PATH}/health`;
var KS_CHAT_SEARCH_PATH = `${KS_PLUGIN_PATH}/chats/search`;
var KS_RECENT_CHATS_PATH = `${KS_PLUGIN_PATH}/chats/recent`;
var KS_CAPABILITY_RECENT_CHATS = "recent-chats-v1";
var KS_CHARACTERS_ALL_PATH = `${KS_PLUGIN_PATH}/characters/all`;
var KS_SETTINGS_GET_PATH = `${KS_PLUGIN_PATH}/settings/get`;
var KS_CAPABILITY_SETTINGS_GET = "settings-get-snapshot-v1";
var KS_SERVER_HEADER = "X-Kissaten-Server";
var KS_PROTOCOL_VERSION = 1;
var KS_CAPABILITY_CHAT_HISTORY_LIST = "chat-history-list-v1";
var KS_CAPABILITY_CHAT_HISTORY_SEARCH = "chat-history-search-v1";
var KS_CAPABILITY_CHARACTER_LIST = "character-list-shallow-v1";
function isPlainBody(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === null || Object.getPrototypeOf(proto) === null;
}
function isRecentBody(body) {
  if (!isPlainBody(body) || Object.keys(body).some((key) => !["max", "pinned", "metadata"].includes(key))) return false;
  const { max, pinned } = body;
  if (max != null && typeof max !== "number" && typeof max !== "string") return false;
  return !Array.isArray(pinned) || pinned.every((p) => typeof p === "object" && p !== null && !Array.isArray(p));
}

// src/server/character-list-index.ts
import { readFile, readdir, realpath as realpath2, stat } from "node:fs/promises";
import path2 from "node:path";
import { crc32 } from "node:zlib";

// src/server/io-limiter.ts
var MAX_SCAN_CONCURRENCY = 8;
function createIoLimiter(maxConcurrency = MAX_SCAN_CONCURRENCY) {
  const queue = [];
  let active = 0;
  return async function withDiskSlot(operation) {
    if (active < maxConcurrency) active++;
    else await new Promise((resolve) => queue.push(resolve));
    try {
      return await operation();
    } finally {
      const next = queue.shift();
      if (next) next();
      else active--;
    }
  };
}
var sharedDiskLimiter = createIoLimiter(MAX_SCAN_CONCURRENCY);
async function mapBounded(items, next, isPriorityError, concurrency = MAX_SCAN_CONCURRENCY) {
  const results = new Array(items.length);
  let cursor = 0;
  let failure;
  async function scanWorker() {
    while (!failure && cursor < items.length) {
      const index = cursor++;
      try {
        results[index] = await next(items[index]);
      } catch (error) {
        if (!failure || isPriorityError(error)) failure = { error };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(items.length, concurrency) }, scanWorker));
  if (failure) throw failure.error;
  return results.filter((row) => row !== void 0);
}

// src/server/path-jail.ts
import { realpath } from "node:fs/promises";
import path from "node:path";
var BadChatPath = class extends Error {
  name = "BadChatPath";
};
function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}
function isMissing(error) {
  return typeof error === "object" && error !== null && error.code === "ENOENT";
}
function sameSignature(a, b) {
  return a.size === b.size && a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs && a.ino === b.ino;
}
function isInsideChatRoot(root, target, paths = path) {
  const relative = paths.relative(root, target);
  if (!relative || relative === ".." || relative.startsWith(`..${paths.sep}`) || paths.isAbsolute(relative)) return false;
  if (paths.sep !== "\\") return true;
  const directory = root.slice(paths.parse(root).root.length);
  const entry = target.slice(paths.parse(target).root.length);
  return !directory || entry.startsWith(directory.endsWith(paths.sep) ? directory : directory + paths.sep);
}
async function checkedPath(root, target) {
  if (!isInsideChatRoot(root, target)) throw new BadChatPath();
  const resolved = await realpath(target);
  if (!isInsideChatRoot(root, resolved)) throw new BadChatPath();
  return resolved;
}
function assertSafeRequestField(value) {
  if (value == null || typeof value === "number") return;
  if (typeof value !== "string" || /[/\\\0]|\.\.|^[A-Za-z]:/.test(value) || path.sep === "\\" && value.includes(":")) {
    throw new BadChatPath();
  }
}
function assertSafeDirectoryEntry(entry) {
  if (!entry || entry === "." || entry === ".." || /[/\\\0]/.test(entry) || path.sep === "\\" && entry.includes(":")) {
    throw new BadChatPath();
  }
}

// src/server/character-list-index.ts
var MAX_CACHED_CHARACTERS = 5e3;
var PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
var UnsupportedCharactersQuery = class extends Error {
};
function hasCharacterDirectories(value) {
  if (typeof value !== "object" || value === null) return false;
  const dirs = value;
  return isNonEmptyString(dirs.characters) && isNonEmptyString(dirs.chats);
}
function hasCompanionDirectories(value) {
  if (!hasCharacterDirectories(value)) return false;
  const dirs = value;
  return isNonEmptyString(dirs.groups) && isNonEmptyString(dirs.groupChats);
}
function humanizedDateTime(timestamp = Date.now()) {
  const date = new Date(timestamp);
  const year = String(date.getFullYear()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hour = String(date.getHours()).padStart(2, "0");
  const minute = String(date.getMinutes()).padStart(2, "0");
  const second = String(date.getSeconds()).padStart(2, "0");
  const millisecond = String(date.getMilliseconds()).padStart(3, "0");
  return `${year}-${month}-${day}@${hour}h${minute}m${second}s${millisecond}ms`;
}
function inspectTextChunk(data, candidates) {
  const nulIndex = data.indexOf(0);
  if (nulIndex !== -1 && data.indexOf(0, nulIndex + 1) !== -1) {
    throw new Error("Invalid NULL character found. 0x00 character is not permitted in tEXt content");
  }
  const length = nulIndex === -1 ? data.length : nulIndex;
  const key = length === 4 ? "ccv3" : length === 5 ? "chara" : void 0;
  if (!key || candidates[key] || data.toString("latin1", 0, length).toLowerCase() !== key) return;
  candidates[key] = data.subarray(nulIndex === -1 ? length : length + 1);
}
function extractCharacterJsonFromPng(image) {
  if (image.byteLength < PNG_SIGNATURE.length) throw new Error("Invalid .png file header");
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (image[i] !== PNG_SIGNATURE[i]) throw new Error("Invalid .png file header");
  }
  const buf = Buffer.isBuffer(image) ? image : Buffer.from(image.buffer, image.byteOffset, image.byteLength);
  const candidates = {};
  let idx = 8;
  let first = true;
  let ended = false;
  while (idx < buf.length) {
    if (idx + 8 > buf.length) throw new Error("Invalid .png chunk header");
    const dataLength = buf.readUInt32BE(idx);
    const typeOffset = idx + 4;
    const name = String.fromCharCode(buf[typeOffset], buf[typeOffset + 1], buf[typeOffset + 2], buf[typeOffset + 3]);
    idx += 8;
    if (first) {
      if (name !== "IHDR") throw new Error("IHDR header missing");
      first = false;
    }
    if (name === "IEND") {
      ended = true;
      break;
    }
    if (idx + dataLength + 4 > buf.length) throw new Error(".png chunk truncated before CRC");
    const crcActual = buf.readUInt32BE(idx + dataLength);
    const crcExpect = crc32(buf.subarray(typeOffset, idx + dataLength));
    if (crcExpect !== crcActual) {
      throw new Error(`CRC values for ${name} header do not match, PNG file is likely corrupted`);
    }
    if (name === "tEXt") inspectTextChunk(buf.subarray(idx, idx + dataLength), candidates);
    idx += dataLength + 4;
  }
  if (!ended) throw new Error(".png file ended prematurely: no IEND header was found");
  const selected = candidates.ccv3 ?? candidates.chara;
  if (!selected) throw new Error("No PNG metadata.");
  return Buffer.from(selected.toString("latin1"), "base64").toString("utf8");
}
function calculateDataSize(data) {
  return typeof data === "object" && data !== null ? Object.values(data).reduce((acc, val) => acc + String(val).length, 0) : 0;
}
function getLodashPath(source, path7) {
  if (source === null || typeof source !== "object") return void 0;
  if (path7 in source) return source[path7];
  let value = source;
  for (const key of path7.split(".")) {
    if (value == null) return void 0;
    value = value[key];
  }
  return value;
}
function withDefault(value, fallback) {
  return value === void 0 ? fallback : value;
}
function buildShallowData(character) {
  return {
    name: withDefault(getLodashPath(character, "data.name"), ""),
    character_version: withDefault(getLodashPath(character, "data.character_version"), ""),
    creator: withDefault(getLodashPath(character, "data.creator"), ""),
    creator_notes: withDefault(getLodashPath(character, "data.creator_notes"), ""),
    tags: withDefault(getLodashPath(character, "data.tags"), []),
    extensions: {
      fav: withDefault(getLodashPath(character, "data.extensions.fav"), false),
      world: withDefault(getLodashPath(character, "data.extensions.world"), "")
    }
  };
}
function parseCardTemplate(jsonText, ctimeMs) {
  const parsed = JSON.parse(jsonText);
  if (parsed === null || parsed === void 0) throw new TypeError("Character JSON cannot be null");
  if (typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const raw = { ...parsed };
  const dynamicChat = raw.chat == null && (raw.spec === void 0 || raw.data !== void 0);
  const fallbackIso = new Date(Math.round(ctimeMs)).toISOString();
  if (raw.spec === void 0) {
    delete raw.json_data;
    if (!raw.name) return null;
    const favBool = raw.fav === "true" || Array.isArray(raw.fav) && String(raw.fav) === "true";
    const tagsVal = typeof raw.tags === "string" ? raw.tags.split(",").map((tag) => tag.trim()).filter(Boolean) : raw.tags || [];
    const existingData = typeof raw.data === "object" && raw.data !== null ? raw.data : {};
    const existingExt = typeof existingData.extensions === "object" && existingData.extensions !== null ? existingData.extensions : {};
    const v2Data = {
      ...existingData,
      name: raw.name,
      description: raw.description || "",
      personality: raw.personality || "",
      scenario: raw.scenario || "",
      first_mes: raw.first_mes || "",
      mes_example: raw.mes_example || "",
      creator_notes: raw.creatorcomment || "",
      system_prompt: "",
      post_history_instructions: "",
      tags: tagsVal,
      creator: raw.creator || "",
      character_version: "",
      alternate_greetings: [],
      extensions: { ...existingExt, talkativeness: raw.talkativeness || 0.5, fav: favBool, world: "" }
    };
    return {
      name: raw.name,
      staticChat: raw.chat,
      dynamicChat,
      fav: favBool,
      dateAdded: ctimeMs,
      createDate: raw.create_date || fallbackIso,
      dataSize: calculateDataSize(v2Data),
      tags: tagsVal,
      data: buildShallowData({ ...raw, data: v2Data })
    };
  }
  if (raw.data === null) return null;
  if (raw.data === void 0) {
    if (!raw.name) return null;
    return {
      name: raw.name,
      staticChat: raw.chat,
      dynamicChat: false,
      fav: raw.fav,
      dateAdded: ctimeMs,
      createDate: raw.create_date || fallbackIso,
      dataSize: 0,
      tags: raw.tags,
      data: buildShallowData(raw)
    };
  }
  delete raw.json_data;
  const dataName = getLodashPath(raw.data, "name");
  const name = dataName !== void 0 ? dataName : raw.name;
  if (!name) return null;
  const dataTags = getLodashPath(raw.data, "tags");
  const tags = dataTags !== void 0 ? dataTags : raw.tags;
  const fav = getLodashPath(raw.data, "extensions.fav");
  return {
    name,
    staticChat: raw.chat,
    dynamicChat,
    fav,
    dateAdded: ctimeMs,
    createDate: raw.create_date || fallbackIso,
    dataSize: calculateDataSize(raw.data),
    tags,
    data: buildShallowData(raw)
  };
}
function assertEmptyCharactersQuery(body) {
  if (body === void 0) return;
  if (typeof body !== "object" || body === null || Array.isArray(body)) throw new UnsupportedCharactersQuery();
  for (const value of Object.values(body)) {
    if (value !== void 0) throw new UnsupportedCharactersQuery();
  }
}
async function locateCharacterRoots(dirs) {
  const charactersRoot = await realpath2(dirs.characters);
  let chatsRoot;
  try {
    chatsRoot = await realpath2(dirs.chats);
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
  const pngFiles = (await readdir(charactersRoot)).filter((file) => file.endsWith(".png"));
  return { charactersRoot, chatsRoot, pngFiles };
}
async function measureFreshChatStats(chatsRoot, item) {
  const chatStem = item.replace(".png", "");
  assertSafeDirectoryEntry(chatStem);
  if (!chatsRoot) return { chatSize: 0, dateLastChat: 0 };
  let chatDirReal;
  try {
    chatDirReal = await checkedPath(chatsRoot, path2.join(chatsRoot, chatStem));
  } catch (error) {
    if (isMissing(error)) return { chatSize: 0, dateLastChat: 0 };
    throw error;
  }
  let children;
  try {
    children = await readdir(chatDirReal);
  } catch (error) {
    if (isMissing(error)) return { chatSize: 0, dateLastChat: 0 };
    throw error;
  }
  let chatSize = 0;
  let dateLastChat = 0;
  for (const child of children) {
    assertSafeDirectoryEntry(child);
    try {
      const childReal = await checkedPath(chatsRoot, path2.join(chatDirReal, child));
      const childStat = await stat(childReal);
      chatSize += childStat.size;
      dateLastChat = Math.max(dateLastChat, childStat.mtimeMs);
    } catch (error) {
      if (isMissing(error)) continue;
      throw error;
    }
  }
  return { chatSize, dateLastChat };
}
function createCharacterListIndex(withDiskSlot = sharedDiskLimiter) {
  const cache = /* @__PURE__ */ new Map();
  const inFlight = /* @__PURE__ */ new Map();
  async function readAndParseCard(actual, signature2) {
    const buffer = await readFile(actual);
    const jsonText = extractCharacterJsonFromPng(buffer);
    return parseCardTemplate(jsonText, signature2.ctimeMs);
  }
  async function getCardTemplate(key, actual, signature2) {
    const cached = cache.get(key);
    if (cached && sameSignature(cached.signature, signature2)) {
      cache.delete(key);
      cache.set(key, cached);
      return cached.card;
    }
    const existing = inFlight.get(key);
    if (existing && sameSignature(existing.signature, signature2)) return existing.result;
    const result = readAndParseCard(actual, signature2).then(async (card) => {
      const after = await stat(actual);
      if (sameSignature(signature2, after) && inFlight.get(key) === pending) {
        cache.delete(key);
        cache.set(key, { signature: signature2, card });
        if (cache.size > MAX_CACHED_CHARACTERS) {
          const oldest = cache.keys().next();
          if (!oldest.done) cache.delete(oldest.value);
        }
      }
      return card;
    });
    const pending = { signature: signature2, result };
    inFlight.set(key, pending);
    try {
      return await result;
    } finally {
      if (inFlight.get(key) === pending) inFlight.delete(key);
    }
  }
  return {
    clear() {
      cache.clear();
      inFlight.clear();
    },
    async listAll(handle, dirs, body) {
      assertEmptyCharactersQuery(body);
      if (typeof handle !== "string" || !hasCharacterDirectories(dirs)) {
        throw new TypeError("Character list requires an authenticated host user");
      }
      const { charactersRoot, chatsRoot, pngFiles } = await withDiskSlot(() => locateCharacterRoots(dirs));
      return mapBounded(
        pngFiles,
        (item) => withDiskSlot(async () => {
          assertSafeDirectoryEntry(item);
          const chatStem = item.replace(".png", "");
          assertSafeDirectoryEntry(chatStem);
          let cacheKey2;
          try {
            const actualPng = await checkedPath(charactersRoot, path2.join(charactersRoot, item));
            const signature2 = await stat(actualPng);
            if (!signature2.isFile()) return void 0;
            cacheKey2 = `${handle}\0${charactersRoot}\0${actualPng}`;
            const card = await getCardTemplate(cacheKey2, actualPng, signature2);
            if (!card) return void 0;
            const { chatSize, dateLastChat } = await measureFreshChatStats(chatsRoot, item);
            const chat = card.dynamicChat ? `${String(card.name)} - ${humanizedDateTime()}` : card.staticChat;
            return {
              shallow: true,
              name: card.name,
              avatar: item,
              chat,
              fav: card.fav,
              date_added: card.dateAdded,
              create_date: card.createDate,
              date_last_chat: dateLastChat,
              chat_size: chatSize,
              data_size: card.dataSize,
              tags: card.tags,
              data: {
                ...card.data,
                extensions: { ...card.data.extensions }
              }
            };
          } catch (error) {
            if (error instanceof BadChatPath) throw error;
            if (cacheKey2) cache.delete(cacheKey2);
            return void 0;
          }
        }),
        (error) => error instanceof BadChatPath
      );
    }
  };
}

// src/server/chat-summary-index.ts
import { stat as stat3 } from "node:fs/promises";
import path4 from "node:path";

// src/server/chat-files.ts
import { readFile as readFile2, readdir as readdir2, realpath as realpath3, stat as stat2 } from "node:fs/promises";
import path3 from "node:path";
function hasChatDirectories(value) {
  if (typeof value !== "object" || !value) return false;
  const dirs = value;
  return isNonEmptyString(dirs.chats) && isNonEmptyString(dirs.groups) && isNonEmptyString(dirs.groupChats);
}
async function listFiles(dir, extension) {
  return (await readdir2(dir)).filter((file) => path3.extname(file) === extension);
}
async function readGroup(root, name) {
  try {
    const file = await checkedPath(root, path3.join(root, name));
    if (!(await stat2(file)).isFile()) return;
    const group = JSON.parse(await readFile2(file, "utf8"));
    if (group && typeof group === "object") return group;
  } catch (error) {
    if (error instanceof BadChatPath) throw error;
  }
}
function groupFiles(root, ids, groupId) {
  if (!Array.isArray(ids)) return [];
  return ids.map((id) => {
    assertSafeRequestField(id);
    return { root, file: path3.join(root, `${id}.jsonl`), groupId };
  });
}
async function findGroupChats(dirs, groupId) {
  const root = await realpath3(dirs.groups);
  for (const name of await listFiles(root, ".json")) {
    const group = await readGroup(root, name);
    if (group && group.id === groupId) return groupFiles(await realpath3(dirs.groupChats), group.chats);
  }
  return [];
}
async function characterFiles(root, avatar, all) {
  const name = avatar.replace(".png", "");
  if (!name || name === "." || name === "..") return [];
  try {
    const dir = await checkedPath(root, path3.join(root, name));
    if (all && !(await stat2(dir)).isDirectory()) return [];
    return (await listFiles(dir, ".jsonl")).map((file) => ({ root, file: path3.join(dir, file), pngFile: all ? avatar : void 0 }));
  } catch (error) {
    if (isMissing(error)) return [];
    throw error;
  }
}
var isEscape = (error) => error instanceof BadChatPath;
async function listAllChatFiles(dirs, slot, mode = "recent") {
  const characters = dirs.characters;
  if (!isNonEmptyString(characters)) throw new TypeError("Missing character directory");
  const { root, groups, groupChats, avatars, metadata, independent } = await slot(async () => {
    const root2 = await realpath3(dirs.chats);
    const groups2 = await realpath3(dirs.groups);
    const groupChats2 = await realpath3(dirs.groupChats);
    const avatars2 = (await readdir2(characters, { withFileTypes: true })).filter((e) => e.isFile() && path3.extname(e.name) === ".png");
    const metadata2 = (await readdir2(groups2, { withFileTypes: true })).filter((e) => (e.isFile() || e.isSymbolicLink()) && path3.extname(e.name) === ".json");
    const independent2 = [];
    for (const entry of await readdir2(root2, { withFileTypes: true })) {
      if (path3.extname(entry.name) !== ".jsonl") continue;
      const file = path3.join(root2, entry.name);
      if (entry.isFile()) independent2.push({ root: root2, file });
      else if (entry.isSymbolicLink() && mode === "recent") {
        try {
          await checkedPath(root2, file);
        } catch (error) {
          if (isEscape(error)) throw error;
        }
      }
    }
    return { root: root2, groups: groups2, groupChats: groupChats2, avatars: avatars2, metadata: metadata2, independent: independent2 };
  });
  const byCharacter = await mapBounded(avatars, (e) => slot(() => characterFiles(root, e.name, true)), isEscape);
  const byGroup = await mapBounded(metadata, (e) => slot(async () => {
    if (e.isSymbolicLink()) {
      try {
        await checkedPath(groups, path3.join(groups, e.name));
      } catch (error) {
        if (isEscape(error)) throw error;
      }
      return [];
    }
    const group = await readGroup(groups, e.name);
    return groupFiles(groupChats, group?.chats, group?.id);
  }), isEscape);
  const files = [...byCharacter.flat(), ...byGroup.flat(), ...independent];
  const timed = await mapBounded(files, (entry) => slot(async () => {
    try {
      const actual = await checkedPath(entry.root, entry.file);
      const stats = await stat2(actual);
      if (stats.isFile()) return { ...entry, mtime: stats.mtimeMs };
    } catch (error) {
      if (isEscape(error) || mode === "search" && !isMissing(error)) throw error;
    }
  }), isEscape);
  return timed;
}
async function locateChats(dirs, avatar, groupId, all, slot) {
  if (all) return (await listAllChatFiles(dirs, slot, "search")).sort((a, b) => b.mtime - a.mtime);
  return slot(async () => {
    try {
      if (groupId) return await findGroupChats(dirs, groupId);
      if (!avatar || avatar === ".png") return [];
      return await characterFiles(await realpath3(dirs.chats), String(avatar), false);
    } catch (error) {
      if (isMissing(error)) return [];
      throw error;
    }
  });
}

// src/server/chat-search-cache.ts
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
var DEFAULT_HEAVY_CACHE_IDLE_MS = 3 * 60 * 1e3;
var MAX_SEARCH_CACHE_BYTES = 32 * 1024 * 1024;
var MAX_SINGLE_SEARCH_ENTRY_BYTES = 8 * 1024 * 1024;
var MAX_RECENT_CACHE_BYTES = 16 * 1024 * 1024;
var MAX_SINGLE_RECENT_ENTRY_BYTES = 512 * 1024;
function signedLru(budget, singleLimit) {
  const entries = /* @__PURE__ */ new Map();
  let total = 0;
  function remove(key) {
    const previous = entries.get(key);
    if (previous) total -= previous.bytes;
    entries.delete(key);
  }
  return {
    singleLimit,
    remove,
    get bytes() {
      return total;
    },
    get size() {
      return entries.size;
    },
    has(key) {
      return entries.has(key);
    },
    clear() {
      entries.clear();
      total = 0;
    },
    get(key, signature2) {
      const entry = entries.get(key);
      if (!entry) return;
      if (!sameSignature(entry.signature, signature2)) return remove(key);
      entries.delete(key);
      entries.set(key, entry);
      return entry;
    },
    put(key, entry) {
      remove(key);
      if (!entry || !(entry.bytes <= singleLimit)) return;
      while (total + entry.bytes > budget && entries.size) remove(entries.keys().next().value);
      entries.set(key, entry);
      total += entry.bytes;
    }
  };
}
function createSearchCache(options) {
  const budget = Math.min(MAX_SEARCH_CACHE_BYTES, options.maxSearchCacheBytes ?? MAX_SEARCH_CACHE_BYTES);
  return signedLru(budget, Math.min(budget, MAX_SINGLE_SEARCH_ENTRY_BYTES, options.maxSingleSearchEntryBytes ?? MAX_SINGLE_SEARCH_ENTRY_BYTES));
}
function createRecentCache(options) {
  const budget = Math.min(MAX_RECENT_CACHE_BYTES, options.maxRecentCacheBytes ?? MAX_RECENT_CACHE_BYTES);
  const limit = Math.min(budget, MAX_SINGLE_RECENT_ENTRY_BYTES, options.maxSingleRecentEntryBytes ?? MAX_SINGLE_RECENT_ENTRY_BYTES);
  const cache = signedLru(budget, limit);
  return {
    get bytes() {
      return cache.bytes;
    },
    clear: cache.clear,
    has: cache.has,
    remove: cache.remove,
    get(key, signature2) {
      const entry = cache.get(key, signature2);
      return entry?.data.toString("utf8");
    },
    put(key, signature2, detail) {
      const json = JSON.stringify(detail);
      const length = Buffer.byteLength(json);
      const bytes = length + 128 + key.length * 2;
      if (!(bytes <= limit)) return cache.put(key, void 0);
      const data = Buffer.alloc(length);
      data.write(json);
      cache.put(key, { signature: signature2, bytes, data });
    }
  };
}
function tryParse(text) {
  try {
    return JSON.parse(text);
  } catch (error) {
    if (error instanceof SyntaxError) return void 0;
    throw error;
  }
}
function message(line) {
  const data = tryParse(line);
  if (!data) return;
  return typeof data === "object" ? String(data.mes || "") : "";
}
function createTextMatcher(fragments) {
  let missing = fragments;
  return (lower) => {
    missing = missing.filter((fragment2) => !lower.includes(fragment2));
    return missing.length === 0;
  };
}
function getMatchPreview(message2, fragments) {
  const strlen = 400;
  const lowered = message2.toLowerCase();
  const positions = fragments.map((fragment2) => lowered.indexOf(fragment2)).filter((index) => index >= 0);
  const start = Math.max(0, Math.min(...positions, message2.length) - strlen / 4);
  const end = start + strlen;
  return (start > 0 ? "..." : "") + message2.substring(start, end) + (end < message2.length ? "..." : "");
}
async function readLines(file, visit) {
  const stream = createReadStream(file);
  const closed = new Promise((resolve) => stream.once("close", resolve));
  let rl;
  try {
    await new Promise((resolve, reject) => {
      stream.on("error", reject);
      stream.once("close", () => {
        if (!stream.readableEnded) reject(new Error("Chat stream closed before reaching EOF"));
      });
      rl = createInterface({ input: stream, crlfDelay: Infinity });
      rl.on("error", reject);
      let stopped = false;
      rl.on("line", (line) => {
        if (stopped) return;
        try {
          if (visit(line)) return;
          stopped = true;
          resolve();
        } catch (error) {
          stopped = true;
          reject(error);
        }
      });
      rl.once("close", resolve);
    });
  } finally {
    rl?.close();
    stream.destroy();
    await closed;
  }
}
async function scanChat(file, signature2, fragments, limit) {
  let items = 0;
  let lastLine = "";
  let metadata;
  let rawMatch;
  const matches = fragments && createTextMatcher(fragments);
  let bytes = 128;
  let lowerMessages = matches && bytes <= limit ? [] : void 0;
  let mixedCaseIndices;
  if (signature2.size) await readLines(file, (line) => {
    lastLine = line;
    if (items++ === 0) {
      const first = tryParse(line);
      const value = first && typeof first === "object" && "chat_metadata" in first && first.chat_metadata;
      if (value && typeof value === "object") metadata = value;
      return true;
    }
    if (!matches || !lowerMessages && rawMatch !== void 0) return true;
    const raw = message(line);
    if (raw === void 0) return true;
    const lower = raw.toLowerCase();
    if (rawMatch === void 0 && matches(lower)) rawMatch = raw;
    if (lowerMessages) {
      bytes += 48 + lower.length * 2 + (raw === lower ? 0 : 16);
      if (bytes > limit) {
        lowerMessages = void 0;
        mixedCaseIndices = void 0;
      } else {
        if (raw !== lower) (mixedCaseIndices ??= /* @__PURE__ */ new Set()).add(lowerMessages.length);
        lowerMessages.push(lower);
      }
    }
    return true;
  });
  const entry = lowerMessages ? { signature: signature2, bytes, lowerMessages, ...mixedCaseIndices && { mixedCaseIndices } } : void 0;
  return { items, lastLine, rawMatch, entry, metadata };
}
function cachedMatch(entry, fragments) {
  const index = entry.lowerMessages.findIndex(createTextMatcher(fragments));
  if (index < 0) return;
  return entry.mixedCaseIndices?.has(index) ? index : entry.lowerMessages[index];
}
async function readOriginal(file, index) {
  let header = true;
  let valid = 0;
  let original;
  await readLines(file, (line) => {
    if (header) {
      header = false;
      return true;
    }
    const raw = message(line);
    if (raw === void 0 || valid++ !== index) return true;
    original = raw;
    return false;
  });
  return original;
}

// src/server/chat-summary-index.ts
var MAX_CACHED_FILES = 5e3;
var UNITS = ["B", "KB", "MB", "GB", "TB", "PB"];
var UnsupportedChatQuery = class extends Error {
};
function record(value) {
  return typeof value === "object" && value !== null ? value : void 0;
}
function formatBytes(size) {
  if (!Number.isFinite(size)) return "";
  let unit = 0;
  while (unit < UNITS.length - 1 && Math.abs(size) >= 1024 ** (unit + 1)) unit++;
  const decimals = (size / 1024 ** unit).toFixed(2).replace(/(?:\.0*|(\.[^0]+)0+)$/, "$1");
  return `${decimals}${UNITS[unit]}`;
}
function getPreviewMessage(mes) {
  if (!mes) return "";
  if (typeof mes === "string") {
    return mes.length > 400 ? "..." + Buffer.from(mes.slice(-400), "utf16le").toString("utf16le") : mes;
  }
  if (Number(record(mes)?.length) > 400) throw new TypeError("Chat message does not support substring");
  return mes;
}
function summarize(items, lastLine, signature2) {
  const defaults = { file_size: formatBytes(signature2.size), message_count: 0, is_empty: true, last_mes: signature2.mtimeMs, preview_message: "[The chat is empty]" };
  if (!lastLine) return defaults;
  const last = record(tryParse(lastLine));
  if (!last || !(last.name || last.character_name || last.chat_metadata)) {
    return { ...defaults, message_count: Math.max(items - 2, 0), is_empty: false, preview_message: "[The message is empty]" };
  }
  const isEmpty = items === 1 && last.mes === void 0;
  return {
    file_size: defaults.file_size,
    message_count: items - 1,
    is_empty: isEmpty,
    last_mes: last.send_date || new Date(Math.round(signature2.mtimeMs)).toISOString(),
    preview_message: isEmpty ? defaults.preview_message : last.mes || "[The message is empty]"
  };
}
function parseRecentRequest(body) {
  if (!isRecentBody(body)) throw new UnsupportedChatQuery();
  const pinnedChats = Array.isArray(body.pinned) ? body.pinned : [];
  const max = Number.parseInt(String(body.max ?? Number.MAX_SAFE_INTEGER)) + pinnedChats.length;
  const isPinned = (file) => {
    const base = path4.basename(file.file);
    return pinnedChats.some((p) => p.file_name === base && (p.avatar === file.pngFile || p.group === file.groupId));
  };
  return { max, isPinned, withMetadata: Boolean(body.metadata) };
}
function projectRecent(file, { summary, hasTail, metadata }, withMetadata) {
  const parsed = path4.parse(file.file);
  return {
    match: hasTail,
    file_id: parsed.name,
    file_name: parsed.base,
    file_size: summary.file_size,
    chat_items: summary.message_count,
    is_empty: summary.is_empty,
    mes: summary.preview_message,
    last_mes: summary.last_mes,
    ...file.groupId ? { group: file.groupId } : file.pngFile !== void 0 && { avatar: file.pngFile },
    ...withMetadata && metadata && { chat_metadata: metadata }
  };
}
function parseRequest(body) {
  if (!isPlainBody(body)) throw new UnsupportedChatQuery();
  const { query, avatar_url: avatar, group_id: groupId, all, max } = body;
  assertSafeRequestField(avatar);
  assertSafeRequestField(groupId);
  if (query != null && query !== false && typeof query !== "string") throw new UnsupportedChatQuery();
  if (max != null && typeof max !== "number" && typeof max !== "string") throw new UnsupportedChatQuery();
  const fragments = query ? query.trim().toLowerCase().split(/\s+/).filter(Boolean) : void 0;
  const limit = Number(max) > 0 ? Number(max) : Number.MAX_SAFE_INTEGER;
  return { query: query || "", avatar, groupId, all, fragments, limit };
}
function cacheKey(handle, file, actual) {
  return `${handle}\0${file.root}\0${actual}`;
}
var isEscape2 = (error) => error instanceof BadChatPath;
async function residentFirst(files, resident, read2) {
  const hits = [];
  const misses = [];
  files.forEach((file, i) => (resident(file) ? hits : misses).push(i));
  const ordered = new Array(files.length);
  const visit = async (i) => {
    ordered[i] = await read2(files[i]);
  };
  await mapBounded(hits, visit, isEscape2);
  await mapBounded(misses, visit, isEscape2);
  return ordered.filter((row) => row !== void 0);
}
function project(file, scan, fragments) {
  const fileName = path4.parse(file.file).name;
  const { summary, rawMatch, hasTail } = scan;
  if (fragments && !(hasTail && rawMatch !== void 0)) {
    const lowerName = fileName.toLowerCase();
    if (!fragments.every((fragment2) => lowerName.includes(fragment2))) return;
  }
  return {
    file_name: fileName,
    ...summary,
    preview_message: scan.previewOnly ? summary.preview_message : getPreviewMessage(summary.preview_message),
    ...fragments && rawMatch ? { match_message: getMatchPreview(rawMatch, fragments) } : {},
    ...file.pngFile !== void 0 && { avatar: file.pngFile },
    ...file.groupId !== void 0 && { group: file.groupId }
  };
}
function createChatSummaryIndex(withDiskSlot = sharedDiskLimiter, options = {}) {
  const summaryCache = /* @__PURE__ */ new Map();
  const searchCache = createSearchCache(options);
  const recentCache = createRecentCache(options);
  const inFlight = /* @__PURE__ */ new Map();
  const { idleTtlMs = DEFAULT_HEAVY_CACHE_IDLE_MS } = options;
  const shouldEvictOnIdle = Number.isFinite(idleTtlMs) && idleTtlMs > 0;
  let activeChatOps = 0;
  let activeFragmentSearches = 0;
  let recentIdleTimer;
  let searchIdleTimer;
  let generation = 0;
  function cancelIdleTimers(fragmentSearch) {
    if (recentIdleTimer !== void 0) {
      clearTimeout(recentIdleTimer);
      recentIdleTimer = void 0;
    }
    if (fragmentSearch && searchIdleTimer !== void 0) {
      clearTimeout(searchIdleTimer);
      searchIdleTimer = void 0;
    }
  }
  async function runChatOp(fragmentSearch, operation) {
    activeChatOps++;
    if (fragmentSearch) activeFragmentSearches++;
    cancelIdleTimers(fragmentSearch);
    try {
      return await operation();
    } finally {
      activeChatOps--;
      if (fragmentSearch) {
        activeFragmentSearches--;
        if (activeFragmentSearches === 0 && searchCache.bytes > 0 && shouldEvictOnIdle) {
          if (searchIdleTimer !== void 0) clearTimeout(searchIdleTimer);
          searchIdleTimer = setTimeout(() => {
            searchIdleTimer = void 0;
            if (activeFragmentSearches === 0) searchCache.clear();
          }, idleTtlMs);
          searchIdleTimer.unref?.();
        }
      }
      if (activeChatOps === 0 && recentCache.bytes > 0 && shouldEvictOnIdle) {
        if (recentIdleTimer !== void 0) clearTimeout(recentIdleTimer);
        recentIdleTimer = setTimeout(() => {
          recentIdleTimer = void 0;
          if (activeChatOps === 0 && inFlight.size === 0) recentCache.clear();
        }, idleTtlMs);
        recentIdleTimer.unref?.();
      }
    }
  }
  function remember(key, signature2, detail) {
    const { summary, hasTail } = detail;
    recentCache.put(key, signature2, detail);
    summaryCache.delete(key);
    const needsDetail = typeof summary.preview_message === "object" || typeof summary.last_mes === "object" || typeof summary.last_mes === "string" && summary.last_mes.length > 400;
    const preview = needsDetail ? void 0 : { ...summary, preview_message: getPreviewMessage(summary.preview_message) };
    summaryCache.set(key, { signature: signature2, summary: preview, hasTail });
    if (summaryCache.size > MAX_CACHED_FILES) {
      const oldest = summaryCache.keys().next().value;
      summaryCache.delete(oldest);
      recentCache.remove(oldest);
    }
  }
  async function cold(key, actual, signature2, request) {
    const { fragments, query } = request;
    const current = request.generation === generation;
    const oldScan = current ? inFlight.get(key) : void 0;
    if (oldScan?.query === query && sameSignature(oldScan.signature, signature2)) return oldScan.result;
    const result = scanChat(actual, signature2, fragments, current ? searchCache.singleLimit : 0).then(async (scan) => {
      const summary = summarize(scan.items, scan.lastLine, signature2);
      const hasTail = Boolean(scan.lastLine);
      const detail = { summary, hasTail, metadata: scan.metadata };
      const after = await stat3(actual);
      if (sameSignature(signature2, after) && inFlight.get(key) === pending) {
        remember(key, signature2, detail);
        if (fragments) searchCache.put(key, scan.entry);
      }
      return { ...detail, rawMatch: scan.rawMatch };
    });
    const pending = { signature: signature2, query, result };
    if (current) inFlight.set(key, pending);
    try {
      return await result;
    } finally {
      if (inFlight.get(key) === pending) inFlight.delete(key);
    }
  }
  async function lookup(handle, file, request) {
    const actual = await checkedPath(file.root, file.file);
    const signature2 = await stat3(actual);
    if (!signature2.isFile()) throw new TypeError("Chat path is not a regular file");
    const key = cacheKey(handle, file, actual);
    const cached = summaryCache.get(key);
    if (cached && sameSignature(cached.signature, signature2)) {
      summaryCache.delete(key);
      summaryCache.set(key, cached);
      if (request.recent || !cached.summary) {
        if (!request.fragments) {
          const json = recentCache.get(key, signature2);
          if (json) return JSON.parse(json);
        }
        return cold(key, actual, signature2, request);
      }
      const preview = { summary: cached.summary, hasTail: cached.hasTail, previewOnly: true };
      if (!request.fragments) return preview;
      const entry = searchCache.get(key, signature2);
      if (entry) {
        const match = cachedMatch(entry, request.fragments);
        if (typeof match !== "number") return { ...preview, rawMatch: match };
        try {
          const rawMatch = await readOriginal(actual, match);
          if (rawMatch !== void 0 && sameSignature(signature2, await stat3(actual))) return { ...preview, rawMatch };
        } catch (error) {
          if (!isMissing(error)) throw error;
        }
        const current = await checkedPath(file.root, file.file);
        const next = await stat3(current);
        if (!next.isFile()) throw new TypeError("Chat path is not a regular file");
        return cold(cacheKey(handle, file, current), current, next, request);
      }
    }
    return cold(key, actual, signature2, request);
  }
  return {
    get searchCacheBytes() {
      return searchCache.bytes;
    },
    get searchCacheSize() {
      return searchCache.size;
    },
    get recentCacheBytes() {
      return recentCache.bytes;
    },
    clear() {
      cancelIdleTimers(true);
      generation++;
      summaryCache.clear();
      searchCache.clear();
      recentCache.clear();
      inFlight.clear();
    },
    recent(handle, dirs, body) {
      return runChatOp(false, async () => {
        const { max, isPinned, withMetadata } = parseRecentRequest(body);
        if (!isNonEmptyString(handle) || !hasChatDirectories(dirs)) throw new TypeError("Recent chats require an authenticated host user");
        const request = { generation, query: "", fragments: void 0, recent: true };
        const files = await listAllChatFiles(dirs, withDiskSlot);
        const pins = new Set(files.filter(isPinned));
        files.sort((a, b) => Number(pins.has(b)) - Number(pins.has(a)) || b.mtime - a.mtime);
        return residentFirst(
          files.slice(0, max),
          (file) => recentCache.has(cacheKey(handle, file, file.file)),
          (file) => withDiskSlot(async () => {
            try {
              return projectRecent(file, await lookup(handle, file, request), withMetadata);
            } catch (error) {
              if (isEscape2(error)) throw error;
              return void 0;
            }
          })
        );
      });
    },
    async search(handle, dirs, body) {
      const request = { ...parseRequest(body), generation };
      const { avatar, groupId, all, limit, fragments } = request;
      return runChatOp(Boolean(fragments), async () => {
        if (!isNonEmptyString(handle) || !hasChatDirectories(dirs)) throw new TypeError("Chat search requires an authenticated host user");
        const files = await locateChats(dirs, avatar, groupId, all, withDiskSlot);
        const read2 = (file) => withDiskSlot(async () => {
          try {
            return project(file, await lookup(handle, file, request), fragments);
          } catch (error) {
            if (isMissing(error)) return void 0;
            throw error;
          }
        });
        if (fragments && limit >= files.length && searchCache.size) {
          return residentFirst(files, (file) => searchCache.has(cacheKey(handle, file, file.file)), read2);
        }
        if (limit >= files.length) return mapBounded(files, read2, isEscape2);
        const rows = [];
        for (let i = 0; i < files.length && rows.length < limit; i += MAX_SCAN_CONCURRENCY) {
          rows.push(...await mapBounded(files.slice(i, i + MAX_SCAN_CONCURRENCY), read2, isEscape2));
        }
        return rows.slice(0, Math.ceil(limit));
      });
    }
  };
}

// src/server/settings-get-index.ts
import { constants } from "node:fs";
import { open, readdir as readdir3, realpath as realpath4, stat as stat5 } from "node:fs/promises";
import path6 from "node:path";

// src/server/settings-flags.ts
import { stat as stat4 } from "node:fs/promises";
import { createRequire } from "node:module";
import path5 from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
function readSettingsFlags(get, parseBytes) {
  return {
    enable_extensions: !!get("extensions.enabled", true, "boolean"),
    enable_extensions_auto_update: !!get("extensions.autoUpdate", true, "boolean"),
    enable_accounts: !!get("enableUserAccounts", false, "boolean"),
    request_compression: {
      enabled: !!get("performance.requestCompression.enabled", false, "boolean"),
      minPayloadSize: parseBytes(get("performance.requestCompression.minPayloadSize", "256kb")) || 0,
      maxPayloadSize: parseBytes(get("performance.requestCompression.maxPayloadSize", "8mb")) || 0,
      timeout: Number(get("performance.requestCompression.timeout", 3e3, "number")) || 0
    }
  };
}
async function locateFlags() {
  for (let root = path5.dirname(fileURLToPath(import.meta.url)); ; root = path5.dirname(root)) {
    try {
      if ((await stat4(path5.join(root, "server.js"))).isFile()) {
        const util = path5.join(root, "src", "util.js");
        if (!(await stat4(util)).isFile()) return void 0;
        const { getConfigValue } = await import(
          /* @vite-ignore */
          pathToFileURL(util).href
        );
        if (typeof getConfigValue !== "function") return void 0;
        const bytes = createRequire(path5.join(root, "src", "endpoints", "settings.js"))("bytes");
        return readSettingsFlags(getConfigValue, bytes.parse);
      }
    } catch (error) {
      if (!isMissing(error)) throw error;
    }
    if (root === path5.dirname(root)) return void 0;
  }
}
var serverSettingsFlags = /* @__PURE__ */ (() => {
  let pending;
  return () => pending ??= sharedDiskLimiter(locateFlags).catch(() => void 0);
})();

// src/server/settings-get-index.ts
var DEFAULT_SETTINGS_CACHE_IDLE_MS = 3 * 60 * 1e3;
var UnsupportedSettingsQuery = class extends Error {
};
var SettingsUnavailable = class extends Error {
};
var SettingsReadError = class extends Error {
};
var ConcurrentMutationError = class extends SettingsUnavailable {
};
var FIELDS = {
  koboldAI_Settings: ["koboldai_settings", "koboldai_setting_names"],
  worlds: ["world_names"],
  novelAI_Settings: ["novelai_settings", "novelai_setting_names"],
  openAI_Settings: ["openai_settings", "openai_setting_names"],
  textGen_Settings: ["textgenerationwebui_presets", "textgenerationwebui_preset_names"],
  themes: ["themes"],
  movingUI: ["movingUIPresets"],
  quickreplies: ["quickReplyPresets"],
  instruct: ["instruct"],
  context: ["context"],
  sysprompt: ["sysprompt"],
  reasoning: ["reasoning"]
};
var DRAWERS = Object.keys(FIELDS);
var COMMA = Buffer.from(",");
var END_ARRAY = Buffer.from("]");
var EMPTY = Buffer.alloc(0);
var unsafe = (error) => error instanceof BadChatPath;
function hasSettingsDirectories(dirs) {
  if (!dirs || typeof dirs !== "object") return false;
  return ["root", ...DRAWERS].every((key) => isNonEmptyString(dirs[key]));
}
function partition(maxBytes) {
  const entries = /* @__PURE__ */ new Map();
  let used = 0;
  function remove(key) {
    const item = entries.get(key);
    if (item) used -= item.bytes;
    entries.delete(key);
  }
  return {
    get bytes() {
      return used;
    },
    lookup(key, signature2) {
      const hit = entries.get(key);
      if (hit?.signature !== signature2) return void 0;
      entries.delete(key);
      entries.set(key, hit);
      return hit.json;
    },
    store(key, signature2, json) {
      remove(key);
      const bytes = Buffer.byteLength(key) + Buffer.byteLength(signature2) + json.length;
      if (bytes > maxBytes) return json;
      while (entries.size >= 2e3 || used + bytes > maxBytes) remove(entries.keys().next().value);
      entries.set(key, { signature: signature2, json, bytes });
      used += bytes;
      return json;
    }
  };
}
function signature(s) {
  return `${s.size}:${s.mtimeNs}:${s.ctimeNs}:${s.ino}:${s.dev}`;
}
async function resolveChildInJail(root, name) {
  assertSafeDirectoryEntry(name);
  const expected = path6.join(root, name);
  const file = await checkedPath(root, expected);
  if (file !== expected) throw new BadChatPath();
  return file;
}
async function inspect(root, name, allowMissing = false) {
  return sharedDiskLimiter(async () => {
    try {
      const file = await resolveChildInJail(root, name);
      const info2 = await stat5(file, { bigint: true });
      if (!info2.isFile()) return void 0;
      if (info2.nlink > 1n) throw new BadChatPath();
      return { name, file, signature: signature(info2) };
    } catch (error) {
      if (allowMissing && isMissing(error)) return void 0;
      throw error;
    }
  });
}
async function read(entry) {
  return sharedDiskLimiter(async () => {
    const handle = await open(entry.file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      const current = await handle.stat({ bigint: true });
      if (current.nlink > 1n) throw new BadChatPath();
      if (signature(current) !== entry.signature) throw new ConcurrentMutationError();
      const raw = await handle.readFile("utf8");
      if (signature(await handle.stat({ bigint: true })) !== entry.signature) throw new ConcurrentMutationError();
      return raw;
    } finally {
      await handle.close();
    }
  });
}
async function settings(root, cache) {
  try {
    const entry = await inspect(root, "settings.json");
    if (!entry) throw new SettingsReadError();
    return cache.lookup(entry.file, entry.signature) ?? cache.store(entry.file, entry.signature, Buffer.from(JSON.stringify(await read(entry)), "utf8"));
  } catch (error) {
    if (unsafe(error) || error instanceof ConcurrentMutationError) throw error;
    throw new SettingsReadError();
  }
}
async function fragment(cache, entry, preset) {
  const key = `${preset}:${entry.file}`;
  const hit = cache.lookup(key, entry.signature);
  if (hit !== void 0) return hit;
  let raw;
  try {
    raw = await read(entry);
  } catch (error) {
    if (isMissing(error)) return EMPTY;
    throw error;
  }
  let json;
  try {
    const value = JSON.parse(raw);
    json = Buffer.from(JSON.stringify(preset ? raw : value), "utf8");
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    json = EMPTY;
  }
  return cache.store(key, entry.signature, json);
}
function configTail(cache, config) {
  const version = Object.entries(config).map(([key, value]) => `${key}:${typeof value === "object" ? Object.entries(value).join(";") : value}`).join("|");
  return cache.lookup("flags", version) ?? cache.store("flags", version, Buffer.from(`,${JSON.stringify(config).slice(1)}`));
}
function encodedName(cache, name) {
  const key = `name:${name}`;
  return cache.lookup(key, "") ?? cache.store(key, "", Buffer.from(JSON.stringify(name)));
}
function appendArray(chunks, field, values) {
  const start = chunks.push(Buffer.from(`,"${field}":[`));
  for (const value of values) {
    if (!value.length) continue;
    if (chunks.length > start) chunks.push(COMMA);
    chunks.push(value);
  }
  chunks.push(END_ARRAY);
}
async function drawer(cache, root, dirs, key) {
  const [field, namesField] = FIELDS[key];
  const world = key === "worlds";
  const directory = await sharedDiskLimiter(async () => {
    const name = path6.relative(path6.resolve(dirs.root), path6.resolve(dirs[key]));
    const resolved = await resolveChildInJail(root, name);
    if (!(await stat5(resolved)).isDirectory()) throw new SettingsUnavailable();
    return resolved;
  });
  const names = (await sharedDiskLimiter(() => readdir3(directory))).filter((name) => world ? path6.extname(name).toLowerCase() === ".json" : path6.parse(name).ext === ".json");
  if (world || namesField) names.sort((a, b) => a.localeCompare(b));
  else names.sort();
  const files = await mapBounded(names, (name) => inspect(directory, name, true), unsafe);
  const chunks = [];
  if (world) {
    appendArray(chunks, field, files.map((entry) => encodedName(cache, path6.parse(entry.name).name)));
  } else {
    const values = await mapBounded(files, (entry) => fragment(cache, entry, !!namesField), unsafe);
    appendArray(chunks, field, values);
    if (namesField) {
      const presets = files.filter((_, i) => values[i].length);
      appendArray(chunks, namesField, presets.map((entry) => encodedName(cache, entry.name.replace(/\.[^/.]+$/, ""))));
    }
  }
  return chunks;
}
function createSettingsGetIndex(options = {}) {
  const users = /* @__PURE__ */ new Map();
  const { idleTtlMs = DEFAULT_SETTINGS_CACHE_IDLE_MS } = options;
  const shouldEvictOnIdle = Number.isFinite(idleTtlMs) && idleTtlMs > 0;
  let activeRequests = 0;
  let idleTimer;
  let generation = 0;
  function cancelIdleTimer() {
    if (idleTimer !== void 0) clearTimeout(idleTimer);
    idleTimer = void 0;
  }
  function userCache(id, started) {
    if (started !== generation) return partition(0);
    const cache = users.get(id) ?? partition(options.maxBytes ?? 36 * 1024 ** 2);
    users.delete(id);
    users.set(id, cache);
    if (users.size > 8) users.delete(users.keys().next().value);
    return cache;
  }
  async function flags(dirs) {
    if (!hasSettingsDirectories(dirs)) return void 0;
    try {
      return await (options.readServerFlags ?? serverSettingsFlags)();
    } catch {
      return void 0;
    }
  }
  async function buildBuffer(handle, dirs, body) {
    const started = generation;
    if (body !== void 0 && (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).length || ![Object.prototype, null].includes(Object.getPrototypeOf(body)))) {
      throw new UnsupportedSettingsQuery();
    }
    if (!isNonEmptyString(handle) || !hasSettingsDirectories(dirs)) throw new SettingsUnavailable();
    const config = await flags(dirs);
    if (!config) throw new SettingsUnavailable();
    const root = await sharedDiskLimiter(() => realpath4(dirs.root));
    const cache = userCache(`${handle.length}:${handle}${root}`, started);
    const raw = await settings(root, cache);
    const drawers = await mapBounded(DRAWERS, (key) => drawer(cache, root, dirs, key), unsafe);
    return Buffer.concat([Buffer.from('{"settings":'), raw, ...drawers.flat(), configTail(cache, config)]);
  }
  async function getBuffer(handle, dirs, body) {
    activeRequests++;
    cancelIdleTimer();
    try {
      return await buildBuffer(handle, dirs, body);
    } finally {
      activeRequests--;
      if (activeRequests === 0 && users.size > 0 && shouldEvictOnIdle) {
        cancelIdleTimer();
        idleTimer = setTimeout(() => {
          idleTimer = void 0;
          if (activeRequests === 0) users.clear();
        }, idleTtlMs);
        idleTimer.unref?.();
      }
    }
  }
  return {
    get cachedBytes() {
      let total = 0;
      for (const cache of users.values()) total += cache.bytes;
      return total;
    },
    clear() {
      cancelIdleTimer();
      generation++;
      users.clear();
    },
    available: async (dirs) => !!await flags(dirs),
    getBuffer,
    get: (handle, dirs, body) => getBuffer(handle, dirs, body).then((buf) => buf.toString("utf8"))
  };
}

// src/server/index.ts
var info = {
  id: KS_PLUGIN_ID,
  name: "Acsus-Kissaten",
  description: "\u6BDB\u7403\u5644\u8336\u5C4B\u53EF\u9009\u4F34\u968F\u540E\u7AEF\uFF08\u53EA\u8BFB\u5386\u53F2\u804A\u5929\u6458\u8981\u3001\u6700\u8FD1\u804A\u5929\u3001\u89D2\u8272\u5217\u8868\u6D45\u5361\u4E0E\u8BBE\u7F6E\u589E\u91CF\u5FEB\u7167\uFF09\u3002"
};
var chatIndex = createChatSummaryIndex();
var characterIndex = createCharacterListIndex();
var settingsIndex = createSettingsGetIndex();
function setHeaders(response) {
  response.set(KS_SERVER_HEADER, "1");
  response.set("Cache-Control", "no-store");
}
function init(router) {
  router.get("/health", async (request, response) => {
    setHeaders(response);
    if (!hasCompanionDirectories(request.user?.directories)) {
      response.status(503).json({ ok: false, id: KS_PLUGIN_ID, error: "HOST_USER_DIRECTORIES_UNAVAILABLE" });
      return;
    }
    const capabilities = [KS_CAPABILITY_CHAT_HISTORY_LIST, KS_CAPABILITY_CHARACTER_LIST, KS_CAPABILITY_CHAT_HISTORY_SEARCH, KS_CAPABILITY_RECENT_CHATS];
    if (await settingsIndex.available(request.user.directories)) capabilities.push(KS_CAPABILITY_SETTINGS_GET);
    const health = {
      ok: true,
      id: KS_PLUGIN_ID,
      version: manifest_default.version,
      protocol: KS_PROTOCOL_VERSION,
      ready: true,
      capabilities
    };
    response.status(200).json(health);
  });
  router.post("/settings/get", async (request, response) => {
    setHeaders(response);
    try {
      const payload = await settingsIndex.getBuffer(request.user?.profile?.handle, request.user?.directories, request.body);
      response.set("Content-Type", "application/json; charset=utf-8");
      response.status(200).send(payload);
    } catch (error) {
      if (error instanceof BadChatPath) response.status(400).send("Bad Request");
      else if (error instanceof UnsupportedSettingsQuery) response.status(422).json({ error: "UNSUPPORTED_SETTINGS_QUERY" });
      else if (error instanceof SettingsReadError) response.status(500).json({ error: "SETTINGS_READ_FAILED" });
      else response.status(error instanceof SettingsUnavailable ? 503 : 502).json({ error: "SETTINGS_UNAVAILABLE" });
    }
  });
  router.post("/chats/search", async (request, response) => {
    setHeaders(response);
    try {
      const rows = await chatIndex.search(request.user?.profile?.handle, request.user?.directories, request.body);
      response.status(200).json(rows);
    } catch (error) {
      if (error instanceof BadChatPath) {
        response.set("Content-Type", "text/plain; charset=utf-8");
        response.status(400).send("Bad Request");
      } else if (error instanceof UnsupportedChatQuery) response.status(422).json({ error: "NON_EMPTY_QUERY_UNSUPPORTED" });
      else response.status(500).json({ error: "Search failed" });
    }
  });
  router.post("/chats/recent", async (request, response) => {
    setHeaders(response);
    try {
      const rows = await chatIndex.recent(request.user?.profile?.handle, request.user?.directories, request.body);
      response.status(200).json(rows);
    } catch (error) {
      if (error instanceof BadChatPath) {
        response.set("Content-Type", "text/plain; charset=utf-8");
        response.status(400).send("Bad Request");
      } else if (error instanceof UnsupportedChatQuery) response.status(422).json({ error: "UNSUPPORTED_RECENT_CHATS_QUERY" });
      else response.status(500).json({ error: "Recent chats failed" });
    }
  });
  router.post("/characters/all", async (request, response) => {
    setHeaders(response);
    try {
      const rows = await characterIndex.listAll(request.user?.profile?.handle, request.user?.directories, request.body);
      response.status(200).json(rows);
    } catch (error) {
      if (error instanceof BadChatPath) {
        response.set("Content-Type", "text/plain; charset=utf-8");
        response.status(400).send("Bad Request");
      } else if (error instanceof UnsupportedCharactersQuery) {
        response.status(422).json({ error: "UNSUPPORTED_CHARACTERS_QUERY" });
      } else {
        response.status(500).json({ error: true });
      }
    }
  });
}
function exit() {
  chatIndex.clear();
  characterIndex.clear();
  settingsIndex.clear();
}
export {
  exit,
  info,
  init
};
