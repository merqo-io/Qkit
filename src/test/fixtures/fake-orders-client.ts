/**
 * An in-memory Supabase stand-in that applies the filters it is given, so a
 * test can check which orders a read returns rather than which calls it made.
 */
type Row = Record<string, unknown>;
type Test = (row: Row) => boolean;

function parseCondition(condition: string): Test {
  const notNull = /^(\w+)\.not\.is\.null$/.exec(condition);
  if (notNull) return (row) => row[notNull[1]] !== null;
  const within = /^(\w+)\.in\.\((.*)\)$/.exec(condition);
  if (within) {
    const values = within[2].split(",");
    return (row) => values.includes(String(row[within[1]]));
  }
  throw new Error(`Unsupported condition: ${condition}`);
}

// PostgREST ORs the conditions of one group and ANDs separate groups.
function parseOrGroup(group: string): Test {
  // Matching whole conditions keeps the commas inside an `in.(...)` list.
  const conditions = group.match(/[^,(]+(?:\([^)]*\))?/g) ?? [];
  const tests = conditions.map(parseCondition);
  return (row) => tests.some((test) => test(row));
}

export function fakeOrdersClient(tables: Record<string, Row[]>) {
  return {
    from(table: string) {
      const tests: Test[] = [];
      let start = 0;
      let end = Number.POSITIVE_INFINITY;
      const keep = (test: Test) => {
        tests.push(test);
        return chain;
      };
      const chain = {
        select: () => chain,
        order: () => chain,
        eq: (column: string, value: unknown) =>
          keep((row) => row[column] === value),
        neq: (column: string, value: unknown) =>
          keep((row) => row[column] !== value),
        in: (column: string, values: unknown[]) =>
          keep((row) => values.includes(row[column])),
        gte: (column: string, value: string) =>
          keep((row) => String(row[column]) >= value),
        lt: (column: string, value: string) =>
          keep((row) => String(row[column]) < value),
        or: (group: string) => keep(parseOrGroup(group)),
        range: (from: number, to: number) => {
          start = from;
          end = to + 1;
          return chain;
        },
        limit: (count: number) => {
          end = start + count;
          return chain;
        },
        then(resolve: (value: { data: Row[]; error: null }) => unknown) {
          const data = (tables[table] ?? [])
            .filter((row) => tests.every((test) => test(row)))
            .slice(start, end);
          return Promise.resolve({ data, error: null }).then(resolve);
        },
      };
      return chain;
    },
  };
}
