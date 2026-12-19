const test = require('node:test');
const assert = require('node:assert/strict');
const calculateAge = require('./calculateAge');

test('calculates age before and on the birthday', () => {
    const today = new Date('2026-12-19T12:00:00.000Z');

    assert.equal(calculateAge('2000-12-20', today), 25);
    assert.equal(calculateAge('2000-12-19', today), 26);
    assert.equal(calculateAge('2000-12-18', today), 26);
});

test('handles leap-day birthdays and rejects invalid or future dates', () => {
    assert.equal(calculateAge('2000-02-29', new Date('2025-02-28T00:00:00Z')), 24);
    assert.equal(calculateAge('2000-02-29', new Date('2025-03-01T00:00:00Z')), 25);
    assert.equal(calculateAge('2027-01-01', new Date('2026-12-19T00:00:00Z')), null);
    assert.equal(calculateAge('2000-02-30', new Date('2026-12-19T00:00:00Z')), null);
    assert.equal(calculateAge(null, new Date('2026-12-19T00:00:00Z')), null);
});
