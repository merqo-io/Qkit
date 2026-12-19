"use client";

import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Store } from "lucide-react";
import { AsyncSubmitButton } from "@merqo/ui";
import { Input, Label } from "@merqo/ui/primitives";

import { Ticket } from "@/components/widgets/ticket";
import {
  DEFAULT_STARTER_TEMPLATE,
  onboardingInputSchema,
  STARTER_TEMPLATE_KEYS,
  STARTER_TEMPLATE_META,
  type OnboardingInput,
} from "@/lib/booth/starter-templates";
import { useAsyncAction, navigatingAway } from "@/hooks/use-async-action";
import { createVendor } from "./actions";

export function OnboardingForm() {
  const router = useRouter();
  const { pending: loading, run } = useAsyncAction();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<OnboardingInput>({
    resolver: zodResolver(onboardingInputSchema),
    defaultValues: { name: "", boothType: DEFAULT_STARTER_TEMPLATE },
  });

  function onSubmit(data: OnboardingInput) {
    return run(async () => {
      const result = await createVendor(data);
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      // replace (not push) so Back doesn't return to onboarding; no refresh — the
      // dashboard is revalidate=0 so it re-fetches the new vendor on navigation,
      // and a refresh here would cancel the navigation.
      router.replace(
        result.boothId
          ? `/dashboard/booths/${result.boothId}/qr`
          : "/dashboard",
      );
      await navigatingAway();
    });
  }

  return (
    <main className="min-h-screen flex items-center justify-center p-5">
      <div className="w-full max-w-md">
        <Ticket shadow="lifted">
          <div className="px-7 pt-9 pb-7">
            <span className="inline-flex items-center gap-2 rounded-full bg-primary/10 px-3 py-1 text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-primary">
              <Store className="size-3.5" />
              Step 1 of 1
            </span>

            <h1 className="font-display mt-5 text-4xl font-semibold leading-[1.05]">
              Set up your booth
            </h1>
            <p className="mt-2 text-[0.95rem] text-muted-foreground">
              This is the name customers see when they scan your booth.
            </p>

            <form onSubmit={handleSubmit(onSubmit)} className="mt-8 space-y-7">
              <div className="space-y-2.5">
                <Label
                  htmlFor="name"
                  className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                >
                  Business name
                </Label>
                <Input
                  id="name"
                  placeholder="Sunny Corner"
                  autoFocus
                  className="h-12 rounded-xl text-base"
                  aria-invalid={!!errors.name}
                  aria-describedby={errors.name ? "name-error" : undefined}
                  {...register("name")}
                />
                {errors.name && (
                  <p
                    id="name-error"
                    className="text-sm font-medium text-destructive"
                  >
                    {errors.name.message}
                  </p>
                )}
              </div>

              <fieldset className="space-y-2.5">
                <legend className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  What do you sell?
                </legend>
                <div className="grid grid-cols-2 gap-2.5">
                  {STARTER_TEMPLATE_KEYS.map((key) => (
                    <label key={key} className="cursor-pointer">
                      <input
                        type="radio"
                        value={key}
                        className="peer sr-only"
                        {...register("boothType")}
                      />
                      <span className="flex min-h-14 flex-col justify-center rounded-xl border bg-card px-3.5 py-2.5 peer-checked:border-primary peer-checked:bg-primary/10 peer-focus-visible:ring-2 peer-focus-visible:ring-ring">
                        <span className="text-sm font-semibold">
                          {STARTER_TEMPLATE_META[key].label}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {STARTER_TEMPLATE_META[key].description}
                        </span>
                      </span>
                    </label>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">
                  We add a few sample items you can edit or remove.
                </p>
              </fieldset>

              <AsyncSubmitButton
                pending={loading}
                pendingChildren="Saving…"
                className="h-12 w-full rounded-xl text-base font-semibold"
              >
                Open my booth →
              </AsyncSubmitButton>
            </form>
          </div>

          <div className="perforation" />
          <p className="bg-card px-7 py-4 text-center text-xs text-muted-foreground">
            You can rename it any time from your dashboard.
          </p>
        </Ticket>
      </div>
    </main>
  );
}
