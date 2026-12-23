import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, unlinkSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
test("SQLite • перезапуск процесса и отдельная резервная копия", () => {
  const dir = mkdtempSync(join(tmpdir(), "stalzone-"));
  const run = (name, code) =>
    execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        "import {get,put,db} from './core.js';import {backup} from 'node:sqlite';" +
          code +
          ";db.close()",
      ],
      {
        env: {
          ...process.env,
          BOT_DB: join(dir, name),
          COPY: join(dir, "copy.sqlite"),
        },
        encoding: "utf8",
      },
    ).trim();
  try {
    run(
      "test.sqlite",
      "put('g','ticket','1',{author:'123'});await backup(db,process.env.COPY)",
    );
    for (const name of ["test.sqlite", "copy.sqlite"])
      assert.equal(
        run(name, "console.log(get('g','ticket','1').author)"),
        "123",
      );
  } finally {
    for (const name of ["test.sqlite", "copy.sqlite"])
      for (const suffix of ["", "-wal", "-shm"])
        try {
          unlinkSync(join(dir, name + suffix));
        } catch (e) {
          if (e.code !== "ENOENT") throw e;
        }
    rmdirSync(dir);
  }
});
