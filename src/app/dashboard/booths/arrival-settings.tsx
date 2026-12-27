"use client";

import { Switch } from "@merqo/ui/primitives";
import { ArrivalMethodPicker } from "./arrival-method-picker";
import { SettingRow } from "./setting-row";
import type { useArrivalHold } from "./use-arrival-hold";

/** The "Hold prep until arrival" switch and, while on, how arrival is told. */
export function ArrivalSettings({
  arrival,
  boothId,
}: {
  arrival: ReturnType<typeof useArrivalHold>;
  boothId: string | undefined;
}) {
  return (
    <>
      <SettingRow
        label="Hold prep until arrival"
        hint="For items made fresh per order, like ice cream. The order waits until the customer says they are at the counter."
        hintLabel="About holding prep until arrival"
      >
        <Switch
          checked={arrival.hold}
          onCheckedChange={arrival.setHold}
          aria-label="Hold prep until arrival"
        />
      </SettingRow>
      {arrival.hold ? (
        <ArrivalMethodPicker
          method={arrival.method}
          onChange={arrival.setMethod}
          boothId={boothId}
          posterReady={arrival.posterReady}
        />
      ) : null}
    </>
  );
}
