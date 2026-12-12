"use client";

import {
  AsyncSubmitButton,
  PageHeader,
  downloadCsv,
  useLeaveGuard,
} from "@merqo/ui";
import { UNSAVED_CHANGES_MESSAGE } from "@/hooks/leave-message";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { ClipboardPaste, Download, Upload } from "lucide-react";
import {
  BackButton,
  commitPendingImages,
  formatMoney,
  PendingImageUploadError,
} from "@merqo/ui";
import { TouchInfoTooltip } from "./touch-info-tooltip";
import { Button } from "@merqo/ui/primitives";

import { useAsyncAction, navigatingAway } from "@/hooks/use-async-action";
import { MenuEditor } from "./menu-editor";
import { MenuPasteImport } from "./menu-paste-import";
import { SampleMenuPrompt } from "./sample-menu-prompt";
import {
  saveMenuCategories,
  saveMenuItems,
  saveModifierGroups,
} from "./actions";
import {
  libraryGroupDomId,
  ModifierLibrarySection,
} from "./modifier-library-section";
import {
  expandLinkedGroups,
  hasDuplicateGroupLabels,
  removeLibraryGroup,
} from "@/lib/modifier-groups";
import { removeUnsavedImages } from "@/lib/image-upload-adapter";
import { sanitizeOptionGroups, type MenuItemFormInput } from "@/lib/schemas";
import {
  menuItemsToCsv,
  menuCsvTemplate,
  csvToMenuItems,
  optionGroupsFromCsvChoices,
  type CsvMenuRow,
  type CsvChoiceRow,
} from "@/lib/menu-csv";
import type { Entitlement } from "@/lib/plan";
import type { MenuCategory, OptionGroup } from "@/lib/types";
import { isNil } from "@/lib/utils";

interface Props {
  vendorId: string;
  boothId: string;
  boothName: string;
  entitlement: Entitlement;
  // True when the booth has a daily item limit, which is what makes the
  // per-item "Counts toward booth limit" tick meaningful.
  hasBoothLimit?: boolean;
  maxItemsPerOrder?: number | null;
  initialItems: MenuItemFormInput[];
  initialCategories?: MenuCategory[];
  initialLibrary?: OptionGroup[];
  // Set when this menu save follows a booth's first-ever creation (booth-form's
  // `?new=1` redirect) -- the vendor has no orderable booth without a menu, so
  // this is the true "you can go live now" moment, not the earlier bare-info save.
  isNewBooth?: boolean;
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
  if (
    choice.choicePrice_cents !== null &&
    choice.choicePrice_cents !== undefined
  )
    parts.push(`+${formatMoney(choice.choicePrice_cents)}`);
  return parts.join(" ");
}

export function MenuManager({
  vendorId,
  boothId,
  boothName,
  entitlement,
  hasBoothLimit = false,
  maxItemsPerOrder = null,
  initialItems,
  initialCategories = [],
  initialLibrary = [],
  isNewBooth = false,
}: Props) {
  const router = useRouter();
  const [items, setItems] = useState<MenuItemFormInput[]>(initialItems);
  const [categories, setCategories] =
    useState<MenuCategory[]>(initialCategories);
  const [library, setLibrary] = useState<OptionGroup[]>(initialLibrary);
  const [savedLibrary, setSavedLibrary] = useState(
    JSON.stringify(initialLibrary),
  );
  const libraryDirty = JSON.stringify(library) !== savedLibrary;
  const { pending: savingLibrary, run: runLibrarySave } = useAsyncAction();
  const [pasteOpen, setPasteOpen] = useState(false);
  const [importPreview, setImportPreview] = useState<CsvMenuRow[] | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { pending: saving, run: runSave } = useAsyncAction();
  const [menuBaseline, setMenuBaseline] = useState(() =>
    JSON.stringify([initialItems, initialCategories]),
  );
  const menuDirty = JSON.stringify([items, categories]) !== menuBaseline;
  const busy = saving || savingLibrary;
  const itemsRef = useRef(items);
  const categoriesRef = useRef(categories);
  const baselineRef = useRef(menuBaseline);
  useEffect(() => {
    itemsRef.current = items;
    categoriesRef.current = categories;
    baselineRef.current = menuBaseline;
  });
  const confirmLeave = useLeaveGuard(
    menuDirty || libraryDirty,
    UNSAVED_CHANGES_MESSAGE,
  );

  function onExport() {
    const csv = items.length === 0 ? menuCsvTemplate() : menuItemsToCsv(items);
    const safeName = boothName.trim().replace(/[^\w-]+/g, "-") || "menu";
    const suffix = items.length === 0 ? "menu-template" : "menu";
    downloadCsv(`${safeName}-${suffix}.csv`, csv);
  }

  function onDownloadTemplate() {
    downloadCsv("menu-template.csv", menuCsvTemplate());
  }

  async function onFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    // Allow re-selecting the same file next time.
    e.target.value = "";
    if (!file) return;
    const text = await file.text();
    const rows = csvToMenuItems(text);
    if (rows.length === 0) {
      toast.error("No rows found in that file");
      return;
    }
    setImportPreview(rows);
  }

  // A name-matching row updates in place instead of duplicating.
  function commitImport() {
    if (!importPreview) return;
    const valid = importPreview.filter((r) => !r.error);
    if (valid.length === 0) {
      toast.error("No valid rows to import");
      return;
    }

    setItems((prev) => {
      const next = [...prev];
      for (const row of valid) {
        const existingIndex = next.findIndex((it) => it.name === row.name);
        // No choice rows for this item leaves its existing customization
        // untouched; any valid choice row replaces it entirely.
        const optionGroups = row.choices.some((c) => !c.error)
          ? { option_groups: optionGroupsFromCsvChoices(row.choices) }
          : {};
        const patch = {
          name: row.name,
          description: row.description,
          price_cents: row.price_cents,
          cost_cents: row.cost_cents,
          available: row.available,
          ...optionGroups,
        };
        if (existingIndex === -1) {
          next.push({
            id: crypto.randomUUID(),
            image_url: null,
            ...patch,
          });
        } else {
          next[existingIndex] = { ...next[existingIndex]!, ...patch };
        }
      }
      return next;
    });
    setImportPreview(null);
    toast.success(
      `Imported ${valid.length} item${valid.length === 1 ? "" : "s"}`,
    );
  }

  // Library edits rewrite linked item copies. Those rewrites are tracked by
  // the library's own dirty flag, so a clean menu stays clean across them.
  // The rewrite runs on the latest items, not the render that started an
  // async save, so an item edit made mid-save is not overwritten.
  function applyDerivedItems(
    derive: (current: MenuItemFormInput[]) => MenuItemFormInput[],
  ) {
    const current = itemsRef.current;
    const currentCategories = categoriesRef.current;
    if (JSON.stringify([current, currentCategories]) === baselineRef.current)
      setMenuBaseline(JSON.stringify([derive(current), currentCategories]));
    setItems(derive);
  }

  function editLibrary(next: OptionGroup[]) {
    setLibrary(next);
    applyDerivedItems((cur) => expandLinkedGroups(cur, next));
  }

  function removeFromLibrary(id: string) {
    setLibrary(removeLibraryGroup(library, items, id).library);
    applyDerivedItems((cur) => removeLibraryGroup(library, cur, id).items);
  }

  function scrollToLibraryGroup(sharedId: string) {
    const el = document.getElementById(libraryGroupDomId(sharedId));
    el?.scrollIntoView?.({ behavior: "smooth", block: "center" });
    el?.querySelector("input")?.focus({ preventScroll: true });
  }

  // Items re-expand from the stored library on save, so the library has to
  // land first or a link to a brand-new group would be dropped.
  async function persistLibrary(): Promise<OptionGroup[] | null> {
    const sanitized = sanitizeOptionGroups(library) ?? [];
    if (hasDuplicateGroupLabels(expandLinkedGroups(items, sanitized))) {
      toast.error(
        "A reusable group has the same name as another group on an item. Rename it, or unlink that item's copy.",
      );
      return null;
    }
    const result = await saveModifierGroups(boothId, sanitized);
    if (!result.success) {
      toast.error(result.error);
      return null;
    }
    setLibrary(sanitized);
    setSavedLibrary(JSON.stringify(sanitized));
    applyDerivedItems((cur) => expandLinkedGroups(cur, sanitized));
    return sanitized;
  }

  function onSaveLibrary() {
    return runLibrarySave(async () => {
      if (await persistLibrary()) toast.success("Reusable groups saved");
    });
  }

  function onSave() {
    return runSave(async () => {
      let source = items;
      if (libraryDirty) {
        const saved = await persistLibrary();
        if (!saved) return;
        source = expandLinkedGroups(itemsRef.current, saved);
      }
      const sanitized = source.map((it) => ({
        ...it,
        option_groups: sanitizeOptionGroups(it.option_groups),
      }));
      // Item photos defer their uploads until here, so abandoning the editor
      // leaves nothing in storage.
      let committed;
      try {
        committed = await commitPendingImages(
          sanitized.map((it) => it.image_url ?? null),
        );
      } catch (error) {
        if (error instanceof PendingImageUploadError)
          void removeUnsavedImages(error.uploaded);
        toast.error("Could not upload a photo. Try again.");
        return;
      }
      const withPhotos = sanitized.map((it, index) => ({
        ...it,
        image_url: committed.urls[index] ?? null,
      }));
      const [itemsResult, categoriesResult] = await Promise.all([
        saveMenuItems(boothId, withPhotos),
        saveMenuCategories(boothId, categories),
      ]);
      if (!itemsResult.success) {
        // saveMenuItems writes nothing when it fails, so every photo this
        // save uploaded is unreferenced.
        void removeUnsavedImages(committed.uploaded);
        toast.error(itemsResult.error);
        return;
      }
      setItems(withPhotos);
      if (!categoriesResult.success) {
        toast.error(categoriesResult.error);
        return;
      }
      setMenuBaseline(JSON.stringify([withPhotos, categories]));
      if (isNewBooth) {
        toast.success("Menu saved. Here's your QR to start taking orders.");
        router.replace(`/dashboard/booths/${boothId}/qr`);
      } else {
        toast.success("Menu saved");
        router.replace(`/dashboard/booths/${boothId}`);
      }
      await navigatingAway();
    });
  }

  return (
    <div className="mx-auto max-w-lg space-y-6 pb-20 md:max-w-2xl md:pb-0">
      <BackButton
        href={`/dashboard/booths/${boothId}`}
        label={`Back to ${boothName}`}
        LinkComponent={Link}
      />

      <PageHeader className="mb-0" title="Menu" />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="flex-1 rounded-lg pointer-coarse:min-h-11 sm:flex-none"
          onClick={onExport}
        >
          <Download className="size-3.5" />
          {items.length === 0 ? "Download template" : "Export CSV"}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="flex-1 rounded-lg pointer-coarse:min-h-11 sm:flex-none"
          onClick={() => fileInputRef.current?.click()}
        >
          <Upload className="size-3.5" /> Import CSV
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="flex-1 rounded-lg pointer-coarse:min-h-11 sm:flex-none"
          onClick={() => setPasteOpen(true)}
        >
          <ClipboardPaste className="size-3.5" /> Paste from spreadsheet
        </Button>
        <TouchInfoTooltip
          content={
            <span className="block max-w-64">
              CSV columns: name, description, price, cost, available. One row
              per item, price/cost optional. Add group_name, group_type
              (one/any), choice_label, choice_price, choice_code rows right
              after an item for its customization. choice_code is the short code
              printed on the order ticket, up to 6 characters.
            </span>
          }
          ariaLabel="CSV column format"
          trigger="tap"
        />
        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={onFileSelected}
          aria-label="Import CSV"
        />
      </div>
      {pasteOpen && !importPreview && (
        <MenuPasteImport
          onPreview={(rows) => {
            setImportPreview(rows);
            setPasteOpen(false);
          }}
          onDownloadTemplate={onDownloadTemplate}
          onCancel={() => setPasteOpen(false)}
        />
      )}
      {importPreview && (
        <div className="space-y-3 rounded-xl border border-border bg-card p-4">
          <p className="text-sm font-medium">
            {importPreview.filter((r) => !r.error).length} of{" "}
            {importPreview.length} rows ready to import
          </p>
          <ul className="max-h-56 space-y-1 overflow-y-auto text-sm">
            {importPreview.map((row, i) => (
              <li key={i}>
                <div
                  className={row.error ? "text-destructive" : "text-foreground"}
                >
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
              className="rounded-lg"
              onClick={commitImport}
            >
              Add to menu
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="rounded-lg"
              onClick={() => setImportPreview(null)}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}

      {items.length === 0 && (
        <SampleMenuPrompt
          boothId={boothId}
          disabled={busy}
          onAdded={(added) => {
            setItems(added);
            setMenuBaseline(JSON.stringify([added, categories]));
          }}
        />
      )}

      <MenuEditor
        vendorId={vendorId}
        items={items}
        onChange={setItems}
        entitlement={entitlement}
        hasBoothLimit={hasBoothLimit}
        maxItemsPerOrder={maxItemsPerOrder}
        categories={categories}
        onCategoriesChange={setCategories}
        library={library}
        onLibraryChange={setLibrary}
        onEditShared={scrollToLibraryGroup}
      />

      <ModifierLibrarySection
        library={library}
        items={items}
        entitlement={entitlement}
        dirty={libraryDirty}
        saving={busy}
        onChange={editLibrary}
        onRemove={removeFromLibrary}
        onSave={onSaveLibrary}
      />

      <form
        className="flex items-center gap-3 rounded-2xl border border-border bg-card px-6 py-6"
        onSubmit={(e) => {
          e.preventDefault();
          onSave();
        }}
      >
        <AsyncSubmitButton
          pending={busy}
          pendingChildren={saving ? "Saving…" : "Save menu"}
          className="h-12 flex-1 rounded-xl text-base font-semibold"
        >
          Save menu
        </AsyncSubmitButton>
        <Button
          type="button"
          variant="outline"
          size="lg"
          className="h-12 rounded-xl"
          onClick={() => {
            if (confirmLeave()) router.push(`/dashboard/booths/${boothId}`);
          }}
        >
          Cancel
        </Button>
      </form>
    </div>
  );
}
