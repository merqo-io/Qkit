import { centsToDollarString, csvCell, parseDollarsToCents } from "@merqo/ui";
import type { MenuItemFormInput } from "./schemas";
import type { OptionGroup } from "./types";
import { spreadsheetText } from "./spreadsheet-text";
import { OPTION_CODE_MAX } from "./ticket";

// Quoted fields retain their embedded line breaks across export and import.

// spreadsheetText also catches formulas behind leading whitespace, which csvCell misses.
function csvField(raw: string): string {
  return csvCell(spreadsheetText(raw));
}

// choice_code (the choice's short code on the order ticket) is the last
// column, so a file exported before it existed still imports unchanged.
const CSV_HEADER =
  "name,description,price,cost,available,group_name,group_type,choice_label,choice_price,choice_code";

function itemRowToCsv(it: MenuItemFormInput): string {
  return [
    csvField(it.name),
    csvField(it.description ?? ""),
    it.price_cents === null || it.price_cents === undefined
      ? ""
      : centsToDollarString(it.price_cents),
    it.cost_cents === null || it.cost_cents === undefined
      ? ""
      : centsToDollarString(it.cost_cents),
    it.available ? "true" : "false",
    "",
    "",
    "",
    "",
    "",
  ].join(",");
}

function choiceRowToCsv(
  group: OptionGroup,
  choice: OptionGroup["choices"][number],
): string {
  return [
    "",
    "",
    "",
    "",
    "",
    csvField(group.label),
    group.multiple ? "any" : "one",
    csvField(choice.label),
    choice.price_delta_cents === null || choice.price_delta_cents === undefined
      ? ""
      : centsToDollarString(choice.price_delta_cents),
    csvField(choice.code ?? ""),
  ].join(",");
}

export function menuItemsToCsv(items: MenuItemFormInput[]): string {
  const rows: string[] = [];
  for (const it of items) {
    rows.push(itemRowToCsv(it));
    for (const group of it.option_groups ?? []) {
      for (const choice of group.choices)
        rows.push(choiceRowToCsv(group, choice));
    }
  }
  return [CSV_HEADER, ...rows].join("\n");
}

/** Example rows for a vendor with no items yet, showing the expected format. */
export function menuCsvTemplate(): string {
  return [
    CSV_HEADER,
    "Kopi O,Local black coffee,1.80,0.60,true,,,,,",
    "Roti Prata,,,,true,,,,,",
  ].join("\n");
}

function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQuotes) {
      if (c === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ",") {
      fields.push(current);
      current = "";
    } else {
      current += c;
    }
  }
  fields.push(current);
  return fields;
}

export interface CsvChoiceRow {
  groupName: string;
  groupType: "one" | "any";
  choiceLabel: string;
  choicePrice_cents: number | undefined;
  // Present only when the row sets one; a blank cell leaves the choice
  // printing in full on the ticket.
  choiceCode?: string;
  error?: string;
}

export interface CsvMenuRow {
  name: string;
  description: string;
  price_cents: number | undefined;
  cost_cents: number | undefined;
  available: boolean;
  choices: CsvChoiceRow[];
  error?: string;
}

type DollarField = { cents: number | undefined; error?: string };

/** Blank is valid (no value). Negative or non-numeric is an error. */
function parseDollarField(raw: string, label: string): DollarField {
  const trimmed = raw.trim();
  if (trimmed === "") return { cents: undefined };
  const parsed = parseDollarsToCents(trimmed.replace(/^(?:S\$|\$)\s*/i, ""));
  if (!parsed.ok)
    return { cents: undefined, error: `Invalid ${label} "${trimmed}"` };
  return { cents: parsed.cents };
}

interface ParsedRowFields {
  name: string;
  description: string;
  price: string;
  cost: string;
  available: string;
  groupName: string;
  groupType: string;
  choiceLabel: string;
  choicePrice: string;
  choiceCode: string;
}

function parseRowFields(line: string): ParsedRowFields {
  const [
    name = "",
    description = "",
    price = "",
    cost = "",
    available = "",
    groupName = "",
    groupType = "",
    choiceLabel = "",
    choicePrice = "",
    choiceCode = "",
  ] = parseCsvLine(line);
  return {
    name,
    description,
    price,
    cost,
    available,
    groupName,
    groupType,
    choiceLabel,
    choicePrice,
    choiceCode,
  };
}

function looksLikeDecimalComma(
  fields: ParsedRowFields,
  cellCount: number,
  expectedColumns: number | undefined,
): boolean {
  if (expectedColumns === undefined || cellCount <= expectedColumns)
    return false;
  return (
    /^\d+$/.test(fields.price.trim()) && /^\d{1,2}$/.test(fields.cost.trim())
  );
}

function parseItemRow(
  fields: ParsedRowFields,
  rowNumber: number,
  cellCount: number,
  expectedColumns: number | undefined,
): CsvMenuRow {
  const parsedPrice = parseDollarField(fields.price, "price");
  const parsedCost = parseDollarField(fields.cost, "cost");
  const decimalCommaError = looksLikeDecimalComma(
    fields,
    cellCount,
    expectedColumns,
  )
    ? `Price "${fields.price.trim()},${fields.cost.trim()}" uses a comma. Write it with a dot, like ${fields.price.trim()}.${fields.cost.trim()}`
    : undefined;
  const error = decimalCommaError ?? parsedPrice.error ?? parsedCost.error;
  return {
    name: fields.name.trim(),
    description: fields.description.trim(),
    price_cents: parsedPrice.cents,
    cost_cents: parsedCost.cents,
    available: fields.available.trim().toLowerCase() !== "false",
    choices: [],
    ...(error ? { error: `Row ${rowNumber}: ${error}` } : {}),
  };
}

function parseChoiceRow(
  fields: ParsedRowFields,
  rowNumber: number,
): CsvChoiceRow {
  const groupName = fields.groupName.trim();
  const choiceLabel = fields.choiceLabel.trim();
  const groupType =
    fields.groupType.trim().toLowerCase() === "any" ? "any" : "one";
  if (!groupName || !choiceLabel) {
    return {
      groupName,
      groupType,
      choiceLabel,
      choicePrice_cents: undefined,
      error: `Row ${rowNumber}: choice needs both a group name and a choice label`,
    };
  }
  const parsedChoicePrice = parseDollarField(
    fields.choicePrice,
    "choice price",
  );
  const choiceCode = fields.choiceCode.trim();
  const codeError =
    choiceCode.length > OPTION_CODE_MAX
      ? `Short code "${choiceCode}" is longer than ${OPTION_CODE_MAX} characters`
      : undefined;
  const error = parsedChoicePrice.error ?? codeError;
  return {
    groupName,
    groupType,
    choiceLabel,
    choicePrice_cents: parsedChoicePrice.cents,
    ...(choiceCode && !codeError ? { choiceCode } : {}),
    ...(error ? { error: `Row ${rowNumber}: ${error}` } : {}),
  };
}

function emptyErrorRow(rowNumber: number, message: string): CsvMenuRow {
  return {
    name: "",
    description: "",
    price_cents: undefined,
    cost_cents: undefined,
    available: true,
    choices: [],
    error: `Row ${rowNumber}: ${message}`,
  };
}

/** Split records only outside quoted fields, retaining embedded line breaks. */
function csvRecords(text: string): string[] {
  const records: string[] = [];
  let start = 0;
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '"') {
      if (inQuotes && text[i + 1] === '"') i++;
      else inQuotes = !inQuotes;
    } else if (!inQuotes && (text[i] === "\r" || text[i] === "\n")) {
      records.push(text.slice(start, i));
      if (text[i] === "\r" && text[i + 1] === "\n") i++;
      start = i + 1;
    }
  }
  records.push(text.slice(start));
  return records.filter((record) => record.trim() !== "");
}

/** Named rows start items; blank-name choice rows extend the preceding item. */
export function csvToMenuItems(
  text: string,
  options: { decimalCommaExpectedColumns?: number } = {},
): CsvMenuRow[] {
  const lines = csvRecords(text);
  const [, ...dataLines] = lines;

  const items: CsvMenuRow[] = [];
  let current: CsvMenuRow | null = null;

  dataLines.forEach((line, i) => {
    const rowNumber = i + 2;
    const fields = parseRowFields(line);

    if (fields.name.trim()) {
      current = parseItemRow(
        fields,
        rowNumber,
        parseCsvLine(line).length,
        options.decimalCommaExpectedColumns,
      );
      items.push(current);
      return;
    }

    if (!fields.groupName.trim() && !fields.choiceLabel.trim()) {
      items.push(emptyErrorRow(rowNumber, "Missing item name"));
      current = null;
      return;
    }

    if (!current) {
      items.push(
        emptyErrorRow(rowNumber, "customization row has no item above it"),
      );
      return;
    }

    current.choices.push(parseChoiceRow(fields, rowNumber));
  });

  return items;
}

/**
 * Consecutive choice rows sharing a `groupName` become one group, in file
 * order. Only valid (non-`error`) choices are used — call with `choices`
 * already known to contain at least one valid entry (`commitImport` only
 * replaces `option_groups` in that case; see the design doc).
 */
export function optionGroupsFromCsvChoices(
  choices: CsvChoiceRow[],
): OptionGroup[] {
  const groups: OptionGroup[] = [];
  let current: OptionGroup | null = null;
  for (const c of choices) {
    if (c.error) continue;
    if (!current || current.label !== c.groupName) {
      current = {
        id: crypto.randomUUID(),
        label: c.groupName,
        multiple: c.groupType === "any",
        choices: [],
      };
      groups.push(current);
    }
    current.choices.push({
      id: crypto.randomUUID(),
      label: c.choiceLabel,
      ...(c.choicePrice_cents !== null && c.choicePrice_cents !== undefined
        ? { price_delta_cents: c.choicePrice_cents }
        : {}),
      ...(c.choiceCode ? { code: c.choiceCode } : {}),
    });
  }
  return groups;
}

const HEADER_NAMES = new Set(["name", "item", "item name", "product"]);

function quoteCsvField(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

// A quoted cell (Sheets quotes cells holding tabs, quotes or line breaks) must
// end at a delimiter; otherwise the quote is literal text such as 12" pizza.
const TAB_CELL = /(?:"((?:[^"]|"")*)"|([^\t\r\n]*))(\t|\r\n|\r|\n|$)/y;

function tabRecordsToCsv(text: string): string {
  const records: string[][] = [[]];
  TAB_CELL.lastIndex = 0;
  while (TAB_CELL.lastIndex < text.length) {
    const match = TAB_CELL.exec(text);
    if (!match) break;
    const [, quoted, plain, delimiter] = match;
    records[records.length - 1]!.push(
      quoted === undefined ? (plain ?? "") : quoted.replaceAll('""', '"'),
    );
    if (delimiter !== "\t") records.push([]);
  }
  return records
    .filter((r) => r.some((cell) => cell.trim() !== ""))
    .map((r) => r.map(quoteCsvField).join(","))
    .join("\n");
}

/**
 * Normalises text pasted from a spreadsheet (tab-separated) or a CSV file into
 * CSV with a header line, so csvToMenuItems can treat both the same. A paste
 * without a header row gets one, otherwise the first item would be dropped.
 */
export function pastedTextToCsv(text: string): string {
  const csv = pastedBody(text);
  if (csv === "") return "";
  return pastedHeaderColumns(csv) === null ? `${CSV_HEADER}\n${csv}` : csv;
}

function pastedBody(text: string): string {
  const trimmed = text.replace(/^\uFEFF/, "");
  if (trimmed.trim() === "") return "";
  return trimmed.includes("\t") ? tabRecordsToCsv(trimmed) : trimmed;
}

function pastedHeaderColumns(csv: string): number | null {
  const firstLine = csv.trimStart().split(/\r\n|\r|\n/, 1)[0] ?? "";
  const cells = parseCsvLine(firstLine);
  const isHeader = HEADER_NAMES.has((cells[0] ?? "").trim().toLowerCase());
  return isHeader ? cells.length : null;
}

const PASTE_DEFAULT_COLUMNS = 5;

/**
 * Parses spreadsheet paste. A comma-separated row with more cells than the
 * header (or the five known columns) and a price like "4,50" is an unquoted
 * decimal comma that shifted the columns, so it is flagged instead of guessed.
 */
export function pastedTextToMenuItems(text: string): CsvMenuRow[] {
  const csv = pastedBody(text);
  return csvToMenuItems(pastedTextToCsv(text), {
    ...(text.includes("\t")
      ? {}
      : {
          decimalCommaExpectedColumns:
            pastedHeaderColumns(csv) ?? PASTE_DEFAULT_COLUMNS,
        }),
  });
}

/**
 * Applies the plan's item cap to an import: rows that update an existing item
 * are always kept, new names are kept only while room remains.
 */
export function limitImportRows(
  rows: CsvMenuRow[],
  existingNames: readonly string[],
  maxItems: number | null,
  existingCount: number,
): { rows: CsvMenuRow[]; skipped: number } {
  if (maxItems === null) return { rows, skipped: 0 };
  const known = new Set(existingNames);
  let count = existingCount;
  const kept: CsvMenuRow[] = [];
  for (const row of rows) {
    if (known.has(row.name)) {
      kept.push(row);
    } else if (count < maxItems) {
      known.add(row.name);
      count++;
      kept.push(row);
    }
  }
  return { rows: kept, skipped: rows.length - kept.length };
}
