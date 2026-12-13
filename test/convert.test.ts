import assert from "assert/strict";
import fs from "fs";
import path from "path";
import { describe, it } from "node:test";
import iconv from "iconv-lite";
import {
  csvToFlatFile,
  csvToRecords,
  flatFileToCsv,
  flatFileToRecords,
  loadRecordSchema,
  recordsToFlatFile,
  type FlatFileRecord,
  type FlatFileRecordSchema,
} from "../src/index";

const fixtureDir = path.join(__dirname, "fixtures");
const flatPath = path.join(fixtureDir, "sample.flat");
const csvPath = path.join(fixtureDir, "sample.csv");

const demoSchema = loadRecordSchema({
  title: "demo",
  type: "object",
  "x-flatfile": { encoding: "cp932", recordLength: 26, pad: "end", padChar: " " },
  properties: {
    CODE: {
      title: "コード",
      type: "string",
      "x-flatfile": { order: 1, attribute: "char", length: 4, csvAliases: ["code"] },
    },
    QTY: {
      title: "件数",
      type: "string",
      "x-flatfile": { order: 2, attribute: "int", length: 2 },
    },
    NAME: {
      title: "氏名",
      type: "string",
      "x-flatfile": { order: 3, attribute: "char", length: 20 },
    },
  },
});

function assertBufferEqual(actual: Buffer, expected: Buffer): void {
  if (actual.equals(expected)) return;
  const length = Math.min(actual.length, expected.length);
  let index = 0;
  while (index < length && actual[index] === expected[index]) index++;
  assert.fail(
    `bytes differ at ${index} (actual ${actual.length}, expected ${expected.length}) ` +
      `actual=${actual.subarray(index, index + 24).toString("hex")} ` +
      `expected=${expected.subarray(index, index + 24).toString("hex")}`,
  );
}

function emptyRecord(schema: FlatFileRecordSchema, overrides: Partial<FlatFileRecord> = {}): FlatFileRecord {
  const record: FlatFileRecord = {};
  for (const field of schema.fields) record[field.name] = "";
  return { ...record, ...overrides };
}

function fieldOffset(schema: FlatFileRecordSchema, name: string): number {
  let offset = 0;
  for (const field of schema.fields) {
    if (field.name === name) return offset;
    offset += field.length;
  }
  throw new Error(name);
}

describe("converter", () => {
  it("pads short values with trailing half-width spaces and keeps leading zeros", () => {
    const offset = fieldOffset(demoSchema, "QTY");
    const padded = recordsToFlatFile([emptyRecord(demoSchema, { QTY: "1" })], demoSchema);
    assert.equal(padded.length, 26);
    assert.equal(padded[offset], 0x31);
    assert.equal(padded[offset + 1], 0x20);

    const kept = recordsToFlatFile([emptyRecord(demoSchema, { QTY: "03" })], demoSchema);
    assert.equal(kept[offset], 0x30);
    assert.equal(kept[offset + 1], 0x33);
  });

  it("keeps an ideographic space inside the name and rejects an overlong name", () => {
    const name = "あ　い";
    const flat = recordsToFlatFile([emptyRecord(demoSchema, { NAME: name })], demoSchema);
    const offset = fieldOffset(demoSchema, "NAME");
    const field = flat.subarray(offset, offset + 20);
    assert.equal(iconv.decode(field, "cp932").replace(/ +$/, ""), name);
    assert.equal(field[field.length - 1], 0x20);
    assert.equal(flatFileToRecords(flat, demoSchema)[0].NAME, name);

    assert.throws(
      () => recordsToFlatFile([emptyRecord(demoSchema, { NAME: "あ".repeat(11) })], demoSchema),
      /20 バイト以内/,
    );
  });

  it("rejects a non-numeric int, a bad record length, and an unknown column", () => {
    assert.throws(() => recordsToFlatFile([emptyRecord(demoSchema, { QTY: "A" })], demoSchema), /数字/);
    assert.throws(() => flatFileToRecords(Buffer.alloc(10), demoSchema), /倍数/);
    assert.throws(() => csvToRecords("foo,bar\n1,2\n", demoSchema), /スキーマにありません/);
  });

  it("quotes commas inside a field and accepts an alias header", () => {
    const records = [emptyRecord(demoSchema, { CODE: "AB", QTY: "1", NAME: "山田,太郎" })];
    const csv = iconv.decode(flatFileToCsv(recordsToFlatFile(records, demoSchema), demoSchema), "cp932");
    assert.match(csv, /^CODE,QTY,NAME\n/);
    assert.match(csv, /"山田,太郎"/);
    assert.equal(csvToRecords(csv, demoSchema)[0].NAME, "山田,太郎");

    const aliasCsv = iconv.decode(
      flatFileToCsv(recordsToFlatFile(records, demoSchema), demoSchema, { csvHeader: "alias" }),
      "cp932",
    );
    assert.match(aliasCsv, /^code,QTY,NAME\n/);
    assert.equal(csvToRecords(aliasCsv, demoSchema)[0].CODE, "AB");
  });
});

describe("sample fixtures", () => {
  it("round-trips the original sample flat file and csv", () => {
    const flat = fs.readFileSync(flatPath);
    const csv = fs.readFileSync(csvPath);

    const fromFlat = flatFileToRecords(flat, demoSchema);
    const fromCsv = csvToRecords(csv, demoSchema);
    assert.equal(fromFlat.length, 2);
    assert.deepEqual(fromFlat, fromCsv);
    assertBufferEqual(csvToFlatFile(csv, demoSchema), flat);
    assertBufferEqual(csvToFlatFile(flatFileToCsv(flat, demoSchema), demoSchema), flat);

    assert.equal(fromFlat[0].CODE, "AB");
    assert.equal(fromFlat[0].QTY, "07");
    assert.equal(fromFlat[0].NAME, "山田\u3000太郎");
    assert.equal(fromFlat[1].CODE, "CD");
    assert.equal(fromFlat[1].QTY, "1");
    assert.equal(fromFlat[1].NAME, "Suzuki");
  });
});
