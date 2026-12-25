import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

function startWorker(command: string, args: string[], cwd?: string) {
  const child = spawn(command, args, { cwd, stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
  const lines = createInterface({ input: child.stdout });
  let closed = false;
  let pending: ((line?: string) => void) | undefined;
  const stop = () => {
    if (closed) return;
    closed = true;
    pending?.();
    child.kill();
  };
  child.once("error", stop);
  child.stdin.once("error", stop);
  child.once("close", stop);
  lines.on("line", line => pending?.(line));
  function send(data: object) {
    return new Promise<string>((resolve, reject) => {
      const timeout = setTimeout(stop, 30000);
      pending = line => {
        pending = undefined;
        clearTimeout(timeout);
        if (line) resolve(line);
        else reject(new Error("O processo de áudio foi interrompido."));
      };
      child.stdin.write(JSON.stringify(data) + "\n", "utf8");
    });
  }
  return { send, stop, get closed() { return closed; } };
}

// Serialize requests so one line of output always belongs to the current request.
export class AudioWorker {
  private process?: ReturnType<typeof startWorker>;
  private key = "";
  private idle?: ReturnType<typeof setTimeout>;
  private queue = Promise.resolve();

  close() {
    clearTimeout(this.idle);
    this.process?.stop();
    this.process = undefined;
  }

  request(key: string, command: string, args: string[], data: object, cwd?: string) {
    const result = this.queue.then(async () => {
      clearTimeout(this.idle);
      if (!this.process || this.process.closed || this.key !== key) {
        this.close();
        this.process = startWorker(command, args, cwd);
        this.key = key;
      }
      try {
        return await this.process.send(data);
      } finally {
        this.idle = setTimeout(() => this.close(), 90000);
        this.idle.unref();
      }
    });
    this.queue = result.then(() => {}, () => {});
    return result;
  }
}

export const piperWorker = new AudioWorker();
