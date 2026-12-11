#!/usr/bin/env node
// Fictional, offline scheduler demonstration. Never connects to a database or email provider.
const DAY = 86_400_000;
const fixtures = [
  { name: 'Example trial', kind: 'trial', end: new Date('2027-01-31T12:00:00.000Z') },
  { name: 'Example paid', kind: 'paid', end: new Date('2027-01-31T12:00:00.000Z') },
];
for (const fixture of fixtures) {
  for (const days of fixture.kind === 'trial' ? [7, 3, 1, 0] : [7, 3, 1]) {
    console.log(`${fixture.name}: ${days} day(s) before expiry — ${new Date(fixture.end.getTime() - days * DAY).toISOString()}`);
  }
}
console.log('PREVIEW ONLY: no emails sent; no database accessed.');
