type Schema = Record<string, unknown>;

const INDENT = '  ';

function isSchema(value: unknown): value is Schema {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function literal(value: unknown): string {
  return JSON.stringify(value) ?? 'unknown';
}

function docLines(schema: Schema, pad: string): string[] {
  const description =
    typeof schema.description === 'string' ? schema.description.trim() : '';
  if (description === '') {
    return [];
  }
  const lines = description.replace(/\*\//g, '*\\/').split('\n');
  return lines.length === 1
    ? [`${pad}/** ${lines[0]} */`]
    : [`${pad}/**`, ...lines.map((line) => `${pad} * ${line}`), `${pad} */`];
}

function propertyKey(name: string): string {
  return /^[A-Za-z_$][\w$]*$/.test(name) ? name : literal(name);
}

function union(members: unknown[], depth: number): string {
  const types = members.filter(isSchema).map((member) => typeOf(member, depth));
  return types.length === 0 ? 'unknown' : [...new Set(types)].join(' | ');
}

function objectType(schema: Schema, depth: number): string {
  const properties = isSchema(schema.properties) ? schema.properties : {};
  const required = new Set(
    Array.isArray(schema.required) ? schema.required.map(String) : [],
  );
  const pad = INDENT.repeat(depth + 1);
  const lines = Object.entries(properties).flatMap(([name, value]) => {
    const property = isSchema(value) ? value : {};
    const optional = required.has(name) ? '' : '?';
    return [
      ...docLines(property, pad),
      `${pad}${propertyKey(name)}${optional}: ${typeOf(property, depth + 1)};`,
    ];
  });
  if (isSchema(schema.additionalProperties)) {
    lines.push(
      `${pad}[key: string]: ${typeOf(schema.additionalProperties, depth + 1)};`,
    );
  }
  return lines.length === 0
    ? 'Record<string, unknown>'
    : `{\n${lines.join('\n')}\n${INDENT.repeat(depth)}}`;
}

function typeOf(schema: Schema, depth: number): string {
  if ('const' in schema) {
    return literal(schema.const);
  }
  if (Array.isArray(schema.enum)) {
    return schema.enum.map(literal).join(' | ');
  }
  if (Array.isArray(schema.anyOf)) {
    return union(schema.anyOf, depth);
  }
  if (Array.isArray(schema.oneOf)) {
    return union(schema.oneOf, depth);
  }
  const types: unknown = schema.type;
  if (Array.isArray(types)) {
    return union(
      types.map((type: unknown) => ({ ...schema, type })),
      depth,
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
        ? typeOf(schema.items, depth)
        : 'unknown';
      return /[|&\s]/.test(item) && !item.startsWith('{')
        ? `(${item})[]`
        : `${item}[]`;
    }
    case 'object':
      return objectType(schema, depth);
    default:
      return isSchema(schema.properties)
        ? objectType(schema, depth)
        : 'unknown';
  }
}

/** The TypeScript type a JSON Schema (draft 2020-12, as zod writes it) describes, descriptions kept as doc comments. */
export function jsonSchemaToTypeScript(
  schema: Record<string, unknown>,
): string {
  return typeOf(schema, 0);
}
