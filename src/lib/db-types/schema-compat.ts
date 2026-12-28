// Type-level check that the hand-written Database["qkit"] shape agrees with
// generated.ts, which CI regenerates from supabase/migrations. Nothing here
// exists at runtime: a mismatch fails `tsc` (pnpm check) with the offending
// table, column or function named in the error.
import type { Database as Generated, Json } from "@/lib/db-types/generated";
import type { Database as Hand } from "@/lib/types";

type Gen = Generated["qkit"];
type Cur = Hand["qkit"];

type Expect<T extends true> = T;

// Deliberate, reviewed deviations of the hand types from the generator, as
// "<scope>.<column>:<kind>". Scope is the table name for Row shapes and the
// function name for set-returning RPC rows.
// - orders.arrived_at / orders.cancel_reason / orders.discount_code_id / orders.pay_code / orders.is_test are optional on Row so the
//   many order fixtures and realtime payload builders that predate them stay
//   valid; the DB always returns them.
// - booths.arrival_confirm_method is optional on Row: it is missing from a
//   database that has not had 0159 applied by hand.
// - get_showcase_vendors.logo_url is nullable: the generator cannot see that
//   the function's CASE expression yields NULL for vendors without an avatar.
type Allowed =
  | "booths.arrival_confirm_method:optional"
  | "orders.arrived_at:optional"
  | "orders.cancel_reason:optional"
  | "orders.is_test:optional"
  | "orders.pay_code:optional"
  | "orders.discount_code_id:optional"
  | "get_showcase_vendors.logo_url:nullable";

type OptionalKeys<T> = {
  [K in keyof T]-?: object extends Pick<T, K> ? K : never;
}[keyof T];

type Strip<T> = Exclude<T, null | undefined>;

// Hand types may be narrower than the generator in two deliberate cases only:
// a text column (generated: string) narrowed to a string-literal union, and a
// JSONB column (generated: Json) narrowed to a concrete shape that is
// assignable to Json. Everything else must match in both directions, and a
// never-typed hand column passes only against a never or undefined generated one.
type ValueOk<H, G> = [Strip<G>] extends [never]
  ? [Strip<H>] extends [never]
    ? true
    : false
  : [Strip<H>] extends [never]
    ? false
    : [Strip<H>] extends [Strip<G>]
      ? [Strip<G>] extends [Strip<H>]
        ? true
        : [Strip<G>] extends [string]
          ? [string] extends [Strip<G>]
            ? [Strip<H>] extends [string]
              ? true
              : false
            : false
          : [Strip<Json>] extends [Strip<G>]
            ? true
            : false
      : false;

// JSONB columns surface as Json, which already includes null, so a nullable
// and a non-null jsonb column are indistinguishable and skip the null check.
type NullMatch<H, G> = [null extends H ? true : false] extends [
  null extends G ? true : false,
]
  ? [null extends G ? true : false] extends [null extends H ? true : false]
    ? true
    : false
  : false;

type FieldProblems<H, G, Nulls extends boolean, Scope extends string> = {
  [K in keyof H & keyof G]-?: ValueOk<H[K], G[K]> extends true
    ? Nulls extends true
      ? [Json] extends [G[K]]
        ? never
        : NullMatch<H[K], G[K]> extends true
          ? never
          : `${Scope}.${K & string}:nullable` extends Allowed
            ? never
            : `${K & string}: nullability differs`
      : never
    : `${K & string}: type differs`;
}[keyof H & keyof G];

type ShapeProblems<H, G, Nulls extends boolean, Scope extends string> =
  | {
      [K in Exclude<keyof G, keyof H>]: `${K & string}: missing in hand type`;
    }[Exclude<keyof G, keyof H>]
  | {
      [K in Exclude<keyof H, keyof G>]: `${K & string}: not in schema`;
    }[Exclude<keyof H, keyof G>]
  | {
      [K in keyof H & keyof G]: (
        K extends OptionalKeys<H> ? true : false
      ) extends (K extends OptionalKeys<G> ? true : false)
        ? never
        : `${Scope}.${K & string}:optional` extends Allowed
          ? never
          : `${K & string}: optionality differs`;
    }[keyof H & keyof G]
  | FieldProblems<Required<H>, Required<G>, Nulls, Scope>;

// Each table is checked as Row, Insert and Update; the table list itself must
// match so adding a table to the schema forces a hand type for it.
type TableProblems<H, G> =
  | {
      [K in Exclude<
        keyof G,
        keyof H
      >]: `table ${K & string}: missing in hand types`;
    }[Exclude<keyof G, keyof H>]
  | {
      [K in Exclude<keyof H, keyof G>]: `table ${K & string}: not in schema`;
    }[Exclude<keyof H, keyof G>]
  | {
      [K in keyof H & keyof G]:
        | PrefixAll<
            `table ${K & string}.Row`,
            ShapeProblems<
              Part<H[K], "Row">,
              Part<G[K], "Row">,
              true,
              K & string
            >
          >
        | PrefixAll<
            `table ${K & string}.Insert`,
            ShapeProblems<
              Part<H[K], "Insert">,
              Part<G[K], "Insert">,
              true,
              `${K & string}.Insert`
            >
          >
        | PrefixAll<
            `table ${K & string}.Update`,
            ShapeProblems<
              Part<H[K], "Update">,
              Part<G[K], "Update">,
              true,
              `${K & string}.Update`
            >
          >;
    }[keyof H & keyof G];

type Part<T, P extends string> = T extends Record<P, infer X> ? X : never;

type PrefixAll<P extends string, S> = S extends string ? `${P}: ${S}` : never;

type NoArgs<A> = [A] extends [never] ? true : false;

// Generated scalar returns and arguments never carry null, so a hand type may
// add it. Set-returning functions are compared row by row, nullability
// included (see Allowed for the one deliberate exception).
type ArgsProblems<H, G, Scope extends string> =
  NoArgs<G> extends true
    ? [keyof H] extends [never]
      ? never
      : H extends Record<string, never>
        ? never
        : "args: expected none"
    : ShapeProblems<H, G, false, `${Scope}.Args`>;

type ReturnsProblems<H, G, Scope extends string> = [G] extends [
  readonly (infer GR)[],
]
  ? [Strip<H>] extends [readonly (infer HR)[]]
    ? ShapeProblems<HR, GR, true, Scope>
    : "returns: expected a row array"
  : ValueOk<H, G> extends true
    ? never
    : "returns: type differs";

type FunctionProblems<H, G> =
  | {
      [K in Exclude<
        keyof G,
        keyof H
      >]: `function ${K & string}: missing in hand types`;
    }[Exclude<keyof G, keyof H>]
  | {
      [K in Exclude<keyof H, keyof G>]: `function ${K & string}: not in schema`;
    }[Exclude<keyof H, keyof G>]
  | {
      [K in keyof H & keyof G]:
        | PrefixAll<
            `function ${K & string}.Args`,
            ArgsProblems<
              H[K] extends { Args: infer A } ? A : never,
              G[K] extends { Args: infer A } ? A : never,
              K & string
            >
          >
        | PrefixAll<
            `function ${K & string}.Returns`,
            ReturnsProblems<
              H[K] extends { Returns: infer R } ? R : never,
              G[K] extends { Returns: infer R } ? R : never,
              K & string
            >
          >;
    }[keyof H & keyof G];

type EnumProblems<H, G> = {
  [K in keyof H | keyof G]: K extends keyof H
    ? K extends keyof G
      ? [H[K]] extends [G[K]]
        ? [G[K]] extends [H[K]]
          ? never
          : `enum ${K & string}: differs`
        : `enum ${K & string}: differs`
      : `enum ${K & string}: not in schema`
    : `enum ${K & string}: missing in hand types`;
}[keyof H | keyof G];

// Views and composite types are not used by the qkit schema; the key sets must
// stay empty on both sides so adding one forces a deliberate comparison.
type KeySetProblems<Label extends string, H, G> =
  | {
      [K in Exclude<
        keyof G,
        keyof H
      >]: `${Label} ${K & string}: missing in hand types`;
    }[Exclude<keyof G, keyof H>]
  | {
      [K in Exclude<keyof H, keyof G>]: `${Label} ${K & string}: not in schema`;
    }[Exclude<keyof H, keyof G>];

export type SchemaDrift =
  | KeySetProblems<"view", Cur["Views"], Gen["Views"]>
  | KeySetProblems<
      "composite type",
      Cur["CompositeTypes"],
      Gen["CompositeTypes"]
    >
  | TableProblems<Cur["Tables"], Gen["Tables"]>
  | FunctionProblems<Cur["Functions"], Gen["Functions"]>
  | EnumProblems<Cur["Enums"], Gen["Enums"]>;

export type SchemaMatchesHandTypes = Expect<
  [SchemaDrift] extends [never] ? true : SchemaDrift
>;
