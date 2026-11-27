// 门口验收：题目里每一条「退回」都是一个断言。
// 跑法：node --test（纯 Node 内置 test runner，零依赖）

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  TYPE,
  TAG,
  ROOM_ID,
  LEN_ENTER,
  LEN_SNAPSHOT,
  LEN_DELTA,
  encodeEnter,
  encodeSnapshot,
  encodeDelta,
  decodeFullPacket,
  decodeDelta,
  containsByte,
} from "../src/protocol.js";
import { Room } from "../src/room.js";
import { Client, pickEntryView } from "../src/client.js";

const NAME = "甲";
const SCORE = 9;
const F1 = 23;
const F2 = 58;

test("第一次：甲进门 —— 17 字节，分数 9 和闪动数 23 都在包里", () => {
  const room = new Room(NAME, { score: SCORE, flicker: F1 });
  const jia = new Client("甲");
  const { kind, packet } = room.admit(jia);

  assert.equal(kind, "ENTER");
  assert.equal(packet.length, LEN_ENTER);
  assert.equal(packet.length, 17);

  const view = decodeFullPacket(packet);
  assert.equal(view.type, TYPE.ENTER);
  assert.equal(view.roomId, ROOM_ID);
  assert.equal(view.name, NAME);
  assert.equal(view.score, SCORE);
  assert.equal(view.flicker, F1);

  // 屏幕读数
  assert.deepEqual(jia.screen, { score: SCORE, flicker: F1 });
});

test("第二次：后进的人进门 —— 15 字节快照，只有分数 9，闪动栏空", () => {
  const room = new Room(NAME, { score: SCORE, flicker: F1 });
  const jia = new Client("甲");
  room.admit(jia);

  const late = new Client("后进的人");
  const { kind, packet } = room.admit(late);

  assert.equal(kind, "SNAPSHOT");
  assert.equal(packet.length, LEN_SNAPSHOT);
  assert.equal(packet.length, 15);

  const view = decodeFullPacket(packet);
  assert.equal(view.type, TYPE.SNAPSHOT);
  assert.equal(view.name, NAME);
  assert.equal(view.score, SCORE);
  assert.equal(view.flicker, undefined); // 闪动栏是空的
  assert.deepEqual(late.screen, { score: SCORE, flicker: null });

  // 快照的任何字节里都读不到 23 或 58
  assert.equal(containsByte(packet, F1), false);
  assert.equal(containsByte(packet, 58), false);
});

test("退回：把甲的 17 字节 ENTER 原样交给后进的人 —— 一进门就亮 23", () => {
  const room = new Room(NAME, { score: SCORE, flicker: F1 });
  const jia = new Client("甲");
  const enter = room.admit(jia).packet;

  // 路线二：后进者自己挑包，ENTER 不是进门快照
  assert.equal(pickEntryView(enter), null);

  // 服务器若错发 ENTER，后进者屏幕会提前亮 23 —— 这正是退回情形
  const wrong = new Client("后进的人");
  wrong.deliver(enter);
  assert.equal(wrong.flicker, F1); // 提前看见 23
});

test("退回：快照写成 17 字节、把闪动数 23 带上", () => {
  // 手工拼一个「多发了闪动 TLV」的 17 字节假快照
  const bad = encodeEnter({ name: NAME, score: SCORE, flicker: F1 });
  bad[0] = TYPE.SNAPSHOT; // 伪装成快照
  assert.equal(bad.length, 17);
  assert.notEqual(bad.length, LEN_SNAPSHOT); // 长度对不上
  assert.equal(containsByte(bad, F1), true);  // 23 混进来了
  assert.equal(pickEntryView(bad), null);     // 客户端拒收
});

test("第三次：闪动数 23 -> 58 —— 增量 4 字节，两个人同一拍一起变", () => {
  const room = new Room(NAME, { score: SCORE, flicker: F1 });
  const jia = new Client("甲");
  const late = new Client("后进的人");
  room.admit(jia);
  room.admit(late);

  // 变化前：甲 23，后进者空栏
  assert.deepEqual(jia.screen, { score: 9, flicker: 23 });
  assert.deepEqual(late.screen, { score: 9, flicker: null });

  const delta = room.setFlicker(F2);
  assert.equal(delta.length, LEN_DELTA);
  assert.equal(delta.length, 4);

  const d = decodeDelta(delta);
  assert.equal(d.score, SCORE); // 分数在增量里也不许丢
  assert.equal(d.flicker, F2);  // 增量只带新闪动数 58，不带 23
  assert.equal(containsByte(delta, F1), false);

  // 同一拍两块屏幕一起变成 58
  assert.deepEqual(jia.screen, { score: 9, flicker: 58 });
  assert.deepEqual(late.screen, { score: 9, flicker: 58 });
});

test("退回：增量做成 15 字节整包、把分数又写一遍 —— 长度对不上", () => {
  const fat = encodeSnapshot({ name: NAME, score: SCORE });
  assert.notEqual(fat.length, LEN_DELTA); // 15 ≠ 4
  assert.throws(() => decodeDelta(fat));  // 不是增量，解不出来
});

test("后进者没有先补一次 23：空栏直接变 58，收包序列是 SNAPSHOT 后紧跟 DELTA", () => {
  const room = new Room(NAME, { score: SCORE, flicker: F1 });
  const jia = new Client("甲");
  room.admit(jia);
  const late = new Client("后进的人");
  room.admit(late);

  const before = late.inbox.map((b) => b[0]);
  assert.deepEqual(before, [TYPE.SNAPSHOT]); // 进门只有快照，没有补发的 ENTER
  room.setFlicker(F2);
  const after = late.inbox.map((b) => b[0]);
  assert.deepEqual(after, [TYPE.SNAPSHOT, TAG.SCORE]); // 下一拍才是增量
  // 屏幕从未出现过 23
  assert.deepEqual(late.screen, { score: 9, flicker: 58 });
});

test("退回：分数被改成 58 —— 增量里分数必须仍是 9", () => {
  const bad = encodeDelta({ score: F2, flicker: F2 });
  const d = decodeDelta(bad);
  assert.notEqual(d.score, SCORE); // 分数变成了 58，退回
  assert.throws(() => {
    if (d.score !== SCORE) throw new Error("分数丢了/被改了");
  });
});

test("58 之后再进来一个人：快照仍是 15 字节、只有 9，不带当前闪动数 58", () => {
  const room = new Room(NAME, { score: SCORE, flicker: F1 });
  const jia = new Client("甲");
  const late1 = new Client("后进的人");
  room.admit(jia);
  room.admit(late1);
  room.setFlicker(F2);

  const late2 = new Client("更晚的人");
  const { kind, packet } = room.admit(late2);
  assert.equal(kind, "SNAPSHOT");
  assert.equal(packet.length, 15);
  const view = decodeFullPacket(packet);
  assert.equal(view.score, 9);
  assert.equal(view.flicker, undefined);
  assert.equal(containsByte(packet, F2), false); // 58 不写进进门快照
  assert.deepEqual(late2.screen, { score: 9, flicker: null });

  // 三人同场：两个老的 58，新的闪动栏空
  assert.equal(jia.flicker, 58);
  assert.equal(late1.flicker, 58);
  assert.equal(late2.flicker, null);
});

test("退回：58 的快照写成 17 字节、把 58 带上", () => {
  const bad = encodeEnter({ name: NAME, score: SCORE, flicker: F2 });
  bad[0] = TYPE.SNAPSHOT;
  assert.equal(bad.length, 17);
  assert.equal(containsByte(bad, 58), true);
  assert.equal(pickEntryView(bad), null);
});

test("分数 9 在三份包里都在", () => {
  const enter = encodeEnter({ name: NAME, score: SCORE, flicker: F1 });
  const snap = encodeSnapshot({ name: NAME, score: SCORE });
  const delta = encodeDelta({ score: SCORE, flicker: F2 });
  for (const [label, buf] of [["ENTER", enter], ["SNAPSHOT", snap], ["DELTA", delta]]) {
    const view = buf[0] === TAG.SCORE ? decodeDelta(buf) : decodeFullPacket(buf);
    assert.equal(view.score, 9, `${label} 里分数必须是 9`);
  }
});

test("名字按「甲」量长度：换名字，17 和 15 会一起变；增量恒为 4 字节", () => {
  const enterA = encodeEnter({ name: "甲", score: SCORE, flicker: F1 });
  const snapA = encodeSnapshot({ name: "甲", score: SCORE });
  assert.equal(enterA.length, 17);
  assert.equal(snapA.length, 15);

  const enterBB = encodeEnter({ name: "甲乙", score: SCORE, flicker: F1 });
  const snapBB = encodeSnapshot({ name: "甲乙", score: SCORE });
  assert.equal(enterBB.length, 17 + 3); // 多一个 3 字节汉字
  assert.equal(snapBB.length, 15 + 3);
  assert.equal(encodeDelta({ score: SCORE, flicker: F2 }).length, 4);
});

test("整数不折单位：23 不收成 20，58 不收成 60", () => {
  const enter = encodeEnter({ name: NAME, score: SCORE, flicker: 23 });
  const delta = encodeDelta({ score: SCORE, flicker: 58 });
  assert.equal(decodeFullPacket(enter).flicker, 23);
  assert.equal(decodeDelta(delta).flicker, 58);
  assert.notEqual(decodeDelta(delta).flicker, 60);
});

test("从甲进门到 58 只有两拍、没有第三拍", () => {
  const room = new Room(NAME, { score: SCORE, flicker: F1 });
  room.admit(new Client("甲"));
  room.admit(new Client("后进的人"));
  assert.equal(room.tick, 0);
  room.setFlicker(F2);
  assert.equal(room.tick, 1);
  assert.throws(() => room.setFlicker(F2)); // 同值不产生新拍
});
