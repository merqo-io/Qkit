// Type-level check that the hand-written Database["qkit"] shape agrees with
// generated.ts, which CI regenerates from supabase/migrations. Nothing here
// exists at runtime: a mismatch fails `tsc` (pnpm check) with the offending
// table, column or function named in the error.
import type { Database as Generated, Json } from "@/lib/db-types/generated";
import type { Database as Hand } from "@/lib/types";

type Gen = Generated["qkit"];
type Cur = Hand["qkit"];

type Expect<T extends true> = T;

type OptionalKeys<T> = {
  [K in keyof T]-?: object extends Pick<T, K> ? K : never;
}[keyof T];

type Strip<T> = Exclude<T, null | undefined>;

// A hand type may be narrower than the generator wherever the column is JSONB
// (generated: Json) or free text (generated: string), because those are
// narrowed on purpose. Every other column must match in both directions.
type ValueOk<H, G> = [Strip<H>] extends [Strip<G>]
  ? [Strip<G>] extends [Strip<H>]
    ? true
    : string extends Strip<G>
      ? true
      : [Json] extends [Strip<G>]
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

type FieldProblems<H, G, Nulls extends boolean> = {
  [K in keyof H & keyof G]-?: ValueOk<H[K], G[K]> extends true
    ? Nulls extends true
      ? [Json] extends [G[K]]
        ? never
        : NullMatch<H[K], G[K]> extends true
          ? never
          : `${K & string}: nullability differs`
      : never
    : `${K & string}: type differs`;
}[keyof H & keyof G];

// Row optionality is not compared: a Row column may be optional by hand so
// fixtures that predate it stay valid, while Insert and Update must match.
type ShapeProblems<
  H,
  G,
  Nulls extends boolean = true,
  CheckOptional extends boolean = true,
> =
  | {
      [K in Exclude<keyof G, keyof H>]: `${K & string}: missing in hand type`;
    }[Exclude<keyof G, keyof H>]
  | {
      [K in Exclude<keyof H, keyof G>]: `${K & string}: not in schema`;
    }[Exclude<keyof H, keyof G>]
  | {
      [K in keyof H & keyof G]: CheckOptional extends true
        ? (K extends OptionalKeys<H> ? true : false) extends (
            K extends OptionalKeys<G> ? true : false
          )
          ? never
          : `${K & string}: optionality differs`
        : never;
    }[keyof H & keyof G]
  | FieldProblems<Required<H>, Required<G>, Nulls>;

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
            ShapeProblems<Part<H[K], "Row">, Part<G[K], "Row">, true, false>
          >
        | PrefixAll<
            `table ${K & string}.Insert`,
            ShapeProblems<Part<H[K], "Insert">, Part<G[K], "Insert">>
          >
        | PrefixAll<
            `table ${K & string}.Update`,
            ShapeProblems<Part<H[K], "Update">, Part<G[K], "Update">>
          >;
    }[keyof H & keyof G];

type Part<T, P extends string> = T extends Record<P, infer X> ? X : never;

type PrefixAll<P extends string, S> = S extends string ? `${P}: ${S}` : never;

type NoArgs<A> = [A] extends [never] ? true : false;

// Generated scalar returns and arguments never carry null, so a hand type may
// add it. Set-returning functions are compared row by row with exact nulls.
type ArgsProblems<H, G> =
  NoArgs<G> extends true
    ? [keyof H] extends [never]
      ? never
      : H extends Record<string, never>
        ? never
        : "args: expected none"
    : ShapeProblems<H, G, false>;

type ReturnsProblems<H, G> = [G] extends [readonly (infer GR)[]]
  ? [Strip<H>] extends [readonly (infer HR)[]]
    ? ShapeProblems<HR, GR, false>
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
              G[K] extends { Args: infer A } ? A : never
            >
          >
        | PrefixAll<
            `function ${K & string}.Returns`,
            ReturnsProblems<
              H[K] extends { Returns: infer R } ? R : never,
              G[K] extends { Returns: infer R } ? R : never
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

export type SchemaDrift =
  | TableProblems<Cur["Tables"], Gen["Tables"]>
  | FunctionProblems<Cur["Functions"], Gen["Functions"]>
  | EnumProblems<Cur["Enums"], Gen["Enums"]>;

export type SchemaMatchesHandTypes = Expect<
  [SchemaDrift] extends [never] ? true : SchemaDrift
>;
