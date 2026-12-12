"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { Button, Textarea } from "@merqo/ui/primitives";
import {
  csvToMenuItems,
  pastedTextToCsv,
  type CsvMenuRow,
} from "@/lib/menu-csv";

interface MenuPasteImportProps {
  onPreview: (rows: CsvMenuRow[]) => void;
  onDownloadTemplate: () => void;
  onCancel: () => void;
}

export function MenuPasteImport({
  onPreview,
  onDownloadTemplate,
  onCancel,
}: MenuPasteImportProps) {
  const [text, setText] = useState("");
  const [empty, setEmpty] = useState(false);

  function showPreview() {
    const rows = csvToMenuItems(pastedTextToCsv(text));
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
        the layout.
      </p>
      <Textarea
        aria-label="Spreadsheet rows"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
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
