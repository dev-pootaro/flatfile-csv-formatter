import iconv from "iconv-lite";
import { parseCsv, stringifyCsv } from "./csv";
import type { FlatFileField, FlatFileRecordSchema } from "./schema";

export interface ConvertOptions {
  /** 省略時はスキーマの encoding。 */
  csvEncoding?: string;
  /** 省略時は LF。 */
  newline?: "\n" | "\r\n";
  /**
   * 出力 CSV のヘッダー。
   * field は IF の項目名、alias は csvAliases の先頭。
   */
  csvHeader?: "field" | "alias";
}

/** 項目名をキーにした 1 レコード。値は桁埋め前の文字列。 */
export type FlatFileRecord = Record<string, string>;

function encodingOf(schema: FlatFileRecordSchema, options?: ConvertOptions): string {
  return options?.csvEncoding ?? schema.encoding;
}

function label(field: FlatFileField): string {
  return field.title === field.name ? field.name : `${field.title}（${field.name}）`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 埋め文字を両端から除く。氏名中の全角スペースは残す。 */
export function trimPad(value: string, padChar: string): string {
  let start = 0;
  let end = value.length;
  while (start < end && value[start] === padChar) start++;
  while (end > start && value[end - 1] === padChar) end--;
  return value.slice(start, end);
}

function logicalValue(value: string, field: FlatFileField, schema: FlatFileRecordSchema): string {
  const trimmed = trimPad(value, schema.padChar);
  if (field.attribute === "int" && !/^[0-9]*$/.test(trimmed)) {
    throw new Error(`${label(field)} は数字である必要があります: ${JSON.stringify(trimmed)}`);
  }
  return trimmed;
}

function encodeField(value: string, field: FlatFileField, schema: FlatFileRecordSchema): Buffer {
  const text = logicalValue(value, field, schema);
  const encoded = iconv.encode(text, schema.encoding);
  if (encoded.length > field.length) {
    throw new Error(
      `${label(field)} は ${field.length} バイト以内です（${schema.encoding} で ${encoded.length} バイト）`,
    );
  }
  const out = Buffer.alloc(field.length, schema.padByte);
  encoded.copy(out);
  return out;
}

function decodeField(bytes: Buffer, field: FlatFileField, schema: FlatFileRecordSchema): string {
  let start = 0;
  let end = bytes.length;
  while (start < end && bytes[start] === schema.padByte) start++;
  while (end > start && bytes[end - 1] === schema.padByte) end--;
  const content = bytes.subarray(start, end);
  const text = iconv.decode(content, schema.encoding);
  if (!iconv.encode(text, schema.encoding).equals(content)) {
    throw new Error(`${label(field)} を ${schema.encoding} として解釈できません`);
  }
  if (field.attribute === "int" && !/^[0-9]*$/.test(text)) {
    throw new Error(`${label(field)} は数字である必要があります: ${JSON.stringify(text)}`);
  }
  return text;
}

export function recordsToFlatFile(records: readonly FlatFileRecord[], schema: FlatFileRecordSchema): Buffer {
  const parts: Buffer[] = [];
  for (let index = 0; index < records.length; index++) {
    const record = records[index];
    const chunks: Buffer[] = [];
    try {
      for (const field of schema.fields) {
        if (!Object.prototype.hasOwnProperty.call(record, field.name)) {
          throw new Error(`${field.name} がありません`);
        }
        chunks.push(encodeField(record[field.name] ?? "", field, schema));
      }
    } catch (error) {
      throw new Error(`${index + 1} 件目: ${errorMessage(error)}`);
    }
    parts.push(Buffer.concat(chunks));
  }
  return parts.length === 0 ? Buffer.alloc(0) : Buffer.concat(parts);
}

export function flatFileToRecords(flat: Buffer, schema: FlatFileRecordSchema): FlatFileRecord[] {
  if (flat.length % schema.recordLength !== 0) {
    throw new Error(
      `フラットファイルの長さ ${flat.length} はレコード長 ${schema.recordLength} の倍数ではありません`,
    );
  }

  const count = flat.length / schema.recordLength;
  const records: FlatFileRecord[] = [];
  for (let index = 0; index < count; index++) {
    const recordBytes = flat.subarray(index * schema.recordLength, (index + 1) * schema.recordLength);
    const record: FlatFileRecord = {};
    let offset = 0;
    try {
      for (const field of schema.fields) {
        record[field.name] = decodeField(recordBytes.subarray(offset, offset + field.length), field, schema);
        offset += field.length;
      }
    } catch (error) {
      throw new Error(`${index + 1} 件目: ${errorMessage(error)}`);
    }
    records.push(record);
  }
  return records;
}

function headerName(field: FlatFileField, mode: "field" | "alias"): string {
  if (mode === "alias") return field.csvAliases[0] ?? field.name;
  return field.name;
}

function columnIndexes(headers: readonly string[], schema: FlatFileRecordSchema): number[] {
  const byName = new Map<string, number>();
  schema.fields.forEach((field, index) => {
    for (const name of [field.name, ...field.csvAliases]) {
      if (byName.has(name)) {
        throw new Error(`列名 "${name}" がスキーマ内で重複しています`);
      }
      byName.set(name, index);
    }
  });

  const fieldToColumn = new Array<number>(schema.fields.length).fill(-1);
  headers.forEach((header, column) => {
    const fieldIndex = byName.get(header);
    if (fieldIndex === undefined) {
      throw new Error(`CSV の列 "${header}" はスキーマにありません`);
    }
    if (fieldToColumn[fieldIndex] !== -1) {
      throw new Error(`列 ${schema.fields[fieldIndex].name} が CSV ヘッダー内で重複しています`);
    }
    fieldToColumn[fieldIndex] = column;
  });

  for (let index = 0; index < schema.fields.length; index++) {
    if (fieldToColumn[index] === -1) {
      throw new Error(`CSV に列 ${schema.fields[index].name} がありません`);
    }
  }
  return fieldToColumn;
}

function decodeCsvText(csv: Buffer | string, encoding: string): string {
  if (typeof csv === "string") {
    return csv.charCodeAt(0) === 0xfeff ? csv.slice(1) : csv;
  }
  if ((encoding === "utf8" || encoding === "utf-8") && csv[0] === 0xef && csv[1] === 0xbb && csv[2] === 0xbf) {
    return csv.subarray(3).toString("utf8");
  }
  return iconv.decode(csv, encoding);
}

export function csvToRecords(
  csv: Buffer | string,
  schema: FlatFileRecordSchema,
  options?: ConvertOptions,
): FlatFileRecord[] {
  const table = parseCsv(decodeCsvText(csv, encodingOf(schema, options)));
  if (table.length === 0 || (table.length === 1 && table[0].length === 1 && table[0][0] === "")) {
    throw new Error("CSV にヘッダー行がありません");
  }

  const headers = table[0];
  const fieldToColumn = columnIndexes(headers, schema);
  const records: FlatFileRecord[] = [];
  for (let rowIndex = 1; rowIndex < table.length; rowIndex++) {
    const row = table[rowIndex];
    if (row.length !== headers.length) {
      throw new Error(`${rowIndex + 1} 行目の列数が ${row.length} です（ヘッダーは ${headers.length}）`);
    }
    const record: FlatFileRecord = {};
    try {
      schema.fields.forEach((field, index) => {
        record[field.name] = logicalValue(row[fieldToColumn[index]] ?? "", field, schema);
      });
    } catch (error) {
      throw new Error(`${rowIndex + 1} 行目: ${errorMessage(error)}`);
    }
    records.push(record);
  }
  return records;
}

export function recordsToCsv(
  records: readonly FlatFileRecord[],
  schema: FlatFileRecordSchema,
  options?: ConvertOptions,
): string {
  const mode = options?.csvHeader ?? "field";
  const newline = options?.newline ?? "\n";
  const rows: string[][] = [schema.fields.map((field) => headerName(field, mode))];
  for (let index = 0; index < records.length; index++) {
    const record = records[index];
    try {
      rows.push(
        schema.fields.map((field) => {
          if (!Object.prototype.hasOwnProperty.call(record, field.name)) {
            throw new Error(`${field.name} がありません`);
          }
          return logicalValue(record[field.name] ?? "", field, schema);
        }),
      );
    } catch (error) {
      throw new Error(`${index + 1} 件目: ${errorMessage(error)}`);
    }
  }
  return stringifyCsv(rows, newline);
}

export function csvToFlatFile(
  csv: Buffer | string,
  schema: FlatFileRecordSchema,
  options?: ConvertOptions,
): Buffer {
  return recordsToFlatFile(csvToRecords(csv, schema, options), schema);
}

export function flatFileToCsv(flat: Buffer, schema: FlatFileRecordSchema, options?: ConvertOptions): Buffer {
  return iconv.encode(recordsToCsv(flatFileToRecords(flat, schema), schema, options), encodingOf(schema, options));
}
