import { test } from "node:test";
import assert from "node:assert/strict";
import { findConsoleCalls } from "../src/scanner.js";

const FILE = "/tmp/example.ts";

test("detects basic console.log with plain string", () => {
  const findings = findConsoleCalls(`console.log("hello");`, FILE);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].method, "log");
  assert.equal(findings[0].risk, "low");
  assert.equal(findings[0].line, 1);
});

test("detects console.warn, error, info, debug", () => {
  const src = [
    'console.warn("w");',
    'console.error("e");',
    'console.info("i");',
    'console.debug("d");',
  ].join("\n");
  const findings = findConsoleCalls(src, FILE);
  assert.equal(findings.length, 4);
  assert.deepEqual(
    findings.map((f) => f.method).sort(),
    ["debug", "error", "info", "warn"],
  );
});

test("classifies console.log with password as high risk", () => {
  const findings = findConsoleCalls(
    `const password = "x"; console.log(password);`,
    FILE,
  );
  assert.equal(findings.length, 1);
  assert.equal(findings[0].risk, "high");
});

test("classifies console.log with object as medium risk", () => {
  const findings = findConsoleCalls(`console.log(user);`, FILE);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].risk, "medium");
});

test("ignores console.log inside line comment", () => {
  const findings = findConsoleCalls(
    `// console.log("hidden");\nconsole.log("real");`,
    FILE,
  );
  assert.equal(findings.length, 1);
  assert.equal(findings[0].line, 2);
});

test("ignores console.log inside block comment", () => {
  const findings = findConsoleCalls(
    `/* console.log("hidden"); */\nconsole.log("real");`,
    FILE,
  );
  assert.equal(findings.length, 1);
  assert.equal(findings[0].line, 2);
});

test("ignores console.log inside string literal", () => {
  const findings = findConsoleCalls(
    `const s = "console.log(\\"x\\")"; console.log("real");`,
    FILE,
  );
  assert.equal(findings.length, 1);
  assert.equal(findings[0].snippet, 'console.log("real")');
});

test("ignores console.log inside template literal", () => {
  const findings = findConsoleCalls(
    "const s = `console.log(\"x\")`;\nconsole.log(\"real\");",
    FILE,
  );
  assert.equal(findings.length, 1);
});

test("handles nested template interpolation", () => {
  const findings = findConsoleCalls(
    "console.log(`hello ${name + ` (${id})`}`);",
    FILE,
  );
  assert.equal(findings.length, 1);
});

test("handles multi-line console.log call", () => {
  const src = `console.log(
  "user",
  user
);`;
  const findings = findConsoleCalls(src, FILE);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].line, 1);
  assert.equal(findings[0].endLine, 4);
  assert.equal(findings[0].risk, "medium");
});

test("handles balanced parens inside arguments", () => {
  const findings = findConsoleCalls(
    `console.log(JSON.stringify({a:1, b:[1,2,3]}));`,
    FILE,
  );
  assert.equal(findings.length, 1);
  assert.equal(findings[0].risk, "medium");
});

test("does not match myconsole.log", () => {
  const findings = findConsoleCalls(`myconsole.log("x");`, FILE);
  assert.equal(findings.length, 0);
});

test("does not match console.table (unsupported method)", () => {
  const findings = findConsoleCalls(`console.table(data);`, FILE);
  assert.equal(findings.length, 0);
});

test("captures correct line numbers across multiple calls", () => {
  const src = `function a() {
  console.log("one");
}

function b() {
  console.log("two");
}`;
  const findings = findConsoleCalls(src, FILE);
  assert.equal(findings.length, 2);
  assert.equal(findings[0].line, 2);
  assert.equal(findings[1].line, 6);
});

test("captures column numbers", () => {
  const findings = findConsoleCalls(`  console.log("x");`, FILE);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].column, 3);
});
