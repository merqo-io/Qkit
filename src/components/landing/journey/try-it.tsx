"use client";

import {
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
} from "react";

import {
  DeviceStory,
  PhoneFrame,
  useWide,
  usePrefersReducedMotion,
  type DeviceStoryHandle,
} from "@merqo/ui";

import { StoryBoard } from "./story-board";
import { StoryPhone } from "./story-phone";
import { STORY_STEPS } from "./story-steps";
import {
  AUTO_CLEAR_SECONDS,
  CLOCKS,
  INITIAL_STATE,
  STEP_OF,
  announcement,
  cuedScreen,
  focusOf,
  storyReducer,
  tabFlashes,
  tabSubtitle,
  stepAfter,
  type Screen,
  type StoryAct,
  type StoryStep,
} from "./try-it-state";

const PHONE_ID = "story-phone";
const BOARD_ID = "story-board";

/**
 * The whole "how it works" section: one order played across the customer's
 * phone and the vendor's tablet, both read from one reducer. Client state
 * only: no network, server actions or database.
 */
export function TryIt() {
  const [state, dispatch] = useReducer(storyReducer, INITIAL_STATE);
  const [left, setLeft] = useState<number | null>(null);
  const [scrolled, setScrolled] = useState<StoryStep | null>(null);
  const reduced = usePrefersReducedMotion();
  const wide = useWide();
  const storyRef = useRef<DeviceStoryHandle>(null);
  const wideRef = useRef(wide);

  useEffect(() => {
    wideRef.current = wide;
  }, [wide]);

  useLayoutEffect(() => {
    if (reduced) dispatch({ type: "settle" });
  }, [reduced]);

  const counting = state.stage === 3;
  useEffect(() => {
    if (!counting) return;
    const end = Date.now() + AUTO_CLEAR_SECONDS * 1000;
    const id = setInterval(() => {
      const ms = end - Date.now();
      if (ms <= 0) {
        clearInterval(id);
        dispatch({ type: "autoClear", wide: wideRef.current });
        return;
      }
      setLeft(Math.max(1, Math.ceil(ms / 1000)));
    }, 250);
    return () => {
      clearInterval(id);
      setLeft(null);
    };
  }, [counting]);

  const act = (a: StoryAct) => {
    dispatch({ type: "act", act: a, wide });
    if (!reduced) storyRef.current?.followStep(stepAfter(a));
  };

  const step = reduced && wide && scrolled ? scrolled : STEP_OF[state.stage];
  const focus = focusOf(state);
  const cued = cuedScreen(state);
  const landing = state.stage === 1 && state.prev === 0 && !reduced;
  const screenOf = (id: string): Screen =>
    id === PHONE_ID ? "phone" : "board";

  return (
    <DeviceStory
      ref={storyRef}
      id="how"
      eyebrow="One order, two screens"
      heading="What your customer sees. What you see."
      intro="Follow order 0042 from the queue to the counter. Tap through one order on both screens."
      steps={STORY_STEPS}
      step={step}
      focus={focus === "phone" ? PHONE_ID : BOARD_ID}
      announcement={announcement(state)}
      devices={[
        {
          id: PHONE_ID,
          label: "Customer's phone",
          lit: state.stage !== 1 && state.stage !== 2,
          cued: cued === "phone",
          tabSubtitle: tabSubtitle(state, "phone"),
          tabFlash: tabFlashes(state, "phone"),
          node: (
            <PhoneFrame
              label="Customer's phone"
              realistic
              browserBar={{ url: "qkit.merqo.io" }}
              statusTime={CLOCKS[state.stage]}
              className="h-[580px] w-[270px]"
            >
              <StoryPhone
                state={state}
                onQty={(key, delta) => dispatch({ type: "qty", key, delta })}
                onPlace={() => act("place")}
              />
            </PhoneFrame>
          ),
        },
        {
          id: BOARD_ID,
          label: "Your board",
          lit: state.stage !== 0,
          cued: cued === "board",
          tabSubtitle: tabSubtitle(state, "board"),
          tabFlash: tabFlashes(state, "board"),
          node: (
            <StoryBoard
              state={state}
              onAct={act}
              left={left}
              landing={landing}
            />
          ),
        },
      ]}
      replay={{
        label: "Play it again",
        visible: state.stage >= 3,
        cued: state.stage === 4,
      }}
      onStepSelect={(n) => dispatch({ type: "go", step: n as StoryStep })}
      onScrollStep={(n) => {
        if (reduced) setScrolled(n as StoryStep);
        else dispatch({ type: "scroll", step: n as StoryStep });
      }}
      onFocusChange={(id) => dispatch({ type: "tab", screen: screenOf(id) })}
      onReplay={() => act("replay")}
    />
  );
}
