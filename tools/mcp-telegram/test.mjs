// Kiểm MCP leandms-telegram tại máy: node test.mjs   (thêm --live để gọi thật project thử, cần file cấu hình)
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { callTool, target, TOOL_DEFS } from "./server.mjs";

let pass = 0, fail = 0;
async function t(name, fn) {
  try { await fn(); pass++; console.log("  ĐẠT ", name); }
  catch (e) { fail++; console.log("  HỎNG", name, "\n       ", e.message); }
}

const URL_THU = "https://myvlsvmilivhllluiazr.supabase.co/functions/v1/telegram-bot";
const cfg = { THU_URL: URL_THU, THU_WORKER_SECRET: "s-thu", THAT_URL: URL_THU.replace("myvls", "seqag"), THAT_WORKER_SECRET: "s-that" };
function fakeFetch(log, response = [], status = 200) {
  return async (url, init) => { log.push({ url, init, body: JSON.parse(init.body) }); return { ok: status < 400, status, text: async () => JSON.stringify(response) }; };
}

await t("có đủ 3 công cụ", () => assert.deepEqual(TOOL_DEFS.map((x) => x.name), ["lay_cau_hoi", "tra_cuu", "tra_loi"]));
await t("mặc định gọi dữ liệu thật, gửi khoá trong header", async () => {
  const log = []; await callTool("lay_cau_hoi", {}, { fetch: fakeFetch(log), cfg });
  assert.match(log[0].url, /seqag.*\?task=worker$/);
  assert.equal(log[0].init.headers["x-leandms-worker"], "s-that");
  assert.deepEqual(log[0].body, { action: "take", limit: 1 });
});
await t("moi_truong thu gọi project thử", async () => {
  const log = []; await callTool("lay_cau_hoi", { moi_truong: "thu" }, { fetch: fakeFetch(log), cfg });
  assert.match(log[0].url, /myvls/); assert.equal(log[0].init.headers["x-leandms-worker"], "s-thu");
});
await t("tra_cuu gửi id câu hỏi, không có chat_id", async () => {
  const log = []; await callTool("tra_cuu", { id: 7, loai: "sold", q: "bơm" }, { fetch: fakeFetch(log, {}), cfg });
  assert.deepEqual(log[0].body, { action: "tool", id: 7, tool: "sold", q: "bơm" });
  assert.equal("chat_id" in log[0].body, false);
});
await t("tra_cuu chặn loai lạ", () => assert.rejects(callTool("tra_cuu", { id: 1, loai: "sql" }, { fetch: fakeFetch([]), cfg }), /loai phải/));
await t("tra_cuu chặn id không hợp lệ", () => assert.rejects(callTool("tra_cuu", { id: "1 or 1=1", loai: "my" }, { fetch: fakeFetch([]), cfg }), /id phải/));
await t("tra_loi cần nội dung hoặc bo_qua", () => assert.rejects(callTool("tra_loi", { id: 1 }, { fetch: fakeFetch([]), cfg }), /Thiếu noi_dung/));
await t("tra_loi bo_qua gửi skip", async () => {
  const log = []; await callTool("tra_loi", { id: 3, bo_qua: true }, { fetch: fakeFetch(log, { ok: true }), cfg });
  assert.deepEqual(log[0].body, { action: "answer", id: 3, text: "", skip: true });
});
await t("tra_loi chặn câu quá dài", () => assert.rejects(callTool("tra_loi", { id: 1, noi_dung: "x".repeat(3501) }, { fetch: fakeFetch([]), cfg }), /3500/));
await t("thiếu cấu hình báo lỗi rõ", () => assert.throws(() => target({}, "that"), /Chưa cấu hình/));
await t("chặn URL không phải Supabase", () => assert.throws(() => target({ THAT_URL: "https://evil.example/x", THAT_WORKER_SECRET: "a" }, "that"), /không đúng dạng/));
await t("lỗi máy chủ không lộ khoá", async () => {
  const err = await callTool("lay_cau_hoi", {}, { fetch: fakeFetch([], { error: "Không được phép" }, 403), cfg }).catch((e) => e);
  assert.match(err.message, /403/); assert.doesNotMatch(err.message, /s-that/);
});

// Giao thức stdio: initialize, tools/list, tools/call lỗi trả isError (không làm sập)
await t("stdio: initialize + tools/list + tools/call", async () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const p = spawn(process.execPath, [join(here, "server.mjs")], { env: { ...process.env, LEANDMS_TELEGRAM_ENV: "/nonexistent" } });
  const lines = []; let buf = "";
  p.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { lines.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1); } });
  const send = (o) => p.stdin.write(JSON.stringify(o) + "\n");
  send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } });
  send({ jsonrpc: "2.0", method: "notifications/initialized" });
  send({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  send({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "lay_cau_hoi", arguments: {} } });
  for (let k = 0; k < 50 && lines.length < 3; k++) await new Promise((r) => setTimeout(r, 40));
  p.kill();
  assert.equal(lines[0].result.serverInfo.name, "leandms-telegram");
  assert.equal(lines[1].result.tools.length, 3);
  assert.equal(lines[2].result.isError, true);
  assert.match(lines[2].result.content[0].text, /Chưa cấu hình/);
});

if (process.argv.includes("--live")) {
  await t("live: lay_cau_hoi trên project thử", async () => {
    const r = await callTool("lay_cau_hoi", { moi_truong: "thu" });
    assert.ok(Array.isArray(r), "phải trả mảng");
  });
}

console.log(`\nKết quả: ${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
