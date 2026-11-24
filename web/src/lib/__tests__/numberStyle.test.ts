// P-80: decimal comma and thousands change the separators only. Every
// digit, sign and exponent stays where it was, in both directions.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_NUMBER_STYLE, THIN_SPACE, delocalizeNumber, localizeText, numberStyleOf,
  plotlySeparators, type NumberStyle,
} from "../numberStyle.ts";
import { formatSig } from "../../types.ts";

const COMMA: NumberStyle = { decimal: ",", thousands: "none" };
const COMMA_SPACE: NumberStyle = { decimal: ",", thousands: "space" };
const COMMA_POINT: NumberStyle = { decimal: ",", thousands: "mark" };
const POINT_SPACE: NumberStyle = { decimal: ".", thousands: "space" };
const POINT_COMMA: NumberStyle = { decimal: ".", thousands: "mark" };
const STYLES = [COMMA, COMMA_SPACE, COMMA_POINT, POINT_SPACE, POINT_COMMA];

const digits = (s: string) => s.replace(/[^\d]/g, "");

// Values across the formatter's range: tiny, e-notation, plain, large.
const VALUES = [0, 1, -1, 0.5, 1.23, -6.983, 1e-12, 1.04e-7, 9.694e-8, 0.000999, 0.001,
  0.0321, 12.5, 999.95, 1234.5, 12345.6, 99999, 123456.75, 1e12, -2.5e12, 3.14159265, 1 / 3];

test("the default style returns every text unchanged (pins stay byte for byte)", () => {
  for (const t of ["IC50 = 1.23 µM", "(0.8, 1.2)", "n = 123456.75", "5,000 resamples"]) {
    assert.equal(localizeText(t, DEFAULT_NUMBER_STYLE), t);
  }
});

test("acceptance: the IC50 reads 1,23 µM and an axis tick 0,5", () => {
  assert.equal(localizeText("IC50 = 1.23 µM", COMMA), "IC50 = 1,23 µM");
  assert.equal(localizeText("0.5", COMMA), "0,5");
});

test("formatSig output at every precision: digits unchanged, only the separator differs", () => {
  for (const sig of [2, 3, 4, 6, 10]) {
    for (const v of VALUES) {
      const plain = formatSig(v, sig);
      for (const s of STYLES) {
        const out = localizeText(plain, s);
        assert.equal(digits(out), digits(plain), `${plain} in ${JSON.stringify(s)}`);
        // back again: the same text as the formatter wrote
        assert.equal(delocalizeNumber(out, s), plain, `${out} back from ${JSON.stringify(s)}`);
        // and the same number
        assert.equal(Number(delocalizeNumber(out, s).replace("−", "-")), Number(plain));
      }
    }
  }
});

test("decimal comma: a point becomes a comma, nothing else moves", () => {
  assert.equal(localizeText("9.694e-8 to 1.115e-7", COMMA), "9,694e-8 to 1,115e-7");
  assert.equal(localizeText("P < 0.0001 ****", COMMA), "P < 0,0001 ****");
  assert.equal(localizeText("−6.983", COMMA), "−6,983");
  assert.equal(localizeText("p = .032", COMMA), "p = ,032");
  assert.equal(localizeText("1/Y^1.5", COMMA), "1/Y^1,5");
  assert.equal(localizeText("Ends at 1.5.", COMMA), "Ends at 1,5.");
  assert.equal(localizeText("12.5%", COMMA), "12,5%");
});

test("decimal comma: a list holding a decimal is separated by semicolons", () => {
  assert.equal(localizeText("(0.8, 1.2)", COMMA), "(0,8; 1,2)");
  assert.equal(localizeText("Interpolated X: 1.25, 3, 4.5", COMMA), "Interpolated X: 1,25; 3; 4,5");
  // whole numbers cannot be misread: their list keeps its commas
  assert.equal(localizeText("F(2, 12) = 4.5", COMMA), "F(2, 12) = 4,5");
  assert.equal(localizeText("(1.5, 2.3), (4, 5)", COMMA), "(1,5; 2,3), (4, 5)");
  // a decimal point keeps comma lists as they are
  assert.equal(localizeText("(0.8, 1.2)", POINT_SPACE), "(0.8, 1.2)");
});

test("words, versions and codes are not numbers", () => {
  const versions = "SciPy 1.14.1 and NumPy 2.0.2 (Python 3.12.7 in Pyodide 0.27.2)";
  for (const s of STYLES) {
    assert.equal(localizeText(versions, s), versions);
    assert.equal(localizeText("IC50, log10 and pH7.4", s), "IC50, log10 and pH7.4");
    assert.equal(localizeText("build 3282bac, 12345ab", s), "build 3282bac, 12345ab");
    assert.equal(localizeText("2026-11-24", s), "2026-11-24");
  }
});

test("thousands: five or more integer digits are grouped; four digits and decimals are not", () => {
  assert.equal(localizeText("n = 123456.75", COMMA_SPACE), `n = 123${THIN_SPACE}456,75`);
  assert.equal(localizeText("n = 123456.75", COMMA_POINT), "n = 123.456,75");
  assert.equal(localizeText("n = 123456.75", POINT_COMMA), "n = 123,456.75");
  assert.equal(localizeText("12345", POINT_SPACE), `12${THIN_SPACE}345`);
  assert.equal(localizeText("In 2004 and 1234.5678", COMMA_POINT), "In 2004 and 1234,5678");
  assert.equal(localizeText("0.123456", POINT_SPACE), "0.123456");
  assert.equal(localizeText("1e+12", POINT_SPACE), "1e+12");
  // "5,000" as toLocaleString("en-US") wrote it is read as five thousand
  assert.equal(localizeText("5,000 resamples", COMMA), "5000 resamples");
  assert.equal(localizeText("50,000 resamples", COMMA_POINT), "50.000 resamples");
});

test("delocalizeNumber reads only whole numbers back; other cells keep their text", () => {
  assert.equal(delocalizeNumber(`12${THIN_SPACE}345,6`, COMMA_SPACE), "12345.6");
  assert.equal(delocalizeNumber("12.345,6", COMMA_POINT), "12345.6");
  assert.equal(delocalizeNumber("1,04e-7", COMMA), "1.04e-7");
  assert.equal(delocalizeNumber("0,8 to 1,2", COMMA), "0,8 to 1,2");
  assert.equal(delocalizeNumber("n/a", COMMA), "n/a");
  // a grouping the style never writes (four digits) is not a number
  assert.equal(delocalizeNumber("1,234", POINT_COMMA), "1,234");
  assert.equal(delocalizeNumber("1.5", DEFAULT_NUMBER_STYLE), "1.5");
});

test("numberStyleOf reads the reporting preferences; anything else is the default", () => {
  assert.deepEqual(numberStyleOf(undefined), DEFAULT_NUMBER_STYLE);
  assert.deepEqual(numberStyleOf({ decimal: ",", thousands: "space" }), COMMA_SPACE);
  assert.deepEqual(numberStyleOf({ decimal: ";", thousands: "dots" }), DEFAULT_NUMBER_STYLE);
});

test("Plotly separators: the decimal mark, then the thousands mark", () => {
  assert.equal(plotlySeparators(COMMA_POINT), ",.");
  assert.equal(plotlySeparators(POINT_COMMA), ".,");
  assert.equal(plotlySeparators(COMMA), `,${THIN_SPACE}`);
  assert.equal(plotlySeparators(POINT_SPACE), `.${THIN_SPACE}`);
});
