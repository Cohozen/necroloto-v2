import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ageInYears, calculPointByCelebrity, deathYear } from '../dist/index.js';

const d = (s) => new Date(s); // ISO strings parse as UTC midnight

test('ageInYears counts full years (birthday not yet reached)', () => {
    assert.equal(ageInYears(d('1960-06-15'), d('2020-06-14')), 59);
    assert.equal(ageInYears(d('1960-06-15'), d('2020-06-15')), 60);
    assert.equal(ageInYears(d('1960-06-15'), d('2020-06-16')), 60);
});

test('calculPointByCelebrity buckets by age', () => {
    assert.equal(calculPointByCelebrity(d('1930-01-01'), d('2020-06-01')), 1); // 90
    assert.equal(calculPointByCelebrity(d('1940-01-01'), d('2020-06-01')), 2); // 80
    assert.equal(calculPointByCelebrity(d('1950-01-01'), d('2020-06-01')), 3); // 70
    assert.equal(calculPointByCelebrity(d('1960-01-01'), d('2020-06-01')), 4); // 60
    assert.equal(calculPointByCelebrity(d('1980-01-01'), d('2020-06-01')), 5); // 40
});

test('bucket boundaries are inclusive at the lower edge', () => {
    assert.equal(calculPointByCelebrity(d('1935-01-01'), d('2020-01-01')), 1); // exactly 85
    assert.equal(calculPointByCelebrity(d('1955-01-01'), d('2020-01-01')), 3); // exactly 65
    assert.equal(calculPointByCelebrity(d('1965-01-01'), d('2020-01-01')), 4); // exactly 55
    assert.equal(calculPointByCelebrity(d('1965-06-01'), d('2020-01-01')), 5); // 54 -> youngest bucket
});

test('deathYear is UTC-stable (no off-by-one near midnight)', () => {
    assert.equal(deathYear(d('2026-01-01')), 2026);
    assert.equal(deathYear(d('2025-12-31')), 2025);
});

test('ageInYears: birthday on the death day counts the new year, the day before does not', () => {
    assert.equal(ageInYears(d('2000-03-10'), d('2020-03-10')), 20);
    assert.equal(ageInYears(d('2000-03-10'), d('2020-03-09')), 19);
    assert.equal(ageInYears(d('2000-03-10'), d('2020-04-01')), 20); // later month, earlier day
    assert.equal(ageInYears(d('2000-03-10'), d('2020-02-28')), 19); // earlier month, later day
});

test('ageInYears: Feb 29 birthdays are reached on Mar 1 in non-leap years', () => {
    assert.equal(ageInYears(d('2000-02-29'), d('2021-02-28')), 20);
    assert.equal(ageInYears(d('2000-02-29'), d('2021-03-01')), 21);
    assert.equal(ageInYears(d('2000-02-29'), d('2024-02-28')), 23);
    assert.equal(ageInYears(d('2000-02-29'), d('2024-02-29')), 24); // leap year, on the day
});

test('ageInYears: death in the birth year is 0, same day is 0', () => {
    assert.equal(ageInYears(d('2020-01-01'), d('2020-12-31')), 0);
    assert.equal(ageInYears(d('2020-06-15'), d('2020-06-15')), 0);
    assert.equal(ageInYears(d('2019-12-31'), d('2020-01-01')), 0);
});

test('ageInYears: reads the UTC calendar day, not the local one', () => {
    // 23:59 UTC on Dec 31 is already Jan 1 in UTC+ zones; UTC accessors keep Dec 31.
    assert.equal(ageInYears(d('2000-01-01'), d('2019-12-31T23:59:59Z')), 19);
    assert.equal(ageInYears(d('2000-01-01'), d('2020-01-01T00:00:00Z')), 20);
});

test('calculPointByCelebrity: every bucket boundary, both sides', () => {
    const death = d('2020-06-15');
    const bornAged = (years, dayOffset = 0) => {
        // Born exactly `years` before the death day, shifted by dayOffset days (positive = younger).
        const birth = new Date(death);
        birth.setUTCFullYear(birth.getUTCFullYear() - years);
        birth.setUTCDate(birth.getUTCDate() + dayOffset);
        return birth;
    };
    // 85
    assert.equal(calculPointByCelebrity(bornAged(85), death), 1);
    assert.equal(calculPointByCelebrity(bornAged(85, 1), death), 2); // 84 y 364 d
    // 75
    assert.equal(calculPointByCelebrity(bornAged(75), death), 2);
    assert.equal(calculPointByCelebrity(bornAged(75, 1), death), 3);
    // 65
    assert.equal(calculPointByCelebrity(bornAged(65), death), 3);
    assert.equal(calculPointByCelebrity(bornAged(65, 1), death), 4);
    // 55
    assert.equal(calculPointByCelebrity(bornAged(55), death), 4);
    assert.equal(calculPointByCelebrity(bornAged(55, 1), death), 5);
});

test('calculPointByCelebrity: extremes (newborn, centenarian)', () => {
    assert.equal(calculPointByCelebrity(d('2020-01-01'), d('2020-06-01')), 5); // age 0
    assert.equal(calculPointByCelebrity(d('1900-01-01'), d('2020-06-01')), 1); // age 120
});

test('deathYear: UTC year around New Year', () => {
    assert.equal(deathYear(d('2025-12-31T23:59:59.999Z')), 2025);
    assert.equal(deathYear(d('2026-01-01T00:00:00.000Z')), 2026);
    // A UTC-5 offset: 19:00 local on Dec 31 is already Jan 1 in UTC.
    assert.equal(deathYear(d('2025-12-31T18:59:59-05:00')), 2025);
    assert.equal(deathYear(d('2025-12-31T19:00:00-05:00')), 2026);
    // Offset ahead of UTC: Jan 1 local is still Dec 31 UTC.
    assert.equal(deathYear(d('2026-01-01T01:00:00+02:00')), 2025);
});
