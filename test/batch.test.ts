import assert from "assert/strict";
import { spawnSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { describe, it } from "node:test";
import { convertDirectory, outputRelativePath } from "../src/batch";
import { batchDirectories, loadDotEnv } from "../src/env";
import { loadSchemaFromFile } from "../src/index";

const projectRoot = path.join(__dirname, "..");

function writeSchema(directory: string): string {
  const schemaPath = path.join(directory, "example.schema.json");
  fs.writeFileSync(
    schemaPath,
    JSON.stringify({
      title: "demo",
      type: "object",
      "x-flatfile": { encoding: "cp932", recordLength: 6, pad: "end", padChar: " " },
      properties: {
        CODE: { title: "コード", type: "string", "x-flatfile": { order: 1, attribute: "char", length: 4 } },
        QTY: { title: "件数", type: "string", "x-flatfile": { order: 2, attribute: "int", length: 2 } },
      },
    }),
  );
  return schemaPath;
}

describe("batch conversion", () => {
  it("reads .env without overriding variables already set", () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "flatfile-env-"));
    const filePath = path.join(directory, ".env");
    fs.writeFileSync(filePath, "INPUT_DIR=from-file\nOUTPUT_DIR=\"out dir\"\nexport KEEP=yes\n# comment\n\n");
    const env: NodeJS.ProcessEnv = { INPUT_DIR: "already" };
    loadDotEnv(filePath, env);
    assert.equal(env.INPUT_DIR, "already");
    assert.equal(env.OUTPUT_DIR, "out dir");
    assert.equal(env.KEEP, "yes");
    assert.equal(batchDirectories({}), undefined);
    assert.throws(() => batchDirectories({ INPUT_DIR: "in" }), /両方指定/);
  });

  it("names outputs and converts every file under INPUT_DIR", () => {
    assert.equal(outputRelativePath("a.csv", "csv-to-flat"), "a");
    assert.equal(outputRelativePath(path.join("sub", "b.CSV"), "csv-to-flat"), path.join("sub", "b"));
    assert.equal(outputRelativePath("plain", "flat-to-csv"), "plain.csv");

    const root = fs.mkdtempSync(path.join(os.tmpdir(), "flatfile-batch-"));
    const inputDir = path.join(root, "in");
    const outputDir = path.join(root, "out");
    fs.mkdirSync(path.join(inputDir, "nested"), { recursive: true });
    fs.writeFileSync(path.join(inputDir, "one.csv"), "CODE,QTY\nAB,7\n", "utf8");
    fs.writeFileSync(path.join(inputDir, "nested", "two.csv"), "CODE,QTY\nCD,8\n", "utf8");
    fs.writeFileSync(path.join(inputDir, ".hidden.csv"), "CODE,QTY\nZZ,1\n", "utf8");

    const schema = loadSchemaFromFile(writeSchema(root));
    const converted = convertDirectory("csv-to-flat", inputDir, outputDir, schema, { csvEncoding: "utf8" });
    assert.deepEqual(
      converted.map((file) => file.outputPath).sort(),
      [path.join(outputDir, "nested", "two"), path.join(outputDir, "one")].sort(),
    );
    assert.equal(fs.readFileSync(path.join(outputDir, "one")).toString("hex"), "414220203720");
    assert.equal(fs.existsSync(path.join(outputDir, ".hidden")), false);

    const csvDir = path.join(root, "csv");
    convertDirectory("flat-to-csv", outputDir, csvDir, schema, { csvEncoding: "utf8" });
    assert.equal(fs.readFileSync(path.join(csvDir, "one.csv"), "utf8"), "CODE,QTY\nAB,7\n");
    assert.equal(fs.readFileSync(path.join(csvDir, "nested", "two.csv"), "utf8"), "CODE,QTY\nCD,8\n");
  });

  it("converts a directory from the CLI when .env sets both directories", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "flatfile-cli-"));
    const inputDir = path.join(root, "in");
    const outputDir = path.join(root, "out");
    fs.mkdirSync(inputDir);
    fs.writeFileSync(path.join(inputDir, "one.csv"), "CODE,QTY\nAB,7\n", "utf8");
    const schemaPath = writeSchema(root);
    fs.writeFileSync(path.join(root, ".env"), `INPUT_DIR=${inputDir}\nOUTPUT_DIR=${outputDir}\n`);

    const env = { ...process.env };
    delete env.INPUT_DIR;
    delete env.OUTPUT_DIR;
    const result = spawnSync(
      process.execPath,
      [path.join(projectRoot, "node_modules/tsx/dist/cli.mjs"), path.join(projectRoot, "src/cli.ts"), "csv-to-flat", schemaPath, "--encoding", "utf8"],
      { cwd: root, encoding: "utf8", env },
    );
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /1 ファイルを変換しました/);
    assert.equal(fs.readFileSync(path.join(outputDir, "one")).toString("hex"), "414220203720");
  });
});
