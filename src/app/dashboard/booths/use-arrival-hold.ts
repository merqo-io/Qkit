"use client";

import { useState } from "react";
import type { ArrivalConfirmMethod } from "@/lib/types";

// A new pay-at-counter booth holds prep until arrival so remote orders that
// never show up are not made; the default tracks payment until the vendor
// sets it. A saved booth always shows its stored value.
//
// The method follows the same idea in reverse: a hold nobody chose stays on
// 'tap', which needs no poster. Only a vendor switching the hold on by hand,
// on a booth that did not have it, is offered the counter scan first.
export function useArrivalHold(
  stored: boolean | undefined,
  isSaved: boolean,
  takesPayment: boolean,
  storedMethod: ArrivalConfirmMethod | undefined,
) {
  const [choice, setChoice] = useState(stored ?? false);
  const [touched, setTouched] = useState(false);
  const [picked, setPicked] = useState<ArrivalConfirmMethod | null>(null);
  const hold = isSaved || touched ? choice : !takesPayment;

  function setHold(next: boolean) {
    setChoice(next);
    setTouched(true);
    // A saved booth that already held prep keeps its method through an off
    // and on again.
    if (next && !stored && picked === null) setPicked("qr_scan");
  }

  return {
    hold,
    setHold,
    method: picked ?? storedMethod ?? "tap",
    // Nothing to write when the stored method could not be read and none was
    // picked: a save must not put 'tap' over a method it never saw.
    methodToSave: picked ?? storedMethod,
    setMethod: setPicked,
  };
}
