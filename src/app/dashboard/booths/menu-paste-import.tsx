"use client";

import { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import { Button, Textarea } from "@merqo/ui/primitives";
import { formatMoney } from "@merqo/ui";
import {
  limitImportRows,
  pastedTextToMenuItems,
  type CsvChoiceRow,
  type CsvMenuRow,
} from "@/lib/menu-csv";
import { isNil } from "@/lib/utils";

interface MenuPasteImportProps {
  text: string;
  onTextChange: (text: string) => void;
  onPreview: (rows: CsvMenuRow[]) => void;
  onDownloadTemplate: () => void;
  onCancel: () => void;
}

export function MenuPasteImport({
  text,
  onTextChange,
  onPreview,
  onDownloadTemplate,
  onCancel,
}: MenuPasteImportProps) {
  const [empty, setEmpty] = useState(false);

  function showPreview() {
    const rows = pastedTextToMenuItems(text);
    if (rows.length === 0) {
      setEmpty(true);
      return;
    }
    onPreview(rows);
  }

  return (
    <div className="space-y-3 rounded-xl border border-border bg-card p-4">
      <p className="text-sm font-medium">Paste from spreadsheet</p>
      <p className="text-sm text-muted-foreground">
        Copy your item rows in Google Sheets or Excel and paste them here.
        Columns: name, description, price, cost, available. The template shows
        the layout. Items with a matching name are updated; your other items are
        kept.
      </p>
      <Textarea
        aria-label="Spreadsheet rows"
        value={text}
        onChange={(e) => {
          onTextChange(e.target.value);
          setEmpty(false);
        }}
        rows={6}
        className="font-mono text-base sm:text-sm"
        placeholder={"Item name\tDescription\t3.50"}
      />
      {empty && (
        <p role="alert" className="text-sm text-destructive">
          Paste at least one row of items first.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          className="rounded-lg pointer-coarse:min-h-11"
          onClick={showPreview}
        >
          Preview items
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="rounded-lg pointer-coarse:min-h-11"
          onClick={onDownloadTemplate}
        >
          <Download className="size-3.5" /> Download template
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="rounded-lg pointer-coarse:min-h-11"
          onClick={onCancel}
        >
          Cancel
        </Button>
      </div>
    </div>
  );
}

function formatImportRow(row: CsvMenuRow): string {
  if (row.error) return row.error;
  const parts = [row.name];
  if (row.description) parts.push(`(${row.description})`);
  if (!isNil(row.price_cents)) parts.push(formatMoney(row.price_cents));
  if (!isNil(row.cost_cents))
    parts.push(`(cost ${formatMoney(row.cost_cents)})`);
  return parts.join(" ");
}

function formatChoiceRow(choice: CsvChoiceRow): string {
  if (choice.error) return choice.error;
  const parts = [`${choice.groupName}: ${choice.choiceLabel}`];
  if (choice.groupType === "any") parts.push("(pick any)");
  if (!isNil(choice.choicePrice_cents))
    parts.push(`+${formatMoney(choice.choicePrice_cents)}`);
  return parts.join(" ");
}

interface ImportPreviewProps {
  rows: CsvMenuRow[];
  existingNames: string[];
  maxItems: number | null;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ImportPreview({
  rows,
  existingNames,
  maxItems,
  onConfirm,
  onCancel,
}: ImportPreviewProps) {
  const headingRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    headingRef.current?.focus();
  }, []);
  const valid = rows.filter((r) => !r.error);
  const { skipped } = limitImportRows(
    valid,
    existingNames,
    maxItems,
    existingNames.length,
  );

  return (
    <div className="space-y-3 rounded-xl border border-border bg-card p-4">
      <p
        ref={headingRef}
        tabIndex={-1}
        className="text-sm font-medium outline-none"
      >
        {valid.length} of {rows.length} rows ready to import
      </p>
      {skipped > 0 && (
        <p role="status" className="text-sm text-destructive">
          Your plan allows {maxItems} items. {skipped} new item
          {skipped === 1 ? "" : "s"} will be skipped.
        </p>
      )}
      <ul className="max-h-56 space-y-1 overflow-y-auto text-sm">
        {rows.map((row, i) => (
          <li key={i}>
            <div className={row.error ? "text-destructive" : "text-foreground"}>
              {formatImportRow(row)}
            </div>
            {row.choices.length > 0 && (
              <ul className="ml-4 space-y-0.5">
                {row.choices.map((choice, ci) => (
                  <li
                    key={ci}
                    className={
                      choice.error
                        ? "text-destructive"
                        : "text-muted-foreground"
                    }
                  >
                    {formatChoiceRow(choice)}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <Button
          type="button"
          size="sm"
          className="rounded-lg pointer-coarse:min-h-11"
          onClick={onConfirm}
        >
          Add to menu
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="rounded-lg pointer-coarse:min-h-11"
          onClick={onCancel}
        >
          Cancel
        </Button>
      </div>
    </div>
  );
}
