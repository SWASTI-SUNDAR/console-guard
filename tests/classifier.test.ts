import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyArgs } from "../src/classifier.js";

test("plain string literal is low risk", () => {
  const r = classifyArgs('"hello world"');
  assert.equal(r.risk, "low");
  assert.deepEqual(r.matchedKeywords, []);
});

test("multiple plain string literals are low risk", () => {
  const r = classifyArgs('"hello", "world"');
  assert.equal(r.risk, "low");
});

test("single quoted plain string is low risk", () => {
  const r = classifyArgs("'simple message'");
  assert.equal(r.risk, "low");
});

test("template literal with no interpolation is low risk", () => {
  const r = classifyArgs("`just a string`");
  assert.equal(r.risk, "low");
});

test("variable reference is medium risk", () => {
  const r = classifyArgs("user");
  assert.equal(r.risk, "medium");
});

test("object literal is medium risk", () => {
  const r = classifyArgs("{ id: 1, name: 'alice' }");
  assert.equal(r.risk, "medium");
});

test("template literal with interpolated variable is medium risk", () => {
  const r = classifyArgs("`user is ${userId}`");
  assert.equal(r.risk, "medium");
});

test("password keyword is high risk", () => {
  const r = classifyArgs("password");
  assert.equal(r.risk, "high");
  assert.ok(r.matchedKeywords.includes("password"));
});

test("token keyword is high risk", () => {
  const r = classifyArgs("authToken");
  assert.equal(r.risk, "high");
});

test("apiKey keyword is high risk (camelCase variant)", () => {
  const r = classifyArgs("apiKey");
  assert.equal(r.risk, "high");
});

test("api_key keyword is high risk (snake_case variant)", () => {
  const r = classifyArgs("api_key");
  assert.equal(r.risk, "high");
});

test("jwt keyword is high risk", () => {
  const r = classifyArgs("jwt");
  assert.equal(r.risk, "high");
});

test("ssn keyword is high risk", () => {
  const r = classifyArgs("user.ssn");
  assert.equal(r.risk, "high");
});

test("cvv keyword is high risk", () => {
  const r = classifyArgs("payment.cvv");
  assert.equal(r.risk, "high");
});

test("object literal with sensitive key is high risk", () => {
  const r = classifyArgs("{ password: 'x' }");
  assert.equal(r.risk, "high");
});

test("template literal with sensitive interpolation is high risk", () => {
  const r = classifyArgs("`user token: ${token}`");
  assert.equal(r.risk, "high");
});

test("similar but unrelated word is not flagged (e.g. keyboard)", () => {
  const r = classifyArgs("keyboard");
  assert.notEqual(r.risk, "high");
});

test("empty args is low risk", () => {
  const r = classifyArgs("");
  assert.equal(r.risk, "low");
});
