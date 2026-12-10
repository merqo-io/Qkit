"use client";

import { useState } from "react";

// A new pay-at-counter booth holds prep until arrival so remote orders that
// never show up are not made; the default tracks payment until the vendor
// sets it. A saved booth always shows its stored value.
export function useArrivalHold(
  stored: boolean | undefined,
  isSaved: boolean,
  takesPayment: boolean,
): [boolean, (value: boolean) => void] {
  const [choice, setChoice] = useState(stored ?? false);
  const [touched, setTouched] = useState(false);
  const value = isSaved || touched ? choice : !takesPayment;
  return [
    value,
    (next) => {
      setChoice(next);
      setTouched(true);
    },
  ];
}
