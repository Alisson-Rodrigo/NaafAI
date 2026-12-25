import { expect, it } from "vitest";
import { AudioWorker } from "../src/core/audio-worker";

// A disposable, line-delimited process exercises the same queue as Piper, without playing sound.
const program = [
  "-e",
  'let n = 0; require("node:readline").createInterface({ input: process.stdin }).on("line", l => {' +
  'const item = JSON.parse(l); if (item.crash) process.exit(1); console.log(JSON.stringify([++n, item.text])); });',
];

it("reuses a worker, isolates concurrent requests and reloads when the model changes", async () => {
  const worker = new AudioWorker();
  try {
    const send = (key: string, text: string) => worker.request(key, process.execPath, program, { text }).then(JSON.parse);
    expect(await Promise.all([send("faber", "A\nB"), send("faber", "Dragão"), send("jeff", "C")]))
      .toEqual([[1, "A\nB"], [2, "Dragão"], [1, "C"]]);
  } finally { worker.close(); }
});

it("recovers on the next request after a synthesis process exits", async () => {
  const worker = new AudioWorker();
  try {
    await expect(worker.request("one", process.execPath, program, { crash: true })).rejects.toThrow();
    const reply = await worker.request("one", process.execPath, program, { text: "ok" });
    expect(JSON.parse(reply)).toEqual([1, "ok"]);
  } finally { worker.close(); }
});
