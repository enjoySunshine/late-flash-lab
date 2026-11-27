// 房间（服务器侧）
//
// 两种状态分开放：
//   score    —— 持久状态，每拍、每个进门的人都必须有
//   flicker  —— 闪动数，只以「本拍变化」的形式存在
//
// 关键规矩：
// 1. 第一个进房的人，进门那一拍把当前闪动数写进 ENTER 整包（那一拍的变化）。
// 2. 后进的人拿 SNAPSHOT，闪动数在发出前就拿掉——线上只有 15 字节，
//    服务器绝不把某人的 ENTER 包原样转交。
// 3. 闪动数变化时只发 4 字节 DELTA，房里所有客户端同一拍一起变。
// 4. 快照永远不补历史闪动数（不补 23），也不携带当前闪动数（不带 58）。

import {
  TYPE,
  encodeEnter,
  encodeSnapshot,
  encodeDelta,
} from "./protocol.js";

export class Room {
  constructor(name, { score = 9, flicker = 23 } = {}) {
    this.name = name;
    this.score = score;
    this.flicker = flicker;
    this.tick = 0;
    this.clients = new Map(); // id -> Client
    this.seq = 0;
  }

  nextSeq() {
    return this.seq++;
  }

  // 进门。第一个人拿 ENTER（带本拍闪动数），之后的人一律拿 SNAPSHOT。
  admit(client) {
    this.clients.set(client.id, client);
    if (this.clients.size === 1) {
      const packet = encodeEnter({
        name: this.name,
        score: this.score,
        flicker: this.flicker,
        seq: this.nextSeq(),
      });
      client.deliver(packet);
      return { kind: "ENTER", packet };
    }
    const packet = encodeSnapshot({
      name: this.name,
      score: this.score,
      seq: this.nextSeq(),
    });
    client.deliver(packet);
    return { kind: "SNAPSHOT", packet };
  }

  // 闪动数走一拍：只发 4 字节增量，房里所有人同一拍收到、一起变。
  setFlicker(next) {
    if (next === this.flicker) {
      throw new Error(`闪动数没有变化（仍是 ${next}），不产生新的一拍`);
    }
    this.tick += 1;
    this.flicker = next;
    const packet = encodeDelta({ score: this.score, flicker: next });
    for (const client of this.clients.values()) {
      client.deliver(packet);
    }
    return packet;
  }
}

export { TYPE };
