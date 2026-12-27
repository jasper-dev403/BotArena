// Only deterministic decide(view) programs with simple, traceable access
// to the input qualify. A missed optimization always falls back to V8.
// Never change the submitted code or advance the game clock here.
export function positionKey(program) {
  const body = program.body.filter((n) => !n.directive);
  const fn = body[0],
    param = fn?.params?.[0];
  if (
    body.length !== 1 ||
    fn.type !== "FunctionDeclaration" ||
    fn.id?.name !== "decide" ||
    fn.params.length !== 1 ||
    param.type !== "Identifier" ||
    fn.async ||
    fn.generator
  )
    return;
  const nodes = [],
    parents = new Map(),
    work = [[fn, null]];
  while (work.length) {
    const [node, parent] = work.pop();
    nodes.push(node);
    parents.set(node, parent);
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) {
        for (const child of value) if (child?.type) work.push([child, node]);
      } else if (value?.type) work.push([value, node]);
    }
  }
  const limits = new Set(),
    aliases = new Set();
  const fields = new Set([
    "width",
    "height",
    "self",
    "opponent",
    "food",
    "tick",
  ]);
  const forbidden = new Set([
    "arguments",
    "eval",
    "Function",
    "constructor",
    "__proto__",
    "prototype",
    "input",
    "parseView",
    "play",
    "globalThis",
    "Reflect",
    "Proxy",
    "this",
    "WebAssembly",
    "WeakRef",
    "Error",
    "Atomics",
    "SharedArrayBuffer",
  ]);
  function comparison(n) {
    const p = parents.get(n);
    if (
      p?.type !== "BinaryExpression" ||
      p.left !== n ||
      !["<", ">=", "<=", ">"].includes(p.operator) ||
      p.right.type !== "Literal" ||
      !Number.isSafeInteger(p.right.value)
    )
      return false;
    limits.add(
      p.right.value + Number(p.operator === "<=" || p.operator === ">"),
    );
    return true;
  }
  for (const n of nodes) {
    if (
      [
        "ThisExpression",
        "ImportExpression",
        "TaggedTemplateExpression",
        "AwaitExpression",
        "YieldExpression",
        "ClassExpression",
        "ClassDeclaration",
        "WithStatement",
      ].includes(n.type) ||
      n.async ||
      n.generator
    )
      return;
    if (
      n.type === "CallExpression" &&
      n.callee.type !== "Identifier" &&
      !(
        n.callee.type === "MemberExpression" &&
        !n.callee.computed &&
        [
          "fill",
          "push",
          "pop",
          "slice",
          "sort",
          "abs",
          "min",
          "max",
          "floor",
          "ceil",
          "round",
          "trunc",
        ].includes(n.callee.property.name)
      )
    )
      return;
    if (n.type !== "Identifier") continue;
    if (forbidden.has(n.name)) return;
    if (n.name !== param.name || n === param) continue;
    const read = parents.get(n);
    if (
      read.type !== "MemberExpression" ||
      read.object !== n ||
      read.computed ||
      !fields.has(read.property.name)
    )
      return;
    if (read.property.name !== "tick") continue;
    if (comparison(read)) continue;
    let value = read,
      p = parents.get(read);
    if (
      p.type === "BinaryExpression" &&
      p.operator === "|" &&
      p.left === read &&
      p.right.value === 0
    ) {
      value = p;
      p = parents.get(value);
    }
    if (
      p.type !== "VariableDeclarator" ||
      p.init !== value ||
      p.id.type !== "Identifier" ||
      aliases.has(p.id.name)
    )
      return;
    aliases.add(p.id.name);
  }
  for (const n of nodes) {
    if (n.type !== "Identifier" || !aliases.has(n.name)) continue;
    const p = parents.get(n);
    if (p.type === "VariableDeclarator" && p.id === n) {
      const init = p.init;
      if (!init) return;
      const read =
        init.type === "BinaryExpression" &&
        init.operator === "|" &&
        init.right.value === 0
          ? init.left
          : init;
      if (
        read.type !== "MemberExpression" ||
        read.object.name !== param.name ||
        read.property.name !== "tick"
      )
        return;
      continue;
    }
    if (p.type === "MemberExpression" && p.property === n && !p.computed)
      continue;
    if (!comparison(n)) return;
  }
  const cuts = [...limits].sort((a, b) => a - b);
  return (view) => {
    let range = 0;
    while (range < cuts.length && view.tick >= cuts[range]) range++;
    return JSON.stringify([
      view.width,
      view.height,
      view.self,
      view.opponent,
      view.food,
      range,
    ]);
  };
}
