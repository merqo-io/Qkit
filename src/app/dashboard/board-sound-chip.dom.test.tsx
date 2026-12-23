// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BoardSoundChip } from "./board-sound-chip";

class FakeAudioContext extends EventTarget {
  state = "suspended";
  resume = vi.fn(async () => {
    this.state = "running";
    this.dispatchEvent(new Event("statechange"));
  });
}

let ctx: FakeAudioContext;

beforeEach(() => {
  vi.useFakeTimers();
  ctx = new FakeAudioContext();
  Object.assign(window, { __qkitAudioCtx: ctx });
  vi.stubGlobal("AudioContext", FakeAudioContext);
});

afterEach(() => {
  delete (window as { __qkitAudioCtx?: unknown }).__qkitAudioCtx;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const chip = () => screen.queryByRole("button", { name: "Enable sound" });
const settle = () => act(() => vi.advanceTimersByTimeAsync(0));

describe("BoardSoundChip", () => {
  it("shows while audio is suspended and sound is on", () => {
    render(<BoardSoundChip soundOn />);
    expect(chip()).toBeInTheDocument();
  });

  it("stays away when sound is off or audio is already running", () => {
    render(<BoardSoundChip soundOn={false} />);
    expect(chip()).not.toBeInTheDocument();
    ctx.state = "running";
    render(<BoardSoundChip soundOn />);
    expect(chip()).not.toBeInTheDocument();
  });

  it.each(["pointerDown", "keyDown"] as const)(
    "unlocks on the first %s and stops listening",
    async (gesture) => {
      render(<BoardSoundChip soundOn />);
      fireEvent[gesture](document.body);
      fireEvent.pointerUp(document.body);
      await settle();
      expect(chip()).not.toBeInTheDocument();
      const calls = ctx.resume.mock.calls.length;
      ctx.state = "suspended";
      fireEvent.pointerDown(document.body);
      expect(ctx.resume).toHaveBeenCalledTimes(calls);
    },
  );

  it("keeps its place until the finger lifts, so the tap lands where it aimed", async () => {
    render(<BoardSoundChip soundOn />);
    fireEvent.pointerDown(document.body);
    await settle();
    expect(chip()).toBeInTheDocument();
    fireEvent.pointerUp(document.body);
    await settle();
    expect(chip()).not.toBeInTheDocument();
  });

  it("retries on release, the only touch event iOS counts as a gesture", async () => {
    ctx.resume.mockImplementationOnce(async () => undefined);
    render(<BoardSoundChip soundOn />);
    fireEvent.pointerDown(document.body);
    fireEvent.pointerUp(document.body);
    await settle();
    expect(ctx.resume).toHaveBeenCalledTimes(2);
    expect(chip()).not.toBeInTheDocument();
  });

  it("shows for WebKit's interrupted state, and a tap resumes it", async () => {
    ctx.state = "interrupted";
    render(<BoardSoundChip soundOn />);
    expect(chip()).toBeInTheDocument();
    fireEvent.pointerDown(document.body);
    fireEvent.pointerUp(document.body);
    await settle();
    expect(ctx.resume).toHaveBeenCalled();
    expect(chip()).not.toBeInTheDocument();
  });

  it("comes back if the browser suspends audio again", async () => {
    ctx.state = "running";
    render(<BoardSoundChip soundOn />);
    await act(async () => {
      ctx.state = "suspended";
      ctx.dispatchEvent(new Event("statechange"));
    });
    expect(chip()).toBeInTheDocument();
  });
});
