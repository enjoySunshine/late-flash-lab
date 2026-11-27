// 线协议（线上字节就是验收用的尺子，全部按字节量）
//
// 三份包：
//   ENTER    17 字节 —— 第一个进房的人（甲）那一拍：分数 9 + 闪动数 23
//   SNAPSHOT 15 字节 —— 后进来的人的进门快照：只有分数 9，闪动栏拿掉
//   DELTA     4 字节 —— 闪动数变化那一拍的增量：分数 9 仍在，只带新闪动数 58
//
// 所有整数都是单字节无符号整数，不折成别的单位（23 就是 23，58 就是 58）。
// 房间名字按 UTF-8 实际字节计长；题目里名字固定是「甲」（3 字节），长度按它量。

// 类型字节刻意避开字段标签的码位（TAG.SCORE=2），免得客户端把 4 字节增量错当整包
export const TYPE = Object.freeze({
  ENTER: 0x11,    // 进门那一拍的整包（含本拍闪动数）
  SNAPSHOT: 0x12, // 后进者的进门快照（闪动数发出前就拿掉）
  DELTA: 0x13,    // 增量类型标记（增量包本身定长 4 字节，不另放类型字节）
});

// 字段标签（TLV 用；DELTA 是定长 4 字节，标签直接落在固定位置）
export const TAG = Object.freeze({
  NAME: 1,
  SCORE: 2,
  FLICKER: 3,
});

// 固定头 8 字节：[0]类型 [1]房间号 [2..3]序号(u16) [4..5]魔数(u16) [6]标志位 [7]保留
export const ROOM_ID = 7;
export const MAGIC = 0xc0de;
export const HEADER_LEN = 8;

// 题目量出来的三个长度（名字 = 甲）
export const LEN_ENTER = 17;
export const LEN_SNAPSHOT = 15;
export const LEN_DELTA = 4;

function u8(n) {
  if (!Number.isInteger(n) || n < 0 || n > 255) {
    throw new RangeError(`线上只允许 0..255 的整数，收到 ${n}`);
  }
  return n;
}

function u16(n) {
  if (!Number.isInteger(n) || n < 0 || n > 0xffff) {
    throw new RangeError(`线上只允许 0..65535 的序号，收到 ${n}`);
  }
  return n;
}

function nameBytes(name) {
  const b = Buffer.from(name, "utf8");
  if (b.length > 255) throw new RangeError("名字最长 255 字节");
  return b;
}

// 甲进门：17 字节
// 8 字节头 + [TAG_NAME][名字字节数][名字(3)] + [TAG_SCORE][9] + [TAG_FLICKER][23]
export function encodeEnter({ name, score, flicker, seq = 0 }) {
  const nb = nameBytes(name);
  return Buffer.from([
    TYPE.ENTER, ROOM_ID,
    (u16(seq) >> 8) & 0xff, seq & 0xff,
    (MAGIC >> 8) & 0xff, MAGIC & 0xff,
    0, 0,
    TAG.NAME, nb.length, ...nb,
    TAG.SCORE, u8(score),
    TAG.FLICKER, u8(flicker),
  ]);
}

// 后进者进门：15 字节。闪动数在发出前就拿掉，线上根本没有 TAG_FLICKER。
// 8 字节头 + [TAG_NAME][名字字节数][名字(3)] + [TAG_SCORE][9]
export function encodeSnapshot({ name, score, seq = 0 }) {
  const nb = nameBytes(name);
  return Buffer.from([
    TYPE.SNAPSHOT, ROOM_ID,
    (u16(seq) >> 8) & 0xff, seq & 0xff,
    (MAGIC >> 8) & 0xff, MAGIC & 0xff,
    0, 0,
    TAG.NAME, nb.length, ...nb,
    TAG.SCORE, u8(score),
  ]);
}

// 增量：4 字节。闪动数只走增量；分数每拍照旧带上，不许丢。
// [TAG_SCORE][9][TAG_FLICKER][58]
export function encodeDelta({ score, flicker }) {
  return Buffer.from([
    TAG.SCORE, u8(score),
    TAG.FLICKER, u8(flicker),
  ]);
}

// 通用整包解码（ENTER / SNAPSHOT）。快照里没有闪动字段时 flicker 为 undefined。
export function decodeFullPacket(buf) {
  let i = 0;
  const type = buf[i++];
  if (type !== TYPE.ENTER && type !== TYPE.SNAPSHOT) {
    throw new TypeError(`不是进门整包：type=${type}`);
  }
  const roomId = buf[i++];
  const seq = buf.readUInt16BE(i);
  i += 2;
  const magic = buf.readUInt16BE(i);
  i += 2;
  if (magic !== MAGIC) throw new TypeError(`魔数不对：0x${magic.toString(16)}`);
  i += 2; // 标志位 + 保留
  const out = { type, roomId, seq, name: null, score: undefined, flicker: undefined };
  while (i < buf.length) {
    const tag = buf[i++];
    if (tag === TAG.NAME) {
      const len = buf[i++];
      out.name = buf.subarray(i, i + len).toString("utf8");
      i += len;
    } else if (tag === TAG.SCORE) {
      out.score = buf[i++];
    } else if (tag === TAG.FLICKER) {
      out.flicker = buf[i++];
    } else {
      throw new TypeError(`未知字段标签 ${tag}`);
    }
  }
  return out;
}

// 增量解码：定长 4 字节
export function decodeDelta(buf) {
  if (buf.length !== LEN_DELTA || buf[0] !== TAG.SCORE || buf[2] !== TAG.FLICKER) {
    throw new TypeError("不是 4 字节增量包");
  }
  return { score: buf[1], flicker: buf[3] };
}

// 验收辅助：快照的任何一个字节都不许出现闪动数本身（23 或 58）
export function containsByte(buf, value) {
  return buf.includes(u8(value));
}
