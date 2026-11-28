const test = require('node:test');
const assert = require('node:assert/strict');
const { isPositiveInteger, parsePositiveInt } = require('../app');

test('isPositiveInteger: валидные', () => {
  assert.equal(isPositiveInteger(1), true);
  assert.equal(isPositiveInteger(42), true);
});

test('isPositiveInteger: невалидные', () => {
  assert.equal(isPositiveInteger(0), false);
  assert.equal(isPositiveInteger(-3), false);
  assert.equal(isPositiveInteger(1.5), false);
  assert.equal(isPositiveInteger('3'), false);
  assert.equal(isPositiveInteger(null), false);
});

test('parsePositiveInt: дефолт и валидные', () => {
  assert.equal(parsePositiveInt(undefined, 5, 50), 5);
  assert.equal(parsePositiveInt('10', 5, 50), 10);
});

test('parsePositiveInt: отсекает мусор', () => {
  assert.equal(parsePositiveInt('0', 5, 50), null);
  assert.equal(parsePositiveInt('-1', 5, 50), null);
  assert.equal(parsePositiveInt('abc', 5, 50), null);
  assert.equal(parsePositiveInt('999', 5, 50), null);
  assert.equal(parsePositiveInt(3, 5, 50), null); // не строка
});