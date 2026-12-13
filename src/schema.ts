import fs from "fs";
import iconv from "iconv-lite";

export interface FlatFileField {
  /** IF の項目名。CSV の既定ヘッダーにも使う。 */
  name: string;
  /** 日本語項目名。 */
  title: string;
  attribute: "char" | "int";
  /** CP932 などのバイト長。 */
  length: number;
  order: number;
  /** 読み取り時に受け付ける別名。既存 CSV の列名など。 */
  csvAliases: string[];
}

export interface FlatFileRecordSchema {
  id?: string;
  title?: string;
  encoding: string;
  recordLength: number;
  /** 不足桁を埋める文字。1 バイトにエンコードできること。 */
  padChar: string;
  padByte: number;
  fields: FlatFileField[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireString(value: unknown, label: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`${label} は空でない文字列である必要があります`);
  }
  return value;
}

function requirePositiveInt(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
    throw new Error(`${label} は正の整数である必要があります`);
  }
  return value;
}

export function loadRecordSchema(input: unknown): FlatFileRecordSchema {
  if (!isRecord(input)) {
    throw new Error("JSON Schema はオブジェクトである必要があります");
  }

  const flat = input["x-flatfile"];
  if (!isRecord(flat)) {
    throw new Error("JSON Schema に x-flatfile（encoding, recordLength）がありません");
  }

  const encoding = requireString(flat.encoding, "x-flatfile.encoding");
  if (!iconv.encodingExists(encoding)) {
    throw new Error(`未対応の文字コードです: ${encoding}`);
  }

  const recordLength = requirePositiveInt(flat.recordLength, "x-flatfile.recordLength");
  if (flat.pad !== undefined && flat.pad !== "end") {
    throw new Error('x-flatfile.pad は "end"（末尾埋め）だけに対応しています');
  }

  const padChar = flat.padChar === undefined ? " " : requireString(flat.padChar, "x-flatfile.padChar");
  const padEncoded = iconv.encode(padChar, encoding);
  if (padEncoded.length !== 1) {
    throw new Error(`padChar は ${encoding} で 1 バイトである必要があります`);
  }

  if (!isRecord(input.properties)) {
    throw new Error("JSON Schema に properties がありません");
  }

  const fields: FlatFileField[] = [];
  for (const [name, definition] of Object.entries(input.properties)) {
    if (!isRecord(definition)) {
      throw new Error(`${name} の定義がオブジェクトではありません`);
    }
    const fieldFlat = definition["x-flatfile"];
    if (!isRecord(fieldFlat)) {
      throw new Error(`${name} に x-flatfile（order, attribute, length）がありません`);
    }

    const attribute = fieldFlat.attribute;
    if (attribute !== "char" && attribute !== "int") {
      throw new Error(`${name} の attribute は char または int である必要があります`);
    }

    const aliases = fieldFlat.csvAliases ?? [];
    if (!Array.isArray(aliases) || aliases.some((alias) => typeof alias !== "string" || alias.length === 0)) {
      throw new Error(`${name} の csvAliases は空でない文字列の配列である必要があります`);
    }

    fields.push({
      name,
      title: typeof definition.title === "string" && definition.title.length > 0 ? definition.title : name,
      attribute,
      length: requirePositiveInt(fieldFlat.length, `${name} の length`),
      order: requirePositiveInt(fieldFlat.order, `${name} の order`),
      csvAliases: aliases,
    });
  }

  if (fields.length === 0) {
    throw new Error("properties に項目がありません");
  }

  fields.sort((a, b) => a.order - b.order);
  const orders = new Set<number>();
  const names = new Set<string>();
  let total = 0;
  for (const field of fields) {
    if (orders.has(field.order)) {
      throw new Error(`order ${field.order} が重複しています`);
    }
    orders.add(field.order);
    for (const column of [field.name, ...field.csvAliases]) {
      if (names.has(column)) {
        throw new Error(`列名 "${column}" が重複しています`);
      }
      names.add(column);
    }
    total += field.length;
  }

  if (total !== recordLength) {
    throw new Error(`項目長の合計 ${total} が recordLength ${recordLength} と一致しません`);
  }

  return {
    id: typeof input.$id === "string" ? input.$id : undefined,
    title: typeof input.title === "string" ? input.title : undefined,
    encoding,
    recordLength,
    padChar,
    padByte: padEncoded[0],
    fields,
  };
}

export function loadSchemaFromFile(filePath: string): FlatFileRecordSchema {
  let text: string;
  try {
    text = fs.readFileSync(filePath, "utf8");
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`JSON Schema を開けません (${filePath}): ${message}`);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`JSON Schema の JSON が不正です (${filePath}): ${message}`);
  }
  return loadRecordSchema(parsed);
}
