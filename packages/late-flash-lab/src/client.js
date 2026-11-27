// 客户端（屏幕）
//
// 屏幕上两栏：
//   score   分数，进门就有，之后每拍都不许丢
//   flicker 闪动栏，进门时可能是空的（null）；只有增量能把它点亮
//
// 题目允许两条进门路线，本文件两条都实现，结果一致：
//   路线一（服务器发出前拿掉）：Room 直接发 15 字节 SNAPSHOT，见 room.js
//   路线二（客户端自己挑包）：pickEntryView 只认 SNAPSHOT；
//          若有人把甲的 17 字节 ENTER 原样塞来，当场拒收，绝不让 23 亮起来

import {
  TYPE,
  TAG,
  decodeFullPacket,
  decodeDelta,
} from "./protocol.js";

let nextId = 0;

export class Client {
  constructor(label) {
    this.id = nextId++;
    this.label = label;
    this.score = null;
    this.flicker = null; // 空栏
    this.inbox = [];     // 收到的原始包，留着给门口的人核对字节
  }

  // 屏幕读数
  get screen() {
    return { score: this.score, flicker: this.flicker };
  }

  deliver(buf) {
    this.inbox.push(buf);
    const head = buf[0];
    if (head === TYPE.ENTER || head === TYPE.SNAPSHOT) {
      const view = decodeFullPacket(buf);
      this.score = view.score;
      if (head === TYPE.ENTER) {
        // 只有真正赶上进门那一拍的第一个人，才该收到 ENTER
        this.flicker = view.flicker;
      }
      // SNAPSHOT 里本就没有闪动字段：空栏保持空，不补 23
      return;
    }
    if (head === TAG.SCORE) {
      const delta = decodeDelta(buf);
      // 同一拍一起更新：分数照旧是 9，闪动栏从空栏直接变成新值
      this.score = delta.score;
      this.flicker = delta.flicker;
      return;
    }
    throw new TypeError(`客户端不认识的包：首字节 ${head}`);
  }
}

// 路线二：后进者自己挑进门包。
// 只把 SNAPSHOT（15 字节、无闪动字段）当成进门画面；
// 拿到 ENTER（17 字节、带着 23）一律拒收——进门画面只能有分数。
export function pickEntryView(buf) {
  if (buf[0] !== TYPE.SNAPSHOT) {
    return null; // 不是进门快照，不拿它当进门画面
  }
  const view = decodeFullPacket(buf);
  if (view.flicker !== undefined) {
    return null; // 快照里混进了闪动数，拒收
  }
  return view;
}
