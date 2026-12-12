type Schema = Record<string, unknown>;

const INDENT = '  ';

function isSchema(value: unknown): value is Schema {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function literal(value: unknown): string {
  return JSON.stringify(value) ?? 'unknown';
}

/** The named schemas a `$ref` points into, and the ones being written, so a recursive one ends. */
interface Refs {
  root: Schema;
  open: ReadonlySet<string>;
}

function refTarget(ref: string, root: Schema): Schema | null {
  const [, group, name] = /^#\/(\$defs|definitions)\/(.+)$/.exec(ref) ?? [];
  const defs = group === undefined ? undefined : root[group];
  const target = isSchema(defs) && name !== undefined ? defs[name] : undefined;
  return isSchema(target) ? target : null;
}

/** A referenced schema as its target, the reference's own keys (its description) on top. */
function dereferenced(schema: Schema, root: Schema): Schema {
  const { $ref, ...own } = schema;
  const target = typeof $ref === 'string' ? refTarget($ref, root) : null;
  return target === null ? schema : { ...target, ...own };
}

function bound(value: unknown): number | undefined {
  return typeof value === 'number' && Math.abs(value) < Number.MAX_SAFE_INTEGER
    ? value
    : undefined;
}

function range(
  min: number | undefined,
  max: number | undefined,
  unit: (n: number) => string,
): string | null {
  if (min !== undefined && max !== undefined) {
    return `${min}–${unit(max)}`;
  }
  if (min !== undefined) {
    return `at least ${unit(min)}`;
  }
  return max === undefined ? null : `at most ${unit(max)}`;
}

const plural = (noun: string) => (n: number) =>
  `${n} ${noun}${n === 1 ? '' : 's'}`;

/** What a TypeScript type cannot say of a value: integer, its range, how many items, how long. */
function limitsOf(schema: Schema, refs: Refs): string {
  const own = dereferenced(schema, refs.root);
  const present = Array.isArray(own.anyOf)
    ? own.anyOf.filter(isSchema).filter((member) => member.type !== 'null')
    : [];
  const value = present.length === 1 ? present[0]! : own;
  const minLength = bound(value.minLength);
  const above = bound(value.exclusiveMinimum);
  return [
    value.type === 'integer' ? 'integer' : null,
    above === undefined ? null : `more than ${above}`,
    range(bound(value.minimum), bound(value.maximum), String),
    range(
      bound(value.minItems) || undefined,
      bound(value.maxItems),
      plural('item'),
    ),
    range(
      minLength !== undefined && minLength > 1 ? minLength : undefined,
      bound(value.maxLength),
      plural('character'),
    ),
  ]
    .filter((note) => note !== null)
    .join(', ');
}

function docLines(schema: Schema, pad: string, refs: Refs): string[] {
  const description =
    typeof schema.description === 'string' ? schema.description.trim() : '';
  const limits = limitsOf(schema, refs);
  const doc =
    description !== '' && limits !== ''
      ? `${description} (${limits})`
      : description || limits;
  if (doc === '') {
    return [];
  }
  const lines = doc.replace(/\*\//g, '*\\/').split('\n');
  return lines.length === 1
    ? [`${pad}/** ${lines[0]} */`]
    : [`${pad}/**`, ...lines.map((line) => `${pad} * ${line}`), `${pad} */`];
}

function propertyKey(name: string): string {
  return /^[A-Za-z_$][\w$]*$/.test(name) ? name : literal(name);
}

function union(members: unknown[], depth: number, refs: Refs): string {
  const types = members
    .filter(isSchema)
    .map((member) => typeOf(member, depth, refs));
  return types.length === 0 ? 'unknown' : [...new Set(types)].join(' | ');
}

function objectType(schema: Schema, depth: number, refs: Refs): string {
  const properties = isSchema(schema.properties) ? schema.properties : {};
  const required = new Set(
    Array.isArray(schema.required) ? schema.required.map(String) : [],
  );
  const pad = INDENT.repeat(depth + 1);
  const lines = Object.entries(properties).flatMap(([name, value]) => {
    const property = isSchema(value) ? value : {};
    const optional = required.has(name) ? '' : '?';
    return [
      ...docLines(property, pad, refs),
      `${pad}${propertyKey(name)}${optional}: ${typeOf(property, depth + 1, refs)};`,
    ];
  });
  if (isSchema(schema.additionalProperties)) {
    lines.push(
      `${pad}[key: string]: ${typeOf(schema.additionalProperties, depth + 1, refs)};`,
    );
  }
  return lines.length === 0
    ? 'Record<string, unknown>'
    : `{\n${lines.join('\n')}\n${INDENT.repeat(depth)}}`;
}

function typeOf(schema: Schema, depth: number, refs: Refs): string {
  if (typeof schema.$ref === 'string') {
    const target = refTarget(schema.$ref, refs.root);
    return target === null || refs.open.has(schema.$ref)
      ? 'unknown'
      : typeOf(target, depth, {
          root: refs.root,
          open: new Set([...refs.open, schema.$ref]),
        });
  }
  if ('const' in schema) {
    return literal(schema.const);
  }
  if (Array.isArray(schema.enum)) {
    return schema.enum.map(literal).join(' | ');
  }
  if (Array.isArray(schema.anyOf)) {
    return union(schema.anyOf, depth, refs);
  }
  if (Array.isArray(schema.oneOf)) {
    return union(schema.oneOf, depth, refs);
  }
  const types: unknown = schema.type;
  if (Array.isArray(types)) {
    return union(
      types.map((type: unknown) => ({ ...schema, type })),
      depth,
      refs,
    );
  }
  switch (schema.type) {
    case 'string':
      return 'string';
    case 'number':
    case 'integer':
      return 'number';
    case 'boolean':
      return 'boolean';
    case 'null':
      return 'null';
    case 'array': {
      const item = isSchema(schema.items)
        ? typeOf(schema.items, depth, refs)
        : 'unknown';
      return /[|&\s]/.test(item) && !item.startsWith('{')
        ? `(${item})[]`
        : `${item}[]`;
    }
    case 'object':
      return objectType(schema, depth, refs);
    default:
      return isSchema(schema.properties)
        ? objectType(schema, depth, refs)
        : 'unknown';
  }
}

/**
 * The TypeScript type a JSON Schema (draft 2020-12, as zod writes it) describes:
 * `$ref`s followed, and each property's description and limits kept as doc
 * comments, so what a script reads cannot drift from what the call is held to.
 */
export function jsonSchemaToTypeScript(
  schema: Record<string, unknown>,
): string {
  return typeOf(schema, 0, { root: schema, open: new Set() });
}
