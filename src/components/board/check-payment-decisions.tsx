"use client";

import { Button } from "@merqo/ui/primitives";

import { BUTTON_CLASS, type Review } from "./check-payment-types";

// Yes is the wider, right-hand one, unless a warning makes them equals.
function columns(declinable: boolean, warning: string | null) {
  if (!declinable) return "grid-cols-1";
  return warning ? "grid-cols-2" : "grid-cols-[2fr_3fr]";
}

// A payment with a warning takes two steps, as accepting can't be undone.
export function Decisions({
  review,
  asking,
  willStart,
  saving,
  onAsk,
  onBack,
  onDecide,
}: {
  review: Review;
  asking: boolean;
  willStart: boolean;
  saving: boolean;
  onAsk: () => void;
  onBack: () => void;
  onDecide: (decision: "confirm" | "decline") => void;
}) {
  const yes = willStart ? "Yes, start order" : "Yes, accept payment";

  if (asking)
    return (
      <div className="grid grid-cols-2 gap-2">
        <Button
          type="button"
          variant="outline"
          className={BUTTON_CLASS}
          disabled={saving}
          onClick={onBack}
        >
          Go back
        </Button>
        <Button
          type="button"
          className={BUTTON_CLASS}
          disabled={saving}
          onClick={() => onDecide("confirm")}
        >
          {yes}
        </Button>
      </div>
    );

  const declinable = review.status === "claimed";
  return (
    <div className={`grid gap-2 ${columns(declinable, review.warning)}`}>
      {declinable && (
        <Button
          type="button"
          variant="outline"
          className={BUTTON_CLASS}
          disabled={saving}
          onClick={() => onDecide("decline")}
        >
          Not received
        </Button>
      )}
      <Button
        type="button"
        variant={review.warning ? "outline" : "default"}
        className={BUTTON_CLASS}
        disabled={saving}
        onClick={review.warning ? onAsk : () => onDecide("confirm")}
      >
        {review.warning ? "It arrived" : yes}
      </Button>
    </div>
  );
}
