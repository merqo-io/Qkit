"use client";

import { useId } from "react";
import {
  ChevronDown,
  ChevronRight,
  Trash2,
  Copy,
  GripVertical,
  Eye,
  EyeOff,
  MoreVertical,
} from "lucide-react";
import {
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
  Textarea,
} from "@merqo/ui/primitives";

import { ImageUploader, resizeToWebp } from "@merqo/ui";
import { MediaImage } from "@/components/widgets/media-image";
import { uploadQkitImage } from "@/lib/image-upload-adapter";
import { OptionGroupsEditor } from "./option-groups-editor";
import { MenuItemPricingFields } from "./menu-item-fields";
import { SortableItemCard } from "./menu-sortables";
import type { MenuMutations } from "./use-menu-mutations";
import type { Entitlement } from "@/lib/plan";

import type { MenuItemFormInput } from "@/lib/schemas";
import type { MenuCategory, OptionGroup } from "@/lib/types";
import { MenuItemAllergens } from "./menu-item-allergens";

function AvailabilityToggle({
  available,
  onToggle,
}: {
  available: boolean;
  onToggle: () => void;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      size="icon"
      role="switch"
      aria-checked={available}
      aria-label="Available"
      title={
        available
          ? "Available, tap to hide from the menu"
          : "Hidden, tap to make available again"
      }
      onClick={onToggle}
      className="rounded-lg text-muted-foreground hover:text-foreground pointer-coarse:size-11 data-[unavailable=true]:border-dashed data-[unavailable=true]:text-muted-foreground/60"
      data-unavailable={!available}
    >
      {available ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
    </Button>
  );
}

interface Props {
  item: MenuItemFormInput;
  index: number;
  groupId: string;
  standalone: boolean;
  vendorId: string;
  entitlement: Entitlement;
  hasBoothLimit?: boolean;
  maxItemsPerOrder?: number | null;
  categories: MenuCategory[];
  atItemCap: boolean;
  isOpen: boolean;
  isAdvancedOpen: boolean;
  onToggleExpand: (id: string) => void;
  onToggleAdvanced: (id: string) => void;
  mutations: MenuMutations;
  library?: OptionGroup[];
  onLibraryChange?: (library: OptionGroup[]) => void;
  onEditShared?: (sharedId: string) => void;
}

export function MenuItemRow({
  item,
  index,
  groupId,
  standalone,
  vendorId,
  entitlement,
  hasBoothLimit = false,
  maxItemsPerOrder = null,
  categories,
  atItemCap,
  isOpen,
  isAdvancedOpen,
  onToggleExpand,
  onToggleAdvanced,
  mutations,
  library,
  onLibraryChange,
  onEditShared,
}: Props) {
  const customizationId = useId();
  const {
    update,
    toggleItemAllergen,
    setPrice,
    setCost,
    setStock,
    setMinOrderQty,
    removeItem,
    duplicateItem,
  } = mutations;
  const groups: OptionGroup[] = item.option_groups ?? [];

  return (
    <SortableItemCard
      key={item.id}
      id={item.id}
      data={{ type: "item", groupId }}
    >
      {({ setNodeRef, style, attributes, listeners, isDragging }) => (
        <div
          ref={setNodeRef}
          style={style}
          className={cn(
            standalone
              ? "space-y-3 rounded-xl border border-border bg-card p-3 sm:p-3.5"
              : "space-y-3 p-3 sm:p-3.5",
            isDragging && "opacity-40",
          )}
        >
          <div className="flex flex-wrap items-start gap-2 sm:flex-nowrap">
            <button
              type="button"
              className="order-1 flex shrink-0 sm:mt-2 cursor-grab touch-none items-center justify-center text-muted-foreground hover:text-foreground active:cursor-grabbing pointer-coarse:min-h-11 pointer-coarse:min-w-11"
              aria-label="Reorder item"
              {...attributes}
              {...listeners}
            >
              <GripVertical className="size-4" />
            </button>
            <div className="order-2 ml-auto flex shrink-0 gap-2 sm:order-3 sm:flex-col">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="rounded-lg text-muted-foreground hover:text-foreground pointer-coarse:size-11"
                    aria-label="More actions"
                  >
                    <MoreVertical className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  className="max-h-(--radix-dropdown-menu-content-available-height) overflow-y-auto"
                >
                  <DropdownMenuItem
                    disabled={atItemCap}
                    onSelect={() => duplicateItem(index)}
                  >
                    <Copy /> Duplicate
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    variant="destructive"
                    onSelect={() => removeItem(index)}
                  >
                    <Trash2 /> Remove
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <AvailabilityToggle
                available={item.available}
                onToggle={() => update(index, { available: !item.available })}
              />
            </div>
            <div className="order-3 flex basis-full gap-2 sm:order-2 sm:basis-0 sm:flex-1">
              <ImageUploader
                bucket="booth-images"
                pathPrefix={vendorId}
                value={item.image_url ?? null}
                onChange={(url) => update(index, { image_url: url })}
                onUpload={uploadQkitImage}
                resizeImage={resizeToWebp}
                imageComponent={MediaImage}
                variant="thumb"
                deferUpload
              />
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <Input
                  placeholder="Item name"
                  aria-label="Item name"
                  value={item.name}
                  onChange={(e) => update(index, { name: e.target.value })}
                  className="rounded-lg"
                />
                <Textarea
                  rows={1}
                  placeholder="Description (optional)"
                  aria-label={`Description of ${item.name || "this item"}`}
                  value={item.description}
                  onChange={(e) =>
                    update(index, { description: e.target.value })
                  }
                  className="field-sizing-content min-h-9 max-h-40 resize-none rounded-lg py-1.5 pointer-coarse:min-h-11"
                />
              </div>
            </div>
          </div>

          <MenuItemPricingFields
            item={item}
            index={index}
            categories={categories}
            stockCaps={entitlement.stockCaps}
            hasBoothLimit={hasBoothLimit}
            maxItemsPerOrder={maxItemsPerOrder}
            onCountsTowardLimit={(counts) =>
              update(index, {
                excludeFromBoothLimit: counts ? undefined : true,
              })
            }
            onPrice={(cents) => setPrice(index, cents)}
            onCost={(cents) => setCost(index, cents)}
            onStock={(raw) => setStock(index, raw)}
            onMinOrderQty={(raw) => setMinOrderQty(index, raw)}
            onCategory={(category) => update(index, { category })}
          />

          <MenuItemAllergens
            allergens={item.allergens ?? []}
            isOpen={isAdvancedOpen}
            onToggleOpen={() => onToggleAdvanced(item.id)}
            onToggleAllergen={(tag, checked) =>
              toggleItemAllergen(index, tag, checked)
            }
          />

          {/* Customization — collapsed by default; most items have none. */}
          <div className="border-t border-border pt-3">
            <button
              type="button"
              onClick={() => onToggleExpand(item.id)}
              aria-expanded={isOpen}
              aria-controls={customizationId}
              className="flex w-full items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground hover:text-foreground [@media(pointer:coarse)]:min-h-11"
            >
              {isOpen ? (
                <ChevronDown className="size-3.5" />
              ) : (
                <ChevronRight className="size-3.5" />
              )}
              Customization
              {groups.length > 0 && (
                <span className="ml-1 rounded-full bg-primary/10 px-1.5 text-[0.7rem] text-primary">
                  {groups.length}
                </span>
              )}
            </button>
            {isOpen && (
              <div id={customizationId} className="mt-3">
                <OptionGroupsEditor
                  groups={groups}
                  onChange={(g) => update(index, { option_groups: g })}
                  entitlement={entitlement}
                  itemAllergens={item.allergens ?? []}
                  library={library}
                  onLibraryChange={onLibraryChange}
                  onEditShared={onEditShared}
                />
              </div>
            )}
          </div>
        </div>
      )}
    </SortableItemCard>
  );
}
