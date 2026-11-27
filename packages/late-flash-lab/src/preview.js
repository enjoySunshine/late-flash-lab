// 预览：左边甲，右边后进的人。跑法：node src/preview.js
//
//   左边（甲）：进门 23 —— 下一拍 58
//   右边（后进）：进门闪动栏空、分数 9 —— 下一拍直接 58（从不闪 23）

import { Room } from "./room.js";
import { Client } from "./client.js";
import {
  LEN_ENTER,
  LEN_SNAPSHOT,
  LEN_DELTA,
  decodeFullPacket,
  decodeDelta,
} from "./protocol.js";

const NAME = "甲";

function cell(v) {
  return v === null ? "—（空栏）" : String(v);
}

function panel(title, screens) {
  const width = 26;
  const line = (s) => `| ${s.padEnd(width - 4)} |`;
  const bar = "+" + "-".repeat(width - 2) + "+";
  const rows = [
    bar,
    line(title),
    bar,
    ...screens.map((s) => line(`分数 ${cell(s.score)}  闪动 ${cell(s.flicker)}`)),
    bar,
  ];
  return rows;
}

function dump(label, buf) {
  const hex = [...buf].map((b) => b.toString(16).padStart(2, "0")).join(" ");
  return `${label}（${buf.length} 字节）: ${hex}`;
}

const room = new Room(NAME, { score: 9, flicker: 23 });
const jia = new Client("甲");
const late = new Client("后进的人");

const enter = room.admit(jia).packet;          // 第一次：17 字节
const snap = room.admit(late).packet;          // 第二次：15 字节
const tick0 = {
  jia: { ...jia.screen },
  late: { ...late.screen },
};

const delta = room.setFlicker(58);             // 第三次：4 字节增量
const tick1 = {
  jia: { ...jia.screen },
  late: { ...late.screen },
};

// 更晚的第三人：当前已 58，进门快照仍只有 9
const late2 = new Client("更晚的人");
const snap2 = room.admit(late2).packet;

const left = panel("左边：甲", [tick0.jia, tick1.jia]);
const right = panel("右边：后进的人", [tick0.late, tick1.late]);
left.forEach((row, i) => console.log(row + "   " + right[i]));

console.log("\n门口三次对包（长度必须是 17、15、4）：");
console.log(" ", dump("① ENTER   ", enter), "→", JSON.stringify(decodeFullPacket(enter)));
console.log(" ", dump("② SNAPSHOT", snap), "→", JSON.stringify(decodeFullPacket(snap)));
console.log(" ", dump("③ DELTA   ", delta), "→", JSON.stringify(decodeDelta(delta)));
console.log(`  长度核对：${[enter.length, snap.length, delta.length].join(" / ")} = ${LEN_ENTER} / ${LEN_SNAPSHOT} / ${LEN_DELTA}`);

console.log("\n更晚的第三人（房里已是 58）：");
console.log(" ", dump("  SNAPSHOT", snap2), "→ 屏幕", JSON.stringify(late2.screen));
console.log(`  三人闪动栏：甲=${jia.flicker}，后进=${late.flicker}，更晚=${cell(late2.flicker)}`);

// 自检：预览的每一拍都不许违反题规
const assert = (cond, msg) => {
  if (!cond) {
    console.error("退回：" + msg);
    process.exit(1);
  }
};
assert(enter.length === 17 && snap.length === 15 && delta.length === 4, "三次长度不对");
assert(tick0.jia.flicker === 23 && tick0.late.flicker === null, "进门画面不对");
assert(tick1.jia.flicker === 58 && tick1.late.flicker === 58, "没有同拍一起变 58");
assert(tick0.late.score === 9 && tick1.late.score === 9, "分数丢了");
assert(!snap.includes(23) && !snap.includes(58) && !snap2.includes(58), "快照漏了闪动数");
console.log("\n全部通过，没有退回。");
